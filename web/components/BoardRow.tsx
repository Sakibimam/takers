import Link from "next/link";
import Post from "./Post";
import FaceOff from "./FaceOff";
import Chip from "./Chip";
import Spark from "./Spark";
import { SRC_LABEL, pot, priceLine, proofOf, timeLeft, txUrl, usd, winner } from "@/lib/format";
import type { Bet, TrailPoint } from "@/lib/types";

export default function BoardRow({ bet, trail }: { bet: Bet; trail?: TrailPoint[] | null }) {
  const p = pot(bet);
  const win = winner(bet);
  const proof = proofOf(bet);
  const clock = bet.phase === "opening" && bet.commitEndTs ? "stakes close " + timeLeft(bet.commitEndTs).replace(" left", "") : timeLeft(bet.endTs);
  return (
    <article className="row">
      {/* The whole card opens the bet; the buttons and proof links sit above this overlay. */}
      <Link href={`/b/${bet.address}`} className="cover" aria-label={`Open the bet: ${bet.name}`} />
      {bet.parent ? <Post parent={bet.parent} /> : <p className="question">{bet.name}</p>}
      <FaceOff bet={bet} />
      {bet.parent ? (
        <div className="qline"><span className="kicker">Settles on</span><span className="q">{bet.name}</span></div>
      ) : null}
      {proof ? (
        <div className="proofline">
          <span className="kicker">Settled by</span>
          <b>{proof.reading}</b>
          {proof.url ? <a className="link" href={proof.url} target="_blank" rel="noreferrer">source reading</a> : null}
          <a className="link" href={txUrl(proof.sig)} target="_blank" rel="noreferrer">resolve transaction</a>
        </div>
      ) : bet.phase === "live" || bet.phase === "opening" ? <p className="asof">{priceLine(bet)}</p> : null}
      <div className="meta">
        <Chip phase={bet.phase} />
        {bet.kind === "bet" ? <span className="m">pot <b>{usd(p)}</b> mUSDC</span> : <span className="m">open market</span>}
        {win ? <span className="m">{win.who ? <>won by <b>{win.who}</b></> : <><b>{win.S}</b> won, {win.title}</>}</span> : <span className="m"><b>{clock}</b></span>}
        <span className="m">{SRC_LABEL[bet.src]}</span>
        {trail && trail.length > 2 ? <Spark pts={trail} /> : null}
      </div>
    </article>
  );
}
