/**
 * Burner wallet for Takers on devnet, from the pm-AMM burner kit. The key lives in
 * localStorage under "takers-burner"; funding goes through /api/fund (devnet SOL from
 * the Takers keeper + mUSDC from the pm-AMM faucet), with the faucet itself as fallback.
 */
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, Transaction, VersionedTransaction } from "@solana/web3.js";
import { AnchorProvider } from "@anchor-lang/core";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PmAmmClient } from "@pm-amm/sdk";
import bs58 from "bs58";

export const DEVNET = {
  rpc: process.env.NEXT_PUBLIC_RPC_URL || (typeof window !== "undefined" ? window.location.origin + "/api/rpc" : "https://api.devnet.solana.com"),
  ws: process.env.NEXT_PUBLIC_WS_URL || "wss://api.devnet.solana.com/",
  programId: new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"),
  usdcMint: new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ"),
  faucetUrl: "https://pm-amm-devnet.vercel.app/api/faucet",
};
export const STORAGE_KEY = "takers-burner";

/** fetch for web3.js Connection: rate-limited devnet nodes answer 429; back off with jitter and retry. */
export const patientFetch: typeof fetch = async (input, init) => {
  for (let i = 0; ; i++) {
    const res = await fetch(input, init);
    if (res.status !== 429 || i >= 6) return res;
    await new Promise((r) => setTimeout(r, 400 * 2 ** i + Math.random() * 300));
  }
};

export function loadOrCreateBurner(): Keypair {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved) {
    try { return Keypair.fromSecretKey(bs58.decode(saved)); } catch { /* corrupted entry: replaced below */ }
  }
  const kp = Keypair.generate();
  localStorage.setItem(STORAGE_KEY, bs58.encode(kp.secretKey));
  return kp;
}
/** A second burner for the opposing side of a bet opened from the hosted app: same funding path, its own key. */
export function loadSecondBurner(): Keypair {
  const k = "takers-burner-2", saved = localStorage.getItem(k);
  if (saved) { try { return Keypair.fromSecretKey(bs58.decode(saved)); } catch { /* replaced below */ } }
  const kp = Keypair.generate();
  localStorage.setItem(k, bs58.encode(kp.secretKey));
  return kp;
}
export const exportBurner = () => localStorage.getItem(STORAGE_KEY);
export function importBurner(secret: string): Keypair {
  const kp = Keypair.fromSecretKey(bs58.decode(secret.trim()));
  localStorage.setItem(STORAGE_KEY, bs58.encode(kp.secretKey));
  return kp;
}

export interface Balances { sol: number; usdc: number }
export async function getBalances(connection: Connection, owner: PublicKey): Promise<Balances> {
  const ata = getAssociatedTokenAddressSync(DEVNET.usdcMint, owner);
  const [lamports, usdc] = await Promise.all([
    connection.getBalance(owner),
    connection.getTokenAccountBalance(ata).then((b) => Number(b.value.uiAmount ?? 0)).catch(() => 0),
  ]);
  return { sol: lamports / LAMPORTS_PER_SOL, usdc };
}

export type FundResult = { funded: true; sol: number; usdc: number } | { funded: false; reason: string };

let keeperFunds: Promise<boolean> | null = null;
/** needUsdc false: only SOL is short, which the public faucet does not drip, so only the keeper is asked. */
export async function fundWallet(connection: Connection, owner: PublicKey, needUsdc = true): Promise<FundResult> {
  try {
    keeperFunds ??= fetch("/api/fund").then((r) => r.json()).then((j) => !!j.keeper).catch(() => false);
    let body: { sol?: number; musdc?: number; error?: string } = {};
    if (await keeperFunds) {
      const res = await fetch("/api/fund", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: owner.toBase58() }) });
      body = await res.json().catch(() => ({}));
      if (res.ok && ((body.sol ?? 0) > 0 || (body.musdc ?? 0) > 0)) return { funded: true, sol: body.sol || 0, usdc: body.musdc || 0 };
    }
    if (!needUsdc) return { funded: false, reason: "this wallet needs devnet SOL" };
    const direct = await fetch(DEVNET.faucetUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: owner.toBase58(), role: "player" }) });
    const d = await direct.json().catch(() => ({}));
    if (!direct.ok) return { funded: false, reason: d.error ?? body.error ?? `faucet ${direct.status}` };
    if (d.signature) await connection.confirmTransaction(d.signature, "confirmed");
    return { funded: true, sol: d.sol ?? 0, usdc: d.amount ?? 0 };
  } catch (e) {
    return { funded: false, reason: e instanceof Error ? e.message : String(e) };
  }
}

export const LOW = { sol: 0.003, usdc: 10 };

/** Funds any wallet from the hosted sponsor and waits until the balances can pay for a stake. */
export async function fundAndWait(connection: Connection, owner: PublicKey, needUsdc: number) {
  for (let i = 0; i < 12; i++) {
    const b = await getBalances(connection, owner).catch(() => null);
    if (b && b.sol >= LOW.sol && b.usdc >= needUsdc) return b;
    if (i % 4 === 0) await fundWallet(connection, owner, true);
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error("could not fund the second burner");
}

export function keypairWallet(kp: Keypair) {
  const sign = <T extends Transaction | VersionedTransaction>(tx: T): T => {
    if (tx instanceof VersionedTransaction) tx.sign([kp]);
    else tx.partialSign(kp);
    return tx;
  };
  return {
    publicKey: kp.publicKey,
    payer: kp,
    signTransaction: async <T extends Transaction | VersionedTransaction>(tx: T) => sign(tx),
    signAllTransactions: async <T extends Transaction | VersionedTransaction>(txs: T[]) => txs.map(sign),
  };
}

export function clientFor(connection: Connection, wallet: ConstructorParameters<typeof AnchorProvider>[1]): PmAmmClient {
  return PmAmmClient.fromProvider(new AnchorProvider(connection, wallet, { commitment: "confirmed" }), DEVNET.programId, DEVNET.usdcMint);
}
