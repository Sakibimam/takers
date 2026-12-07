import { canCreate, hasKeeperKey, lib, invalidate } from "@/lib/server";
import { BOT_HANDLE } from "@/lib/format";
import { errMsg, ipOf, json, limited } from "@/lib/ratelimit";
export const dynamic = "force-dynamic";
const H = /^@?\w{1,15}$/;
export async function POST(req: Request) {
  if (!canCreate()) return json({ error: `New bets open from X: reply bet? under the claim and tag ${BOT_HANDLE}, and the Takers keeper opens it on Solana.`, code: "no-keeper" }, 503);
  const b = await req.json().catch(() => null);
  if (!b) return json({ error: "bad body" }, 400);
  const now = Math.floor(Date.now() / 1000);
  const q = String(b.question || "").trim();
  const bytes = new TextEncoder().encode(q).length;
  if (bytes < 1 || bytes > 64) return json({ error: "the question must be 1 to 64 bytes" }, 400);
  if (!["pyth", "espn", "rpc", "judge"].includes(b.src)) return json({ error: "unknown source" }, 400);
  const endTs = Number(b.endTs);
  if (!Number.isFinite(endTs) || endTs < now + 900) return json({ error: "the deadline must be at least 15 minutes out" }, 400);
  const seedBps = Math.round(Number(b.seedBps));
  if (!(seedBps >= 100 && seedBps <= 9900)) return json({ error: "seed odds must be between 1% and 99%" }, 400);
  for (const k of ["yes", "no", "judge"]) if (b[k] && b[k] !== "open" && !H.test(String(b[k]))) return json({ error: `${k} must be an X handle` }, 400);
  const at = (h: unknown) => (!h ? null : h === "open" ? "open" : "@" + String(h).replace(/^@/, ""));
  const wait = limited("create:" + ipOf(req), 4, 3600_000);
  if (wait) return json({ error: `creation limit reached, try again in ${Math.ceil(wait / 60)} min` }, 429);
  try {
    const spec = {
      question: q, src: b.src, params: b.params && typeof b.params === "object" ? b.params : {}, endTs,
      yes: at(b.yes), no: at(b.no), tw: b.tw ? String(b.tw).replace(/\D/g, "") : "0", by: b.by ? String(b.by).replace(/\D/g, "") : "0",
      judge: at(b.judge), seedBps, stakeUsdc: 20,
    };
    // The keeper host seeds the pot itself; anywhere else the visitor's own burners stake both sides.
    const r = await lib("keeper")[hasKeeperKey() ? "createFromSpec" : "createOpen"](spec);
    invalidate();
    return json(r);
  } catch (e) { return json({ error: errMsg(e) }, 502); }
}
