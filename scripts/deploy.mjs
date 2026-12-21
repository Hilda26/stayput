// Deploys one shared market to testnet and writes web/config.json.
//
//   node scripts/deploy.mjs
//
// The operator key pays for the deployment, issues the test fund and manages it.
// It is kept in .env, which git ignores.
import { writeFileSync, readFileSync } from "node:fs";
import {
  Address, Asset, AuthClawbackEnabledFlag, AuthRequiredFlag, AuthRevocableFlag, Operation, hash,
} from "@stellar/stellar-sdk";
import { addr, bytes, call, classic, must, passphrase } from "../shared/stellar.mjs";
import { keyFromEnv } from "./env.mjs";

// Circle's USDC on Stellar testnet.
const usdc = new Asset("USDC", "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5");

const root = new URL("../", import.meta.url);
const wasm = (name) => readFileSync(new URL(`web/wasm/${name}.wasm`, root));
const random32 = () => crypto.getRandomValues(new Uint8Array(32));

const operator = await keyFromEnv("OPERATOR_SECRET");
const bill = new Asset("TBILL", operator.publicKey());

console.log("Issuing the test fund...");
await classic(operator, Operation.setOptions({
  setFlags: AuthRequiredFlag | AuthRevocableFlag | AuthClawbackEnabledFlag,
}));
await must("deploy TBILL contract", () => Operation.createStellarAssetContract({ asset: bill }), operator);
const BILL = bill.contractId(passphrase);
const CASH = usdc.contractId(passphrase);

console.log("Uploading the contracts...");
for (const name of ["test_fund", "lien_account", "loan_desk"]) {
  await must(`upload ${name}`, () => Operation.uploadContractWasm({ wasm: wasm(name) }), operator);
}

async function create(name, constructorArgs) {
  const salt = random32();
  const res = await must(`deploy ${name}`, (auth) => Operation.createCustomContract({
    address: new Address(operator.publicKey()), wasmHash: hash(wasm(name)), salt, constructorArgs, auth,
  }), operator);
  return Address.fromScVal(res.returnValue).toString();
}

console.log("Deploying the fund company and the loan desk...");
const testFund = await create("test_fund", [addr(operator), addr(BILL)]);
await must("hand the asset to the fund company", call(BILL, "set_admin", [addr(testFund)]), operator);
const desk = await create("loan_desk", [addr(CASH), bytes(hash(wasm("lien_account")))]);

const config = {
  desk,
  testFund,
  operator: operator.publicKey(),
  bill: { code: bill.code, issuer: bill.issuer, contract: BILL },
  cash: { code: usdc.code, issuer: usdc.issuer, contract: CASH },
};
writeFileSync(new URL("web/config.json", root), `${JSON.stringify(config, null, 2)}\n`);
console.log(config);
