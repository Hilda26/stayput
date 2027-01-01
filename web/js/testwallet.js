// A throwaway wallet kept in the browser, so the app can be tried without an
// extension. It signs real testnet transactions. Testnet only: nothing in the
// app can reach another network.
import { Keypair } from "@stellar/stellar-sdk";

const KEY = "stayput.testkey";

/** The same shape as the Freighter wallet in wallet.js. */
export function testWallet(storage = localStorage) {
  let secret = storage.getItem(KEY);
  if (!secret) {
    secret = Keypair.random().secret();
    storage.setItem(KEY, secret);
  }
  const key = Keypair.fromSecret(secret);
  return {
    test: true,
    publicKey: () => key.publicKey(),
    async sign(tx) {
      tx.sign(key);
      return tx;
    },
    async signAuthorisation(_preimage, payload) {
      return key.sign(payload);
    },
  };
}
