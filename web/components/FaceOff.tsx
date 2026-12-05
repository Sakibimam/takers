import Avatar from "./Avatar";
import { corners, outcomes, party, pct, type Mark, type Side } from "@/lib/format";
import type { Bet } from "@/lib/types";

/** A side nobody holds is drawn as what it wins on: the price level crossed up or down, or the team plate. */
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

/** The product: two corners, one number, a bar split at the odds. A corner is a person when one took the side, otherwise the outcome itself. */
export default function FaceOff({ bet, big = false }: { bet: Bet; big?: boolean }) {
  const c = corners(bet);
  const o = outcomes(bet);
  const y = Math.min(99, Math.max(1, pct(bet.priceBps)));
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
          <span className="odds">{odds}<small>%</small></span>
          <span className={who ? "handle" : "handle outcome"} title={c[s]}>{c[s]}</span>
          <span className="says">{who ? `${S} · ${o[s].title}` : bet[s] === "open" ? `${S} · open seat` : `${S} · ${o[s].tag}`}</span>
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
      <div className="bar" role="img" aria-label={`YES, ${c.yes}, ${y} percent. NO, ${c.no}, ${100 - y} percent.`}>
        <div className="y" style={{ width: `${y}%` }} />
        <div className="seam" />
      </div>
    </div>
  );
}
