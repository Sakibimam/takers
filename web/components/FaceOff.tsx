import Avatar from "./Avatar";
import { corners, isOpen, pct } from "@/lib/format";
import type { Bet } from "@/lib/types";

/** The product: two people, one number, a bar split at the odds. */
export default function FaceOff({ bet, big = false }: { bet: Bet; big?: boolean }) {
  const c = corners(bet);
  const y = Math.min(99, Math.max(1, pct(bet.priceBps)));
  const avatarFor = (h: string | null) => (bet.parent && h && h.replace(/^@/, "").toLowerCase() === bet.parent.author.toLowerCase() ? bet.parent.avatar : null);
  const size = big ? 64 : 36;
  return (
    <div className={"faceoff" + (big ? " big" : "")}>
      <div className="corners">
        <div className="corner yes">
          <Avatar handle={isOpen(bet.yes) ? null : bet.yes} src={avatarFor(bet.yes)} size={size} side="yes" />
          <div className="name">
            <span className="odds">{y}<small>%</small></span>
            <span className="handle" title={c.yes}>{c.yes}</span>
            <span className="says">says yes</span>
          </div>
        </div>
        <div className="vs" aria-hidden="true">VS</div>
        <div className="corner no">
          <Avatar handle={isOpen(bet.no) ? null : bet.no} src={avatarFor(bet.no)} size={size} side="no" />
          <div className="name">
            <span className="odds">{100 - y}<small>%</small></span>
            <span className="handle" title={c.no}>{c.no}</span>
            <span className="says">says no</span>
          </div>
        </div>
      </div>
      <div className="bar" role="img" aria-label={`${c.yes} ${y} percent, ${c.no} ${100 - y} percent`}>
        <div className="y" style={{ width: `${y}%` }} />
        <div className="seam" />
      </div>
    </div>
  );
}
