import assert from "node:assert/strict";
import { test } from "node:test";
import { nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { server, u64 } from "../shared/stellar.mjs";
import { accountAddress, readDesk } from "../web/js/chain.js";

const desk = "CAHCNWUCJRPG47ANDA2N2QJ6DBXEWMXY4ICOP56TWLSUYGU2SENC2MIE";

test("an account's address is worked out as the deployed desk does it", () => {
  // Asked of the deployed desk on testnet with `create_account`.
  assert.equal(
    accountAddress(desk, "GDVEU3DD4KOFECV66VIHWEZOYX4ZKR3WV27L464SIIPOU2IUI3JCZA57"),
    "CA5E6A2AWWVRHZNDKK27IVD7VGUBBOP5TKAYUWCB2CZAE53OCVIRE7J3",
  );
});

test("reading the desk asks for every number, in pages the server accepts", async (t) => {
  const symbols = (...parts) => xdr.ScVal.scvVec(parts);
  const name = (kind) => symbols(xdr.ScVal.scvSymbol(kind));
  // 100 numbers have been handed out, so 300 entries might exist.
  t.mock.method(server, "getContractData", async () => ({
    val: { value: { val: { value: { storage: [{ key: name("NextId"), val: u64(101n) }] } } } },
  }));
  const pages = [];
  t.mock.method(server, "getLedgerEntries", async (...keys) => {
    pages.push(keys.length);
    if (pages.length > 1) return { entries: [] };
    const key = symbols(xdr.ScVal.scvSymbol("Offer"), u64(7n));
    return { entries: [{ val: { value: { key, val: nativeToScVal({ principal: 720n }) } } }] };
  });

  const market = await readDesk(desk);
  assert.deepEqual(pages, [200, 100]);
  assert.deepEqual(market.Offer, [{ id: 7, principal: 720n }]);
  assert.deepEqual(market.Bid, []);
  assert.deepEqual(market.Loan, []);
});
