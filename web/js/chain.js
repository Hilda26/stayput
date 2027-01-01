// Reading the shared market straight from the ledger.
import { Address, StrKey, hash, scValToNative, xdr } from "@stellar/stellar-sdk";
import { passphrase, retry, server } from "../../shared/stellar.mjs";

/** The salt the app always uses, so a wallet has one account on any device. */
export const ACCOUNT_SALT = new Uint8Array(32);

/** The address `create_account` gives this wallet, before or after it exists. */
export function accountAddress(desk, owner) {
  const key = StrKey.decodeEd25519PublicKey(owner);
  const preimage = xdr.HashIdPreimage.envelopeTypeContractId(new xdr.HashIdPreimageContractId({
    networkId: hash(passphrase),
    contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
      new xdr.ContractIdPreimageFromAddress({
        address: new Address(desk).toScAddress(),
        salt: hash(new Uint8Array([...key, ...ACCOUNT_SALT])),
      })),
  }));
  return StrKey.encodeContract(hash(preimage.toXdr()));
}

const dataKey = (contract, key) => xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
  contract: new Address(contract).toScAddress(),
  key,
  durability: xdr.ContractDataDurability.persistent,
}));

async function entries(keys) {
  const found = [];
  // The RPC server takes at most 200 keys at a time.
  for (let i = 0; i < keys.length; i += 200) {
    const page = await retry(() => server.getLedgerEntries(...keys.slice(i, i + 200)));
    found.push(...page.entries);
  }
  return found;
}

export async function exists(contract) {
  return (await entries([dataKey(contract, xdr.ScVal.scvLedgerKeyContractInstance())])).length > 0;
}

/** Every offer, bid and loan the desk still holds. */
export async function readDesk(desk) {
  const instance = await retry(() => server.getContractData(desk, xdr.ScVal.scvLedgerKeyContractInstance()));
  const storage = instance.val.value.val.value.storage;
  const next = storage.map((e) => [scValToNative(e.key)[0], scValToNative(e.val)])
    .find(([name]) => name === "NextId")?.[1] ?? 1n;

  const keys = [];
  for (let id = 1n; id < next; id++) {
    for (const kind of ["Offer", "Bid", "Loan"]) {
      keys.push(dataKey(desk, xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(kind), xdr.ScVal.scvU64(id)])));
    }
  }

  const market = { Offer: [], Bid: [], Loan: [] };
  for (const entry of await entries(keys)) {
    const [kind, id] = scValToNative(entry.val.value.key);
    market[kind].push({ id: Number(id), ...scValToNative(entry.val.value.val) });
  }
  return market;
}
