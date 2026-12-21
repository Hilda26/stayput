// Helpers for driving contracts on Stellar testnet. Used by the app in the
// browser and by the scripts in Node.
//
// A "source" is whoever pays for and signs a transaction: either a Keypair
// (scripts) or a wallet with publicKey() and sign(transaction) (the app).
import {
  Account, Address, Asset, Keypair, Networks, Operation, TransactionBuilder,
  authorizeEntry, nativeToScVal, rpc, scValToNative, xdr,
} from "@stellar/stellar-sdk";

export const passphrase = Networks.TESTNET;
export const server = new rpc.Server("https://soroban-testnet.stellar.org");
export const UNIT = 10_000_000n;

const HORIZON = "https://horizon-testnet.stellar.org";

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

async function signWith(source, tx) {
  if (source instanceof Keypair) {
    tx.sign(source);
    return tx;
  }
  return source.sign(tx);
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
    // It is already sent, so a dropped connection only means ask again.
    const got = await server.getTransaction(sent.hash).catch(() => ({ status: "NOT_FOUND" }));
    if (got.status !== "NOT_FOUND") return { ...got, hash: sent.hash };
  }
  throw new Error(`Sent, but not confirmed yet: ${sent.hash}`);
}

export async function classic(source, ops, signers = [source]) {
  const account = await retry(() => server.getAccount(source.publicKey()));
  const builder = new TransactionBuilder(account, { fee: "1000000", networkPassphrase: passphrase });
  for (const op of [ops].flat()) builder.addOperation(op);
  let tx = builder.setTimeout(300).build();
  for (const signer of signers) tx = await signWith(signer, tx);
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

/**
 * Lets `account` authorise calls with its owner's ed25519 signature. `sign`
 * receives the authorisation preimage and its hash and returns the signature.
 */
export function registerOwner(account, sign) {
  smartSigners.set(account, async (preimage, payload) => ({
    signatureScVal: xdr.ScVal.scvBytes(await sign(preimage, payload)),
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

// Freighter refuses to sign the newer authorisation format for a contract
// account, because it names that account and not the wallet's own address. The
// original format names no account. What is signed still includes the account
// in the calls themselves, so a signature cannot be moved to another one.
const walletReadable = (entry, credentials) => new xdr.SorobanAuthorizationEntry({
  rootInvocation: entry.rootInvocation,
  credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(credentials),
});

// The loan desk numbers offers, bids and loans in order, so the ledger entry a new
// one is written to is only settled when the transaction runs. If somebody else's
// lands first, the number moves past what was simulated and the transaction fails
// on chain. So it also reserves the next few numbers.
const NUMBERED = ["Offer", "Bid", "Loan"];
export const SPARE_NUMBERS = 10n;

export function spareKeys(readWrite, newId) {
  if (typeof newId !== "bigint") return [];
  for (const key of readWrite) {
    if (key.type !== "contractData") continue;
    const { contract, key: name, durability } = key.contractData;
    const parts = name.type === "scvVec" ? scValToNative(name) : [];
    if (!NUMBERED.includes(parts[0]) || parts[1] !== newId) continue;
    return Array.from({ length: Number(SPARE_NUMBERS) }, (_, i) =>
      xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
        contract,
        key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(parts[0]), u64(newId + BigInt(i + 1))]),
        durability,
      })));
  }
  return [];
}

/**
 * Simulates, signs every authorisation entry, simulates again with the
 * signatures enforced, and returns the assembled transaction, not yet signed
 * by its source, or the refusal.
 */
export async function authorise(makeOp, source, timeout = 300) {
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
    auth.push(await authorizeEntry(walletReadable(entry, creds), signer, first.latestLedger + 700, passphrase));
  }

  const tx = await build(source, makeOp(auth), timeout);
  const second = await retry(() => server.simulateTransaction(tx, undefined, auth.length ? "enforce" : undefined));
  if (rpc.Api.isSimulationError(second)) return { refused: second.error, events: second.events };
  const newId = second.result?.retval && scValToNative(second.result.retval);
  second.transactionData.appendFootprint([], spareKeys(second.transactionData.getReadWrite(), newId));
  addMargin(second.transactionData);
  return { tx: rpc.assembleTransaction(tx, second).build() };
}

export async function prepare(makeOp, source, timeout = 300) {
  const p = await authorise(makeOp, source, timeout);
  return p.refused ? p : { tx: await signWith(source, p.tx) };
}

/**
 * Sends a transaction whose authorisation was signed earlier, with a fresh
 * sequence number. The network decides whether the old signature still works.
 */
export async function replay(saved, source) {
  const old = TransactionBuilder.fromXDR(saved, passphrase);
  const [op] = old.operations;
  const account = await retry(() => server.getAccount(source.publicKey()));
  const tx = new TransactionBuilder(account, { fee: "1000000", networkPassphrase: passphrase })
    .addOperation(Operation.invokeHostFunction({ func: op.func, auth: op.auth }))
    .setSorobanData(old.toEnvelope().value.tx.ext.value)
    .setTimeout(300)
    .build();
  return send(await signWith(source, tx));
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

/** A classic account's balances, or null if it has never been funded. */
export async function horizonAccount(id) {
  return retry(async () => {
    const response = await fetch(`${HORIZON}/accounts/${id}`);
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`horizon ${response.status}`);
    return response.json();
  });
}

export const trustline = (account, asset) =>
  account?.balances.find((b) => b.asset_code === asset.code && b.asset_issuer === asset.issuer);

const toAsset = (a) => (a.asset_type === "native" ? Asset.native() : new Asset(a.asset_code, a.asset_issuer));

/**
 * Buys an exact amount of `asset` with test XLM on Stellar's own exchange, adding
 * the trustline if needed, in one transaction. Allows 5% of price movement.
 */
export async function buyWithXlm(source, asset, amount) {
  const query = new URLSearchParams({
    source_assets: "native",
    destination_asset_type: asset.code.length > 4 ? "credit_alphanum12" : "credit_alphanum4",
    destination_asset_code: asset.code,
    destination_asset_issuer: asset.issuer,
    destination_amount: String(amount),
  });
  const response = await retry(() => fetch(`${HORIZON}/paths/strict-receive?${query}`));
  const [best] = (await response.json())._embedded.records;
  if (!best) throw new Error(`Nobody on testnet is selling ${amount} ${asset.code} right now.`);
  const wanted = new Asset(asset.code, asset.issuer);
  const ops = [
    Operation.pathPaymentStrictReceive({
      sendAsset: Asset.native(),
      sendMax: (Number(best.source_amount) * 1.05).toFixed(7),
      destination: source.publicKey(),
      destAsset: wanted,
      destAmount: String(amount),
      path: best.path.map(toAsset),
    }),
  ];
  if (!trustline(await horizonAccount(source.publicKey()), asset)) {
    ops.unshift(Operation.changeTrust({ asset: wanted }));
  }
  return classic(source, ops);
}