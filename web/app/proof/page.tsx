import Link from "next/link";
import Refresher from "@/components/Refresher";
import { listBets, proof } from "@/lib/server";
import { acctUrl, ago, clock, short, txUrl, usd } from "@/lib/format";
import type { Proof } from "@/lib/types";

export const dynamic = "force-dynamic";
export const metadata = { title: "Proof" };
export const maxDuration = 300;

export default async function ProofPage() {
  let p: Proof | null = null;
  let err: string | null = null;
  try { p = await proof(); } catch (e) { err = e instanceof Error ? e.message : String(e); }
  const bets = await listBets().catch(() => []);
  const byMarket = new Map(bets.filter((b) => b.market).map((b) => [b.market!, b]));
  const team = new Set(p?.teamWallets ?? []);
  const age = p ? Math.max(0, Math.floor(Date.now() / 1000) - p.at) : 0;
  const asOf = p ? `Traction, read from chain at ${clock(p.at * 1000)}${age > 60 ? `, ${ago(p.at)} ago; a new full read is running` : ""}` : "Traction, read from chain";

  return (
    <main className="page">
      <span className="kicker">{asOf}</span>
      {!p || age > 60 ? <Refresher every={15000} /> : null}
      <h1 className="h1">Who actually <em>took</em> the bet</h1>
      <p className="lede" style={{ marginBottom: 32 }}>Every figure below comes from the pm-AMM program on Solana devnet: bet vault positions, swap transactions and their signers. Wallets run by the Takers team are listed at the bottom and counted apart.</p>

      {p ? (
        <>
          <div className="stats">
            <div className="stat"><div className="v">{p.bets}</div><div className="l">bets opened, <b>{p.settled}</b> settled</div></div>
            <div className="stat"><div className="v">{p.committersOutside}</div><div className="l">outside wallets staked a side, of <b>{p.committers}</b></div></div>
            <div className="stat"><div className="v">{p.swapSignersOutside}</div><div className="l">outside wallets traded, of <b>{p.swapSigners}</b></div></div>
            <div className="stat"><div className="v">{p.trades}</div><div className="l">trades, <b>{p.tradesOutside}</b> from outside wallets</div></div>
            <div className="stat"><div className="v">{usd(p.volumeUsdc, 0)}</div><div className="l">mUSDC traded, <b>{usd(p.committedUsdc, 0)}</b> staked in pots</div></div>
            <div className="stat"><div className="v">{usd(p.feesUsdc, 2)}</div><div className="l">mUSDC in fees, half paid back into the pots</div></div>
          </div>

          <section style={{ marginTop: 48 }}>
            <span className="kicker">Latest trades</span>
            {p.recent.length ? (
              <div style={{ overflowX: "auto" }}>
                <table className="tbl">
                  <thead><tr><th>When</th><th>Bet</th><th>Wallet</th><th>Side</th><th className="num">mUSDC</th><th className="num">Tx</th></tr></thead>
                  <tbody>
                    {p.recent.map((t) => {
                      const b = t.market ? byMarket.get(t.market) : undefined;
                      return (
                        <tr key={t.sig}>
                          <td className="mono">{ago(t.time)}</td>
                          <td>{b ? <Link className="link" href={`/b/${b.address}`}>{b.name}</Link> : short(t.market || "", 5)}</td>
                          <td><a className="link mono" href={acctUrl(t.signer)} target="_blank" rel="noreferrer">{short(t.signer)}</a> <span className={"tag " + (team.has(t.signer) ? "team" : "out")}>{team.has(t.signer) ? "team" : "outside"}</span></td>
                          <td><span className={"tag " + (t.buy ? "buy" : "sell")}>{t.buy ? "buy" : "sell"}</span></td>
                          <td className="num">{usd(t.usdc)}</td>
                          <td className="num"><a className="link mono" href={txUrl(t.sig)} target="_blank" rel="noreferrer">{short(t.sig, 4)}</a></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty"><span className="big">The first trade lands here</span><p>Each swap on a Takers market shows up with its signer and transaction as soon as it confirms.</p><Link className="btn sm" href="/">Open the board</Link></div>
            )}
          </section>

          <section style={{ marginTop: 48 }}>
            <span className="kicker">Team wallets, excluded from the outside counts</span>
            <div style={{ marginTop: 8, maxWidth: 640 }}>
              {p.teamWallets.map((w) => (
                <div className="addr" key={w}><span>{w === p!.teamWallets[p!.teamWallets.length - 1] ? "Keeper and resolver" : "Team"}</span><a className="link mono" href={acctUrl(w)} target="_blank" rel="noreferrer">{short(w, 8)}</a></div>
              ))}
            </div>
          </section>
        </>
      ) : (
        <div className="empty"><span className="big">The chain is slow to answer</span><p>{err}</p><Link className="btn ghost sm" href="/proof">Read again</Link></div>
      )}
    </main>
  );
}
