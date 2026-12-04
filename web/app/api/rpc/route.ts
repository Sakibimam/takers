import { lib } from "@/lib/server";
import { ipOf, json, limited } from "@/lib/ratelimit";

export const dynamic = "force-dynamic";
/** JSON-RPC relay to the server's keyed devnet node, so browsers never see the key and never hit public rate limits. */
const ALLOW = /^(get[A-Za-z]+|sendTransaction|simulateTransaction|isBlockhashValid|minimumLedgerSlot|requestAirdrop)$/;
const DENY = new Set(["getProgramAccounts", "getLargestAccounts", "getSupply"]);

export async function POST(req: Request) {
  if (limited("rpc:" + ipOf(req), 600, 60_000)) return json({ jsonrpc: "2.0", id: null, error: { code: 429, message: "slow down" } }, 429);
  const body = await req.json().catch(() => null);
  const calls = Array.isArray(body) ? body : [body];
  if (!body || calls.length > 20 || calls.some((c) => !c || typeof c.method !== "string" || !ALLOW.test(c.method) || DENY.has(c.method))) {
    return json({ jsonrpc: "2.0", id: null, error: { code: -32601, message: "method not relayed" } }, 400);
  }
  const res = await fetch(lib("core").RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return new Response(await res.text(), { status: res.status, headers: { "content-type": "application/json" } });
}
