// Puts offers and bids on the shared market, so a new borrower finds money
// waiting, and keeps the contracts from expiring. The lender and buyer are
// ordinary accounts run by whoever runs this; anyone can post their own from
// the app.
//
//   npm run seed           six offers and six bids
//   npm run seed -- 7      seven times as many
//   npm run seed -- 4 --if-low 15
//                          only if fewer than 15 week-long loans are left
//
// GitHub runs the last form every few hours (.github/workflows/restock.yml).
//
// Each loan uses up one offer and one bid, so run it again to top up.
import { readFileSync } from "node:fs";
import {
  Address, Asset, Keypair, Operation, SorobanDataBuilder, TransactionBuilder, hash, xdr,
} from "@stellar/stellar-sdk";
import {
  UNIT, addr, buyWithXlm, call, classic, fund, horizonAccount, i128, must, passphrase,
  send, server, trustline, u64,
} from "../shared/stellar.mjs";
import { BID, COLLATERAL, DAY_LOAN, PRINCIPAL, WEEK_LOAN } from "../shared/prices.mjs";
import { readDesk } from "../web/js/chain.js";
import { fromStroops, loansLeft } from "../web/js/terms.js";
import { keyFromEnv } from "./env.mjs";

const read = (file) => readFileSync(new URL(file, import.meta.url));
const config = JSON.parse(read("../web/config.json"));
const bill = new Asset(config.bill.code, config.bill.issuer);
const cash = new Asset(config.cash.code, config.cash.issuer);
const amount = (n) => i128(BigInt(Math.round(n * Number(UNIT))));

// Two minutes lets somebody watch a default happen.
const QUICK = { ...DAY_LOAN, term: 120 };
const TERMS = [WEEK_LOAN, WEEK_LOAN, DAY_LOAN, DAY_LOAN, QUICK, QUICK];
// Friendbot gives 10,000 test XLM. The price of test USDC moves, so each helper
// buys well within that.
const PER_HELPER = 5_000;
const rounds = Number(process.argv[2] ?? 1);
const threshold = process.argv.indexOf("--if-low");

if (threshold > 0) {
  const market = await readDesk(config.desk);
  const ours = (list) => list.filter((entry) => entry.token === config.bill.contract);
  const offers = ours(market.Offer).map((o) => ({
    principal: fromStroops(o.principal), repayment: fromStroops(o.repayment), term: Number(o.term),
  }));
  const bids = ours(market.Bid).map((b) => ({
    quantity: fromStroops(b.quantity), cash: fromStroops(b.cash), fee: fromStroops(b.fee), maxTerm: Number(b.max_term),
  }));
  const week = loansLeft(offers, bids, WEEK_LOAN.term);
  const quick = loansLeft(offers, bids, QUICK.term);
  console.log(`Loans left: ${week} week-long, ${quick} two-minute.`);
  if (Math.min(week, quick) >= Number(process.argv[threshold + 1])) process.exit(0);
}

const lender = await keyFromEnv("LENDER_SECRET");
const buyer = await keyFromEnv("BUYER_SECRET");

const usdc = async (key) =>
  Number(trustline(await horizonAccount(key.publicKey()), config.cash)?.balance ?? 0);

/** Buys testnet USDC for `key` through throwaway accounts funded by friendbot. */
async function topUp(key, needed) {
  if (!trustline(await horizonAccount(key.publicKey()), config.cash)) {
    await classic(key, Operation.changeTrust({ asset: cash }));
  }
  let short = Math.ceil(needed - await usdc(key));
  while (short > 0) {
    const helper = Keypair.random();
    await fund(helper);
    const n = Math.min(short, PER_HELPER);
    await buyWithXlm(helper, config.cash, n);
    await classic(helper, Operation.payment({ destination: key.publicKey(), asset: cash, amount: String(n) }));
    short -= n;
  }
}

/** Testnet archives entries nobody renews. This renews them for about 170 days. */
async function keepAlive(payer) {
  const instance = (contract) => xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
    contract: new Address(contract).toScAddress(),
    key: xdr.ScVal.scvLedgerKeyContractInstance(),
    durability: xdr.ContractDataDurability.persistent,
  }));
  const code = (name) => xdr.LedgerKey.contractCode(
    new xdr.LedgerKeyContractCode({ hash: hash(read(`../web/wasm/${name}.wasm`)) }));
  const keys = [
    instance(config.desk), instance(config.testFund),
    instance(config.bill.contract), instance(config.cash.contract),
    code("loan_desk"), code("test_fund"), code("lien_account"),
  ];
  const tx = new TransactionBuilder(await server.getAccount(payer.publicKey()),
    { fee: "10000000", networkPassphrase: passphrase })
    .addOperation(Operation.extendFootprintTtl({ extendTo: 3_000_000 }))
    .setSorobanData(new SorobanDataBuilder().setReadOnly(keys).build())
    .setTimeout(300)
    .build();
  const ready = await server.prepareTransaction(tx);
  ready.sign(payer);
  const result = await send(ready);
  if (result.status !== "SUCCESS") throw new Error(`keep-alive failed: ${result.hash}`);
}

console.log("Keeping the contracts alive...");
await keepAlive(lender);

console.log("Lender and buyer getting testnet USDC...");
await topUp(lender, PRINCIPAL * TERMS.length * rounds);
await topUp(buyer, BID * TERMS.length * rounds);

if (!trustline(await horizonAccount(buyer.publicKey()), config.bill)) {
  await classic(buyer, Operation.changeTrust({ asset: bill }));
}
await must("admit the buyer", call(config.testFund, "admit", [addr(buyer)]), buyer);

for (const { term, repayment, fee } of Array.from({ length: rounds }, () => TERMS).flat()) {
  await must("post offer", call(config.desk, "post_offer", [
    addr(lender), addr(config.bill.contract), amount(PRINCIPAL), amount(repayment), u64(BigInt(term)),
  ]), lender);
  await must("post bid", call(config.desk, "post_bid", [
    addr(buyer), addr(config.bill.contract), amount(COLLATERAL), amount(BID), amount(fee), u64(BigInt(term === QUICK.term ? DAY_LOAN.term : term)),
  ]), buyer);
  console.log(`Offer and bid posted for ${term} seconds.`);
}
