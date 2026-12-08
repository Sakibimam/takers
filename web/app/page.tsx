import Link from "next/link";
import BoardRow from "@/components/BoardRow";
import Refresher from "@/components/Refresher";
import { listBets, trail } from "@/lib/server";
import { clock, pot, tab, usd } from "@/lib/format";
import type { Bet, TrailPoint } from "@/lib/types";

export const dynamic = "force-dynamic";

const TABS = [
  { id: "live", label: "Live" },
  { id: "opening", label: "Taking stakes" },
  { id: "settled", label: "Settled" },
] as const;

export default async function Board({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const sp = await searchParams;
  let bets: Bet[] = [];
  let failed = false;
  try { bets = await listBets(); } catch { failed = true; }
  const by = { live: [] as Bet[], opening: [] as Bet[], settled: [] as Bet[] };
  for (const b of bets) by[tab(b)].push(b);
  const want = TABS.find((t) => t.id === sp.tab)?.id;
  const active = want ?? (by.live.length ? "live" : by.opening.length ? "opening" : by.settled.length ? "settled" : "live");
  // Settled: bets that carry their proof first, newest result first.
  by.settled.sort((a, b) => (b.resolution?.at ?? 0) - (a.resolution?.at ?? 0));
  const rows = by[active];
  const latest = by.settled.find((b) => b.resolution);
  const trails = await Promise.all(
    rows.map((b) => (b.market && b.phase !== "opening" ? trail(b.market, b.endTs, b.priceBps, b.launchBps, b.createdAt).catch(() => null) : Promise.resolve(null))),
  );
  const staked = bets.reduce((a, b) => a + pot(b), 0);
  const oldest = bets.reduce((a, b) => Math.min(a, b.readAt ?? a), Infinity);

  return (
    <main className="page">
      <div className="board-head">
        <div>
          <span className="kicker">Two-party escrow on Solana, settled by a named source</span>
          <h1 className="h1">Put your money where your <em>mouth</em> is</h1>
          <p className="lede">Two people stake on one claim and Takers escrows both sides on Solana. The pot becomes a market anyone can trade, and the source reading that settles it is written into the resolve transaction.</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Link href="/new" className="btn signal">Start a bet</Link>
          {by.opening.length && active !== "opening" ? <Link href="/?tab=opening" className="btn ghost">Take an open seat</Link> : null}
          {latest ? <Link href="/?tab=settled" className="btn ghost">See settlement proof</Link> : null}
        </div>
      </div>

      <div className="board-grid">
        <section aria-label="Bets">
          <nav className="tabs" role="tablist">
            {TABS.map((t) => (
              <Link key={t.id} href={`/?tab=${t.id}`} role="tab" aria-selected={t.id === active} scroll={false}>
                {t.label} {failed ? null : <span className="n">{by[t.id].length}</span>}
              </Link>
            ))}
          </nav>
          {!failed && bets.length && isFinite(oldest) ? <p className="asof" style={{ marginBottom: 8 }}>Odds, stakes and phases read from Solana at {clock(oldest)} or later</p> : null}
          {failed ? null : <Refresher every={15000} />}
          {failed ? (
            <div className="empty" aria-live="polite">
              <span className="big">Reading the board from Solana</span>
              <p>Every bet here comes straight from the pm-AMM program on devnet, with no database in between. The board fills in as soon as the node answers.</p>
              <Refresher url="/api/bets" />
            </div>
          ) : rows.length ? (
            rows.map((b, i) => <BoardRow key={b.address} bet={b} trail={trails[i] as TrailPoint[] | null} />)
          ) : (
            <div className="empty">
              <span className="big">{active === "live" ? "Nobody is trading an argument this minute" : active === "opening" ? "No bet is taking stakes right now" : "Nothing has settled yet"}</span>
              <p>
                {active === "settled"
                  ? "Settled bets land here with the source reading and the transaction that paid the winners."
                  : "Paste an argument from X and Takers sets the odds, funds the pot and opens it to both sides."}
              </p>
              <Link className="btn sm" href="/new">Turn an argument into a bet</Link>
            </div>
          )}
        </section>

        <aside className="rail" aria-label="How Takers works">
          <div className="panel quiet">
            <h3>On the board</h3>
            <dl className="tally">
              <div><dt>Live</dt><dd>{failed ? "..." : by.live.length}</dd></div>
              <div><dt>Taking stakes</dt><dd>{failed ? "..." : by.opening.length}</dd></div>
              <div><dt>Settled</dt><dd>{failed ? "..." : by.settled.length}</dd></div>
              <div><dt>Staked mUSDC</dt><dd>{failed ? "..." : usd(staked, 0)}</dd></div>
            </dl>
          </div>
          <div className="panel quiet">
            <h3>How an argument becomes a bet</h3>
            <ol className="howto">
              <li><span>Paste a claim, or a link to the X post that made it, at <Link className="link" href="/new">Start a bet</Link>.</span></li>
              <li><span>Takers reads the claim, names the source that settles it (the Coinbase price checked against Pyth, the ESPN final score, or the two people) and opens a pot on Solana.</span></li>
              <li><span>Two wallets stake, one on each side. Stakes set the odds, are escrowed in a Bet Vault, and half the pot becomes a market anyone can trade.</span></li>
              <li><span>The source reading lands on chain in the resolve transaction and winners claim the pot.</span></li>
            </ol>
          </div>
          <Link className="btn ghost block" href="/stats">See the outside wallets on chain</Link>
        </aside>
      </div>
    </main>
  );
}
