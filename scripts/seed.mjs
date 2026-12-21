// Puts opening offers and bids on the shared market, so a new borrower finds
// money waiting. The lender and buyer are ordinary accounts run by the operator;
// anyone else can post their own from the app.
//
//   node scripts/seed.mjs
//
// Each loan uses up one offer and one bid, so run it again to top up.
import { readFileSync } from "node:fs";
import { Asset, Operation } from "@stellar/stellar-sdk";
import {
  UNIT, addr, buyWithXlm, call, classic, horizonAccount, i128, must, trustline, u64,
} from "../shared/stellar.mjs";
import { keyFromEnv } from "./env.mjs";

const config = JSON.parse(readFileSync(new URL("../web/config.json", import.meta.url)));
const bill = new Asset(config.bill.code, config.bill.issuer);
const amount = (n) => i128(BigInt(n) * UNIT);

const PRINCIPAL = 800;
const REPAYMENT = 820;
const BID = 900;
const FEE = 5;
const COLLATERAL = 800;
const DAY = 86_400;
// Two minutes lets somebody watch a default happen; the rest are ordinary loans.
const TERMS = [7 * DAY, 7 * DAY, DAY, DAY, 120, 120];

const lender = await keyFromEnv("LENDER_SECRET");
const buyer = await keyFromEnv("BUYER_SECRET");

async function topUp(key, needed) {
  const have = Number(trustline(await horizonAccount(key.publicKey()), config.cash)?.balance ?? 0);
  if (have < needed) await buyWithXlm(key, config.cash, Math.ceil(needed - have));
}

console.log("Lender and buyer getting testnet USDC...");
await topUp(lender, PRINCIPAL * TERMS.length);
await topUp(buyer, BID * TERMS.length);

if (!trustline(await horizonAccount(buyer.publicKey()), config.bill)) {
  await classic(buyer, Operation.changeTrust({ asset: bill }));
}
await must("admit the buyer", call(config.testFund, "admit", [addr(buyer)]), buyer);

for (const term of TERMS) {
  await must("post offer", call(config.desk, "post_offer", [
    addr(lender), addr(config.bill.contract), amount(PRINCIPAL), amount(REPAYMENT), u64(BigInt(term)),
  ]), lender);
  await must("post bid", call(config.desk, "post_bid", [
    addr(buyer), addr(config.bill.contract), amount(COLLATERAL), amount(BID), amount(FEE), u64(BigInt(7 * DAY)),
  ]), buyer);
  console.log(`Offer and bid posted for ${term} seconds.`);
}
