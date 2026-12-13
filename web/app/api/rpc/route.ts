import { lib } from "@/lib/server";
import { ipOf, json, limited } from "@/lib/ratelimit";

export const dynamic = "force-dynamic";
/** JSON-RPC relay to the server's devnet node (its URL never reaches the browser), falling over to public devnet endpoints on 429. */
const ALLOW = /^(get[A-Za-z]+|sendTransaction|simulateTransaction|isBlockhashValid|minimumLedgerSlot|requestAirdrop)$/;
const DENY = new Set(["getProgramAccounts", "getLargestAccounts", "getSupply"]);

export async function POST(req: Request) {
  if (limited("rpc:" + ipOf(req), 600, 60_000)) return json({ jsonrpc: "2.0", id: null, error: { code: 429, message: "slow down" } }, 429);
  const body = await req.json().catch(() => null);
  const calls = Array.isArray(body) ? body : [body];
  if (!body || calls.length > 20 || calls.some((c) => !c || typeof c.method !== "string" || !ALLOW.test(c.method) || DENY.has(c.method))) {
    return json({ jsonrpc: "2.0", id: null, error: { code: -32601, message: "method not relayed" } }, 400);
  }
  const core = lib("core");
  const eps = [core.RPC, ...(process.env.SOLANA_RPC_FALLBACKS || "https://api.devnet.solana.com").split(",")].filter((u, i, a) => u && a.indexOf(u) === i);
  let res: Response | null = null;
  for (const ep of eps) {
    res = await fetch(ep, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    if (res && res.status !== 429 && res.status < 500) break;
  }
  if (!res) return json({ jsonrpc: "2.0", id: null, error: { code: 503, message: "devnet unreachable" } }, 503);
  return new Response(await res.text(), { status: res.status, headers: { "content-type": "application/json" } });
}
