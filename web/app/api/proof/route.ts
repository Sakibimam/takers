import { proof } from "@/lib/server";
import { errMsg, json } from "@/lib/ratelimit";
export const dynamic = "force-dynamic";
export async function GET() {
  try { return json(await proof()); } catch (e) { return json({ error: errMsg(e) }, 502); }
}
