import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import BetLive from "@/components/BetLive";
import Refresher from "@/components/Refresher";
import { getBet, trail } from "@/lib/server";
import { corners, headline, pct } from "@/lib/format";

export const dynamic = "force-dynamic";
const valid = (a: string) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a);

export async function generateMetadata({ params }: { params: Promise<{ address: string }> }): Promise<Metadata> {
  const { address } = await params;
  if (!valid(address)) return {};
  const bet = await getBet(address).catch(() => null);
  if (!bet) return { title: "Bet not found" };
  const c = corners(bet);
  const title = headline(bet);
  const description = `YES, ${c.yes}: ${pct(bet.priceBps)}%. NO, ${c.no}: ${100 - pct(bet.priceBps)}%. Take a side on Takers.`;
  return {
    title, description,
    openGraph: { title, description, images: [`/og/${address}`] },
    twitter: { card: "summary_large_image", title, description, images: [`/og/${address}`] },
  };
}

export default async function BetPage({ params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  if (!valid(address)) notFound();
  let bet;
  try { bet = await getBet(address); } catch {
    return (
      <main className="page">
        <div className="empty" aria-live="polite">
          <span className="big">Reading this bet from Solana</span>
          <p>The vault, its stakes and its market come straight from the pm-AMM program. This page fills in as soon as the devnet node answers.</p>
          <Refresher url={`/api/bets/${address}`} />
        </div>
      </main>
    );
  }
  if (!bet) notFound();
  const pts = bet.market && bet.phase !== "opening" ? await trail(bet.market, bet.endTs, bet.priceBps, bet.launchBps, bet.createdAt).catch(() => null) : null;
  return (
    <main className="page">
      <Link href="/" className="kicker link" style={{ display: "inline-block", marginBottom: 24 }}>Back to the board</Link>
      <div className="col" style={{ maxWidth: "none" }}>
        <BetLive initial={bet} trail={pts} />
      </div>
    </main>
  );
}
