import { listBets } from "@/lib/server";
import { errMsg, json } from "@/lib/ratelimit";
export const dynamic = "force-dynamic";
export async function GET() {
  try { return json(await listBets()); } catch (e) { return json({ error: errMsg(e) }, 502); }
}
