import { lib } from "@/lib/server";
import { errMsg, ipOf, json, limited } from "@/lib/ratelimit";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  const { wallet } = await req.json().catch(() => ({}));
  if (typeof wallet !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet)) return json({ error: "wallet must be a base58 public key" }, 400);
  const wait = limited("fund:" + ipOf(req), 3, 3600_000);
  if (wait) return json({ error: `funding limit reached, try again in ${Math.ceil(wait / 60)} min` }, 429, { "retry-after": String(wait) });
  try { return json(await lib("keeper").fund(wallet)); } catch (e) { return json({ error: errMsg(e) }, 502); }
}
