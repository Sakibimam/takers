import { freshBet, getBet } from "@/lib/server";
import { errMsg, json } from "@/lib/ratelimit";
export const dynamic = "force-dynamic";
export async function GET(req: Request, { params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) return json({ error: "bad address" }, 400);
  try {
    const b = new URL(req.url).searchParams.get("fresh") ? await freshBet(address) : await getBet(address);
    return b ? json(b) : json({ error: "not found" }, 404);
  } catch (e) { return json({ error: errMsg(e) }, 502); }
}
