"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { mapAnchorError, type MarketAccount } from "@pm-amm/sdk";
import { swapWithGuard } from "@/lib/simulate";
import { estimateSwapOutput, i80f48ToNumber, priceFromReserves } from "@pm-amm/sdk/math";
import { useTakersWallet, sigB58 } from "./WalletProvider";
import { corners, sideLabel, txUrl, usd } from "@/lib/format";
import NeedsSol from "./NeedsSol";
import type { Bet } from "@/lib/types";
import TEAM from "../../proof/team-wallets.json";

const TEAM_WALLETS = new Set<string>(TEAM);
type Side = "yes" | "no";
const SETTLE_TEXT: Record<Bet["src"], string> = {
  pyth: "The keeper takes the opening price of the first Coinbase 1-minute candle at or after the deadline, checks it against the Pyth feed on Solana, writes both readings into the resolve transaction and settles the pot.",
  espn: "The keeper reads the ESPN final score, writes it into the resolve transaction and settles the pot.",
  rpc: "The keeper reads the count from Solana RPC, writes it into the resolve transaction and settles the pot.",
  judge: "",
};
type Msg = { kind: "ok" | "err" | "wait"; text: string; sig?: string } | null;
interface Pos { stakeYes: number; stakeNo: number; yes: number; no: number; yesRaw: bigint; noRaw: bigint }

function errText(e: unknown) {
  const m = mapAnchorError(e);
  if (m) return m.msg ? `${m.name}: ${m.msg}` : m.name;
  const s = e instanceof Error ? e.message : String(e);
  if (/insufficient (funds|lamports)/i.test(s)) return "Not enough devnet SOL or mUSDC in this wallet. Top it up from the wallet menu.";
  if (/User rejected/i.test(s)) return "Signature declined in the wallet.";
  return s.split("\n")[0].slice(0, 220);
}

function marketState(m: MarketAccount, endTs: number) {
  const now = Math.floor(Date.now() / 1000);
  const x = i80f48ToNumber(m.reserveYes), y = i80f48ToNumber(m.reserveNo);
  const lEff = i80f48ToNumber(m.lZero) * Math.sqrt(Math.max(endTs - now, 1));
  // Reserves are a snapshot from the last accrual: size swap quotes with the liquidity of that moment, not of now.
  const lEffQuote = i80f48ToNumber(m.lZero) * Math.sqrt(Math.max(endTs - Number(m.lastAccrualTs.toString()), 1));
  return { x, y, lEff, lEffQuote, price: priceFromReserves(x, y, lEff) };
}

export default function TradePanel({ bet, onBet, onPrice }: { bet: Bet; onBet: (b: Bet) => void; onPrice?: (bps: number, at: number) => void }) {
  const w = useTakersWallet();
  const c = corners(bet);
  const name = (s: Side) => sideLabel(bet, s);
  const up = (s: Side) => s.toUpperCase();
  const [side, setSide] = useState<Side>("yes");
  const [mode, setMode] = useState<"buy" | "sell">("buy");
  // Small by default: a vault pool is as deep as its pot, so a large first buy walks the price a long way.
  const [amount, setAmount] = useState(bet.phase === "live" ? "2" : "10");
  // "Take this side" links arrive as ?side=yes|no.
  useEffect(() => {
    const s = new URLSearchParams(window.location.search).get("side");
    if (s !== "yes" && s !== "no") return;
    setSide(s);
    const other = s === "yes" ? bet.noTotal : bet.yesTotal, mine = s === "yes" ? bet.yesTotal : bet.noTotal;
    const p = (s === "yes" ? bet.priceBps : 10000 - bet.priceBps) / 10000;
    // An empty seat is pre-filled with the stake that matches the other side at the opening odds.
    if (bet.phase === "opening" && mine === 0 && other > 0 && p > 0 && p < 1) setAmount(String(Math.max(1, Math.round((other * p / (1 - p)) * 100) / 100)));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [market, setMarket] = useState<MarketAccount | null>(null);
  const [pos, setPos] = useState<Pos | null>(null);
  const vault = useMemo(() => new PublicKey(bet.address), [bet.address]);
  const marketPk = useMemo(() => (bet.market ? new PublicKey(bet.market) : null), [bet.market]);

  const load = useCallback(async () => {
    if (!w.client) return;
    const [m, p] = await Promise.all([
      marketPk ? w.client.fetchMarket(marketPk).catch(() => null) : Promise.resolve(null),
      (async (): Promise<Pos | null> => {
        if (!w.publicKey) return null;
        const owner = w.publicKey;
        const bp = bet.kind === "bet" ? await w.client!.fetchBetPosition(vault, owner).catch(() => null) : null;
        let yes = 0, no = 0, yesRaw = BigInt(0), noRaw = BigInt(0);
        if (marketPk) {
          const bal = (mint: PublicKey) => w.connection.getTokenAccountBalance(getAssociatedTokenAddressSync(mint, owner)).then((b) => b.value).catch(() => null);
          const [a, b] = await Promise.all([bal(w.client!.yesMint(marketPk)), bal(w.client!.noMint(marketPk))]);
          if (a) { yes = Number(a.uiAmount ?? 0); yesRaw = BigInt(a.amount); }
          if (b) { no = Number(b.uiAmount ?? 0); noRaw = BigInt(b.amount); }
        }
        return { stakeYes: bp ? Number(bp.yesAmount.toString()) / 1e6 : 0, stakeNo: bp ? Number(bp.noAmount.toString()) / 1e6 : 0, yes, no, yesRaw, noRaw };
      })(),
    ]);
    setMarket(m);
    setPos(p);
    if (m && onPrice) onPrice(Math.round(marketState(m, bet.endTs).price * 10000), Date.now());
    return m;
  }, [w.client, w.publicKey, w.connection, marketPk, vault, bet.kind, bet.endTs, onPrice]);

  // The pool is re-read every 8 s so the odds on the page track every trade, not just this wallet's.
  useEffect(() => { load(); const t = setInterval(load, 8000); return () => clearInterval(t); }, [load]);

  const after = useCallback(async (sig: string, text: string) => {
    setMsg({ kind: "ok", text, sig });
    const m = await load();
    await w.refresh();
    const fresh = await fetch(`/api/bets/${bet.address}?fresh=1`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const next: Bet = fresh ?? { ...bet };
    if (m && bet.market) next.priceBps = Math.round(marketState(m, bet.endTs).price * 10000);
    onBet(next);
  }, [load, w, bet, onBet]);

  const run = async (label: string, fn: () => Promise<string>, done: string) => {
    if (!w.client) return;
    setBusy(true);
    setMsg({ kind: "wait", text: label });
    try {
      const sig = await fn();
      await after(sig, done);
    } catch (e) {
      setMsg({ kind: "err", text: errText(e) });
    } finally {
      setBusy(false);
    }
  };

  const amt = Math.max(0, Number(amount) || 0);
  const ready = w.status === "ready" && !!w.client && !busy;
  const bal = w.balances?.usdc ?? 0;

  // ---- quotes ----
  const st = market ? marketState(market, bet.endTs) : null;
  const quote = useMemo(() => {
    if (!st || amt <= 0) return null;
    if (mode === "buy") {
      const est = estimateSwapOutput(st.x, st.y, st.lEffQuote, amt * 1e6 * 0.98, side);
      const shares = est.output / 1e6;
      return { shares, avg: shares > 0 ? amt / shares : 0, after: est.priceAfter, minOut: Math.floor(est.output * 0.99), fee: amt * 0.02, out: shares };
    }
    const est = estimateSwapOutput(st.x, st.y, st.lEffQuote, amt * 1e6, side === "yes" ? "no" : "yes");
    const usdcOut = (est.output * 0.98) / 1e6;
    return { shares: amt, avg: amt > 0 ? usdcOut / amt : 0, after: est.priceAfter, minOut: Math.floor(est.output * 0.98 * 0.99), fee: (est.output * 0.02) / 1e6, out: usdcOut };
  }, [st, amt, mode, side]);

  const held = pos ? (side === "yes" ? pos.yes : pos.no) : 0;
  const stake = pos ? pos.stakeYes + pos.stakeNo : 0;

  const Picker = (
    <div className="seg" role="group" aria-label="Side">
      {(["yes", "no"] as Side[]).map((s) => (
        <button key={s} data-side={s} aria-pressed={side === s} onClick={() => setSide(s)}>
          <span className="seg-side">{up(s)}</span>
          <span className="seg-what">{c[s]}</span>
        </button>
      ))}
    </div>
  );
  const Amount = (unit: string, max?: number) => (
    <div className="field">
      <label htmlFor="amt"><span>{unit === "mUSDC" ? "Stake" : "Shares to sell"}</span><span className="mono">{max !== undefined ? `max ${usd(max)}` : ""}</span></label>
      <div className="amount">
        <input id="amt" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} aria-label="Amount" />
        <span>{unit}</span>
      </div>
      <div className="quick">
        {(unit === "mUSDC" ? [1, 2, 5, 10] : []).map((v) => <button key={v} onClick={() => setAmount(String(v))}>{v}</button>)}
        {max !== undefined && max > 0 ? <button onClick={() => setAmount(String(Math.floor(max * 1e6) / 1e6))}>max</button> : null}
      </div>
    </div>
  );
  const Status = msg ? (
    <div className={"note " + (msg.kind === "ok" ? "win" : msg.kind === "err" ? "loss" : "")} role="status">
      {msg.text}
      {msg.sig ? <> · <a className="link mono" href={txUrl(msg.sig)} target="_blank" rel="noreferrer">view transaction</a></> : null}
    </div>
  ) : null;
  const Position = pos && (stake > 0 || pos.yes > 0 || pos.no > 0) ? (
    <dl className="ledger">
      {pos.stakeYes > 0 ? <div><dt>Your stake on YES</dt><dd>{usd(pos.stakeYes)} mUSDC</dd></div> : null}
      {pos.stakeNo > 0 ? <div><dt>Your stake on NO</dt><dd>{usd(pos.stakeNo)} mUSDC</dd></div> : null}
      {pos.yes > 0 ? <div><dt>YES shares</dt><dd>{usd(pos.yes)}{st ? <> · {usd(pos.yes * st.price)} now</> : null}</dd></div> : null}
      {pos.no > 0 ? <div><dt>NO shares</dt><dd>{usd(pos.no)}{st ? <> · {usd(pos.no * (1 - st.price))} now</> : null}</dd></div> : null}
    </dl>
  ) : null;
  const walletLine = (
    <div className="txline" style={{ marginTop: 0, marginBottom: 12, color: "var(--ink-2)" }}>
      {w.status === "ready" ? <>Wallet holds <b className="mono" style={{ color: "var(--ink)" }}>{usd(bal)} mUSDC</b></> : w.status === "nosol" && w.publicKey ? <NeedsSol address={w.publicKey.toBase58()} usdc={bal} /> : w.status === "error" ? <span className="err">{w.error}</span> : <>Setting up your devnet wallet with mUSDC and SOL</>}
    </div>
  );

  // ---- phases ----
  if (bet.phase === "opening") {
    const total = bet.yesTotal + bet.noTotal;
    const sideTotal = side === "yes" ? bet.yesTotal : bet.noTotal;
    const newYes = (bet.yesTotal + (side === "yes" ? amt : 0)) / (total + amt || 1);
    const payout = amt > 0 ? (amt / (sideTotal + amt)) * (total + amt) : 0;
    return (
      <div className="panel" id="trade">
        <h3>Back a side</h3>
        {walletLine}
        {Picker}
        {Amount("mUSDC", bal)}
        <dl className="ledger">
          <div><dt>Odds after your stake</dt><dd>{Math.round(newYes * 100)}% YES · {Math.round((1 - newYes) * 100)}% NO</dd></div>
          <div><dt>If {up(side)} wins at these stakes</dt><dd className="big win">{usd(payout)} mUSDC</dd></div>
          <div><dt>Stakes close</dt><dd>{bet.commitEndTs ? new Date(bet.commitEndTs * 1000).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC" : ""}</dd></div>
        </dl>
        <button className={"btn block " + (side === "yes" ? "signal" : "")} disabled={!ready || amt < 1 || amt > bal}
          onClick={() => run("Committing your stake", () => w.client!.send.betCommit(vault, side, amt), `You backed ${up(side)}, ${c[side]}, with ${usd(amt)} mUSDC.`)}>
          Back {name(side)}
        </button>
        {amt > 0 && amt < 1 ? <p className="err">The minimum stake is 1 mUSDC.</p> : null}
        <p style={{ fontSize: 13, color: "var(--ink-2)", marginBottom: 0 }}>Winners split the whole pot pro rata to stake. Half the pot opens as a market when stakes close, and the creator half of every trading fee flows back into the pot.</p>
        {Status}
        {Position}
      </div>
    );
  }

  if (bet.phase === "launching") {
    return (
      <div className="panel">
        <h3>Opening the market</h3>
        <p style={{ margin: 0 }}>Stakes are in. The keeper launches the market at the agreed odds within a minute; trading opens here as soon as it lands.</p>
        {Position}
      </div>
    );
  }

  if (bet.phase === "live") {
    const max = mode === "sell" ? held : bal;
    const voidRisk = bet.src === "judge" && bet.kind === "bet";
    const isTeam = !!w.publicKey && TEAM_WALLETS.has(w.publicKey.toBase58());
    return (
      <div className="panel" id="trade">
        <h3>Trade the argument</h3>
        {walletLine}
        <div className="seg thin" role="group" aria-label="Buy or sell" style={{ marginBottom: 8 }}>
          <button aria-pressed={mode === "buy"} onClick={() => { setMode("buy"); setAmount("2"); }}>Buy</button>
          <button aria-pressed={mode === "sell"} onClick={() => { setMode("sell"); setAmount(held ? String(Math.floor(held * 100) / 100) : "0"); }}>Sell</button>
        </div>
        {Picker}
        {Amount(mode === "buy" ? "mUSDC" : "shares", max)}
        {quote ? (
          <dl className="ledger">
            {mode === "buy" ? (
              <>
                <div><dt>You receive</dt><dd className="big">{usd(quote.shares)} shares</dd></div>
                <div><dt>Average price</dt><dd>{usd(quote.avg * 100, 1)}¢</dd></div>
                <div><dt>If {up(side)} is right</dt><dd className="win">{usd(quote.shares)} mUSDC</dd></div>
              </>
            ) : (
              <>
                <div><dt>You receive</dt><dd className="big">{usd(quote.out)} mUSDC</dd></div>
                <div><dt>Average price</dt><dd>{usd(quote.avg * 100, 1)}¢</dd></div>
              </>
            )}
            <div><dt>YES pool price now</dt><dd>{usd(bet.priceBps / 100, 1)}%</dd></div>
            <div><dt>YES price after your {mode}</dt><dd>{usd(quote.after * 100, 1)}%</dd></div>
            <div><dt>Fee 2%, half to the pot</dt><dd>{usd(quote.fee, 3)} mUSDC</dd></div>
            <div><dt>Slippage guard</dt><dd>1%</dd></div>
          </dl>
        ) : <p style={{ color: "var(--ink-2)", fontSize: 14 }}>{market ? "Enter an amount for a quote." : "Reading the pool from chain."}</p>}
        {voidRisk && mode === "buy" ? (
          <div className="note warn">This bet settles by concession or a named arbiter. If nobody rules before the grace window ends the pot is voided: the two bettors get their stakes back and shares bought here pay nothing.</div>
        ) : null}
        <button className={"btn block " + (side === "yes" ? "signal" : "")}
          disabled={isTeam || !ready || !quote || amt <= 0 || amt > max + 1e-9 || !marketPk}
          onClick={() => {
            const raw = mode === "buy" ? Math.floor(amt * 1e6) : Number(BigInt(Math.floor(amt * 1e6)) > (side === "yes" ? pos!.yesRaw : pos!.noRaw) ? (side === "yes" ? pos!.yesRaw : pos!.noRaw) : BigInt(Math.floor(amt * 1e6)));
            const dir = mode === "buy" ? (side === "yes" ? "usdcToYes" : "usdcToNo") : side === "yes" ? "yesToUsdc" : "noToUsdc";
            run(mode === "buy" ? "Buying" : "Selling", () => swapWithGuard(w.client!, w.client!.connection, marketPk!, dir as "usdcToYes" | "usdcToNo" | "yesToUsdc" | "noToUsdc", raw, quote!.minOut),
              mode === "buy" ? `Bought ${usd(quote!.shares)} ${up(side)} shares.` : `Sold for ${usd(quote!.out)} mUSDC.`);
          }}>
          {mode === "buy" ? `Buy ${name(side)}` : `Sell ${usd(amt)} ${up(side)} shares`}
        </button>
        {isTeam ? <p className="err">This is a Takers team wallet. Team wallets never trade a live bet.</p> : null}
        {bet.model ? <p style={{ fontSize: 13, color: "var(--ink-2)", marginBottom: 0 }}>The house market maker trades the pool back to the source model, so the board tracks {bet.src === "espn" ? "ESPN" : "Coinbase"} and your shares keep the price you paid.</p> : null}
        {Status}
        {Position}
      </div>
    );
  }

  // ---- after the deadline ----
  const won = bet.winningSide === 1 ? "yes" : bet.winningSide === 2 ? "no" : null;
  const winTokens = pos && won ? (won === "yes" ? pos.yes : pos.no) : 0;
  const myStakeWin = pos && won ? (won === "yes" ? pos.stakeYes : pos.stakeNo) : 0;
  const winTotal = won === "yes" ? bet.yesTotal : bet.noTotal;
  const potShare = bet.voided ? (stake / (bet.yesTotal + bet.noTotal || 1)) * (bet.payoutPool ?? 0) : winTotal > 0 ? (myStakeWin / winTotal) * (bet.payoutPool ?? 0) : 0;

  const concede = async (s: Side) => {
    if (!w.signMessage || !w.publicKey) return;
    const message = `takers:concede:${bet.address}:${s}:${bet.endTs}`;
    setBusy(true);
    setMsg({ kind: "wait", text: "Sign the concession in your wallet" });
    try {
      const sig = await w.signMessage(new TextEncoder().encode(message));
      const r = await fetch("/api/concede", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ vault: bet.address, side: s, wallet: w.publicKey.toBase58(), signatureB58: sigB58(sig), message }) }).then((x) => x.json());
      if (!r.ok) throw new Error(r.error || "concession rejected");
      await after(r.resolveSig || r.settleSig || "", `Conceded. ${up(s === "yes" ? "no" : "yes")} wins and the pot is settled.`);
    } catch (e) {
      setMsg({ kind: "err", text: errText(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel">
      <h3>{bet.phase === "settled" || bet.phase === "void" ? "Collect" : bet.phase === "refund" ? "Refunds" : "Awaiting the result"}</h3>
      {bet.phase === "ended" && bet.src !== "judge" ? <p style={{ marginTop: 0 }}>The deadline has passed. {SETTLE_TEXT[bet.src]}</p> : null}
      {bet.phase === "ended" && bet.src === "judge" ? (
        <>
          <p style={{ marginTop: 0 }}>This one settles by concession. A wallet holding at least half of a side&rsquo;s stake can concede, and the other side takes the pot at once. Without a concession the named arbiter rules.</p>
          {pos && pos.stakeYes > 0 ? <button className="btn ghost block" disabled={busy} onClick={() => concede("yes")}>Concede to {name("no")}</button> : null}
          {pos && pos.stakeNo > 0 ? <button className="btn ghost block" style={{ marginTop: 8 }} disabled={busy} onClick={() => concede("no")}>Concede to {name("yes")}</button> : null}
          {pos && stake === 0 ? <p style={{ fontSize: 13, color: "var(--ink-2)" }}>Only the two staked sides can concede.</p> : null}
        </>
      ) : null}
      {(bet.phase === "settled" || bet.phase === "void") && bet.kind === "bet" ? (
        stake > 0 ? (
          <>
            <dl className="ledger"><div><dt>{bet.voided ? "Your refund" : "Your share of the pot"}</dt><dd className={"big " + (potShare > 0 ? "win" : "")}>{usd(potShare)} mUSDC</dd></div></dl>
            <button className="btn block signal" disabled={!ready} onClick={() => run("Claiming", () => w.client!.send.claimBet(vault), bet.voided ? "Refund claimed." : "Pot share claimed.")}>
              {bet.voided ? "Claim refund" : potShare > 0 ? "Claim winnings" : "Close my position"}
            </button>
          </>
        ) : null
      ) : null}
      {bet.phase === "refund" ? (
        stake > 0 ? <button className="btn block signal" disabled={!ready} onClick={() => run("Refunding", () => w.client!.send.refundBet(vault), "Stake refunded.")}>Refund my {usd(stake)} mUSDC</button> : <p>Stakes on this bet are refundable to the wallets that placed them.</p>
      ) : null}
      {(bet.phase === "settled" || bet.phase === "resolved") && marketPk && winTokens > 0 ? (
        <>
          <dl className="ledger"><div><dt>Winning shares</dt><dd className="big win">{usd(winTokens)} mUSDC</dd></div></dl>
          <button className="btn block signal" style={{ marginTop: 8 }} disabled={!ready} onClick={() => run("Claiming", () => w.client!.send.claimWinnings(marketPk), "Winnings claimed.")}>Claim {usd(winTokens)} mUSDC</button>
        </>
      ) : null}
      {bet.phase === "void" && pos && (pos.yes > 0 || pos.no > 0) ? <div className="note warn">The pot was voided with no outcome, so single-side shares from the market pay nothing.</div> : null}
      {(bet.phase === "settled" || bet.phase === "resolved") && pos && stake === 0 && winTokens === 0 ? <p style={{ fontSize: 14, color: "var(--ink-2)" }}>This wallet has nothing to collect here. Winners claim with the wallet that staked or traded.</p> : null}
      {Status}
      {Position}
    </div>
  );
}
