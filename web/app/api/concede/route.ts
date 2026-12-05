import { hasKeeperKey, lib, invalidate } from "@/lib/server";
import { errMsg, ipOf, json, limited } from "@/lib/ratelimit";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  if (!hasKeeperKey()) return json({ ok: false, error: "Concessions are signed into the resolve transaction by the Takers keeper. Reply concede under the bet on X and the keeper settles it.", code: "no-keeper" }, 503);
  const b = await req.json().catch(() => null);
  if (!b || typeof b.vault !== "string" || !["yes", "no"].includes(b.side) || typeof b.wallet !== "string" || typeof b.signatureB58 !== "string" || typeof b.message !== "string") {
    return json({ ok: false, error: "vault, side, wallet, signatureB58 and message are required" }, 400);
  }
  if (limited("concede:" + ipOf(req), 10, 3600_000)) return json({ ok: false, error: "too many attempts" }, 429);
  try {
    const r = await lib("keeper").verifyConcession({ vault: b.vault, side: b.side, wallet: b.wallet, signatureB58: b.signatureB58, message: b.message });
    invalidate(b.vault);
    return json(r, r.ok ? 200 : 400);
  } catch (e) { return json({ ok: false, error: errMsg(e) }, 502); }
}
