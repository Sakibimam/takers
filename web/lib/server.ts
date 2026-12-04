import "server-only";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import type { Bet, Proof, TrailPoint } from "./types";

const ROOT = path.resolve(process.cwd(), "..");
const req = createRequire(path.join(ROOT, "package.json"));
let envLoaded = false;
/** Modules from the repo root node_modules, so server code shares one copy of web3.js with lib/. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const rootRequire = (name: string): any => req(name);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lib(name: "board" | "keeper" | "core"): any {
  if (!envLoaded) { req(path.join(ROOT, "lib", "env.cjs")); envLoaded = true; }
  return req(path.join(ROOT, "lib", name + ".cjs"));
}

/**
 * Stale-while-revalidate cache over chain reads. A value younger than ttl is served as is; an older one is
 * served at once while one background read refreshes it. Last good values persist to .cache/ so a restart
 * serves the board before the first RPC answer. Public devnet RPCs rate-limit hard; this keeps pages instant.
 */
const DIR = path.join(process.cwd(), ".cache");
type Entry<T> = { at: number; val?: T; p?: Promise<T> };
const store = new Map<string, Entry<unknown>>();
const file = (key: string) => path.join(DIR, key.replace(/[^\w.-]/g, "_") + ".json");
function fromDisk<T>(key: string): Entry<T> | undefined {
  try { const j = JSON.parse(fs.readFileSync(file(key), "utf8")); return { at: j.at, val: j.val }; } catch { return undefined; }
}
function toDisk(key: string, at: number, val: unknown) {
  try { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(file(key), JSON.stringify({ at, val })); } catch { /* cache is best effort */ }
}
function refresh<T>(key: string, fn: () => Promise<T>, e?: Entry<T>): Promise<T> {
  if (e?.p) return e.p;
  const p = fn().then(
    (val) => { const at = Date.now(); store.set(key, { at, val }); toDisk(key, at, val); return val; },
    (err) => { if (e?.val !== undefined) { store.set(key, { at: e.at, val: e.val }); return e.val; } store.delete(key); throw err; },
  );
  store.set(key, { at: e?.at ?? 0, val: e?.val, p });
  return p;
}
async function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>, waitMs = 9000): Promise<T> {
  let e = store.get(key) as Entry<T> | undefined;
  if (!e) { e = fromDisk<T>(key); if (e) store.set(key, e); }
  if (e && e.val !== undefined) {
    if (Date.now() - e.at >= ttlMs && !e.p) refresh(key, fn, e).catch(() => {});
    return e.val;
  }
  const p = refresh(key, fn, e);
  return Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error("chain read still running")), waitMs))]);
}

export const listBets = () => cached<Bet[]>("bets", 10_000, () => lib("board").listBets());
export const getBet = async (address: string): Promise<Bet | null> => {
  const hit = (await listBetsIfCached())?.find((b) => b.address === address);
  return cached<Bet | null>("bet:" + address, 10_000, () => lib("board").getBet(address), hit ? 0 : 9000).catch((e) => { if (hit) return hit; throw e; });
};
async function listBetsIfCached() {
  const e = (store.get("bets") as Entry<Bet[]> | undefined) ?? fromDisk<Bet[]>("bets");
  return e?.val;
}
export const proof = () => cached<Proof>("proof", 30_000, () => lib("board").proof(), 15000);

/** Fresh read for one bet after a transaction; falls back to the cached record when the RPC is busy. */
export async function freshBet(address: string): Promise<Bet | null> {
  const e = store.get("bet:" + address) as Entry<Bet | null> | undefined;
  const p = refresh("bet:" + address, () => lib("board").getBet(address), e ? { at: e.at, val: e.val } : undefined);
  store.delete("bets");
  const old = fromDisk<Bet[]>("bets");
  if (old) store.set("bets", { at: 0, val: old.val });
  return Promise.race([p, new Promise<Bet | null>((r) => setTimeout(() => r((e?.val as Bet | null) ?? null), 12000))]);
}
export function invalidate(address?: string) {
  const b = store.get("bets"); if (b) store.set("bets", { ...b, at: 0 });
  if (address) { const x = store.get("bet:" + address); if (x) store.set("bet:" + address, { ...x, at: 0 }); }
}

const txCache = new Map<string, TrailPoint | null>();
/**
 * YES price trail from the market's swap transactions: each swap's average fill price,
 * read from the trader's token balance changes (USDC against YES or NO), fee removed.
 */
export function trail(market: string, endTs: number, nowBps: number, startBps?: number, startTs?: number | null) {
  return cached<TrailPoint[]>("trail:" + market, 30_000, async () => {
    const core = lib("core");
    const { PublicKey } = req("@solana/web3.js");
    const conn = core.connection();
    const client = core.readClient(conn);
    const mk = new PublicKey(market);
    const yesMint = client.yesMint(mk).toBase58(), noMint = client.noMint(mk).toBase58(), usdc = core.USDC.toBase58();
    const sigs = await core.retry("sigs", () => conn.getSignaturesForAddress(mk, { limit: 120 }, "confirmed"));
    const pts: TrailPoint[] = [];
    for (const s of sigs) {
      if (s.err) continue;
      let pt = txCache.get(s.signature);
      if (pt === undefined) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const tx: any = await core.retry("tx", () => conn.getTransaction(s.signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" }));
        pt = null;
        if (tx?.meta && (tx.meta.logMessages || []).some((l: string) => /Instruction: Swap$/.test(l))) {
          const keys = tx.transaction.message.staticAccountKeys || tx.transaction.message.accountKeys;
          const signer = keys[0].toBase58();
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const sum = (arr: any[], mint: string) => (arr || []).filter((b) => b.owner === signer && b.mint === mint).reduce((a, b) => a + Number(b.uiTokenAmount.amount), 0);
          const d = (mint: string) => sum(tx.meta.postTokenBalances, mint) - sum(tx.meta.preTokenBalances, mint);
          const dU = d(usdc), dY = d(yesMint), dN = d(noMint);
          let p: number | null = null;
          if (dY !== 0 && dU !== 0) p = dU < 0 ? (-dU * 0.98) / dY : dU / 0.98 / -dY;
          else if (dN !== 0 && dU !== 0) p = 1 - (dU < 0 ? (-dU * 0.98) / dN : dU / 0.98 / -dN);
          if (p !== null && isFinite(p)) pt = { t: s.blockTime || 0, p: Math.min(0.995, Math.max(0.005, p)), sig: s.signature };
        }
        txCache.set(s.signature, pt);
      }
      if (pt) pts.push(pt);
    }
    pts.sort((a, b) => a.t - b.t);
    const out: TrailPoint[] = [];
    if (startBps && startTs) out.push({ t: startTs, p: startBps / 10000 });
    out.push(...pts);
    out.push({ t: Math.min(Math.floor(Date.now() / 1000), endTs), p: nowBps / 10000 });
    return out;
  }, 4000);
}
