import { canCreate, hasSponsorKey, lib } from "@/lib/server";
import { errMsg, ipOf, json, limited } from "@/lib/ratelimit";
export const dynamic = "force-dynamic";
/** Whether this server can fund wallets itself, so the browser skips straight to the public faucet when it cannot. */
export async function GET() { return json({ keeper: hasSponsorKey(), create: canCreate() }); }
export async function POST(req: Request) {
  const { wallet } = await req.json().catch(() => ({}));
  if (!hasSponsorKey()) return json({ error: "Funding from the Takers keeper runs on the keeper host. This wallet takes mUSDC from the public pm-AMM faucet instead.", code: "no-keeper" }, 503);
  if (typeof wallet !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet)) return json({ error: "wallet must be a base58 public key" }, 400);
  const wait = limited("fund:" + ipOf(req), 8, 3600_000) || limited("fund-wallet:" + wallet, 2, 24 * 3600_000);
  if (wait) return json({ error: `funding limit reached, try again in ${Math.ceil(wait / 60)} min` }, 429, { "retry-after": String(wait) });
  try { return json(await lib("keeper").fund(wallet)); } catch (e) { return json({ error: errMsg(e) }, 502); }
}
