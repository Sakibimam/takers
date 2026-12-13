import Link from "next/link";
import Refresher from "@/components/Refresher";
import { statsFresh } from "@/lib/server";
import { acctUrl, ago, clock, short, usd } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Stats" };
export const maxDuration = 300;

export default async function StatsPage() {
  let p: Awaited<ReturnType<typeof statsFresh>> | null = null;
  let err: string | null = null;
  try { p = await statsFresh(); } catch (e) { err = e instanceof Error ? e.message : String(e); }
  const out = p?.outside ?? [];
  return (
    <main className="page">
      <span className="kicker">{p ? `Read from Solana at ${clock(p.at * 1000)}, ${ago(p.at)} ago, ${p.via === "keeper" ? "published by the keeper" : "read by this page"}` : "Stats, read from Solana"}</span>
      {!p ? <Refresher every={15000} /> : null}
      <h1 className="h1">Outside wallets, <em>counted</em></h1>
      <p className="lede" style={{ marginBottom: 32 }}>Every wallet below is a signer on the pm-AMM program that is not one of the {p?.teamWallets.length ?? ""} team wallets, the keeper or the funding sponsor. Stakes come from BetCommit transactions, trades from Swap transactions.</p>
      {p ? (
        <>
          <div className="stats">
            <div className="stat"><div className="v">{out.length}</div><div className="l">outside wallets on chain</div></div>
            <div className="stat"><div className="v">{p.committersOutside}</div><div className="l">staked a side, of <b>{p.committers}</b> stakers</div></div>
            <div className="stat"><div className="v">{p.swapSignersOutside}</div><div className="l">traded, of <b>{p.swapSigners}</b> traders</div></div>
            <div className="stat"><div className="v">{p.tradesOutside}</div><div className="l">outside trades, of <b>{p.trades}</b></div></div>
            <div className="stat"><div className="v">{p.bets}</div><div className="l">bets, <b>{p.settled}</b> settled</div></div>
            <div className="stat"><div className="v">{usd(p.volumeUsdc, 0)}</div><div className="l">mUSDC traded, fees <b>{usd(p.feesUsdc, 2)}</b></div></div>
          </div>
          <section style={{ marginTop: 48 }}>
            <span className="kicker">Outside wallets</span>
            {out.length ? (
              <div style={{ overflowX: "auto" }}>
                <table className="tbl">
                  <thead><tr><th>Wallet</th><th className="num">Staked mUSDC</th><th className="num">Trades</th><th className="num">Traded mUSDC</th><th>Last trade</th></tr></thead>
                  <tbody>
                    {out.map((o) => (
                      <tr key={o.wallet}>
                        <td><a className="link mono" href={acctUrl(o.wallet)} target="_blank" rel="noreferrer">{short(o.wallet, 6)}</a></td>
                        <td className="num">{usd(o.staked)}</td>
                        <td className="num">{o.trades}</td>
                        <td className="num">{usd(o.traded)}</td>
                        <td className="mono">{o.last ? ago(o.last) : "no trade yet"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty"><span className="big">The first outside wallet lands here</span><p>Open any bet, take a side with the built-in wallet, and the signer shows up with its stake and trade as soon as it confirms.</p><Link className="btn sm" href="/">Open the board</Link></div>
            )}
          </section>
        </>
      ) : (
        <div className="empty"><span className="big">The chain is slow to answer</span><p>{err}</p><Link className="btn ghost sm" href="/stats">Read again</Link></div>
      )}
    </main>
  );
}
