'use strict';
// Shared chain layer: keeper, e2e script and the web API routes all import this file.
const fs = require('fs');
const { Connection, Keypair, PublicKey, TransactionInstruction, SystemProgram } = require('@solana/web3.js');
const anchor = require('@anchor-lang/core');
const { PmAmmClient, PROTOCOL_DAO } = require('@pm-amm/sdk');
const math = require('@pm-amm/sdk/math');

const PROGRAM = new PublicKey('GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y');
const USDC = new PublicKey('3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ');
const MEMO = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
const RPC = process.env.SOLANA_RPC || 'https://api.devnet.solana.com';
const FAUCET = 'https://pm-amm-devnet.vercel.app/api/faucet';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function retry(label, fn, tries = 7) {
  for (let i = 1; ; i++) {
    try { return await fn(); } catch (e) {
      const msg = String((e && e.message) || e);
      if (i >= tries || !/429|Too Many Requests|rate limit|block height exceeded|Blockhash not found|fetch failed|ECONNRESET|ETIMEDOUT|timed out|socket hang up|503|502/i.test(msg)) throw e;
      await sleep(3000 * i);
    }
  }
}
class NodeWallet {
  constructor(p) { this.payer = p; }
  get publicKey() { return this.payer.publicKey; }
  async signTransaction(tx) { tx.partialSign(this.payer); return tx; }
  async signAllTransactions(txs) { txs.forEach((t) => t.partialSign(this.payer)); return txs; }
}
function loadKeypair(path) {
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(path, 'utf8'))));
}
// The public devnet RPC answers 429 under load: retry at the transport level with backoff.
const ENDPOINTS = [RPC].concat((process.env.SOLANA_RPC_FALLBACKS || 'https://api.devnet.solana.com,https://solana-devnet.api.onfinality.io/public').split(',').filter((u) => u && u !== RPC));
let rot = 0;
async function patientFetch(url, opts) {
  for (let i = 0; ; i++) {
    let res;
    const eps = opts && typeof opts.body === 'string' && opts.body.includes('getProgramAccounts') ? [process.env.SOLANA_RPC_GPA || 'https://api.devnet.solana.com'] : ENDPOINTS;
    try { res = await fetch(i === 0 && rot === 0 ? url : eps[(i + rot) % eps.length], opts); } catch (e) { if (i >= 8) throw e; await sleep(1000 * (i + 1)); continue; }
    let unsupported = false;
    if (res.status === 400 || res.status === 403) { try { unsupported = /Free tier|not available|upgrade|api key/i.test(await res.clone().text()); } catch {} }
    if (res.status !== 429 && res.status !== 503 && res.status !== 502 && !unsupported) return res;
    if (i >= 8) return res;
    rot = (rot + 1) % ENDPOINTS.length;
    await sleep(Math.min(8000, 600 * 2 ** i));
  }
}
function connection() {
  const c = new Connection(RPC, { commitment: 'confirmed', fetch: patientFetch });
  // Keyed HTTP endpoints have no signatureSubscribe websocket: confirm by polling signature status instead.
  c.confirmTransaction = async (strategy) => {
    const sig = typeof strategy === 'string' ? strategy : strategy.signature;
    for (let i = 0; i < 80; i++) {
      const st = (await c.getSignatureStatuses([sig], { searchTransactionHistory: true })).value[0];
      if (st && st.err) return { context: { slot: st.slot }, value: { err: st.err } };
      if (st && (st.confirmationStatus === 'confirmed' || st.confirmationStatus === 'finalized')) return { context: { slot: st.slot }, value: { err: null } };
      await sleep(1500);
    }
    throw new Error('transaction ' + sig + ' not confirmed after 120s');
  };
  return c;
}
function clientFor(kp, conn) {
  const c = conn || connection();
  return PmAmmClient.fromProvider(new anchor.AnchorProvider(c, new NodeWallet(kp), { commitment: 'confirmed' }), PROGRAM, USDC);
}
function readClient(conn) { return PmAmmClient.readOnly(conn || connection(), PROGRAM, USDC); }
const randomId = () => Math.floor(Math.random() * 2 ** 47) + 2 ** 20;

function memoIx(obj) {
  const data = Buffer.from(typeof obj === 'string' ? obj : JSON.stringify(obj), 'utf8');
  if (data.length > 560) throw new Error('memo too long: ' + data.length);
  return new TransactionInstruction({ programId: MEMO, keys: [], data });
}
const nameBytes = (s) => Buffer.byteLength(s, 'utf8');
function assertName(s) { if (nameBytes(s) < 1 || nameBytes(s) > 64) throw new Error('on-chain name must be 1..64 bytes: ' + s); }
const decodeName = (arr) => Buffer.from(arr).toString('utf8').replace(/\0+$/, '');
const toNum = (bn) => Number(bn.toString());
const usd = (raw) => Number(raw.toString()) / 1e6;

async function faucet(wallet, role) {
  const res = await fetch(FAUCET, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(role ? { wallet, role } : { wallet }) });
  const j = await res.json().catch(() => ({}));
  return { status: res.status, ...j };
}

// ---- bet vault lifecycle (every helper returns signatures so proofs can cite them) ----
async function createBet(client, o) {  assertName(o.name);
  const authority = client.walletPubkey();
  const vaultId = randomId();
  const ix = await client.ix.initializeBetVault({
    authority, vaultId, name: o.name,
    commitDurationSecs: o.commitSecs, marketDurationSecs: o.marketSecs,
    minTotal: Math.round((o.minTotal == null ? 1 : o.minTotal) * 1e6), lpBps: o.lpBps == null ? 5000 : o.lpBps,
    resolver: o.resolver, allowlist: o.allowlist || [], voidGraceSecs: o.voidGraceSecs || 0,
  });
  const { ComputeBudgetProgram } = require('@solana/web3.js');
  const extra = o.tag ? [SystemProgram.transfer({ fromPubkey: authority, toPubkey: o.tag, lamports: 0 })] : [];
  const sig = await client.sendIxs([ComputeBudgetProgram.setComputeUnitLimit({ units: 400000 }), ix, memoIx(o.memo), ...extra]);
  return { vault: client.betVaultPda(vaultId), vaultId, sig };
}

async function createLong(client, o) {
  assertName(o.name);
  const authority = client.walletPubkey();
  const { ComputeBudgetProgram } = require('@solana/web3.js');
  const marketId = randomId();
  const market = client.marketPda(marketId);
  const ix = await client.ix.initializeMarket({ authority, marketId, endTs: o.endTs, name: o.name, initialPriceBps: o.initialPriceBps, collateralMint: USDC });
  const sig = await client.sendIxs([ComputeBudgetProgram.setComputeUnitLimit({ units: 1400000 }), ix, memoIx(o.memo)]);
  const dep = await client.send.depositLiquidity(market, o.depositUsdc);
  return { market, marketId, sig, depositSig: dep };
}

// ---- reading ----
function priceOf(m, nowSecs) {
  const now = nowSecs || Math.floor(Date.now() / 1000);
  const lEff = math.i80f48ToNumber(m.lZero) * Math.sqrt(Math.max(toNum(m.endTs) - now, 1));
  return math.priceFromReserves(math.i80f48ToNumber(m.reserveYes), math.i80f48ToNumber(m.reserveNo), lEff);
}
async function sigsOldest(conn, address) {
  let before; let last = [];
  for (let i = 0; i < 30; i++) {
    const page = await retry('sigs', () => conn.getSignaturesForAddress(address, { before, limit: 1000 }, 'confirmed'));
    if (!page.length) break;
    last = page; before = page[page.length - 1].signature;
    if (page.length < 1000) break;
  }
  return last;
}
async function memosOf(conn, sig) {
  const tx = await retry('tx', () => conn.getParsedTransaction(sig, { maxSupportedTransactionVersion: 0, commitment: 'confirmed' }));
  if (!tx) return [];
  const all = tx.transaction.message.instructions.concat((tx.meta && tx.meta.innerInstructions || []).flatMap((i) => i.instructions));
  return all.filter((i) => i.programId.equals(MEMO)).map((i) => {
    const s = typeof i.parsed === 'string' ? i.parsed : '';
    try { return JSON.parse(s); } catch { return null; }
  }).filter(Boolean);
}
/** Creation memo = the memo in the oldest transaction that touched the account. */
async function creationMemo(conn, address) {
  const s = await sigsOldest(conn, address);
  if (!s.length) return null;
  const oldest = s[s.length - 1];
  const ms = await memosOf(conn, oldest.signature);
  const m = ms.find((x) => x && x.v === 1 && x.tw !== undefined);
  return m ? { memo: m, sig: oldest.signature, blockTime: oldest.blockTime } : null;
}
/** Resolution memo = a memo with res:1 on any tx touching the vault/market. */
async function resolutionMemo(conn, address) {
  const sigs = await retry('sigs', () => conn.getSignaturesForAddress(address, { limit: 200 }, 'confirmed'));
  for (const s of sigs) {
    if (s.err) continue;
    const ms = await memosOf(conn, s.signature);
    const m = ms.find((x) => x && x.res === 1);
    if (m) return { memo: m, sig: s.signature, blockTime: s.blockTime };
  }
  return null;
}

module.exports = { PROGRAM, USDC, MEMO, RPC, FAUCET, PROTOCOL_DAO, sleep, retry, NodeWallet, loadKeypair, connection, clientFor, readClient, randomId, memoIx, assertName, nameBytes, decodeName, toNum, usd, faucet, createBet, createLong, priceOf, sigsOldest, memosOf, creationMemo, resolutionMemo, math, anchor, SystemProgram };
