// The user's own wallet (Freighter). The app never sees a secret key: the wallet
// signs both transactions and the authorisations of the user's lien account.
import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";
import { passphrase } from "../../shared/stellar.mjs";

export class WalletError extends Error {}

const freighter = () => window.freighterApi;

const answer = (result) => {
  if (result.error) throw new WalletError(result.error.message || "The wallet declined the request.");
  return result;
};

/**
 * Connects to Freighter. With `ask` false it only reconnects a wallet the user
 * has already allowed, and returns null otherwise.
 */
export async function connectWallet({ ask }) {
  const present = await freighter()?.isConnected();
  if (!present?.isConnected) {
    if (!ask) return null;
    throw new WalletError("Freighter (now called Varial) was not found. Install it from varialwallet.com, then reload, or use a test wallet.");
  }
  if (!ask && !(await freighter().isAllowed()).isAllowed) return null;
  const { address } = answer(ask ? await freighter().requestAccess() : await freighter().getAddress());
  if (!address) return null;
  const { networkPassphrase } = answer(await freighter().getNetworkDetails());
  if (networkPassphrase !== passphrase) {
    throw new WalletError("Switch Freighter to Testnet, then connect again.");
  }
  const options = { networkPassphrase: passphrase, address };

  return {
    publicKey: () => address,

    async sign(tx) {
      const { signedTxXdr } = answer(await freighter().signTransaction(tx.toXDR(), options));
      return TransactionBuilder.fromXDR(signedTxXdr, passphrase);
    },

    /** Signature over an authorisation, checked here before it is used. */
    async signAuthorisation(preimage, payload) {
      const xdr = btoa(String.fromCharCode(...preimage.toXdr()));
      const { signedAuthEntry } = answer(await freighter().signAuthEntry(xdr, options));
      const signature = Uint8Array.from(atob(signedAuthEntry ?? ""), (c) => c.charCodeAt(0));
      if (signature.length !== 64 || !Keypair.fromPublicKey(address).verify(payload, signature)) {
        throw new WalletError("The wallet returned a signature this app cannot use. Update Freighter.");
      }
      return signature;
    },
  };
}
