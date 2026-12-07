import "server-only";
import Module from "node:module";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(process.cwd(), "..");
/**
 * rpc-websockets (under web3.js) require()s uuid, which resolves to the ESM-only uuid@14. Vercel's Node
 * runtime refuses require() of ESM, so point that one require at the CommonJS uuid@8 already in the
 * install (it exports the same v1 that rpc-websockets calls). Locally Node loads either.
 */
function cjsUuidForRpcWebsockets() {
  const store = path.join(ROOT, "node_modules", ".pnpm");
  const dir = fs.existsSync(store) ? fs.readdirSync(store).find((d) => /^uuid@(8|9|10|11)\./.test(d)) : undefined;
  if (!dir) return;
  const cjs = path.join(store, dir, "node_modules", "uuid", "dist", "index.js");
  if (!fs.existsSync(cjs)) return;
  const M = Module as unknown as { _resolveFilename: (r: string, p?: { filename?: string }, ...a: unknown[]) => string };
  const orig = M._resolveFilename;
  M._resolveFilename = function (this: unknown, r, p, ...a) {
    if (r === "uuid" && p?.filename?.includes("rpc-websockets")) return cjs;
    return orig.call(this, r, p, ...a);
  };
}
// Runs when this module is first imported, before any import after it in the importing module loads web3.js.
cjsUuidForRpcWebsockets();
