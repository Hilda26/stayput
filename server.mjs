// Serves the app. No build step: the browser loads the source files as they are.
import { createReadStream, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const port = Number(process.env.PORT ?? 5173);

// URL prefix -> folder. Nothing outside these folders is ever served.
const mounts = [
  ["/shared/", "shared"],
  ["/vendor/three/", "node_modules/three"],
  ["/vendor/stellar/", "node_modules/@stellar/stellar-sdk/dist"],
  ["/vendor/fonts/", "node_modules/@fontsource"],
  ["/vendor/freighter/", "node_modules/@stellar/freighter-api/build"],
  ["/", "web"],
];

const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".svg": "image/svg+xml",
};

createServer((request, response) => {
  let path;
  try {
    path = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
  } catch {
    response.writeHead(400).end("Bad request");
    return;
  }
  const [prefix, folder] = mounts.find(([p]) => path.startsWith(p));
  const base = join(root, folder);
  const file = normalize(join(base, path.slice(prefix.length) || "index.html"));
  try {
    if (!file.startsWith(base + sep) || !statSync(file).isFile()) throw new Error("not found");
  } catch {
    response.writeHead(404).end("Not found");
    return;
  }
  response.writeHead(200, {
    "content-type": types[extname(file)] ?? "application/octet-stream",
    "cache-control": "no-cache",
  });
  createReadStream(file).pipe(response);
}).listen(port, "127.0.0.1", () => console.log(`Stayput is running at http://localhost:${port}`));
