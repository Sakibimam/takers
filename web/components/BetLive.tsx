"use client";
import { useEffect, useState } from "react";
import Post from "./Post";
import FaceOff from "./FaceOff";
import Chip from "./Chip";
import Spark from "./Spark";
import TradePanel from "./TradePanel";
import { SRC_LABEL, acctUrl, corners, dateUtc, pot, short, timeLeft, txUrl, usd, winnerName } from "@/lib/format";
import type { Bet, TrailPoint } from "@/lib/types";

const HIDE = new Set(["v", "res", "sig", "at", "sigB58"]);
const LABEL: Record<string, string> = { acct: "Price account", cmp: "Condition", strike: "Strike", xchk: "Cross-checked with", xv: "Cross-check reading", src: "Source", how: "Settled by", price: "Reading", publish: "Published", slot: "Slot", side: "Outcome", score: "Final score", value: "Reading", url: "Source URL", feed: "Feed", conceded: "Conceded side", by: "Signed by", arbiter: "Arbiter", note: "Note", count: "Count" };

function Reading({ bet }: { bet: Bet }) {
  const r = bet.resolution;
  if (!r) return null;
  const c = corners(bet);
  const rows = Object.entries(r).filter(([k, v]) => !HIDE.has(k) && v !== null && v !== undefined && typeof v !== "object");
  const fmt = (k: string, v: unknown) => {
    if (k === "side") return v === "yes" ? `yes, ${c.yes}` : v === "no" ? `no, ${c.no}` : String(v);
    if (k === "publish" && typeof v === "number") return dateUtc(v);
    if ((k === "url") && typeof v === "string") return <a className="link" href={v} target="_blank" rel="noreferrer">{v.replace(/^https?:\/\//, "").slice(0, 48)}</a>;
    if ((k === "by" || k === "arbiter" || k === "acct") && typeof v === "string" && v.length > 30) return short(v, 5);
    if (k === "src") return SRC_LABEL[v as Bet["src"]] ?? String(v);
    return String(v);
  };
  return (
    <dl className="ledger" style={{ margin: 0 }}>
      {rows.map(([k, v]) => <div key={k}><dt>{LABEL[k] ?? k}</dt><dd>{fmt(k, v)}</dd></div>)}
      <div><dt>Resolve transaction</dt><dd><a className="link" href={txUrl(r.sig)} target="_blank" rel="noreferrer">{short(r.sig, 6)}</a></dd></div>
    </dl>
  );
}

export default function BetLive({ initial, trail }: { initial: Bet; trail: TrailPoint[] | null }) {
  const [bet, setBet] = useState(initial);
  const [pts, setPts] = useState(trail);
  useEffect(() => {
    const t = setInterval(async () => {
      const b = await fetch(`/api/bets/${initial.address}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (b) setBet(b);
    }, 20000);
    return () => clearInterval(t);
  }, [initial.address]);
  const onBet = (b: Bet) => {
    setBet(b);
    if (pts && b.market) setPts([...pts.slice(0, -1), { t: Math.floor(Date.now() / 1000), p: b.priceBps / 10000 }]);
  };
  const win = winnerName(bet);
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
      {bet.parent ? <div className="qline"><span className="kicker">Settles on</span><span className="q">{bet.name}</span></div> : null}

      <div className="bet-grid">
        <div style={{ minWidth: 0 }}>
          <dl className="facts" style={{ marginTop: 0 }}>
            <div><dt>{bet.kind === "bet" ? "Pot" : "Market"}</dt><dd>{bet.kind === "bet" ? <>{usd(p)} <small>mUSDC</small></> : "open"}</dd></div>
            <div><dt>{bet.kind === "bet" ? "Bettors" : "Mode"}</dt><dd>{bet.kind === "bet" ? bet.commitCount : "long"}</dd></div>
            <div><dt>{ended ? "Ended" : bet.phase === "opening" ? "Stakes close" : "Deadline"}</dt><dd>{ended ? new Date(bet.endTs * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : timeLeft(bet.phase === "opening" && bet.commitEndTs ? bet.commitEndTs : bet.endTs).replace(" left", "")}</dd></div>
            <div><dt>{c4(bet)}</dt><dd>{bet.kind === "bet" ? <>{usd(bet.yesTotal, 0)}<small> / </small>{usd(bet.noTotal, 0)}</> : `${Math.round(bet.priceBps / 100)}%`}</dd></div>
          </dl>

          {win || bet.resolution ? (
            <section className="verdict" aria-label="Result">
              <span className="kicker">Result from {SRC_LABEL[bet.src]}</span>
              <span className="w">{win ? <><em>{win}</em> wins</> : bet.voided ? "Void, stakes refunded" : "Resolved"}</span>
              {bet.kind === "bet" && bet.payoutPool ? <span style={{ color: "var(--ink-2)" }}>Payout pool <b className="mono" style={{ color: "var(--ink)" }}>{usd(bet.payoutPool)} mUSDC</b> split pro rata among {win ?? "the bettors"}.</span> : null}
              <Reading bet={bet} />
            </section>
          ) : bet.voided ? (
            <section className="verdict"><span className="w">Void</span><span>Nobody resolved before the grace window, so every bettor gets their stake back.</span></section>
          ) : null}

          {pts && pts.length > 2 ? (
            <section className="chart" aria-label="Price history">
              <div className="chart-head"><span className="kicker">{corners(bet).yes} odds, from swaps on chain</span><span className="mono" style={{ fontSize: 13 }}>{pts.length - (bet.launchBps ? 2 : 1)} trades</span></div>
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
        <TradePanel bet={bet} onBet={onBet} />
      </div>
    </>
  );
}

function c4(bet: Bet) {
  return bet.kind === "bet" ? "Staked yes / no" : "Yes price";
}
