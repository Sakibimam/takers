import Link from "next/link";
import Post from "./Post";
import FaceOff from "./FaceOff";
import Chip from "./Chip";
import Spark from "./Spark";
import { SRC_LABEL, pot, timeLeft, usd, winner } from "@/lib/format";
import type { Bet, TrailPoint } from "@/lib/types";

export default function BoardRow({ bet, trail }: { bet: Bet; trail?: TrailPoint[] | null }) {
  const p = pot(bet);
  const win = winner(bet);
  const clock = bet.phase === "opening" && bet.commitEndTs ? "stakes close " + timeLeft(bet.commitEndTs).replace(" left", "") : timeLeft(bet.endTs);
  return (
    <Link href={`/b/${bet.address}`} className="row">
      {bet.parent ? <Post parent={bet.parent} /> : <p className="question">{bet.name}</p>}
      <FaceOff bet={bet} />
      {bet.parent ? (
        <div className="qline"><span className="kicker">Settles on</span><span className="q">{bet.name}</span></div>
      ) : null}
      <div className="meta">
        <Chip phase={bet.phase} />
        {bet.kind === "bet" ? <span className="m">pot <b>{usd(p)}</b> mUSDC</span> : <span className="m">open market</span>}
        {win ? <span className="m">{win.who ? <>won by <b>{win.who}</b></> : <><b>{win.S}</b> won, {win.title}</>}</span> : <span className="m"><b>{clock}</b></span>}
        <span className="m">{SRC_LABEL[bet.src]}</span>
        {trail && trail.length > 2 ? <Spark pts={trail} /> : null}
      </div>
    </Link>
  );
}
