// Helpers for driving contracts on Stellar testnet with throwaway keys.
// Used by both the app (in the browser) and scripts/demo.mjs (in Node).
import {
  Account, Address, Keypair, Networks, Operation, TransactionBuilder,
  authorizeEntry, nativeToScVal, rpc, scValToNative, xdr,
} from "@stellar/stellar-sdk";

export const passphrase = Networks.TESTNET;
export const server = new rpc.Server("https://soroban-testnet.stellar.org");
export const UNIT = 10_000_000n;

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function retry(fn, tries = 6) {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= tries) throw e;
      await sleep(2000 * i);
    }
  }
}

export async function fund(...keypairs) {
  for (const kp of keypairs) {
    await retry(async () => {
      const r = await fetch(`https://friendbot.stellar.org?addr=${kp.publicKey()}`);
      if (!r.ok) throw new Error(`friendbot ${r.status}`);
    });
  }
}

async function build(source, op, timeout = 300) {
  const account = await retry(() => server.getAccount(source.publicKey()));
  return new TransactionBuilder(account, { fee: "1000000", networkPassphrase: passphrase })
    .addOperation(op)
    .setTimeout(timeout)
    .build();
}

export async function send(tx) {
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR") throw new Error(`send failed: ${JSON.stringify(sent.errorResult)}`);
  for (let i = 0; i < 40; i++) {
    await sleep(1500);
    const got = await retry(() => server.getTransaction(sent.hash));
    if (got.status !== "NOT_FOUND") return { ...got, hash: sent.hash };
  }
  throw new Error(`timed out waiting for ${sent.hash}`);
}

export async function classic(source, ops, signers = [source]) {
  const account = await retry(() => server.getAccount(source.publicKey()));
  const builder = new TransactionBuilder(account, { fee: "1000000", networkPassphrase: passphrase });
  for (const op of [ops].flat()) builder.addOperation(op);
  const tx = builder.setTimeout(300).build();
  tx.sign(...signers);
  const res = await send(tx);
  if (res.status !== "SUCCESS") throw new Error(`classic operation failed: ${res.hash}`);
  return res;
}

/** Error codes a contract raised, read from diagnostic events. */
export function contractCodes(events = []) {
  const found = new Set();
  for (const e of events) {
    for (const topic of e.event?.body?.v0?.topics ?? []) {
      const value = scValToNative(topic);
      if (value?.type === "contract") found.add(value.code);
    }
  }
  return [...found];
}

/**
 * Codes behind a refused simulation: ordinary functions report them in the
 * error text, a smart account's `__check_auth` only in the events.
 */
export const refusalCodes = (res) => [...new Set([
  ...[...String(res.refused).matchAll(/Error\(Contract, #(\d+)\)/g)].map((m) => +m[1]),
  ...contractCodes(res.events),
])];

// Smart accounts that can sign, by contract address.
const smartSigners = new Map();

/** Lets `account` authorise calls with its owner's plain ed25519 key. */
export function registerOwner(account, owner) {
  smartSigners.set(account, async (_preimage, payload) => ({
    signatureScVal: xdr.ScVal.scvBytes(owner.sign(payload)),
    address: account,
  }));
}

// A call that fails inside `try_` still spends resources when it runs, but the
// simulation does not count them (seen on testnet: 1280 bytes of writes
// budgeted, 1420 needed). Unused fees for this margin are small.
function addMargin(data) {
  const { resources, resourceFee } = data.build();
  data.setResources(
    resources.instructions + 2_000_000,
    resources.diskReadBytes,
    resources.writeBytes + 2_000,
  );
  data.setResourceFee(resourceFee + 500_000n);
}

/**
 * Simulates, signs every authorisation entry, simulates again with the
 * signatures enforced, and returns a signed transaction or the refusal.
 */
export async function prepare(makeOp, source, timeout = 300) {
  const first = await retry(async () => server.simulateTransaction(await build(source, makeOp([]), timeout)));
  if (rpc.Api.isSimulationError(first)) return { refused: first.error, events: first.events };

  const auth = [];
  for (const entry of first.result?.auth ?? []) {
    const c = entry.credentials;
    if (c.type === "sorobanCredentialsSourceAccount") {
      auth.push(entry);
      continue;
    }
    const creds = c.address ?? c.addressV2 ?? c.addressWithDelegates.addressCredentials;
    const who = Address.fromScAddress(creds.address).toString();
    const signer = smartSigners.get(who);
    if (!signer) throw new Error(`no signer for ${who}`);
    auth.push(await authorizeEntry(entry, signer, first.latestLedger + 700, passphrase));
  }

  const tx = await build(source, makeOp(auth), timeout);
  const second = await retry(() => server.simulateTransaction(tx, undefined, auth.length ? "enforce" : undefined));
  if (rpc.Api.isSimulationError(second)) return { refused: second.error, events: second.events };
  addMargin(second.transactionData);
  const ready = rpc.assembleTransaction(tx, second).build();
  ready.sign(source);
  return { tx: ready };
}

export async function submit(makeOp, source) {
  const p = await prepare(makeOp, source);
  return p.refused ? p : send(p.tx);
}

/** Submits and throws unless the transaction succeeds. */
export async function must(label, makeOp, source) {
  const res = await submit(makeOp, source);
  if (res.refused) throw new Error(`${label} refused: ${res.refused}`);
  if (res.status !== "SUCCESS") throw new Error(`${label} failed on chain: ${res.hash}`);
  return res;
}

export const call = (contract, fn, args = []) => (auth) =>
  Operation.invokeContractFunction({ contract, function: fn, args, auth });

/** Reads a contract function without sending a transaction. */
export async function read(contract, fn, args, source) {
  // A simulation needs no real sequence number, so skip fetching the account.
  const tx = new TransactionBuilder(new Account(source.publicKey(), "0"), { fee: "100", networkPassphrase: passphrase })
    .addOperation(call(contract, fn, args)([]))
    .setTimeout(30)
    .build();
  const sim = await retry(() => server.simulateTransaction(tx));
  if (rpc.Api.isSimulationError(sim)) throw new Error(`read ${fn}: ${sim.error}`);
  return scValToNative(sim.result.retval);
}

export const addr = (a) => new Address(a instanceof Keypair ? a.publicKey() : a).toScVal();
export const i128 = (n) => nativeToScVal(n, { type: "i128" });
export const u64 = (n) => nativeToScVal(n, { type: "u64" });
export const u32 = (n) => nativeToScVal(n, { type: "u32" });
export const bytes = (b) => xdr.ScVal.scvBytes(b);
export const bool = (b) => nativeToScVal(b);
