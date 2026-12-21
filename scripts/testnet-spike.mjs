// Feasibility test on Stellar testnet: can a smart account keep custody of a
// regulated asset while a lien stops its owner from moving it?
//
//   node testnet-spike.mjs <path/to/lien_account.wasm>
//
// Uses throwaway keys funded by Friendbot. Nothing secret is written to disk.
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import {
  Address, Asset, AuthClawbackEnabledFlag, AuthRequiredFlag, AuthRevocableFlag,
  Keypair, Networks, Operation, TransactionBuilder,
  authorizeEntry, nativeToScVal, rpc, scValToNative, xdr,
} from "@stellar/stellar-sdk";

const RPC = "https://soroban-testnet.stellar.org";
const passphrase = Networks.TESTNET;
const server = new rpc.Server(RPC);
const UNIT = 10_000_000n;

const wasm = readFileSync(process.argv[2] ?? "../wasm/lien_account.wasm");
const keys = Object.fromEntries(
  ["issuer", "desk", "relayer", "holder", "buyer", "stranger", "owner"].map((n) => [n, Keypair.random()]),
);
const { issuer, desk, relayer, holder, buyer, stranger, owner } = keys;

const rows = [];
let failures = 0;
function record(step, expected, ok, detail = "") {
  if (!ok) failures++;
  rows.push({ step, expected, result: ok ? "PASS" : "FAIL", detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${step}  [${expected}]  ${detail}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function retry(fn, tries = 6) {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= tries) throw e;
      await sleep(2000 * i);
    }
  }
}

async function fund(kp) {
  await retry(async () => {
    const r = await fetch(`https://friendbot.stellar.org?addr=${kp.publicKey()}`);
    if (!r.ok) throw new Error(`friendbot ${r.status}`);
  });
}

const build = async (source, op, timeout = 300) => {
  const account = await retry(() => server.getAccount(source.publicKey()));
  return new TransactionBuilder(account, { fee: "1000000", networkPassphrase: passphrase })
    .addOperation(op)
    .setTimeout(timeout)
    .build();
};

async function send(tx) {
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR") throw new Error(`send failed: ${JSON.stringify(sent.errorResult)}`);
  for (let i = 0; i < 40; i++) {
    await sleep(1500);
    const got = await retry(() => server.getTransaction(sent.hash));
    if (got.status !== "NOT_FOUND") return { ...got, hash: sent.hash };
  }
  throw new Error(`timed out waiting for ${sent.hash}`);
}

async function classic(source, op, signers = [source]) {
  const tx = await build(source, op);
  tx.sign(...signers);
  const res = await send(tx);
  if (res.status !== "SUCCESS") throw new Error(`classic op failed: ${res.hash}`);
  return res;
}

// Error codes a contract raised, read from the diagnostic events. A refusal in
// `__check_auth` only surfaces as "Auth, InvalidAction" at the top level.
function contractCodes(events = []) {
  const found = new Set();
  for (const e of events) {
    for (const topic of e.event?.body?.v0?.topics ?? []) {
      const value = scValToNative(topic);
      if (value?.type === "contract") found.add(value.code);
    }
  }
  return [...found];
}
// A refused simulation: ordinary functions report the code in the error text,
// `__check_auth` only in the events.
const refusalCodes = (res) => [...new Set([
  ...[...String(res.refused).matchAll(/Error\(Contract, #(\d+)\)/g)].map((m) => +m[1]),
  ...contractCodes(res.events),
])];

// Simulate, sign every authorisation entry, re-simulate with the signatures
// checked, then return a signed transaction (or the reason it was refused).
async function prepare(makeOp, source, signers = {}, timeout = 300) {
  const first = await retry(async () => server.simulateTransaction(await build(source, makeOp([]), timeout)));
  if (rpc.Api.isSimulationError(first)) return { refused: first.error };

  const auth = [];
  for (const entry of first.result?.auth ?? []) {
    const c = entry.credentials;
    if (c.type === "sorobanCredentialsSourceAccount") {
      auth.push(entry);
      continue;
    }
    const creds = c.address ?? c.addressV2 ?? c.addressWithDelegates.addressCredentials;
    const who = Address.fromScAddress(creds.address).toString();
    if (!signers[who]) throw new Error(`no signer for ${who}`);
    auth.push(await authorizeEntry(entry, signers[who], first.latestLedger + 700, passphrase));
  }

  const tx = await build(source, makeOp(auth), timeout);
  const second = await retry(() => server.simulateTransaction(tx, undefined, auth.length ? "enforce" : undefined));
  if (rpc.Api.isSimulationError(second)) return { refused: second.error, events: second.events };
  const ready = rpc.assembleTransaction(tx, second).build();
  ready.sign(source);
  return { tx: ready, simulation: second };
}

async function submit(makeOp, source, signers) {
  const p = await prepare(makeOp, source, signers);
  if (p.refused) return p;
  return send(p.tx);
}

async function must(label, makeOp, source, signers) {
  const res = await submit(makeOp, source, signers);
  if (res.refused) throw new Error(`${label} refused: ${res.refused}`);
  if (res.status !== "SUCCESS") throw new Error(`${label} failed on chain: ${res.hash}`);
  return res;
}

const addr = (a) => new Address(a).toScVal();
const i128 = (n) => nativeToScVal(n, { type: "i128" });
const call = (contract, fn, args) => (auth) =>
  Operation.invokeContractFunction({ contract, function: fn, args, auth });

// ---------------------------------------------------------------------------
console.log("Funding throwaway testnet accounts...");
for (const kp of [issuer, desk, relayer, holder, buyer, stranger]) await fund(kp);

const asset = new Asset("TBILL", issuer.publicKey());
await classic(issuer, Operation.setOptions({
  setFlags: AuthRequiredFlag | AuthRevocableFlag | AuthClawbackEnabledFlag,
}));
const token = asset.contractId(passphrase);
await must("deploy asset contract", () => Operation.createStellarAssetContract({ asset }), issuer);

const uploaded = await must("upload wasm", () => Operation.uploadContractWasm({ wasm }), relayer);
const wasmHash = scValToNative(uploaded.returnValue);
const salt = randomBytes(32); // fixed, so both simulations see the same invocation
const created = await must("create lien account", (auth) => Operation.createCustomContract({
  address: new Address(relayer.publicKey()),
  wasmHash,
  salt,
  constructorArgs: [xdr.ScVal.scvBytes(owner.rawPublicKey()), addr(desk.publicKey())],
  auth,
}), relayer);
const account = Address.fromScVal(created.returnValue).toString();
console.log("lien account", account, "\ntoken", token);

// The owner signs for the smart account with a plain ed25519 signature.
const ownerSigns = {
  [account]: async (_preimage, payload) => ({
    signatureScVal: xdr.ScVal.scvBytes(owner.sign(payload)),
    address: account,
  }),
};

for (const kp of [buyer, stranger]) await classic(kp, Operation.changeTrust({ asset }));
await classic(issuer, Operation.setTrustLineFlags({
  trustor: buyer.publicKey(), asset, flags: { authorized: true },
}));

const balance = async (who) => {
  const sim = await retry(async () =>
    server.simulateTransaction(await build(relayer, call(token, "balance", [addr(who)])([]))));
  return scValToNative(sim.result.retval) / UNIT;
};

await must("authorise the smart account", call(token, "set_authorized", [addr(account), nativeToScVal(true)]), issuer);
await must("mint", call(token, "mint", [addr(account), i128(1000n * UNIT)]), issuer);
record("Smart account holds the auth-required asset", "balance 1000", (await balance(account)) === 1000n);

const transfer = (to, n) => call(token, "transfer", [addr(account), addr(to), i128(n * UNIT)]);
const lienCall = (fn, n) => call(account, fn, [addr(token), i128(n * UNIT)]);
const moveCall = (fn, to, n) => call(account, fn, [addr(token), addr(to), i128(n * UNIT)]);

// Control: with no lien the owner's signature moves the asset.
const control = await submit(transfer(buyer.publicKey(), 1n), relayer, ownerSigns);
record("Control: transfer with no lien", "succeeds", control.status === "SUCCESS", control.hash ?? control.refused);

// Attack 1: sign a transfer now, hold it, submit it after the lien is placed.
const held = await prepare(transfer(buyer.publicKey(), 500n), holder, ownerSigns, 900);
if (held.refused) throw new Error(`could not pre-sign: ${held.refused}`);

const placed = await must("place lien", lienCall("place_lien", 800n), desk, ownerSigns);
record("Desk and owner place a lien of 800", "succeeds", true, placed.hash);

const replay = await send(held.tx);
const why = contractCodes(replay.diagnosticEventsXdr);
record("Attack: transfer signed before the lien", "fails on chain with #1",
  replay.status === "FAILED" && why.includes(1), `${replay.hash} (contract error ${why.join(",")})`);
record("Balance unchanged after the attack", "balance 999", (await balance(account)) === 999n);

async function refused(step, makeOp, source, code, signers = ownerSigns) {
  const res = await submit(makeOp, source, signers);
  if (!res.refused) return record(step, `refused with #${code}`, false, `went through: ${res.hash} ${res.status}`);
  const seen = refusalCodes(res);
  record(step, `refused with #${code}`, seen.includes(code), `refused at simulation, contract error ${seen.join(",")}`);
}

const latest = (await server.getLatestLedger()).sequence;
await refused("Attack: direct transfer", transfer(buyer.publicKey(), 500n), relayer, 1);
await refused("Attack: approve an allowance", call(token, "approve", [
  addr(account), addr(buyer.publicKey()), i128(500n * UNIT), nativeToScVal(latest + 1000, { type: "u32" }),
]), relayer, 2);
await refused("Attack: burn the collateral", call(token, "burn", [addr(account), i128(500n * UNIT)]), relayer, 1);
await refused("Attack: withdraw more than the surplus", moveCall("withdraw", buyer.publicKey(), 200n), relayer, 5);

const surplus = await submit(moveCall("withdraw", buyer.publicKey(), 199n), relayer, ownerSigns);
record("Owner withdraws the surplus (199)", "succeeds", surplus.status === "SUCCESS", surplus.hash ?? surplus.refused);

const seized = await submit(moveCall("seize", buyer.publicKey(), 300n), desk, {});
record("Desk seizes 300 to an approved buyer", "succeeds", seized.status === "SUCCESS", seized.hash ?? seized.refused);

const toStranger = await submit(moveCall("seize", stranger.publicKey(), 1n), desk, {});
record("Seize to an unapproved address", "refused by the asset", Boolean(toStranger.refused) && refusalCodes(toStranger).includes(11),
  toStranger.refused ? `refused at simulation, contract error ${refusalCodes(toStranger).join(",")}` : toStranger.hash);

const clawed = await submit(call(token, "clawback", [addr(account), i128(500n * UNIT)]), issuer, {});
record("Issuer claws back the liened balance", "succeeds", clawed.status === "SUCCESS", clawed.hash ?? clawed.refused);
record("Balance after clawback", "balance 0", (await balance(account)) === 0n);

// ---------------------------------------------------------------------------
const report = [
  "# Testnet lien test",
  "",
  `Run: ${new Date().toISOString()} on Stellar testnet. TBILL is our own test asset with`,
  "auth-required, revocable and clawback flags set. Keys are throwaway.",
  "",
  `- Lien account: \`${account}\``,
  `- TBILL asset contract: \`${token}\``,
  `- Issuer: \`${issuer.publicKey()}\``,
  "",
  "| Step | Expected | Result | Transaction or error |",
  "|---|---|---|---|",
  ...rows.map((r) => `| ${r.step} | ${r.expected} | ${r.result} | ${r.detail.replace(/\|/g, "/")} |`),
  "",
].join("\n");
mkdirSync(new URL("../docs/", import.meta.url), { recursive: true });
writeFileSync(new URL("../docs/testnet-spike.md", import.meta.url), report);
console.log(failures ? `\n${failures} step(s) FAILED` : "\nAll steps passed");
process.exit(failures ? 1 : 0);
