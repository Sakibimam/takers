import "server-only";
import Module, { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { after } from "next/server";
import type { Bet, Proof, TrailPoint } from "./types";

const ROOT = path.resolve(process.cwd(), "..");
const req = createRequire(path.join(ROOT, "package.json"));
let envLoaded = false;
/** Modules from the repo root node_modules, so server code shares one copy of web3.js with lib/. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const rootRequire = (name: string): any => req(name);
/**
 * rpc-websockets (under web3.js) require()s uuid, which resolves to the ESM-only uuid@14. Vercel's Node
 * runtime refuses require() of ESM, so point that one require at the CommonJS uuid@8 already in the
 * install (it exports the same v1 that rpc-websockets calls). Locally Node loads either.
 */
function cjsUuidForRpcWebsockets() {
  const store = path.join(ROOT, "node_modules", ".pnpm");
  const dir = fs.existsSync(store) ? fs.readdirSync(store).find((d) => /^uuid@(8|9|10|11)\./.test(d)) : undefined;
  if (!dir) return;
  const cjs = path.join(store, dir, "node_modules", "uuid", "dist", "index.js");
  if (!fs.existsSync(cjs)) return;
  const M = Module as unknown as { _resolveFilename: (r: string, p?: { filename?: string }, ...a: unknown[]) => string };
  const orig = M._resolveFilename;
  M._resolveFilename = function (this: unknown, r, p, ...a) {
    if (r === "uuid" && p?.filename?.includes("rpc-websockets")) return cjs;
    return orig.call(this, r, p, ...a);
  };
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lib(name: "board" | "keeper" | "core"): any {
  if (!envLoaded) { cjsUuidForRpcWebsockets(); req(path.join(ROOT, "lib", "env.cjs")); envLoaded = true; }
  return req(path.join(ROOT, "lib", name + ".cjs"));
}

/** True when this server can sponsor gas for visitor wallets: a devnet sponsor secret in the env, or the keeper key. */
export function hasSponsorKey() { return !!process.env.SPONSOR_SECRET_B64 || hasKeeperKey(); }

/** True when this server can open a visitor bet: the keeper key, or the sponsor key plus the keeper public key as resolver. */
export function canCreate() { return hasKeeperKey() || (!!process.env.SPONSOR_SECRET_B64 && !!process.env.KEEPER_PUBKEY); }

/** True when this server holds the keeper's signing key (local keeper host); a public deploy reads and relays only. */
export function hasKeeperKey() {
  lib("core");
  const p = process.env.KEEPER_KEYPAIR;
  return !!p && fs.existsSync(p);
}

/**
 * In-memory read-through cache over chain reads, no disk. A value younger than maxAge is served as is.
 * An older one triggers one shared read; the caller waits up to waitMs for it and otherwise gets the older
 * value, which carries its own read time (readAt / at) so the page states its age instead of passing it off as live.
 */
type Entry<T> = { at: number; val?: T; p?: Promise<T> };
const store = new Map<string, Entry<unknown>>();
const timeout = (ms: number) => new Promise<"timeout">((r) => setTimeout(() => r("timeout"), ms));

function start<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const e = store.get(key) as Entry<T> | undefined;
  if (e?.p) return e.p;
  const p = fn().then(
    (val) => { store.set(key, { at: Date.now(), val }); return val; },
    (err) => { const cur = store.get(key) as Entry<T> | undefined; if (cur) store.set(key, { at: cur.at, val: cur.val }); throw err; },
  );
  store.set(key, { at: e?.at ?? 0, val: e?.val, p });
  try { after(() => p.catch(() => {})); } catch { /* outside a request: nothing to keep alive */ }
  return p;
}

async function cached<T>(key: string, maxAgeMs: number, fn: () => Promise<T>, waitMs: number): Promise<T> {
  const e = store.get(key) as Entry<T> | undefined;
  if (e && e.val !== undefined && Date.now() - e.at < maxAgeMs) return e.val;
  const p = start(key, fn);
  const r = await Promise.race([p.then((v) => ({ v }), (err) => ({ err })), timeout(waitMs)]);
  if (r !== "timeout" && "v" in r) return r.v;
  if (e && e.val !== undefined) return e.val;
  if (r === "timeout") throw new Error("chain read still running");
  throw r.err;
}

const stamp = (b: Bet | null): Bet | null => (b ? { ...b, readAt: Date.now() } : null);
/**
 * lib/board.getBet reads the address as a bet vault first, which throws on a long-mode market account.
 * For those, the market account itself gives price, phase and outcome; the memo-derived fields (sides,
 * source, parent post) come from the bet list, which never change.
 */
async function readBet(address: string): Promise<Bet | null> {
  try { return stamp(await lib("board").getBet(address)); } catch (e) {
    if (!/discriminator/i.test(String((e as Error)?.message || e))) throw e;
    const core = lib("core");
    const { PublicKey } = req("@solana/web3.js");
    const m = await core.readClient().fetchMarket(new PublicKey(address));
    if (!m) return null;
    const prev = ((store.get("bet:" + address) as Entry<Bet | null> | undefined)?.val) ?? (await listAll()).find((b) => b.address === address);
    if (!prev) throw e;
    const now = Math.floor(Date.now() / 1000);
    if (m.resolved && !prev.resolution) invalidate();
    return stamp({
      ...prev, priceBps: Math.round(core.priceOf(m, now) * 10000),
      phase: m.resolved ? "settled" : now >= core.toNum(m.endTs) ? "ended" : "live",
      settled: !!m.resolved, winningSide: m.resolved ? m.winningSide : 0,
    });
  }
}

/** One bet, at most 4 s old when the RPC answers. */
export const getBet = (address: string) => cached<Bet | null>("bet:" + address, 4_000, () => readBet(address), 8_000);

/** Read past the cache, right after a transaction. */
export async function freshBet(address: string): Promise<Bet | null> {
  const running = (store.get("bet:" + address) as Entry<Bet | null> | undefined)?.p;
  if (running) await running.catch(() => null);
  const p = start("bet:" + address, () => readBet(address));
  const r = await Promise.race([p.catch(() => null), timeout(12_000)]);
  if (r && r !== "timeout") return r;
  return ((store.get("bet:" + address) as Entry<Bet | null> | undefined)?.val as Bet | null) ?? null;
}

/** Which bets exist changes rarely: the list is read at most once a minute. */
const listAll = () => cached<Bet[]>("list", 60_000, async () => {
  const bets: Bet[] = await withGpaFallback(() => lib("board").listBets(), listBetsViaSigs);
  const now = Date.now();
  for (const b of bets) {
    const k = "bet:" + b.address, e = store.get(k);
    if (!e || e.at < now) store.set(k, { ...e, at: now, val: { ...b, readAt: now } });
  }
  return bets;
}, 9_000);

/**
 * The board: the cached list for which bets exist, then each card's price, stakes and phase from its own
 * account reads, never older than 15 s when the RPC answers.
 */
export async function listBets(): Promise<Bet[]> {
  const bets = await listAll();
  const out: Bet[] = new Array(bets.length);
  let i = 0;
  const worker = async () => {
    while (i < bets.length) {
      const k = i++;
      const b = bets[k];
      out[k] = (await cached<Bet | null>("bet:" + b.address, 15_000, () => readBet(b.address), 6_000).catch(() => null)) ?? b;
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return out;
}

/** Keyed RPCs on free tiers (Alchemy) refuse getProgramAccounts; lib/board needs it. Retry without it. */
async function withGpaFallback<T>(primary: () => Promise<T>, fallback: () => Promise<T>): Promise<T> {
  try { return await primary(); } catch (e) {
    if (/getProgramAccounts|not available|-32600|-32601|403|410/i.test(String((e as Error)?.message || e))) return fallback();
    throw e;
  }
}

const known = { addrs: new Set<string>(), seen: new Set<string>(), newest: new Map<string, string>() };
/**
 * Every Takers bet without getProgramAccounts: walk the keeper's signatures, keep the create transactions
 * (their Memo carries {"v":1,"tw":...} and no "res"), and take the program-owned accounts they wrote.
 */
async function listBetsViaSigs(): Promise<Bet[]> {
  const board = lib("board"), core = lib("core");
  const conn = core.connection();
  // Visitor bets carry a zero-lamport transfer to the keeper, so one walk of the keeper signatures finds them too.
  const authorities = [board.keeperPk()];
  const program = core.PROGRAM.toBase58(), memo = core.MEMO.toBase58();
  const fresh: { signature: string; err: unknown }[] = [];
  for (const auth of authorities) {
    const key = auth.toBase58(), got: { signature: string; err: unknown }[] = [];
    let before: string | undefined;
    for (let i = 0; i < 5; i++) {
      const page = await core.retry("sigs", () => conn.getSignaturesForAddress(auth, { before, until: known.newest.get(key), limit: 1000 }, "confirmed"));
      got.push(...page);
      if (page.length < 1000) break;
      before = page[page.length - 1].signature;
    }
    if (got.length) known.newest.set(key, got[0].signature);
    fresh.push(...got);
  }
  for (const s of fresh) {
    if (s.err || known.seen.has(s.signature)) continue;
    known.seen.add(s.signature);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const tx: any = await core.retry("tx", () => conn.getParsedTransaction(s.signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" }));
    if (!tx) continue;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const memos = tx.transaction.message.instructions.filter((ix: any) => ix.programId.toBase58() === memo && typeof ix.parsed === "string").map((ix: any) => ix.parsed as string);
    if (!memos.some((m: string) => /"v":1/.test(m) && /"tw":/.test(m) && !/"res":1/.test(m))) continue;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const cands = tx.transaction.message.accountKeys.filter((k: any) => k.writable && !k.signer).map((k: any) => k.pubkey);
    const infos = await core.retry("acct", () => conn.getMultipleAccountsInfo(cands));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    infos.forEach((inf: any, i: number) => { if (inf && inf.owner.toBase58() === program) known.addrs.add(cands[i].toBase58()); });
  }
  const out: Bet[] = [];
  const hidden: Set<string> = board.hiddenVaults ? board.hiddenVaults() : new Set();
  for (const a of known.addrs) {
    if (hidden.has(a)) continue;
    const b = await board.getBet(a, conn).catch(() => null);
    if (b && b.createdSig && !/^probe/.test(b.name)) out.push(b);
  }
  return out.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

/** proof() without getProgramAccounts: committers from BetCommit transactions on each vault, trades from lib tradesOf. */
async function proofViaSigs(): Promise<Proof> {
  const board = lib("board"), core = lib("core");
  const conn = core.connection();
  const { PublicKey } = req("@solana/web3.js");
  const bets = await listAll();
  const team = new Set<string>([...board.teamWallets(), board.keeperPk().toBase58()]);
  const committers = new Map<string, number>();
  const usdc = core.USDC.toBase58();
  for (const b of bets.filter((x) => x.kind === "bet")) {
    const sigs = await core.retry("sigs", () => conn.getSignaturesForAddress(new PublicKey(b.address), { limit: 1000 }, "confirmed"));
    for (const s of sigs) {
      if (s.err) continue;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const tx: any = await core.retry("tx", () => conn.getTransaction(s.signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" }));
      if (!tx?.meta || !(tx.meta.logMessages || []).some((l: string) => /Instruction: BetCommit$/.test(l))) continue;
      const keys = tx.transaction.message.staticAccountKeys || tx.transaction.message.accountKeys;
      const signer = keys[0].toBase58();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const bal = (arr: any[]) => (arr || []).filter((x) => x.owner === signer && x.mint === usdc).reduce((a, x) => a + Number(x.uiTokenAmount.amount), 0);
      committers.set(signer, (committers.get(signer) || 0) + Math.max(0, bal(tx.meta.preTokenBalances) - bal(tx.meta.postTokenBalances)) / 1e6);
    }
  }
  const trades: Proof["recent"] = [];
  for (const b of bets) if (b.market) for (const t of await board.tradesOf(conn, new PublicKey(b.market))) trades.push({ ...t, market: b.market });
  const outside = (w: string) => !team.has(w);
  const signers = new Set(trades.map((t) => t.signer));
  const volume = trades.reduce((a, t) => a + t.usdc, 0);
  return {
    bets: bets.length, settled: bets.filter((b) => b.settled).length,
    committers: committers.size, committersOutside: [...committers.keys()].filter(outside).length,
    swapSigners: signers.size, swapSignersOutside: [...signers].filter(outside).length,
    trades: trades.length, tradesOutside: trades.filter((t) => outside(t.signer)).length,
    volumeUsdc: volume, feesUsdc: volume * 0.02, committedUsdc: [...committers.values()].reduce((a, v) => a + v, 0),
    teamWallets: [...team], outside: board.outsideList(committers, trades, outside), recent: trades.sort((a, b) => b.time - a.time).slice(0, 20), at: Math.floor(Date.now() / 1000),
  };
}

/** Traction counts: a full read at most a minute old when the RPC answers; an older one comes back with its own read time. */
const proofLive = () => cached<Proof>("proof", 60_000, () => {
  // lib proof() leans on getProgramAccounts, which public devnet throttles for minutes; after 15 s the
  // signature walk (no getProgramAccounts) starts too, and whichever full read lands first is served.
  const primary = withGpaFallback(() => lib("board").proof() as Promise<Proof>, proofViaSigs);
  const second = new Promise<Proof>((res, rej) => setTimeout(() => proofViaSigs().then(res, rej), 15_000));
  return Promise.any([primary, second]);
}, 25_000);

/** The last full read, committed with the deploy: shown with its own read time while a cold instance does a fresh one. */
function proofSnapshot(): Proof | null {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, "proof", "snapshot.json"), "utf8")) as Proof; } catch { return null; }
}
const SNAPSHOT_URL = process.env.SNAPSHOT_URL || "https://gist.githubusercontent.com/Sakibimam/696f6a889643bb0dbcc6e62bbb02901b/raw/snapshot.json";
/** The keeper publishes a full read every 10 minutes; the stats page serves it while it is under 15 minutes old and reads chain itself otherwise. */
export async function statsFresh(): Promise<Proof & { via: "keeper" | "chain" }> {
  let stale: Proof | null = null;
  try {
    const r = await fetch(SNAPSHOT_URL + "?t=" + Math.floor(Date.now() / 60000), { signal: AbortSignal.timeout(4000), cache: "no-store" });
    if (r.ok) {
      const snap = (await r.json()) as Proof;
      if (snap.at && Date.now() / 1000 - snap.at < 900) return { ...snap, via: "keeper" };
      stale = snap;
    }
  } catch { /* fall through to a chain read */ }
  try { return { ...(await proofLive()), via: "chain" }; } catch (e) {
    // The chain read is still warming: the last keeper read is served with its own age on the page.
    if (stale) return { ...stale, via: "keeper" };
    throw e;
  }
}
export const proof = async (): Promise<Proof> => {
  try { return await proofLive(); } catch (e) { const snap = proofSnapshot(); if (snap) return snap; throw e; }
};

export function invalidate(address?: string) {
  for (const k of ["list", "proof", ...(address ? ["bet:" + address] : [])]) {
    const e = store.get(k);
    if (e) store.set(k, { ...e, at: 0 });
  }
}

const swaps = new Map<string, TrailPoint[]>();
const txCache = new Map<string, TrailPoint | null>();
/**
 * YES price trail from the market's swap transactions: each swap's average fill price,
 * read from the trader's token balance changes (USDC against YES or NO), fee removed.
 * The swap list is cached for 20 s; the last point is always the bet's current price.
 */
export async function trail(market: string, endTs: number, nowBps: number, startBps?: number, startTs?: number | null) {
  const pts = await cached<TrailPoint[]>("trail:" + market, 20_000, async () => {
    const core = lib("core");
    const { PublicKey } = req("@solana/web3.js");
    const conn = core.connection();
    const client = core.readClient(conn);
    const mk = new PublicKey(market);
    const yesMint = client.yesMint(mk).toBase58(), noMint = client.noMint(mk).toBase58(), usdc = core.USDC.toBase58();
    const sigs = await core.retry("sigs", () => conn.getSignaturesForAddress(mk, { limit: 120 }, "confirmed"));
    const out: TrailPoint[] = [];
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
      if (pt) out.push(pt);
    }
    out.sort((a, b) => a.t - b.t);
    swaps.set(market, out);
    return out;
  }, 4_000).catch(() => swaps.get(market) ?? null);
  if (!pts) return null;
  const out: TrailPoint[] = [];
  if (startBps && startTs) out.push({ t: startTs, p: startBps / 10000 });
  out.push(...pts);
  out.push({ t: Math.min(Math.floor(Date.now() / 1000), endTs), p: nowBps / 10000 });
  return out;
}
