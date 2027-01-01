// Everything the screens can do on the shared market, signed by the user's own
// wallet. Only a history of the user's transactions is kept in the browser.
import { Asset, Keypair, Operation, scValToNative } from "@stellar/stellar-sdk";
import {
  addr, authorise, bool, buyWithXlm, bytes, call, classic, contractCodes, fund,
  horizonAccount, i128, read, refusalCodes, registerOwner, replay, server, submit,
  trustline, u32, u64,
} from "../../shared/stellar.mjs";
import { ACCOUNT_SALT, accountAddress, exists, readDesk } from "./chain.js";
import { BID, COLLATERAL, PRINCIPAL, WEEK_LOAN } from "../../shared/prices.mjs";
import { reason } from "./reasons.js";
import { testWallet } from "./testwallet.js";
import { fits, fromStroops, shortfall, toStroops } from "./terms.js";
import { connectWallet, WalletError } from "./wallet.js";

const STATUS = { 1: "open", 2: "repaid", 3: "settled", 4: "awaiting delivery" };

export let config;
let wallet = null;
let me = null;
let account = null;
let saved = null;

export async function loadConfig() {
  const response = await fetch("/config.json");
  if (!response.ok) throw new Error("No market is deployed. Run npm run deploy.");
  config = await response.json();
}

export const address = () => me;

export const isTestWallet = () => Boolean(wallet?.test);

/**
 * Connects the wallet, or with `test` a throwaway one kept in this browser.
 * Returns false if `ask` is false and nothing is allowed.
 */
export async function connect({ ask, test = false }) {
  // Reconnecting uses whichever kind was in use before.
  const useTest = test || (!ask && localStorage.getItem("stayput.connected") === "test");
  const next = useTest ? testWallet() : await connectWallet({ ask });
  if (!next) return false;
  wallet = next;
  me = wallet.publicKey();
  account = accountAddress(config.desk, me);
  registerOwner(account, wallet.signAuthorisation);
  saved = JSON.parse(localStorage.getItem(storeKey()) ?? "null") ?? { records: [], loanTx: {}, held: null };
  localStorage.setItem("stayput.connected", useTest ? "test" : "yes");
  return true;
}

export function disconnect() {
  wallet = me = account = saved = null;
  localStorage.removeItem("stayput.connected");
}

export const wasConnected = () => localStorage.getItem("stayput.connected") !== null;

const storeKey = () => `stayput.${config.desk}.${me}`;
const save = () => localStorage.setItem(storeKey(), JSON.stringify(saved));
export const records = () => saved?.records ?? [];

function record(label, ok, hash, note = "") {
  saved.records.unshift({ at: Date.now(), label, ok, hash: hash ?? null, note });
  saved.records.length = Math.min(saved.records.length, 80);
  save();
}

const done = (hash, value) => ({ ok: true, onChain: true, hash, codes: [], value, message: "Done." });
const refusedResult = (message) => ({ ok: false, onChain: false, codes: [], message });

/** Keeps a receipt for a finished transaction and describes how it went. */
function outcome(label, res) {
  const ok = res.status === "SUCCESS";
  const codes = ok ? [] : contractCodes(res.diagnosticEventsXdr);
  record(label, ok, res.hash, ok ? "" : reason(codes));
  return ok ? done(res.hash, res.returnValue) : { ok, onChain: true, hash: res.hash, codes, message: reason(codes) };
}

/** Simulates, has the wallet sign, sends, and reports. */
async function act(label, makeOp) {
  const res = await submit(makeOp, wallet);
  if (!res.refused) return outcome(label, res);
  const codes = refusalCodes(res);
  record(label, false, null, `Refused in the dry run. ${reason(codes)}`);
  return { ok: false, onChain: false, codes, message: reason(codes) };
}

async function classicAct(label, run) {
  const res = await run();
  record(label, true, res.hash);
  return done(res.hash);
}

// ------------------------------------------------------------------- reading

const units = fromStroops;
const reader = { publicKey: () => config.operator };
const view = (contract, fn, args) => read(contract, fn, args, reader);
const balance = async (token, who) => units(await view(token, "balance", [addr(who)]));
const billAsset = () => new Asset(config.bill.code, config.bill.issuer);

async function walletState() {
  const horizon = await horizonAccount(me);
  const cash = trustline(horizon, config.cash);
  const bill = trustline(horizon, config.bill);
  return {
    funded: Boolean(horizon),
    cash: Number(cash?.balance ?? 0),
    bill: Number(bill?.balance ?? 0),
    admitted: Boolean(bill?.is_authorized),
  };
}

async function accountState() {
  if (!(await exists(account))) return { open: false, bill: 0, cash: 0, locked: 0, admitted: false };
  const [bill, cash, locked, admitted] = await Promise.all([
    balance(config.bill.contract, account),
    balance(config.cash.contract, account),
    view(account, "lien", [addr(config.bill.contract)]).then(units),
    view(config.bill.contract, "authorized", [addr(account)]),
  ]);
  return { open: true, bill, cash, locked, admitted };
}

/** Cash the desk could not deliver and is holding for the wallet or account. */
const owedTo = async (who) => ({ who, amount: units(await view(config.desk, "owed", [addr(who)])) });

export async function snapshot() {
  const [mine, held, market, manager, owed] = await Promise.all([
    walletState(),
    accountState(),
    readDesk(config.desk),
    view(config.testFund, "manager", []),
    Promise.all([owedTo(me), owedTo(account)]),
  ]);
  const token = config.bill.contract;
  return {
    me,
    accountId: account,
    wallet: mine,
    account: held,
    manager: manager === me,
    owed: owed.filter((o) => o.amount > 0),
    held: saved.held && saved.held.until > Date.now() ? saved.held : null,
    offers: market.Offer.filter((o) => o.token === token).map((o) => ({
      id: o.id, mine: o.lender === me,
      principal: units(o.principal), repayment: units(o.repayment), term: Number(o.term),
    })),
    bids: market.Bid.filter((b) => b.token === token).map((b) => ({
      id: b.id, mine: b.bidder === me,
      quantity: units(b.quantity), cash: units(b.cash), fee: units(b.fee), maxTerm: Number(b.max_term),
    })),
    loans: market.Loan.filter((l) => l.token === token).map((l) => ({
      id: l.id,
      borrowed: l.borrower === account,
      lent: l.lender === me,
      backed: l.bidder === me,
      quantity: units(l.quantity), repayment: units(l.repayment), cash: units(l.cash),
      due: Number(l.due), status: STATUS[l.status], tx: saved.loanTx[l.id] ?? null,
    })).filter((l) => l.borrowed || l.lent || l.backed).reverse(),
  };
}

// ------------------------------------------------------------- getting ready

const amount = (n) => i128(toStroops(n));

export async function fundWallet() {
  await fund({ publicKey: () => me });
  record("Test XLM from Stellar's friendbot", true, null, "Sent to your wallet.");
  return { ok: true, message: "Your wallet has test XLM." };
}

export const openAccount = () => act("Your Stayput account is created",
  call(config.desk, "create_account", [bytes(rawKey()), bytes(ACCOUNT_SALT)]));

const rawKey = () => Keypair.fromPublicKey(me).rawPublicKey();

export const getFundTokens = () => act("The test fund admits your account and issues 1,000 TBILL",
  call(config.testFund, "join", [addr(account)]));

/** Lets the wallet itself hold the fund: a trustline, then admission. */
export async function admitWallet() {
  if (!trustline(await horizonAccount(me), config.bill)) {
    await classicAct("Your wallet can receive TBILL",
      () => classic(wallet, Operation.changeTrust({ asset: billAsset() })));
  }
  return act("The test fund admits your wallet", call(config.testFund, "admit", [addr(me)]));
}

export const getCash = (n) => classicAct(`Swap test XLM for ${n} USDC`, () => buyWithXlm(wallet, config.cash, n));

// ---------------------------------------------------------------- borrowing

export async function borrow(offerId, bidId, label = "Loan opens") {
  const res = await act(label, call(config.desk, "open",
    [addr(account), u64(BigInt(offerId)), u64(BigInt(bidId))]));
  if (res.ok) {
    saved.loanTx[Number(scValToNative(res.value))] = res.hash;
    save();
  } else if (res.codes.includes(5)) {
    res.message = "Your account does not hold enough tokens to lock.";
  }
  return res;
}

const transferCall = (token, from, to, n) => call(token, "transfer", [addr(from), addr(to), amount(n)]);
const withdrawCall = (token, n) => call(account, "withdraw", [addr(token), addr(me), amount(n)]);

/** Moves free fund tokens from the account back to the wallet. */
export const takeOut = (n) => act(`Move ${n} TBILL to your wallet`, withdrawCall(config.bill.contract, n));

export const moveIn = (n) => act(`Move ${n} TBILL into your account`,
  transferCall(config.bill.contract, me, account, n));

/** A wallet that has never held USDC needs a trustline before it can receive it. */
async function canReceiveCash() {
  if (trustline(await horizonAccount(me), config.cash)) return;
  await classicAct("Your wallet can receive USDC", () => classic(wallet,
    Operation.changeTrust({ asset: new Asset(config.cash.code, config.cash.issuer) })));
}

export async function cashOut(n) {
  await canReceiveCash();
  return act(`Move ${n} USDC to your wallet`, withdrawCall(config.cash.contract, n));
}

export async function repay(loan) {
  const inAccount = await balance(config.cash.contract, account);
  const short = shortfall(loan.repayment, inAccount);
  if (short > 0) {
    const inWallet = (await walletState()).cash;
    if (inWallet < short) {
      const missing = shortfall(short, inWallet).toFixed(2);
      return refusedResult(`You need ${missing} more USDC in your wallet first.`);
    }
    const topUp = await act(`Move ${short} USDC into your account`,
      transferCall(config.cash.contract, me, account, short));
    if (!topUp.ok) return topUp;
  }
  return act(`Loan ${loan.id} repaid`, call(config.desk, "repay", [u64(BigInt(loan.id))]));
}

const loanCall = (fn, id) => call(config.desk, fn, [u64(BigInt(id))]);
export const settle = (id) => act(`Loan ${id} settled`, loanCall("settle", id));
export async function claim(who) {
  if (who === me) await canReceiveCash();
  return act("Cash collected from the desk", call(config.desk, "claim", [addr(who)]));
}
export const collect = (id) => act(`Delivery from loan ${id}`, loanCall("collect", id));

// ------------------------------------------------------- lending and buying

export const postOffer = (principal, repayment, term) => act("Offer posted",
  call(config.desk, "post_offer", [
    addr(me), addr(config.bill.contract), amount(principal), amount(repayment), u64(BigInt(term)),
  ]));

export const postBid = (quantity, cash, fee, maxTerm) => act("Standing bid posted",
  call(config.desk, "post_bid", [
    addr(me), addr(config.bill.contract), amount(quantity), amount(cash), amount(fee), u64(BigInt(maxTerm)),
  ]));

/** Puts up one week-long offer and one bid from the visitor's own wallet. */
export async function stockMarket() {
  const needed = PRINCIPAL + BID;
  if ((await walletState()).cash < needed) await getCash(needed);
  const offer = await postOffer(PRINCIPAL, WEEK_LOAN.repayment, WEEK_LOAN.term);
  if (!offer.ok) return offer;
  const bid = await postBid(COLLATERAL, BID, WEEK_LOAN.fee, WEEK_LOAN.term);
  if (!bid.ok) return bid;
  return { ok: true, message: "There is a loan to take now." };
}

export const cancelOffer = (id) => act("Offer withdrawn", call(config.desk, "cancel_offer", [u64(BigInt(id))]));
export const cancelBid = (id) => act("Bid withdrawn", call(config.desk, "cancel_bid", [u64(BigInt(id))]));

// ----------------------------------------------------------- trying to break

/** A direct transfer of a locked token. It is meant to be refused. */
export const grab = (n) => act(`Attack: move ${n} locked TBILL`,
  transferCall(config.bill.contract, account, me, n));

/** Signs a transfer now, to send after a loan has locked the tokens. */
export async function signAhead() {
  const p = await authorise(transferCall(config.bill.contract, account, me, 500), wallet, 3600);
  if (p.refused) return refusedResult(reason(refusalCodes(p)));
  saved.held = { xdr: p.tx.toXDR(), until: Date.now() + 50 * 60_000 };
  save();
  return { ok: true, message: "Signed. It is good for about an hour." };
}

export async function attack(kind, data) {
  const bill = config.bill.contract;
  if (kind === "approve") {
    const latest = (await server.getLatestLedger()).sequence;
    return act("Attack: let a stranger spend your tokens", call(bill, "approve",
      [addr(account), addr(Keypair.random()), amount(500), u32(latest + 1000)]));
  }
  if (kind === "burn") return act("Attack: destroy locked tokens", call(bill, "burn", [addr(account), amount(500)]));
  if (kind === "withdraw") {
    return act("Attack: withdraw more than is free",
      withdrawCall(bill, data.account.bill - data.account.locked + 1));
  }
  if (kind === "twice") {
    // Any pair the desk would otherwise accept, so the lock is what refuses it.
    const offer = data.offers.find((o) => data.bids.some((b) => fits(o, b)));
    if (!offer) return refusedResult("There is no offer left to try this with. Post one on Lend.");
    const bid = data.bids.find((b) => fits(offer, b));
    return borrow(offer.id, bid.id, "Attack: borrow on the same tokens twice");
  }
  if (kind === "old") {
    const { xdr } = saved.held;
    saved.held = null;
    return outcome("Attack: send a transfer signed before the loan", await replay(xdr, wallet));
  }
  throw new Error(`unknown attack ${kind}`);
}

// --------------------------------------------------------- the fund company

export const setFrozen = (who, frozen) => act(frozen ? "Account frozen" : "Account unfrozen",
  call(config.testFund, "set_frozen", [addr(who), bool(frozen)]));

export const clawback = (who, n) => act(`${n} TBILL taken back`,
  call(config.testFund, "clawback", [addr(who), amount(n)]));

export { WalletError };
