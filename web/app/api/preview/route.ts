import { lib } from "@/lib/server";
import { errMsg, ipOf, json, limited } from "@/lib/ratelimit";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  const { input } = await req.json().catch(() => ({}));
  if (typeof input !== "string" || !input.trim() || input.length > 600) return json({ error: "paste an X link or type a claim" }, 400);
  if (limited("preview:" + ipOf(req), 30, 3600_000)) return json({ error: "too many previews, try again later" }, 429);
  try { return json(await lib("keeper").previewClaim(input.trim())); } catch (e) { return json({ error: errMsg(e) }, 502); }
}
