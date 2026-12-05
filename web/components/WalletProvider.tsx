"use client";
import "@/lib/polyfill";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { ConnectionProvider, WalletProvider, useAnchorWallet, useWallet } from "@solana/wallet-adapter-react";
import type { PmAmmClient } from "@pm-amm/sdk";
import nacl from "tweetnacl";
import bs58 from "bs58";
import { DEVNET, LOW, patientFetch, clientFor, exportBurner, fundWallet, getBalances, importBurner, keypairWallet, loadOrCreateBurner, type Balances } from "@/lib/burner";

export type Status = "loading" | "funding" | "ready" | "nosol" | "error";
interface Ctx {
  mode: "burner" | "wallet";
  publicKey: PublicKey | null;
  client: PmAmmClient | null;
  connection: Connection;
  balances: Balances | null;
  status: Status;
  error: string | null;
  refresh: () => Promise<void>;
  fund: (needUsdc?: boolean) => Promise<void>;
  signMessage: ((msg: Uint8Array) => Promise<Uint8Array>) | null;
  exportKey: () => string | null;
  importKey: (s: string) => void;
}
const C = createContext<Ctx | null>(null);
export const useTakersWallet = () => {
  const c = useContext(C);
  if (!c) throw new Error("useTakersWallet outside provider");
  return c;
};

function Inner({ children }: { children: ReactNode }) {
  const connection = useMemo(() => new Connection(DEVNET.rpc, { commitment: "confirmed", wsEndpoint: DEVNET.ws, fetch: patientFetch, disableRetryOnRateLimit: true }), []);
  const adapter = useWallet();
  const anchorWallet = useAnchorWallet();
  const [kp, setKp] = useState<Keypair | null>(null);
  const [balances, setBalances] = useState<Balances | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setKp(loadOrCreateBurner()), []);
  const mode: Ctx["mode"] = adapter.connected && anchorWallet ? "wallet" : "burner";
  const publicKey = useMemo(() => (mode === "wallet" ? anchorWallet!.publicKey : kp?.publicKey ?? null), [mode, anchorWallet, kp]);
  const client = useMemo(() => {
    if (mode === "wallet" && anchorWallet) return clientFor(connection, anchorWallet);
    return kp ? clientFor(connection, keypairWallet(kp)) : null;
  }, [mode, anchorWallet, kp, connection]);

  const refresh = useCallback(async () => {
    if (publicKey) setBalances(await getBalances(connection, publicKey).catch(() => null));
  }, [connection, publicKey]);

  const fund = useCallback(async (needUsdc = true) => {
    if (!publicKey) return;
    setStatus("funding");
    const r = await fundWallet(connection, publicKey, needUsdc);
    const b = await getBalances(connection, publicKey).catch(() => null);
    setBalances(b);
    if (!b || (!r.funded && b.usdc < LOW.usdc)) { setError(r.funded ? "could not read the wallet balance" : r.reason); setStatus("error"); }
    else if (b.sol < LOW.sol) { setError(null); setStatus("nosol"); }
    else { setError(null); setStatus("ready"); }
  }, [connection, publicKey]);

  useEffect(() => {
    if (!publicKey) return;
    let off = false;
    (async () => {
      setStatus("loading");
      const b = await getBalances(connection, publicKey).catch(() => null);
      if (off) return;
      setBalances(b);
      if (mode === "burner" && (!b || b.sol < LOW.sol || b.usdc < LOW.usdc)) await fund(!b || b.usdc < LOW.usdc);
      else setStatus(b && b.sol < LOW.sol ? "nosol" : "ready");
    })();
    return () => { off = true; };
  }, [connection, publicKey, mode, fund]);

  // A wallet waiting on devnet SOL: re-read until it lands, then unlock trading.
  useEffect(() => {
    if (status !== "nosol" || !publicKey) return;
    const t = setInterval(async () => {
      const b = await getBalances(connection, publicKey).catch(() => null);
      if (!b) return;
      setBalances(b);
      if (b.sol >= LOW.sol) { if (mode === "burner" && b.usdc < LOW.usdc) fund(); else setStatus("ready"); }
    }, 8000);
    return () => clearInterval(t);
  }, [status, publicKey, connection, mode, fund]);

  const signMessage = useMemo(() => {
    if (mode === "wallet") return adapter.signMessage ?? null;
    if (!kp) return null;
    return async (msg: Uint8Array) => nacl.sign.detached(msg, kp.secretKey);
  }, [mode, adapter.signMessage, kp]);

  const value: Ctx = {
    mode, publicKey, client, connection, balances, status, error, refresh, fund, signMessage,
    exportKey: exportBurner,
    importKey: (s: string) => setKp(importBurner(s)),
  };
  return <C.Provider value={value}>{children}</C.Provider>;
}

export default function Providers({ children }: { children: ReactNode }) {
  return (
    <ConnectionProvider endpoint={DEVNET.rpc} config={{ commitment: "confirmed", wsEndpoint: DEVNET.ws, fetch: patientFetch, disableRetryOnRateLimit: true }}>
      <WalletProvider wallets={[]} autoConnect>
        <Inner>{children}</Inner>
      </WalletProvider>
    </ConnectionProvider>
  );
}

export const sigB58 = (u8: Uint8Array) => bs58.encode(u8);
