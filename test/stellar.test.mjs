import assert from "node:assert/strict";
import { test } from "node:test";
import { refusalCodes, trustline } from "../shared/stellar.mjs";
import { duration, number } from "../web/js/dom.js";

test("contract error codes are read from a refused dry run", () => {
  const refused = "HostError: Error(Contract, #108)\n ... Error(Contract, #108)";
  assert.deepEqual(refusalCodes({ refused }), [108]);
  assert.deepEqual(refusalCodes({ refused: "Error(Auth, InvalidAction)" }), []);
});

test("a trustline is matched by both code and issuer", () => {
  const account = { balances: [{ asset_code: "USDC", asset_issuer: "A", balance: "5" }] };
  assert.equal(trustline(account, { code: "USDC", issuer: "A" }).balance, "5");
  assert.equal(trustline(account, { code: "USDC", issuer: "B" }), undefined);
  assert.equal(trustline(null, { code: "USDC", issuer: "A" }), undefined);
});

test("amounts and durations read as people write them", () => {
  assert.equal(number(719.25), "719.25");
  assert.equal(number(1000), "1,000");
  assert.equal(duration(7 * 86_400), "7 days");
  assert.equal(duration(86_400), "1 day");
  assert.equal(duration(120), "2 minutes");
});
