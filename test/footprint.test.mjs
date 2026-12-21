// Two people posting at once must not knock each other's transaction over.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Address, scValToNative, xdr } from "@stellar/stellar-sdk";
import { SPARE_NUMBERS, spareKeys, u64 } from "../shared/stellar.mjs";

const desk = new Address("CAHCNWUCJRPG47ANDA2N2QJ6DBXEWMXY4ICOP56TWLSUYGU2SENC2MIE").toScAddress();
const entry = (kind, id) => xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
  contract: desk,
  key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(kind), u64(id)]),
  durability: xdr.ContractDataDurability.persistent,
}));
const named = (key) => scValToNative(key.contractData.key);

test("room is left for the numbers after the new one", () => {
  const spare = spareKeys([entry("Offer", 3n), entry("Bid", 4n), entry("Loan", 9n)], 9n);
  assert.equal(spare.length, Number(SPARE_NUMBERS));
  assert.deepEqual(named(spare[0]), ["Loan", 10n]);
  assert.deepEqual(named(spare.at(-1)), ["Loan", 9n + SPARE_NUMBERS]);
});

test("calls that create nothing reserve nothing", () => {
  assert.deepEqual(spareKeys([entry("Loan", 9n)], undefined), []);
  assert.deepEqual(spareKeys([entry("Loan", 9n)], 12n), []);
});
