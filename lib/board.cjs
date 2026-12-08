'use strict';
// Read model for the web app: every Takers bet, straight from chain (no database).
const { PublicKey } = require('@solana/web3.js');
const core = require('./core.cjs');
const src = require('./sources.cjs');
const fs = require('fs'); const path = require('path');

const cache = { memo: new Map(), tweet: new Map(), tx: new Map(), res: new Map() };
// Creation memos and settled resolutions never change: keep them on disk so a throttled RPC is only asked once.
const DISK = path.join(__dirname, '..', '.keeper', 'memo-cache.json');
try { const d = JSON.parse(fs.readFileSync(DISK, 'utf8')); for (const [k, v] of Object.entries(d.memo || {})) cache.memo.set(k, v); for (const [k, v] of Object.entries(d.res || {})) cache.res.set(k, v); } catch {}
function persist() { try { fs.mkdirSync(path.dirname(DISK), { recursive: true }); fs.writeFileSync(DISK, JSON.stringify({ memo: Object.fromEntries(cache.memo), res: Object.fromEntries(cache.res) })); } catch {} }
/** Accounts whose bet vaults are Takers bets: the keeper, plus the devnet sponsor that opens visitor bets from the hosted app. */
const sponsorPks = () => (process.env.SPONSOR_PUBKEY || '').split(',').map((s) => s.trim()).filter(Boolean);
const keeperPk = () => new PublicKey(process.env.KEEPER_PUBKEY || core.loadKeypair(process.env.KEEPER_KEYPAIR).publicKey.toBase58());

/** Team wallets: the committed list plus every e2e burner key present on this machine, so none can count as outside traction. */
function teamWallets() {
  const p = path.join(__dirname, '..', 'proof', 'team-wallets.json');
  let out = []; try { out = JSON.parse(fs.readFileSync(p, 'utf8')); } catch {}
  try {
    const dir = path.join(__dirname, '..', '.keys');
    for (const f of fs.readdirSync(dir)) if (/^e2e-.*\.json$/.test(f)) out.push(core.loadKeypair(path.join(dir, f)).publicKey.toBase58());
  } catch {}
  return [...new Set(out)];
}
/** Only the owner's own accounts and the open seats may appear as a party to a bet. A real third-party X user never does. */
const PARTY_ALLOW = new Set(['@sakibimam', '@aarav1656', 'open'].concat((process.env.TAKERS_PARTY_ALLOW || '').split(',').filter(Boolean)));
const party = (h) => (h && PARTY_ALLOW.has(String(h).toLowerCase()) ? h : null);
/** Test vaults that were opened under real X users' names: kept on chain for the e2e re-reads, never shown on the board. */
function hiddenVaults() {
  try { return new Set(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'proof', 'hidden-vaults.json'), 'utf8'))); } catch { return new Set(); }
}
async function parent(id) {
  if (!id || id === '0') return null;
  if (cache.tweet.has(id)) return cache.tweet.get(id);
  let t = await src.tweet(id).catch(() => null);
  // The quoted post is a public claim, not an invitation to the people it replies to: drop the reply prefix and addressee.
  if (t) { t = { ...t, text: t.text.replace(/^(\s*@[A-Za-z0-9_]{1,15})+\s+/, ''), replyTo: null, replyToId: null }; cache.tweet.set(id, t); }
  return t;
}
async function memoFor(conn, address) {
  const k = address.toBase58();
  if (cache.memo.has(k)) return cache.memo.get(k);
  const m = await core.creationMemo(conn, address);
  if (m) { cache.memo.set(k, m); persist(); }
  return m;
}
async function resFor(conn, address, settled) {
  const k = address.toBase58();
  if (cache.res.has(k)) return cache.res.get(k);
  const r = await core.resolutionMemo(conn, address);
  if (r && settled) { cache.res.set(k, r); persist(); }
  return r;
}

/** The keys that hold pools at the model: their swaps are market making, never traction. */
const makers = () => new Set([keeperPk().toBase58(), ...sponsorPks()]);
/** Stakers of a vault, read from its BetCommit transactions. */
async function commitsOf(conn, vaultPk) {
  const sigs = await core.retry('sigs', () => conn.getSignaturesForAddress(vaultPk, { limit: 1000 }, 'confirmed'));
  const out = [];
  for (const s of sigs) {
    if (s.err) continue;
    let r = swapCache.get('c:' + s.signature);
    if (r === undefined) {
      const tx = await core.retry('tx', () => conn.getTransaction(s.signature, { maxSupportedTransactionVersion: 0, commitment: 'confirmed' }));
      r = null;
      if (tx && tx.meta && (tx.meta.logMessages || []).some((l) => /Instruction: BetCommit$/.test(l))) {
        const signer = tx.transaction.message.staticAccountKeys[0].toBase58();
        const bal = (arr) => (arr || []).filter((x) => x.owner === signer && x.mint === core.USDC.toBase58()).reduce((a, x) => a + Number(x.uiTokenAmount.amount), 0);
        r = { signer, usdc: Math.abs(bal(tx.meta.postTokenBalances) - bal(tx.meta.preTokenBalances)) / 1e6 };
      }
      if (tx) swapCache.set('c:' + s.signature, r);
    }
    if (r) out.push(r);
  }
  return out;
}
/**
 * Who holds each side of an unsettled vault, from the position accounts. The house seed position is read directly; only when
 * the vault counts more bettors than that are all its positions listed. (Walking the vault's signatures would re-read every swap.)
 */
async function holdersOf(conn, client, vaultPk, count) {
  const house = makers(); const team = new Set(teamWallets());
  const seed = keeperPk();
  let found = [[seed.toBase58(), await client.fetchBetPosition(vaultPk, seed)]].filter((x) => x[1]);
  if (found.length < count) {
    const all = await core.retry('positions', () => client.accounts.betPosition.all([{ memcmp: { offset: 8, bytes: vaultPk.toBase58() } }]), 3);
    found = all.map((a) => [(a.account.owner || a.account.user).toBase58(), a.account]);
    if (found.length < count) throw new Error('positions incomplete');
  }
  const out = { yes: [], no: [] };
  for (const [w, p] of found) {
    const who = house.has(w) ? 'house' : team.has(w) ? 'team' : 'wallet';
    for (const [side, raw] of [['yes', p.yesAmount], ['no', p.noAmount]]) if (core.usd(raw) > 0) out[side].push({ wallet: w, usdc: core.usd(raw), who });
  }
  return out;
}

/** Phase of a bet vault from its account + clock. */
function betPhase(v, m, now) {
  if (v.voided) return 'void';
  if (v.settled) return 'settled';
  if (v.refunding) return 'refund';
  if (!v.launched) return now < core.toNum(v.commitEndTs) ? 'opening' : 'launching';
  if (m && m.resolved) return 'resolved';
  if (now < core.toNum(v.marketEndTs)) return 'live';
  return 'ended';
}

async function describeBet(conn, client, pda, v, now) {
  const mm = await memoFor(conn, pda);
  const memo = mm ? mm.memo : {};
  let m = null;
  if (v.launched) m = await client.fetchMarket(v.market);
  const phase = betPhase(v, m, now);
  const yesTotal = core.usd(v.yesTotal), noTotal = core.usd(v.noTotal);
  const res = (phase === 'settled' || phase === 'resolved' || phase === 'void') ? await resFor(conn, pda, phase === 'settled') : null;
  const open = phase === 'opening' || phase === 'launching';
  const model = open || phase === 'live' ? await src.model({ src: memo.src, params: memo.p, endTs: core.toNum(v.marketEndTs) }).catch(() => null) : null;
  // A failed holder read is null (unknown), never an empty seat.
  const holders = open || phase === 'live' || phase === 'ended' ? await holdersOf(conn, client, pda, v.commitCount).catch(() => null) : null;
  // Before launch there is no pool: two funded sides price themselves, a one-sided pot shows the odds it will open at.
  const stakeBps = yesTotal > 0 && noTotal > 0 ? Math.round(yesTotal / (yesTotal + noTotal) * 10000) : (model ? model.bps : memo.odds || 5000);
  return {
    model, holders, readAt: Date.now(),
    kind: 'bet', address: pda.toBase58(), name: core.decodeName(v.name), phase,
    yes: party(memo.yes), no: party(memo.no), src: memo.src || 'judge', params: memo.p || {}, judge: party(memo.judge),
    tw: memo.tw || null, by: memo.by || null, parent: await parent(memo.tw),
    createdSig: mm ? mm.sig : null, createdAt: mm ? mm.blockTime : null,
    yesTotal, noTotal, commitCount: v.commitCount, commitEndTs: core.toNum(v.commitEndTs), endTs: core.toNum(v.marketEndTs),
    launched: v.launched, market: v.launched ? v.market.toBase58() : null,
    priceBps: m ? Math.round(core.priceOf(m) * 10000) : stakeBps,
    launchBps: v.priceBps, effectiveLpBps: v.effectiveLpBps,
    winningSide: v.winningSide, settled: v.settled, voided: v.voided, payoutPool: core.usd(v.payoutPool),
    voidGraceSecs: core.toNum(v.voidGraceSecs), resolver: v.resolver.toBase58(),
    resolution: res ? { sig: res.sig, at: res.blockTime, ...res.memo } : null,
  };
}
async function describeLong(conn, client, pda, m, now) {
  const mm = await memoFor(conn, pda);
  const memo = mm ? mm.memo : {};
  const ended = now >= core.toNum(m.endTs);
  const phase = m.resolved ? 'settled' : ended ? 'ended' : 'live';
  const res = m.resolved ? await resFor(conn, pda, true) : null;
  const model = phase === 'live' ? await src.model({ src: memo.src, params: memo.p, endTs: core.toNum(m.endTs) }).catch(() => null) : null;
  return {
    model, holders: null, readAt: Date.now(),
    kind: 'long', address: pda.toBase58(), name: core.decodeName(m.name), phase,
    yes: party(memo.yes), no: party(memo.no), src: memo.src || 'judge', params: memo.p || {}, judge: party(memo.judge),
    tw: memo.tw || null, by: memo.by || null, parent: await parent(memo.tw),
    createdSig: mm ? mm.sig : null, createdAt: mm ? mm.blockTime : null,
    yesTotal: 0, noTotal: 0, commitCount: 0, commitEndTs: null, endTs: core.toNum(m.endTs), launched: true, market: pda.toBase58(),
    priceBps: Math.round(core.priceOf(m) * 10000), winningSide: m.resolved ? m.winningSide : 0, settled: m.resolved, voided: false,
    resolution: res ? { sig: res.sig, at: res.blockTime, ...res.memo } : null,
  };
}

/** All Takers bets (bet vaults and long markets created by the keeper key). */
async function listBets(conn) {
  conn = conn || core.connection();
  const client = core.readClient(conn);
  const keeper = keeperPk().toBase58();
  const now = Math.floor(Date.now() / 1000);
  const auths = [keeper, ...sponsorPks()];
  const [vaultSets, marketSets] = await Promise.all([
    Promise.all(auths.map((a) => core.retry('vaults', () => client.accounts.betVault.all([{ memcmp: { offset: 8, bytes: a } }])))),
    Promise.all([keeper].map((a) => core.retry('markets', () => client.accounts.market.all([{ dataSize: 443 }, { memcmp: { offset: 8, bytes: a } }])))),
  ]);
  const vaults = vaultSets.flat(), markets = marketSets.flat();
  const out = [];
  for (const x of vaults) out.push(await describeBet(conn, client, x.publicKey, x.account, now));
  for (const x of markets) out.push(await describeLong(conn, client, x.publicKey, x.account, now));
  const hidden = hiddenVaults();
  return out.filter((b) => b.createdSig && !/^probe/.test(b.name) && !hidden.has(b.address)).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}
async function getBet(address, conn) {
  conn = conn || core.connection();
  const client = core.readClient(conn);
  const pda = new PublicKey(address);
  if (hiddenVaults().has(pda.toBase58())) return null;
  const now = Math.floor(Date.now() / 1000);
  // The address is a bet vault or a long-mode market: decode by account size/discriminator, never by throwing.
  const v = await client.fetchBetVault(pda).catch(() => null);
  if (v) return describeBet(conn, client, pda, v, now);
  const m = await client.fetchMarket(pda).catch(() => null);
  if (m) return describeLong(conn, client, pda, m, now);
  return null;
}

// ---- traction (/proof) ----
// Classified transactions never change: preload them from proof/tx-cache.json so a cold serverless read only fetches new ones.
const TXCACHE = path.join(__dirname, '..', 'proof', 'tx-cache.json');
const swapCache = new Map();
try { for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(TXCACHE, 'utf8')))) swapCache.set(k, v); } catch {}
function saveTxCache() { try { fs.writeFileSync(TXCACHE, JSON.stringify(Object.fromEntries(swapCache))); } catch {} }
async function tradesOf(conn, marketPk) {
  const sigs = await core.retry('sigs', () => conn.getSignaturesForAddress(marketPk, { limit: 1000 }, 'confirmed'));
  const out = [];
  for (const s of sigs) {
    if (s.err) continue;
    let r = swapCache.get(s.signature);
    if (r === undefined) {
      const tx = await core.retry('tx', () => conn.getTransaction(s.signature, { maxSupportedTransactionVersion: 0, commitment: 'confirmed' }));
      r = null;
      if (tx && tx.meta && (tx.meta.logMessages || []).some((l) => /Instruction: Swap$/.test(l))) {
        const signer = tx.transaction.message.staticAccountKeys ? tx.transaction.message.staticAccountKeys[0].toBase58() : tx.transaction.message.accountKeys[0].toBase58();
        const bal = (arr) => (arr || []).filter((b) => b.owner === signer && b.mint === core.USDC.toBase58()).reduce((a, b) => a + Number(b.uiTokenAmount.amount), 0);
        const d = bal(tx.meta.postTokenBalances) - bal(tx.meta.preTokenBalances);
        r = { sig: s.signature, signer, time: s.blockTime, usdc: Math.abs(d) / 1e6, buy: d < 0 };
      }
      swapCache.set(s.signature, r);
    }
    if (r && !makers().has(r.signer)) out.push(r);
  }
  return out;
}
/** Every wallet that is not on the team list, with what it staked and traded. */
function outsideList(committers, trades, outside) {
  const m = new Map();
  const row = (w) => { if (!m.has(w)) m.set(w, { wallet: w, staked: 0, trades: 0, traded: 0, last: 0 }); return m.get(w); };
  for (const [w, usdc] of committers) if (outside(w)) row(w).staked += usdc;
  for (const t of trades) if (outside(t.signer)) { const r = row(t.signer); r.trades++; r.traded += t.usdc; r.last = Math.max(r.last, t.time || 0); }
  return [...m.values()].sort((a, b) => b.last - a.last);
}
async function proof(conn) {
  conn = conn || core.connection();
  const client = core.readClient(conn);
  const bets = await listBets(conn);
  const team = new Set(teamWallets().concat([keeperPk().toBase58()]));
  const vaultPks = bets.filter((b) => b.kind === 'bet').map((b) => new PublicKey(b.address));
  // Committers are read from the BetCommit transactions of each vault: positions are closed on claim, so account reads undercount.
  const committers = new Map();
  for (const v of vaultPks) for (const r of await commitsOf(conn, v)) committers.set(r.signer, (committers.get(r.signer) || 0) + r.usdc);
  const trades = [];
  for (const b of bets) if (b.market) for (const t of await tradesOf(conn, new PublicKey(b.market))) trades.push({ ...t, market: b.market });
  saveTxCache();
  const outside = (w) => !team.has(w);
  const outsideWallets = outsideList(committers, trades, outside);
  const swapSigners = new Set(trades.map((t) => t.signer));
  const volume = trades.reduce((a, t) => a + t.usdc, 0);
  return {
    bets: bets.length, settled: bets.filter((b) => b.settled).length,
    committers: committers.size, committersOutside: [...committers.keys()].filter(outside).length,
    swapSigners: swapSigners.size, swapSignersOutside: [...swapSigners].filter(outside).length,
    trades: trades.length, tradesOutside: trades.filter((t) => outside(t.signer)).length,
    volumeUsdc: volume, feesUsdc: volume * 0.02, committedUsdc: [...committers.values()].reduce((a, b) => a + b, 0),
    teamWallets: [...team], outside: outsideWallets, recent: trades.sort((a, b) => b.time - a.time).slice(0, 20), at: now(),
  };
}
const now = () => Math.floor(Date.now() / 1000);

module.exports = { makers, holdersOf, outsideList, sponsorPks, party, PARTY_ALLOW, hiddenVaults, listBets, getBet, proof, tradesOf, teamWallets, betPhase, keeperPk };
