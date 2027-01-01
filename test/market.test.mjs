// What the screens call, with the network and the browser's storage stood in.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, test } from "node:test";
import { server, i128 } from "../shared/stellar.mjs";
import * as market from "../web/js/market.js";

const config = JSON.parse(readFileSync(new URL("../web/config.json", import.meta.url)));
const items = new Map();
globalThis.localStorage = {
  getItem: (k) => items.get(k) ?? null,
  setItem: (k, v) => items.set(k, String(v)),
  removeItem: (k) => items.delete(k),
};

before(async () => {
  globalThis.fetch = async () => ({ ok: true, json: async () => config });
  await market.loadConfig();
});

test("the test wallet connects, is remembered, and can be left", async () => {
  assert.equal(market.wasConnected(), false);
  assert.equal(await market.connect({ ask: true, test: true }), true);
  const first = market.address();
  assert.ok(market.isTestWallet());
  assert.ok(market.wasConnected());
  assert.deepEqual(market.records(), []);

  // A reload reconnects the same kind of wallet without asking for an extension.
  assert.equal(await market.connect({ ask: false }), true);
  assert.equal(market.address(), first);

  market.disconnect();
  assert.equal(market.address(), null);
  assert.equal(market.wasConnected(), false);
});

test("repaying says how much more is needed, and sends nothing", async (t) => {
  await market.connect({ ask: true, test: true });
  // 719.25 USDC in the account and 1 in the wallet, against 720.83 owed.
  t.mock.method(server, "simulateTransaction", async () => ({ result: { retval: i128(7_192_500_000n) } }));
  const sent = t.mock.method(server, "sendTransaction", async () => assert.fail("nothing should be sent"));
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      balances: [{ asset_code: config.cash.code, asset_issuer: config.cash.issuer, balance: "1.0000000" }],
    }),
  });

  const result = await market.repay({ id: 1, repayment: 720.83 });
  assert.equal(result.ok, false);
  assert.equal(result.message, "You need 0.58 more USDC in your wallet first.");
  assert.equal(sent.mock.callCount(), 0);
});
