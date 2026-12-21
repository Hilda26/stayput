// Complete loans on Stellar testnet, attacks included.
//
//   node scripts/testnet-check.mjs [folder with the compiled .wasm files]
//
// TBILL and USDC here are our own test assets. Keys are thrown away afterwards.
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  Address, Asset, AuthClawbackEnabledFlag, AuthRequiredFlag, AuthRevocableFlag,
  Keypair, Operation, hash, scValToNative,
} from "@stellar/stellar-sdk";
import {
  UNIT, addr, bool, bytes, call, classic, contractCodes, fund, i128, must, passphrase,
  prepare, read, refusalCodes, registerOwner, send, server, sleep, submit, u32, u64,
} from "../shared/stellar.mjs";

const wasmDir = process.argv[2] ?? "web/wasm";
const lienWasm = readFileSync(join(wasmDir, "lien_account.wasm"));
const deskWasm = readFileSync(join(wasmDir, "loan_desk.wasm"));

const [issuer, cashIssuer, lender, bidder, relayer, holder, stranger] =
  Array.from({ length: 7 }, () => Keypair.random());

// Terms used by every loan below.
// In stroops. One TBILL stands for $1, so the buyer bids 95% of the collateral's
// worth and the lender lends 90%.
const COLLATERAL = 800n * UNIT;
const BID = 760n * UNIT;
const FEE = 7_500_000n; // 0.75
const PRINCIPAL = 720n * UNIT;
const REPAYMENT = 7_208_300_000n; // 720.83
const SHORT_TERM = 45n;
const LONG_TERM = 3600n;

const rows = [];
let failures = 0;
function record(step, ok, detail = "") {
  if (!ok) failures++;
  rows.push({ step, result: ok ? "PASS" : "FAIL", detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${step}  ${detail}`);
}
function section(title) {
  rows.push({ title });
  console.log(`\n== ${title}`);
}

async function succeeds(step, makeOp, source) {
  const res = await submit(makeOp, source);
  record(step, res.status === "SUCCESS", res.hash ?? `refused: ${refusalCodes(res).join(",")}`);
  return res;
}

async function refused(step, makeOp, source, code) {
  const res = await submit(makeOp, source);
  if (!res.refused) return record(step, false, `went through: ${res.hash}`);
  const seen = refusalCodes(res);
  record(step, seen.includes(code), `refused with contract error ${seen.join(",")}`);
}

// ---------------------------------------------------------------------------
console.log("Setting up testnet accounts, assets and contracts...");
await fund(issuer, cashIssuer, lender, bidder, relayer, holder, stranger);

const bill = new Asset("TBILL", issuer.publicKey());
const usdc = new Asset("USDC", cashIssuer.publicKey());
const BILL = bill.contractId(passphrase);
const CASH = usdc.contractId(passphrase);
await classic(issuer, Operation.setOptions({
  setFlags: AuthRequiredFlag | AuthRevocableFlag | AuthClawbackEnabledFlag,
}));
await must("deploy TBILL contract", () => Operation.createStellarAssetContract({ asset: bill }), issuer);
await must("deploy USDC contract", () => Operation.createStellarAssetContract({ asset: usdc }), cashIssuer);

for (const kp of [lender, bidder]) await classic(kp, Operation.changeTrust({ asset: usdc }));
await classic(bidder, Operation.changeTrust({ asset: bill }));
await classic(issuer, Operation.setTrustLineFlags({
  trustor: bidder.publicKey(), asset: bill, flags: { authorized: true },
}));

const mint = (token, to, amount, admin) =>
  must("mint", call(token, "mint", [addr(to), i128(amount)]), admin);
const approve = (who, yes) =>
  must("set_authorized", call(BILL, "set_authorized", [addr(who), bool(yes)]), issuer);
await mint(CASH, lender, 10_000n * UNIT, cashIssuer);
await mint(CASH, bidder, 10_000n * UNIT, cashIssuer);

await must("upload lien account", () => Operation.uploadContractWasm({ wasm: lienWasm }), relayer);
await must("upload loan desk", () => Operation.uploadContractWasm({ wasm: deskWasm }), relayer);
const salt = randomBytes(32);
const created = await must("create desk", (auth) => Operation.createCustomContract({
  address: new Address(relayer.publicKey()),
  wasmHash: hash(deskWasm),
  salt,
  constructorArgs: [addr(CASH), bytes(hash(lienWasm))],
  auth,
}), relayer);
const DESK = Address.fromScVal(created.returnValue).toString();

async function newBorrower() {
  const owner = Keypair.random();
  const res = await must("create_account",
    call(DESK, "create_account", [bytes(owner.rawPublicKey()), bytes(randomBytes(32))]), relayer);
  const account = Address.fromScVal(res.returnValue).toString();
  registerOwner(account, (_preimage, payload) => owner.sign(payload));
  await approve(account, true);
  await mint(BILL, account, 1000n * UNIT, issuer);
  return account;
}

const balance = (token, who) => read(token, "balance", [addr(who)], relayer);
const locked = (account) => read(account, "lien", [addr(BILL)], relayer);
const loanStatus = async (id) => (await read(DESK, "loan", [u64(id)], relayer)).status;
const AWAITING_DELIVERY = 4;

async function postBid() {
  const res = await must("post_bid", call(DESK, "post_bid", [
    addr(bidder), addr(BILL), i128(COLLATERAL), i128(BID), i128(FEE), u64(86_400n),
  ]), bidder);
  return { id: scValToNative(res.returnValue), hash: res.hash };
}
async function postOffer(term) {
  const res = await must("post_offer", call(DESK, "post_offer", [
    addr(lender), addr(BILL), i128(PRINCIPAL), i128(REPAYMENT), u64(term),
  ]), lender);
  return { id: scValToNative(res.returnValue), hash: res.hash };
}
const openCall = (borrower, offer, bid) =>
  call(DESK, "open", [addr(borrower), u64(offer.id), u64(bid.id)]);

async function openLoan(step, borrower, term) {
  const bid = await postBid();
  const offer = await postOffer(term);
  const res = await must("open", openCall(borrower, offer, bid), relayer);
  const id = scValToNative(res.returnValue);
  record(step, true, res.hash);
  return id;
}

const transfer = (from, to, n) => call(BILL, "transfer", [addr(from), addr(to), i128(n * UNIT)]);
const withdraw = (account, to, n) => call(account, "withdraw", [addr(BILL), addr(to), i128(n * UNIT)]);
const onDesk = (fn, id) => call(DESK, fn, [u64(id)]);

// Waits on the ledger's own clock: settling is refused until the loan is due.
async function waitForDefault(id) {
  for (;;) {
    const p = await prepare(onDesk("settle", id), stranger);
    if (!p.refused || !refusalCodes(p).includes(110)) return;
    await sleep(4000);
  }
}
// ---------------------------------------------------------------------------
section("1. Borrow, attack the lock, repay");
const alice = await newBorrower();

// Signed while the account is still free, submitted after the loan opens.
const held = await prepare(transfer(alice, bidder, 500n), holder, 900);
if (held.refused) throw new Error(`could not pre-sign: ${held.refused}`);

const loan1 = await openLoan("Loan opens: lock and payout in one transaction", alice, LONG_TERM);
record("Borrower got 719.25 USDC and still holds 1000 TBILL",
  (await balance(CASH, alice)) === PRINCIPAL - FEE && (await balance(BILL, alice)) === 1000n * UNIT);

const replay = await send(held.tx);
const why = contractCodes(replay.diagnosticEventsXdr);
record("Attack: transfer signed before the loan fails on chain",
  replay.status === "FAILED" && why.includes(1), `${replay.hash} (contract error ${why.join(",")})`);

const latest = (await server.getLatestLedger()).sequence;
await refused("Attack: transfer the collateral", transfer(alice, bidder, 500n), relayer, 1);
await refused("Attack: approve an allowance",
  call(BILL, "approve", [addr(alice), addr(stranger), i128(500n * UNIT), u32(latest + 1000)]), relayer, 2);
await refused("Attack: burn the collateral", call(BILL, "burn", [addr(alice), i128(500n * UNIT)]), relayer, 1);
await refused("Attack: withdraw more than the 200 free", withdraw(alice, bidder, 201n), relayer, 5);
const bid2 = await postBid();
const offer2 = await postOffer(LONG_TERM);
await refused("Attack: borrow twice against the same tokens", openCall(alice, offer2, bid2), relayer, 108);
await must("cancel_bid", onDesk("cancel_bid", bid2.id), bidder);
await must("cancel_offer", onDesk("cancel_offer", offer2.id), lender);

await mint(CASH, alice, REPAYMENT - (PRINCIPAL - FEE), cashIssuer);
await succeeds("Borrower repays", onDesk("repay", loan1), relayer);
record("Lock lifted", (await locked(alice)) === 0n);
await succeeds("Borrower can move the collateral again", transfer(alice, bidder, 1n), relayer);

// ---------------------------------------------------------------------------
section("2. Default: one transaction settles everyone");
const bob = await newBorrower();
const before = { lender: await balance(CASH, lender), bidder: await balance(BILL, bidder) };
const loan2 = await openLoan("Loan opens with a 45 second term", bob, SHORT_TERM);
await refused("Settling before the due time", onDesk("settle", loan2), relayer, 110);
await waitForDefault(loan2);
await succeeds("Anyone settles the overdue loan", onDesk("settle", loan2), stranger);
record("Bidder received the 800 TBILL", (await balance(BILL, bidder)) - before.bidder === COLLATERAL);
record("Lender made 0.83 USDC", (await balance(CASH, lender)) - before.lender === REPAYMENT - PRINCIPAL);
record("Borrower got the 39.17 USDC surplus", (await balance(CASH, bob)) === PRINCIPAL - FEE + BID - REPAYMENT);

// ---------------------------------------------------------------------------
section("3. The bidder tries to back out");
const carol = await newBorrower();
const loan3 = await openLoan("Loan opens with a 45 second term", carol, SHORT_TERM);
const lenderBefore = await balance(CASH, lender);
// No issuer needed: the bidder caps their own holding at what they already have.
const held3 = await balance(BILL, bidder);
await classic(bidder, Operation.changeTrust({ asset: bill, limit: String(held3 / UNIT) }));
record("Bidder lowers their own TBILL limit so nothing more fits", true);
await waitForDefault(loan3);
await succeeds("Settlement still goes through", onDesk("settle", loan3), stranger);
record("Lender was repaid anyway", (await balance(CASH, lender)) - lenderBefore === REPAYMENT);
record("Collateral stays locked for the bidder",
  (await locked(carol)) === COLLATERAL && (await loanStatus(loan3)) === AWAITING_DELIVERY);
await refused("Attack: borrower takes the sold collateral", withdraw(carol, stranger, 500n), relayer, 5);
await classic(bidder, Operation.changeTrust({ asset: bill }));
await succeeds("Bidder raises the limit and collects", onDesk("collect", loan3), relayer);
record("Bidder now holds the collateral they paid for", (await balance(BILL, bidder)) - held3 === COLLATERAL);
// ---------------------------------------------------------------------------
section("4. Clawback hits one loan only");
const dave = await newBorrower();
const erin = await newBorrower();
const loan4 = await openLoan("First borrower's loan opens", dave, SHORT_TERM);
const loan5 = await openLoan("Second borrower's loan opens", erin, LONG_TERM);
await succeeds("Issuer claws back the first borrower's tokens",
  call(BILL, "clawback", [addr(dave), i128(1000n * UNIT)]), issuer);
record("Second borrower is untouched",
  (await balance(BILL, erin)) === 1000n * UNIT && (await locked(erin)) === COLLATERAL);
await waitForDefault(loan4);
const bidderCash = await balance(CASH, bidder);
await succeeds("First loan settles with nothing to sell (its lender bears the loss)", onDesk("settle", loan4), stranger);
record("Bidder's 760 USDC came back", (await balance(CASH, bidder)) - bidderCash === BID);
await mint(CASH, erin, REPAYMENT - (PRINCIPAL - FEE), cashIssuer);
await succeeds("Second borrower repays as normal", onDesk("repay", loan5), relayer);
record("Desk holds no leftover cash", (await balance(CASH, DESK)) === 0n);

// ---------------------------------------------------------------------------
section("5. Two people post at the same moment");
// Both are simulated before either is sent, so both expect the same next number.
const offerNow = call(DESK, "post_offer", [
  addr(lender), addr(BILL), i128(PRINCIPAL), i128(REPAYMENT), u64(LONG_TERM)]);
const bidNow = call(DESK, "post_bid", [
  addr(bidder), addr(BILL), i128(COLLATERAL), i128(BID), i128(FEE), u64(86_400n)]);
const both = [await prepare(offerNow, lender), await prepare(bidNow, bidder)];
for (const [step, p] of [["The first one lands", both[0]], ["The second one lands too", both[1]]]) {
  const res = p.refused ? p : await send(p.tx);
  record(step, res.status === "SUCCESS", res.hash ?? String(res.refused));
}

// ---------------------------------------------------------------------------
const link = (text) => text.replace(/\b[0-9a-f]{64}\b/g,
  (h) => `[\`${h.slice(0, 12)}\`](https://stellar.expert/explorer/testnet/tx/${h})`);
const report = [
  "# Testnet run",
  "",
  `Run: ${new Date().toISOString()} on Stellar testnet. TBILL and USDC are our own test`,
  "assets; TBILL has auth-required, revocable and clawback set.",
  "",
  `- Loan desk: \`${DESK}\``,
  `- TBILL: \`${BILL}\``,
  `- USDC: \`${CASH}\``,
  "",
  "Refusals are caught at simulation, so they have no transaction. The transfer signed",
  "before the loan is submitted on purpose, to leave a failed transaction on chain.",
  ...rows.flatMap((r) => r.title
    ? ["", `## ${r.title}`, "", "| Step | Result | Transaction or error |", "|---|---|---|"]
    : [`| ${r.step} | ${r.result} | ${link(r.detail)} |`]),
  "",
].join("\n");
mkdirSync(new URL("../docs/", import.meta.url), { recursive: true });
writeFileSync(new URL("../docs/testnet-run.md", import.meta.url), report);
console.log(failures ? `\n${failures} step(s) FAILED` : "\nAll steps passed");
process.exit(failures ? 1 : 0);
