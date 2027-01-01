// Runs loans on the deployed market, the one the live app uses, and records the
// transactions in docs/live-market.md. Anyone can run it: it needs no keys, only
// an offer and a bid waiting on the desk.
//
//   npm run live-check
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { Keypair, scValToNative } from "@stellar/stellar-sdk";
import {
  addr, buyWithXlm, bytes, call, contractCodes, fund, i128, must, prepare, refusalCodes,
  registerOwner, send, sleep, u64,
} from "../shared/stellar.mjs";
import { readDesk } from "../web/js/chain.js";
import { bidFor, choices, fromStroops, shortfall, toStroops } from "../web/js/terms.js";

const config = JSON.parse(readFileSync(new URL("../web/config.json", import.meta.url)));
const rows = [];
let failures = 0;
const note = (step, ok, detail) => {
  if (!ok) failures++;
  rows.push(`| ${step} | ${ok ? "PASS" : "FAIL"} | ${detail} |`);
  console.log(ok ? "PASS" : "FAIL", step, detail);
};
const link = (hash) => `[\`${hash.slice(0, 12)}\`](https://stellar.expert/explorer/testnet/tx/${hash})`;

/** What the app would offer a new borrower right now. */
async function waiting(term) {
  const market = await readDesk(config.desk);
  const offers = market.Offer.map((o) => ({
    id: o.id, principal: fromStroops(o.principal), repayment: fromStroops(o.repayment), term: Number(o.term),
  }));
  const bids = market.Bid.map((b) => ({
    id: b.id, quantity: fromStroops(b.quantity), cash: fromStroops(b.cash), fee: fromStroops(b.fee),
    maxTerm: Number(b.max_term),
  }));
  const offer = choices(offers, bids).find((o) => o.term === term);
  if (!offer) throw new Error(`no ${term} second loan on offer; run npm run seed`);
  return { offer, bid: bidFor(offer, bids) };
}

const owner = Keypair.random();
const stranger = Keypair.random();
await fund(owner, stranger);
const made = await must("create_account",
  call(config.desk, "create_account", [bytes(owner.rawPublicKey()), bytes(new Uint8Array(32))]), owner);
const account = scValToNative(made.returnValue);
registerOwner(account, (_preimage, payload) => owner.sign(payload));
await must("join the test fund", call(config.testFund, "join", [addr(account)]), owner);

const transfer = (token, from, to, n) => call(token, "transfer", [addr(from), addr(to), i128(toStroops(n))]);
const open = ({ offer, bid }) => call(config.desk, "open", [addr(account), u64(BigInt(offer.id)), u64(BigInt(bid.id))]);

// The tokens would be stolen to a holder the fund has already approved, so that
// only the lock stands in the way.
const { bidder } = (await readDesk(config.desk)).Bid[0];

// A week-long loan: lock, attack, repay. The attack is signed before the loan
// and sent after it, so that a failed transaction is left on chain.
const early = await prepare(transfer(config.bill.contract, account, bidder, 500), stranger, 900);
if (early.refused) throw new Error(early.refused);
const week = await must("open", open(await waiting(7 * 86_400)), owner);
note("A 7-day loan opens on the live market", true, link(week.hash));
const attack = await send(early.tx);
const codes = contractCodes(attack.diagnosticEventsXdr);
note("A transfer signed before the loan fails", attack.status === "FAILED" && codes.includes(1), link(attack.hash));
const again = await prepare(transfer(config.bill.contract, account, bidder, 500), stranger);
note("Moving the locked tokens is refused", Boolean(again.refused) && refusalCodes(again).includes(1),
  "refused in simulation, so no transaction");

const id = scValToNative(week.returnValue);
const loan = (await readDesk(config.desk)).Loan.find((l) => BigInt(l.id) === id);
const held = await must("balance", call(config.cash.contract, "balance", [addr(account)]), owner);
const short = shortfall(fromStroops(loan.repayment), fromStroops(scValToNative(held.returnValue)));
await buyWithXlm(owner, config.cash, 10);
await must("top up", transfer(config.cash.contract, owner.publicKey(), account, short), owner);
const repaid = await must("repay", call(config.desk, "repay", [u64(id)]), owner);
note("The loan is repaid and the lock lifts", true, link(repaid.hash));

// A 2-minute loan left to default.
const quick = await must("open", open(await waiting(120)), owner);
note("A 2-minute loan opens", true, link(quick.hash));
const settle = call(config.desk, "settle", [u64(scValToNative(quick.returnValue))]);
console.log("Waiting for the loan to fall due...");
for (;;) {
  const tried = await prepare(settle, stranger);
  if (!tried.refused || !refusalCodes(tried).includes(110)) break;
  await sleep(5000);
}
const settled = await must("settle", settle, stranger);
note("A stranger settles it after the due time", true, link(settled.hash));

mkdirSync(new URL("../docs/", import.meta.url), { recursive: true });
writeFileSync(new URL("../docs/live-market.md", import.meta.url), [
  "# Proof on the live market",
  "",
  `Run: ${new Date().toISOString()} against the contracts the live app uses.`,
  "",
  `- Loan desk: \`${config.desk}\``,
  `- Test fund: \`${config.testFund}\``,
  `- TBILL: \`${config.bill.contract}\``,
  `- Borrower's account: [\`${account}\`](https://stellar.expert/explorer/testnet/contract/${account})`,
  "",
  "| Step | Result | Transaction |",
  "|---|---|---|",
  ...rows,
  "",
].join("\n"));
console.log(failures ? `\n${failures} step(s) FAILED` : "\nAll steps passed");
process.exit(failures ? 1 : 0);
