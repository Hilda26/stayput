// Every error a contract can raise needs plain words in the app.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { REASONS } from "../web/js/reasons.js";

for (const name of ["lien_account", "loan_desk", "test_fund"]) {
  test(`every ${name} error has a message`, () => {
    const source = readFileSync(new URL(`../contracts/${name}/src/lib.rs`, import.meta.url), "utf8");
    const [, body] = source.match(/pub enum Error \{([^}]*)\}/);
    const codes = [...body.matchAll(/(\w+) = (\d+)/g)];
    assert.ok(codes.length > 0);
    for (const [, variant, code] of codes) assert.ok(REASONS[code], `${variant} (${code})`);
  });
}
