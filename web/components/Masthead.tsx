"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useTakersWallet } from "./WalletProvider";
import NeedsSol from "./NeedsSol";
import { acctUrl, short, usd } from "@/lib/format";

function WalletChip() {
  const w = useTakersWallet();
  const adapter = useWallet();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const off = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", off);
    return () => document.removeEventListener("mousedown", off);
  }, []);
  const label =
    w.status === "funding" ? "Funding wallet" :
    w.status === "loading" ? "Reading wallet" :
    w.status === "error" ? "Funding failed" :
    w.status === "nosol" ? "Needs devnet SOL" :
    w.balances ? `${usd(w.balances.usdc)} mUSDC` : "Wallet";
  const installed = adapter.wallets.filter((x) => x.readyState === "Installed" || x.readyState === "Loadable");
  return (
    <div className="wallet-menu" ref={ref}>
      <button className="wallet" onClick={() => setOpen((o) => !o)} aria-expanded={open} style={{ cursor: "pointer", fontFamily: "inherit", color: "inherit" }}>
        <span className="dot" data-s={w.status} />
        <span className="bal">{label}</span>
        {w.publicKey ? <span className="who">{short(w.publicKey.toBase58())}</span> : null}
      </button>
      {open ? (
        <div className="wallet-pop" role="dialog" aria-label="Wallet">
          <h4>{w.mode === "burner" ? "Instant devnet wallet" : (adapter.wallet?.adapter.name ?? "Wallet") + " on devnet"}</h4>
          {w.publicKey ? (
            <a className="link mono" href={acctUrl(w.publicKey.toBase58())} target="_blank" rel="noreferrer">{short(w.publicKey.toBase58(), 6)}</a>
          ) : null}
          <dl className="ledger" style={{ margin: 0 }}>
            <div><dt>mUSDC</dt><dd>{w.balances ? usd(w.balances.usdc) : "..."}</dd></div>
            <div><dt>SOL for fees</dt><dd>{w.balances ? w.balances.sol.toFixed(4) : "..."}</dd></div>
          </dl>
          {w.error ? <p className="err" style={{ margin: 0 }}>{w.error}</p> : null}
          {w.status === "nosol" && w.publicKey ? <NeedsSol address={w.publicKey.toBase58()} usdc={w.balances?.usdc ?? 0} /> : null}
          <button className="btn sm ghost" onClick={() => w.fund()} disabled={w.status === "funding"}>
            {w.status === "funding" ? "Funding" : "Top up 1,000 mUSDC"}
          </button>
          {w.mode === "burner" ? (
            installed.length ? (
              installed.map((x) => (
                <button key={x.adapter.name} className="btn sm ghost" onClick={async () => { adapter.select(x.adapter.name); setOpen(false); }}>
                  Use {x.adapter.name}
                </button>
              ))
            ) : (
              <p style={{ margin: 0, fontSize: 13, color: "var(--ink-2)" }}>This wallet lives in your browser and signs without popups. Phantom or Solflare on devnet connect here when installed.</p>
            )
          ) : (
            <button className="btn sm ghost" onClick={() => adapter.disconnect()}>Back to the instant wallet</button>
          )}
        </div>
      ) : null}
    </div>
  );
}

export default function Masthead() {
  const path = usePathname();
  const cur = (p: string) => (p === "/" ? path === "/" || path.startsWith("/b/") : path.startsWith(p)) ? "page" : undefined;
  return (
    <header className="mast">
      <div className="mast-in">
        <Link href="/" className="wordmark" aria-label="Takers, home">Takers<i>?</i></Link>
        <nav className="nav" aria-label="Main">
          <Link href="/" aria-current={cur("/")}>Board</Link>
          <Link href="/new" aria-current={cur("/new")}>Start a bet</Link>
          <Link href="/proof" aria-current={cur("/proof")}>Proof</Link>
          <Link href="/stats" aria-current={cur("/stats")}>Stats</Link>
        </nav>
        <WalletChip />
      </div>
    </header>
  );
}
