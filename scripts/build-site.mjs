// Copies everything the browser loads into dist/, for static hosting such as
// Vercel. The URLs are the same ones server.mjs serves locally.
//
//   npm run build
import { cpSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = new URL("..", import.meta.url);
const path = (relative) => fileURLToPath(new URL(relative, root));

const copies = [
  ["web", ""],
  ["shared", "shared"],
  ["node_modules/three/build", "vendor/three/build"],
  ["node_modules/three/examples/jsm", "vendor/three/examples/jsm"],
  ["node_modules/@stellar/stellar-sdk/dist/stellar-sdk.min.js", "vendor/stellar/stellar-sdk.min.js"],
  ["node_modules/@stellar/freighter-api/build/index.min.js", "vendor/freighter/index.min.js"],
  ["node_modules/@fontsource/unbounded", "vendor/fonts/unbounded"],
  ["node_modules/@fontsource/red-hat-display", "vendor/fonts/red-hat-display"],
  ["node_modules/@fontsource/red-hat-text", "vendor/fonts/red-hat-text"],
];

rmSync(path("dist"), { recursive: true, force: true });
for (const [from, to] of copies) cpSync(path(from), path(`dist/${to}`), { recursive: true });
console.log("The site is in dist/");
