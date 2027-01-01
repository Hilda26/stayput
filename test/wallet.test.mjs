// The app's two wallets: Freighter, and the throwaway test wallet.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Keypair, Networks, TransactionBuilder, Account, Operation, hash } from "@stellar/stellar-sdk";
import { testWallet } from "../web/js/testwallet.js";
import { connectWallet, WalletError } from "../web/js/wallet.js";

const memory = () => {
  const items = new Map();
  return { getItem: (k) => items.get(k) ?? null, setItem: (k, v) => items.set(k, v) };
};

test("the test wallet keeps its key and signs with it", async () => {
  const storage = memory();
  const wallet = testWallet(storage);
  assert.equal(testWallet(storage).publicKey(), wallet.publicKey());
  assert.notEqual(testWallet(memory()).publicKey(), wallet.publicKey());

  const key = Keypair.fromPublicKey(wallet.publicKey());
  const payload = hash(Buffer.from("authorise this"));
  assert.ok(key.verify(payload, await wallet.signAuthorisation(null, payload)));

  const tx = new TransactionBuilder(new Account(wallet.publicKey(), "0"), { fee: "100", networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.bumpSequence({ bumpTo: "1" }))
    .setTimeout(30)
    .build();
  const signed = await wallet.sign(tx);
  assert.ok(key.verify(signed.hash(), signed.signatures[0].signature));
});

const owner = Keypair.random();
const payload = hash(Buffer.from("payload"));
const freighter = (over = {}) => ({
  isConnected: async () => ({ isConnected: true }),
  isAllowed: async () => ({ isAllowed: true }),
  requestAccess: async () => ({ address: owner.publicKey() }),
  getAddress: async () => ({ address: owner.publicKey() }),
  getNetworkDetails: async () => ({ networkPassphrase: Networks.TESTNET }),
  signAuthEntry: async () => ({ signedAuthEntry: Buffer.from(owner.sign(payload)).toString("base64") }),
  ...over,
});
const preimage = { toXdr: () => new Uint8Array([1, 2, 3]) };
const install = (api) => (globalThis.window = { freighterApi: api });

test("without the extension, reconnecting is quiet and connecting explains", async () => {
  install(undefined);
  assert.equal(await connectWallet({ ask: false }), null);
  await assert.rejects(connectWallet({ ask: true }), WalletError);
});

test("a wallet on another network is turned away", async () => {
  install(freighter({ getNetworkDetails: async () => ({ networkPassphrase: Networks.PUBLIC }) }));
  await assert.rejects(connectWallet({ ask: true }), /Testnet/);
});

test("the wallet's signature is checked before it is used", async () => {
  install(freighter());
  const good = await connectWallet({ ask: true });
  assert.equal(good.publicKey(), owner.publicKey());
  assert.ok(owner.verify(payload, await good.signAuthorisation(preimage, payload)));

  const stranger = Keypair.random();
  install(freighter({
    signAuthEntry: async () => ({ signedAuthEntry: Buffer.from(stranger.sign(payload)).toString("base64") }),
  }));
  const bad = await connectWallet({ ask: true });
  await assert.rejects(bad.signAuthorisation(preimage, payload), /cannot use/);
});

test("the wallet saying no is reported in its own words", async () => {
  install(freighter({ requestAccess: async () => ({ error: { message: "User declined access" } }) }));
  await assert.rejects(connectWallet({ ask: true }), /User declined access/);
});
