"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Post from "./Post";
import FaceOff from "./FaceOff";
import Chip from "./Chip";
import Spark from "./Spark";
import TradePanel from "./TradePanel";
import { SRC_LABEL, acctUrl, clock, corners, dateUtc, isoUtc, pot, short, timeLeft, txUrl, usd, winner } from "@/lib/format";
import type { Bet, TrailPoint } from "@/lib/types";

const HIDE = new Set(["v", "res", "sig", "at", "sigB58"]);
const LABEL: Record<string, string> = { xacct: "Pyth price account", t: "Candle start", xslot: "Pyth slot", xpub: "Pyth published", acct: "Price account", cmp: "Condition", strike: "Strike", xchk: "Cross-checked with", xv: "Pyth reading", src: "Source", how: "Settled by", price: "Reading", publish: "Published", slot: "Slot", side: "Outcome", score: "Final score", value: "Reading", url: "Source URL", feed: "Feed", conceded: "Conceded side", by: "Signed by", arbiter: "Arbiter", note: "Note", count: "Count" };

function Reading({ bet }: { bet: Bet }) {
  const r = bet.resolution;
  if (!r) return null;
  const c = corners(bet);
  const rows = Object.entries(r).filter(([k, v]) => !HIDE.has(k) && v !== null && v !== undefined && typeof v !== "object");
  const coinbase = r.by === "coinbase-1m-open";
  const fmt = (k: string, v: unknown) => {
    if (coinbase && k === "by") return "Opening price of the first Coinbase 1-minute candle at or after the deadline";
    if (coinbase && k === "value") return `${String(v)} USD`;
    if (k === "xchk" && v === "pyth") return "Pyth price feed on Solana";
    if ((k === "t" || k === "xpub") && typeof v === "number") return isoUtc(v);
    if (k === "side") return v === "yes" ? `YES, ${c.yes}` : v === "no" ? `NO, ${c.no}` : String(v);
    if (k === "publish" && typeof v === "number") return dateUtc(v);
    if ((k === "url") && typeof v === "string") return <a className="link" href={v} target="_blank" rel="noreferrer">{v.replace(/^https?:\/\//, "").slice(0, 48)}</a>;
    if ((k === "by" || k === "arbiter" || k === "acct" || k === "xacct") && typeof v === "string" && v.length > 30) return short(v, 5);
    if (k === "src") return SRC_LABEL[v as Bet["src"]] ?? String(v);
    return String(v);
  };
  return (
    <dl className="ledger" style={{ margin: 0 }}>
      {rows.map(([k, v]) => <div key={k}><dt>{coinbase && k === "by" ? "Reading taken" : LABEL[k] ?? k}</dt><dd>{fmt(k, v)}</dd></div>)}
      <div><dt>Resolve transaction</dt><dd><a className="link" href={txUrl(r.sig)} target="_blank" rel="noreferrer">{short(r.sig, 6)}</a></dd></div>
    </dl>
  );
}

export default function BetLive({ initial, trail }: { initial: Bet; trail: TrailPoint[] | null }) {
  const [bet, setBet] = useState(initial);
  const [pts, setPts] = useState(trail);
  // ms epoch of the newest price read, whichever side made it: the server record or the browser's own pool read
  const [priceAt, setPriceAt] = useState<number | null>(initial.readAt ?? null);
  const priceAtRef = useRef(priceAt);
  const nowPoint = (bps: number) => setPts((p) => (p && p.length ? [...p.slice(0, -1), { t: Math.floor(Date.now() / 1000), p: bps / 10000 }] : p));
  const onPrice = useCallback((bps: number, at: number) => {
    priceAtRef.current = at;
    setPriceAt(at);
    setBet((b) => (b.priceBps === bps ? b : { ...b, priceBps: bps }));
    nowPoint(bps);
  }, []);
  useEffect(() => {
    const t = setInterval(async () => {
      const b: Bet | null = await fetch(`/api/bets/${initial.address}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (!b) return;
      const newer = (b.readAt ?? 0) >= (priceAtRef.current ?? 0);
      if (newer && b.readAt) { priceAtRef.current = b.readAt; setPriceAt(b.readAt); }
      setBet((prev) => (newer ? b : { ...b, priceBps: prev.priceBps }));
    }, 10000);
    return () => clearInterval(t);
  }, [initial.address]);
  const onBet = (b: Bet) => {
    setBet((prev) => ({ ...b, priceBps: b.market ? prev.priceBps : b.priceBps }));
    if (b.readAt && b.readAt > (priceAtRef.current ?? 0) && !b.market) { priceAtRef.current = b.readAt; setPriceAt(b.readAt); }
  };
  const win = winner(bet);
  const p = pot(bet);
  const ended = bet.phase !== "opening" && bet.phase !== "launching" && bet.phase !== "live";

  return (
    <>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 16 }}>
        <Chip phase={bet.phase} />
        <span className="chip src">{SRC_LABEL[bet.src]}</span>
        {bet.judge ? <span className="chip src">arbiter {bet.judge}</span> : null}
      </div>
      {bet.parent ? <Post parent={bet.parent} tw={bet.tw} big /> : <p className="post-text" style={{ fontSize: 30 }}>{bet.name}</p>}
      <FaceOff bet={bet} big />
      {priceAt ? <p className="asof">{bet.market ? "Odds from the pool on Solana" : "Stakes from the vault on Solana"}, read {clock(priceAt)}</p> : null}
      {bet.parent ? <div className="qline"><span className="kicker">Settles on</span><span className="q">{bet.name}</span></div> : null}

      <div className="bet-grid">
        <div style={{ minWidth: 0 }}>
          <dl className="facts" style={{ marginTop: 0 }}>
            <div><dt>{bet.kind === "bet" ? "Pot" : "Market"}</dt><dd>{bet.kind === "bet" ? <>{usd(p)} <small>mUSDC</small></> : "open"}</dd></div>
            <div><dt>{bet.kind === "bet" ? "Bettors" : "Mode"}</dt><dd>{bet.kind === "bet" ? bet.commitCount : "long"}</dd></div>
            <div><dt>{ended ? "Ended" : bet.phase === "opening" ? "Stakes close" : "Deadline"}</dt><dd>{ended ? new Date(bet.endTs * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : timeLeft(bet.phase === "opening" && bet.commitEndTs ? bet.commitEndTs : bet.endTs).replace(" left", "")}</dd></div>
            <div><dt>{c4(bet)}</dt><dd>{bet.kind === "bet" ? <>{usd(bet.yesTotal, 0)}<small> / </small>{usd(bet.noTotal, 0)}</> : `${Math.round(bet.priceBps / 100)}%`}</dd></div>
          </dl>

          {win || bet.resolution ? (
            <section className="verdict" aria-label="Result">
              <span className="kicker">Result from {SRC_LABEL[bet.src]}</span>
              <span className="w">{win ? (win.who ? <><em>{win.who}</em> wins</> : <><em>{win.S}</em> wins: {win.title}</>) : bet.voided ? "Void, stakes refunded" : "Resolved"}</span>
              {bet.kind === "bet" && bet.payoutPool ? <span style={{ color: "var(--ink-2)" }}>Payout pool <b className="mono" style={{ color: "var(--ink)" }}>{usd(bet.payoutPool)} mUSDC</b> split pro rata among {win ? win.who ?? `${win.S} backers` : "the bettors"}.</span> : null}
              <Reading bet={bet} />
            </section>
          ) : bet.voided ? (
            <section className="verdict"><span className="w">Void</span><span>Nobody resolved before the grace window, so every bettor gets their stake back.</span></section>
          ) : null}

          {pts && pts.length > 2 ? (
            <section className="chart" aria-label="Price history">
              <div className="chart-head"><span className="kicker">YES odds, from swaps on chain</span><span className="mono" style={{ fontSize: 13 }}>{pts.length - (bet.launchBps ? 2 : 1)} trades</span></div>
              <Spark pts={pts} w={640} h={180} axis />
            </section>
          ) : null}

          <section style={{ marginTop: 32 }} aria-label="On chain">
            <span className="kicker">On chain</span>
            <div style={{ marginTop: 8 }}>
              <div className="addr"><span>{bet.kind === "bet" ? "Bet vault (holds the pot)" : "Market"}</span><a className="link mono" href={acctUrl(bet.address)} target="_blank" rel="noreferrer">{short(bet.address, 6)}</a></div>
              {bet.market && bet.market !== bet.address ? <div className="addr"><span>pm-AMM market</span><a className="link mono" href={acctUrl(bet.market)} target="_blank" rel="noreferrer">{short(bet.market, 6)}</a></div> : null}
              {bet.createdSig ? <div className="addr"><span>Created{bet.createdAt ? " " + dateUtc(bet.createdAt) : ""}</span><a className="link mono" href={txUrl(bet.createdSig)} target="_blank" rel="noreferrer">{short(bet.createdSig, 6)}</a></div> : null}
              {bet.resolver ? <div className="addr"><span>Resolver</span><a className="link mono" href={acctUrl(bet.resolver)} target="_blank" rel="noreferrer">{short(bet.resolver, 6)}</a></div> : null}
            </div>
          </section>
        </div>
        <TradePanel bet={bet} onBet={onBet} onPrice={bet.market ? onPrice : undefined} />
      </div>
    </>
  );
}

function c4(bet: Bet) {
  return bet.kind === "bet" ? "Staked yes / no" : "Yes price";
}
