// The Stellar SDK ships as a browser bundle that defines a global. This module
// gives it named exports, so shared code can import it the same way Node does.
const sdk = globalThis.StellarSdk;

export const {
  Account, Address, Asset, AuthClawbackEnabledFlag, AuthRequiredFlag, AuthRevocableFlag,
  Keypair, Networks, Operation, StrKey, TransactionBuilder, authorizeEntry, hash, nativeToScVal,
  rpc, scValToNative, xdr,
} = sdk;
