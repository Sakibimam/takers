import { statsFresh } from "@/lib/server";
import { errMsg, json } from "@/lib/ratelimit";
export const dynamic = "force-dynamic";
export const maxDuration = 300;
export async function GET() {
  try { return json(await statsFresh()); } catch (e) { return json({ error: errMsg(e) }, 502); }
}
