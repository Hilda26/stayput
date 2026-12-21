// The visitor's own market on Stellar testnet: assets, a loan desk, four
// people, and every action the screens can take. Keys are throwaway testnet
// keys kept in this browser.
import {
  Address, Asset, AuthClawbackEnabledFlag, AuthRequiredFlag, AuthRevocableFlag,
  Keypair, Operation, TransactionBuilder, hash, scValToNative,
} from "@stellar/stellar-sdk";
import {
  UNIT, addr, bool, bytes, call, classic, contractCodes, fund, i128, must, passphrase,
  prepare, read, refusalCodes, registerOwner, send, server, submit, u32, u64,
} from "/shared/stellar.mjs";

const STORE = "stayput.market.v1";
const KEY_NAMES = ["funder", "issuer", "cashIssuer", "lender", "buyer", "relayer", "holder", "stranger"];
export const FEE = 5n;
const Status = { 1: "open", 2: "repaid", 3: "settled", 4: "awaiting delivery" };

const REASONS = {
  1: "That token is locked for your loan.",
  2: "This account never lets anyone else spend for it.",
  5: "Only tokens above the locked amount can leave.",
  10: "The account does not hold enough.",
  11: "The fund company has not approved that account.",
  105: "The buyer's cash does not cover the repayment.",
  106: "The buyer will not stand behind a loan that long.",
  107: "The buyer's fee is larger than the loan.",
  108: "These tokens already back a loan.",
  109: "The fund company has not approved that account.",
  110: "This loan is not overdue yet.",
  111: "This loan is already closed.",
  112: "The fund company has frozen this account, so the sale waits.",
};
export const reason = (codes) => REASONS[codes[0]] ?? "The network refused it.";

let state = load();
export const records = () => state?.records ?? [];
export const ready = () => Boolean(state?.ready);

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE));
    if (!saved?.ready) return null;
    saved.keys = Object.fromEntries(Object.entries(saved.secrets).map(([n, s]) => [n, Keypair.fromSecret(s)]));
    for (const a of saved.accounts) registerOwner(a.id, Keypair.fromSecret(a.owner));
    return saved;
  } catch {
    return null;
  }
}

function save() {
  const { keys, ...rest } = state;
  rest.secrets = Object.fromEntries(Object.entries(keys).map(([n, k]) => [n, k.secret()]));
  localStorage.setItem(STORE, JSON.stringify(rest));
}

export function forget() {
  localStorage.removeItem(STORE);
  state = null;
}

function record(label, ok, hashOrNote, note = "") {
  const isHash = /^[0-9a-f]{64}$/.test(hashOrNote ?? "");
  state.records.unshift({
    at: Date.now(), label, ok,
    hash: isHash ? hashOrNote : null,
    note: isHash ? note : hashOrNote ?? note,
  });
  state.records.length = Math.min(state.records.length, 80);
  save();
}

/** Sends a transaction, keeps a receipt and returns a plain result. */
async function act(label, makeOp, source) {
  const res = await submit(makeOp, source);
  if (res.refused) {
    const codes = refusalCodes(res);
    record(label, false, `Refused in the dry run. ${reason(codes)}`);
    return { ok: false, onChain: false, codes, message: reason(codes) };
  }
  const ok = res.status === "SUCCESS";
  const codes = ok ? [] : contractCodes(res.diagnosticEventsXdr);
  record(label, ok, res.hash, ok ? "" : reason(codes));
  return { ok, onChain: true, hash: res.hash, codes, value: res.returnValue, message: ok ? "Done." : reason(codes) };
}

// ---------------------------------------------------------------- setting up

const fetchWasm = async (name) => {
  const response = await fetch(`/wasm/${name}.wasm`);
  if (!response.ok) throw new Error(`Could not load ${name}.wasm`);
  return new Uint8Array(await response.arrayBuffer());
};
const random32 = () => crypto.getRandomValues(new Uint8Array(32));

const assets = () => ({
  bill: new Asset("TBILL", state.keys.issuer.publicKey()),
  usdc: new Asset("USDC", state.keys.cashIssuer.publicKey()),
});

export const SETUP_STEPS = [
  "Creating your test accounts",
  "Issuing a test fund and test USDC",
  "Publishing the contracts",
  "Opening your loan desk",
  "Giving you 1,000 fund tokens",
  "Lenders and buyers putting cash down",
];

export async function setUp(onStep) {
  state = {
    keys: Object.fromEntries(KEY_NAMES.map((n) => [n, Keypair.random()])),
    accounts: [], offers: [], bids: [], loans: [], loanTx: {}, records: [], held: null,
  };
  const { keys } = state;
  const step = (i) => onStep(i);

  step(0);
  await fund(keys.funder);
  await classic(keys.funder, KEY_NAMES.slice(1).map((n) =>
    Operation.createAccount({ destination: keys[n].publicKey(), startingBalance: "900" })));

  step(1);
  const { bill, usdc } = assets();
  const source = (k) => k.publicKey();
  await classic(keys.funder, [
    Operation.setOptions({ source: source(keys.issuer), setFlags: AuthRequiredFlag | AuthRevocableFlag | AuthClawbackEnabledFlag }),
    Operation.changeTrust({ source: source(keys.lender), asset: usdc }),
    Operation.changeTrust({ source: source(keys.buyer), asset: usdc }),
    Operation.changeTrust({ source: source(keys.buyer), asset: bill }),
    Operation.setTrustLineFlags({ source: source(keys.issuer), trustor: source(keys.buyer), asset: bill, flags: { authorized: true } }),
    Operation.payment({ source: source(keys.cashIssuer), destination: source(keys.lender), asset: usdc, amount: "10000" }),
    Operation.payment({ source: source(keys.cashIssuer), destination: source(keys.buyer), asset: usdc, amount: "10000" }),
  ], [keys.funder, keys.issuer, keys.lender, keys.buyer, keys.cashIssuer]);
  state.BILL = bill.contractId(passphrase);
  state.CASH = usdc.contractId(passphrase);
  await Promise.all([
    must("deploy TBILL", () => Operation.createStellarAssetContract({ asset: bill }), keys.issuer),
    must("deploy USDC", () => Operation.createStellarAssetContract({ asset: usdc }), keys.cashIssuer),
  ]);

  step(2);
  const [lienWasm, deskWasm] = await Promise.all([fetchWasm("lien_account"), fetchWasm("loan_desk")]);
  for (const wasm of [lienWasm, deskWasm]) {
    await must("upload contract", () => Operation.uploadContractWasm({ wasm }), keys.relayer);
  }

  step(3);
  const salt = random32();
  const created = await must("open desk", (auth) => Operation.createCustomContract({
    address: new Address(source(keys.relayer)),
    wasmHash: hash(deskWasm),
    salt,
    constructorArgs: [addr(state.CASH), bytes(hash(lienWasm))],
    auth,
  }), keys.relayer);
  state.DESK = Address.fromScVal(created.returnValue).toString();

  step(4);
  await createBorrower("You");

  step(5);
  // One after another: offers and bids share the desk's id counter, so two
  // posted at once would collide.
  for (const term of [3600n, 60n]) {
    await postOffer(800n, 820n, term);
    await postBid(800n, 900n, FEE, 86_400n);
  }

  state.ready = true;
  state.records = [];
  save();
}

async function createBorrower(name) {
  const { keys } = state;
  const owner = Keypair.random();
  const res = await must("create account",
    call(state.DESK, "create_account", [bytes(owner.rawPublicKey()), bytes(random32())]), keys.relayer);
  const id = Address.fromScVal(res.returnValue).toString();
  registerOwner(id, owner);
  state.accounts.push({ id, name, owner: owner.secret() });
  await must("approve account", call(state.BILL, "set_authorized", [addr(id), bool(true)]), keys.issuer);
  await must("issue tokens", call(state.BILL, "mint", [addr(id), i128(1000n * UNIT)]), keys.issuer);
  return id;
}

// ------------------------------------------------------------------- reading

export const me = () => state.accounts[0].id;
export const ids = () => ({
  desk: state.DESK, bill: state.BILL, cash: state.CASH, account: me(),
  buyer: state.keys.buyer.publicKey(), lender: state.keys.lender.publicKey(),
});

const whole = (n) => Number(n / UNIT);
const view = (contract, fn, args) => read(contract, fn, args, state.keys.relayer);
const balance = async (token, who) => whole(await view(token, "balance", [addr(who)]));
const maybe = async (fn, id) => {
  try {
    return { id, ...(await view(state.DESK, fn, [u64(BigInt(id))])) };
  } catch (e) {
    if (String(e).includes("#101")) return null;
    throw e;
  }
};

export async function snapshot() {
  const { keys } = state;
  const person = async (account) => ({
    id: account.id,
    name: account.name,
    bill: await balance(state.BILL, account.id),
    cash: await balance(state.CASH, account.id),
    locked: whole(await view(account.id, "lien", [addr(state.BILL)])),
    approved: await view(state.BILL, "authorized", [addr(account.id)]),
  });
  const [people, offers, bids, loans, lenderCash, buyerCash, buyerBill, buyerApproved] = await Promise.all([
    Promise.all(state.accounts.map(person)),
    Promise.all(state.offers.map((id) => maybe("offer", id))),
    Promise.all(state.bids.map((id) => maybe("bid", id))),
    Promise.all(state.loans.map((id) => maybe("loan", id))),
    balance(state.CASH, keys.lender.publicKey()),
    balance(state.CASH, keys.buyer.publicKey()),
    balance(state.BILL, keys.buyer.publicKey()),
    view(state.BILL, "authorized", [addr(keys.buyer)]),
  ]);
  return {
    you: people[0],
    neighbour: people[1] ?? null,
    offers: offers.filter(Boolean).map((o) => ({
      id: o.id, principal: whole(o.principal), repayment: whole(o.repayment), term: Number(o.term),
    })),
    bids: bids.filter(Boolean).map((b) => ({
      id: b.id, quantity: whole(b.quantity), cash: whole(b.cash), fee: whole(b.fee), maxTerm: Number(b.max_term),
    })),
    loans: loans.filter(Boolean).map((l) => ({
      id: l.id,
      borrower: l.borrower,
      who: state.accounts.find((a) => a.id === l.borrower)?.name ?? "Someone",
      quantity: whole(l.quantity), repayment: whole(l.repayment), cash: whole(l.cash),
      due: Number(l.due), status: Status[l.status], tx: state.loanTx[l.id] ?? null,
    })).reverse(),
    lender: { cash: lenderCash },
    buyer: { cash: buyerCash, bill: buyerBill, approved: buyerApproved, capped: Boolean(state.capped) },
    held: state.held && state.held.until > Date.now() ? state.held : null,
  };
}

// ------------------------------------------------------------------ actions

const amount = (n) => i128(BigInt(n) * UNIT);

export async function postOffer(principal, repayment, term) {
  const { lender } = state.keys;
  const res = await act("Lender posts an offer", call(state.DESK, "post_offer", [
    addr(lender), addr(state.BILL), amount(principal), amount(repayment), u64(BigInt(term)),
  ]), lender);
  if (res.ok) state.offers.push(toNumber(res.value));
  save();
  return res;
}

export async function postBid(quantity, cash, fee, maxTerm) {
  const { buyer } = state.keys;
  const res = await act("Buyer locks cash for a standing bid", call(state.DESK, "post_bid", [
    addr(buyer), addr(state.BILL), amount(quantity), amount(cash), amount(fee), u64(BigInt(maxTerm)),
  ]), buyer);
  if (res.ok) state.bids.push(toNumber(res.value));
  save();
  return res;
}

const toNumber = (scVal) => Number(scValToNative(scVal));

export const cancelOffer = (id) =>
  act("Lender withdraws an offer", call(state.DESK, "cancel_offer", [u64(BigInt(id))]), state.keys.lender);
export const cancelBid = (id) =>
  act("Buyer withdraws a bid", call(state.DESK, "cancel_bid", [u64(BigInt(id))]), state.keys.buyer);

const transferCall = (from, to, n) => call(state.BILL, "transfer", [addr(from), addr(to), amount(n)]);

/**
 * Signs a transfer while the account is still free and keeps it, to submit after
 * a loan opens. It shows that an old signature cannot get round the lock.
 */
async function holdOldTransfer() {
  const { holder, buyer } = state.keys;
  const p = await prepare(transferCall(me(), buyer.publicKey(), 500n), holder, 3600);
  state.held = p.refused ? null : { xdr: p.tx.toXDR(), until: Date.now() + 50 * 60_000 };
  save();
}

export async function borrow(offerId, bidId, account = me(), label = "Loan opens") {
  if (account === me()) {
    const locked = await view(account, "lien", [addr(state.BILL)]);
    if (locked === 0n && !state.held) await holdOldTransfer();
  }
  const res = await act(label, call(state.DESK, "open",
    [addr(account), u64(BigInt(offerId)), u64(BigInt(bidId))]), state.keys.relayer);
  if (res.ok) {
    const id = toNumber(res.value);
    state.loans.push(id);
    state.loanTx[id] = res.hash;
  } else if (res.codes.includes(5)) {
    res.message = "The account does not hold enough tokens to lock.";
  }
  save();
  return res;
}

/** Sends tokens to the buyer the way the account currently allows. */
export async function sendTokens(n) {
  const { relayer, buyer } = state.keys;
  const locked = whole(await view(me(), "lien", [addr(state.BILL)]));
  const op = locked === 0
    ? transferCall(me(), buyer.publicKey(), BigInt(n))
    : call(me(), "withdraw", [addr(state.BILL), addr(buyer), amount(n)]);
  return act(`You send ${n} fund tokens`, op, relayer);
}

/** A direct transfer of a locked token. It is meant to be refused. */
export const grabTokens = (n) =>
  act(`Attack: move ${n} locked tokens`, transferCall(me(), state.keys.buyer.publicKey(), BigInt(n)), state.keys.relayer);

export async function attack(kind) {
  const { relayer, buyer, stranger } = state.keys;
  if (kind === "approve") {
    const latest = (await server.getLatestLedger()).sequence;
    return act("Attack: let someone else spend them", call(state.BILL, "approve",
      [addr(me()), addr(stranger), amount(500), u32(latest + 1000)]), relayer);
  }
  if (kind === "burn") {
    return act("Attack: destroy the tokens", call(state.BILL, "burn", [addr(me()), amount(500)]), relayer);
  }
  if (kind === "withdraw") {
    const s = await snapshot();
    return act("Attack: withdraw more than is free", call(me(), "withdraw",
      [addr(state.BILL), addr(buyer), amount(s.you.bill - s.you.locked + 1)]), relayer);
  }
  if (kind === "twice") {
    let s = await snapshot();
    if (!s.offers.length) await postOffer(800n, 820n, 3600n);
    if (!s.bids.length) await postBid(800n, 900n, FEE, 86_400n);
    s = await snapshot();
    return borrow(s.offers[0].id, s.bids[0].id, me(), "Attack: borrow on the same tokens twice");
  }
  if (kind === "old") {
    const tx = TransactionBuilder.fromXDR(state.held.xdr, passphrase);
    state.held = null;
    const res = await send(tx);
    const ok = res.status === "SUCCESS";
    const codes = ok ? [] : contractCodes(res.diagnosticEventsXdr);
    record("Attack: send a transfer signed before the loan", ok, res.hash, ok ? "" : reason(codes));
    return { ok, onChain: true, hash: res.hash, codes, message: ok ? "It went through." : reason(codes) };
  }
  throw new Error(`unknown attack ${kind}`);
}

const loanCall = (fn, id) => call(state.DESK, fn, [u64(BigInt(id))]);

export async function repay(loan) {
  const { relayer, cashIssuer } = state.keys;
  const have = await balance(state.CASH, loan.borrower);
  if (have < loan.repayment) {
    // Test money only: a real borrower brings their own interest.
    const topUp = await act(`Test faucet adds ${loan.repayment - have} USDC for the interest`,
      call(state.CASH, "mint", [addr(loan.borrower), amount(loan.repayment - have)]), cashIssuer);
    if (!topUp.ok) return topUp;
  }
  return act(`Loan ${loan.id} repaid`, loanCall("repay", loan.id), relayer);
}

export const settle = (id) => act(`Loan ${id} settled`, loanCall("settle", id), state.keys.stranger);
export const collect = (id) => act(`Buyer collects from loan ${id}`, loanCall("collect", id), state.keys.relayer);

export async function setBuyerCapped(capped) {
  const { buyer } = state.keys;
  const { bill } = assets();
  const limit = capped ? { limit: String((await balance(state.BILL, buyer.publicKey())) || "0.0000001") } : {};
  const res = await classic(buyer, Operation.changeTrust({ asset: bill, ...limit }));
  state.capped = capped;
  record(capped ? "Buyer caps their own holding" : "Buyer lifts the cap", true, res.hash);
  return { ok: true, hash: res.hash, message: "Done." };
}

export const setApproved = (who, yes) =>
  act(yes ? "Fund company approves an account" : "Fund company freezes an account",
    call(state.BILL, "set_authorized", [addr(who), bool(yes)]), state.keys.issuer);

export const issue = (who, n) =>
  act(`Fund company issues ${n} tokens`, call(state.BILL, "mint", [addr(who), amount(n)]), state.keys.issuer);

export const clawback = (who, n) =>
  act(`Fund company takes back ${n} tokens`,
    call(state.BILL, "clawback", [addr(who), amount(n)]), state.keys.issuer);

/** A second borrower with their own loan, to show a clawback hits one loan only. */
export async function addNeighbour() {
  if (state.accounts.length < 2) await createBorrower("Neighbour");
  const offer = await postOffer(800n, 820n, 3600n);
  if (!offer.ok) return offer;
  const bid = await postBid(800n, 900n, FEE, 86_400n);
  if (!bid.ok) return bid;
  return borrow(state.offers.at(-1), state.bids.at(-1), state.accounts[1].id, "Your neighbour opens a loan");
}
