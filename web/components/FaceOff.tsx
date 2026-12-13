import Avatar from "./Avatar";
import { corners, outcomes, party, pct, short, usd, type Mark, type Side } from "@/lib/format";
import type { Bet } from "@/lib/types";

/** A side with no named person is drawn as what it wins on: the price level crossed up or down, or the team plate. */
function Emblem({ mark, size, side }: { mark: Mark; size: number; side: Side }) {
  if (mark.kind === "tag") {
    return (
      <span className="emblem" data-side={side} style={{ width: size, height: size, fontSize: Math.round(size * (mark.text.length > 2 ? 0.34 : 0.44)) }} aria-hidden="true">
        {mark.text}
      </span>
    );
  }
  const up = mark.dir === "up";
  return (
    <span className="emblem" data-side={side} style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 32 32" width="100%" height="100%">
        <line x1="4" y1="16" x2="28" y2="16" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2.5 2" />
        {up ? <path d="M16 5 L23 13 L9 13 Z" fill="currentColor" /> : <path d="M16 27 L23 19 L9 19 Z" fill="currentColor" />}
      </svg>
    </span>
  );
}

/** Who holds a side, from the position accounts, and the button that takes it. */
function Seat({ bet, side }: { bet: Bet; side: Side }) {
  const staking = bet.phase === "opening";
  const holders = bet.holders?.[side];
  const total = side === "yes" ? bet.yesTotal : bet.noTotal;
  const first = holders && [...holders].sort((a, b) => Number(a.who === "house") - Number(b.who === "house") || b.usdc - a.usdc)[0];
  const name = !first ? null : first.who === "house" ? "Takers house" : first.who === "team" ? "Takers team" : short(first.wallet);
  const text = bet.kind !== "bet" ? "Open market, any wallet"
    : holders && !holders.length ? "Seat open"
    : name ? `Held by ${name}${holders!.length > 1 ? ` +${holders!.length - 1}` : ""}, ${usd(total)} mUSDC`
    : total > 0 ? `${usd(total)} mUSDC staked` : "Seat open";
  const empty = staking && total === 0;
  return (
    <span className="seat">
      <span className="held">{text}</span>
      {bet.address && (staking || bet.phase === "live") ? (
        <a className={"btn sm take" + (empty ? " signal" : " ghost")} href={`/b/${bet.address}?side=${side}#trade`}>
          {empty ? "Take this side" : staking ? `Stake ${side.toUpperCase()}` : `Buy ${side.toUpperCase()}`}
        </a>
      ) : null}
    </span>
  );
}

/** The product: two corners, one number, a bar split at the odds. A corner is a named person when one took the side, otherwise the outcome itself. */
export default function FaceOff({ bet, big = false }: { bet: Bet; big?: boolean }) {
  const c = corners(bet);
  const o = outcomes(bet);
  // A decided bet has no odds left to quote: the bar goes to the winner.
  const won: Side | null = bet.winningSide === 1 ? "yes" : bet.winningSide === 2 ? "no" : null;
  const y = won ? (won === "yes" ? 100 : 0) : Math.min(99, Math.max(1, pct(bet.priceBps)));
  const avatarFor = (h: string | null) => (bet.parent && h && h.replace(/^@/, "").toLowerCase() === bet.parent.author.toLowerCase() ? bet.parent.avatar : null);
  const size = big ? 64 : 36;
  const people = !!(party(bet.yes) || party(bet.no));
  const corner = (s: Side, odds: number) => {
    const who = party(bet[s]);
    const S = s.toUpperCase();
    return (
      <div className={"corner " + s}>
        {who ? <Avatar handle={who} src={avatarFor(who)} size={size} side={s} /> : <Emblem mark={o[s].mark} size={size} side={s} />}
        <div className="name">
          <span className="odds">{won ? (won === s ? "WON" : "LOST") : <>{odds}<small>%</small></>}</span>
          <span className={who ? "handle" : "handle outcome"} title={c[s]}>{c[s]}</span>
          <span className="says">{who ? `${S} · ${o[s].title}` : `${S} · ${o[s].tag}`}</span>
        </div>
      </div>
    );
  };
  return (
    <div className={"faceoff" + (big ? " big" : "")}>
      <div className="corners">
        {corner("yes", y)}
        <div className="vs" aria-hidden="true">{people ? "VS" : "OR"}</div>
        {corner("no", 100 - y)}
      </div>
      <div className="bar" role="img" aria-label={won ? `${won.toUpperCase()} won, ${c[won]}.` : `YES, ${c.yes}, ${y} percent. NO, ${c.no}, ${100 - y} percent.`}>
        <div className="y" style={{ width: `${y}%` }} />
        <div className="seam" />
      </div>
      {won ? null : (
        <div className="seats">
          <Seat bet={bet} side="yes" />
          <Seat bet={bet} side="no" />
        </div>
      )}
    </div>
  );
}
