"use client";
import { useState } from "react";

/** Shown when a wallet holds mUSDC but no devnet SOL to pay fees: says so, and hands over the address to fund. */
export default function NeedsSol({ address, usdc }: { address: string; usdc: number }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(address).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div className="note warn" role="status" style={{ marginTop: 0 }}>
      <b>This wallet needs devnet SOL to pay fees.</b>{" "}
      {usdc > 0 ? "Its mUSDC is in. " : ""}Send about 0.05 devnet SOL to this address from{" "}
      <a className="link" href="https://faucet.solana.com" target="_blank" rel="noreferrer">faucet.solana.com</a>, or connect Phantom on devnet. Trading unlocks as soon as it lands.
      <div className="copyrow">
        <code>{address}</code>
        <button className="btn sm ghost" onClick={copy}>{copied ? "Copied" : "Copy"}</button>
      </div>
    </div>
  );
}
