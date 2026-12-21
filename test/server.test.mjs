import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { request } from "node:http";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

const port = 5600 + (process.pid % 300);
let server;

before(async () => {
  server = spawn(process.execPath, [fileURLToPath(new URL("../server.mjs", import.meta.url))], {
    env: { ...process.env, PORT: String(port) },
  });
  await new Promise((ready, failed) => {
    server.stdout.once("data", ready);
    server.once("exit", failed);
  });
});
after(() => server.kill());

// `request` sends the path as written; `fetch` would tidy it up first.
const status = (path) => new Promise((done, failed) => {
  request({ host: "127.0.0.1", port, path }, (res) => {
    res.resume();
    done(res.statusCode);
  }).on("error", failed).end();
});

test("serves the app and the shared code", async () => {
  for (const path of ["/", "/js/app.js", "/shared/stellar.mjs", "/shared/prices.mjs", "/config.json"]) {
    assert.equal(await status(path), 200, path);
  }
});

test("serves nothing outside its folders", async () => {
  for (const path of ["/.env", "/../.env", "/%2e%2e%2f.env", "/shared/%2e%2e%2f.env", "/package.json"]) {
    assert.equal(await status(path), 404, path);
  }
});

test("a malformed address does not bring it down", async () => {
  assert.equal(await status("/%E0%A4%A"), 400);
  assert.equal(await status("/"), 200);
});
