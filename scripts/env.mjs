// Testnet keys for the scripts, kept in .env and created on first use.
import { appendFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Keypair } from "@stellar/stellar-sdk";
import { fund, horizonAccount } from "../shared/stellar.mjs";

const file = fileURLToPath(new URL("../.env", import.meta.url));
if (existsSync(file)) process.loadEnvFile(file);

/** Returns the funded testnet key stored under `name`, making one if needed. */
export async function keyFromEnv(name) {
  let secret = process.env[name];
  if (!secret) {
    secret = Keypair.random().secret();
    appendFileSync(file, `${name}=${secret}\n`);
    process.env[name] = secret;
  }
  const key = Keypair.fromSecret(secret);
  if (!(await horizonAccount(key.publicKey()))) await fund(key);
  return key;
}
