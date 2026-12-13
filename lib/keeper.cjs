'use strict';
// Keeper operations: create bets from claims, launch, resolve from the real source, settle, void.
require('./env.cjs');
const fs = require('fs'); const path = require('path');
const nacl = require('tweetnacl'); const bs58 = require('bs58').default || require('bs58');
const { PublicKey, SystemProgram, Transaction, ComputeBudgetProgram } = require('@solana/web3.js');
const core = require('./core.cjs'); const src = require('./sources.cjs'); const board = require('./board.cjs');
const parse = require('../keeper/parse.cjs');
const { simulateSwapOutput } = require('./simulate.cjs');
const { getAssociatedTokenAddressSync } = require('@solana/spl-token');

const COMMIT_SECS = 6 * 3600; const MIN_MARKET_AFTER_LAUNCH = 345; const MAX_BET_SECS = 29 * 86400;
const STATE_FILE = path.join(__dirname, '..', '.keeper', 'state.json');
const state = () => { try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch { return { proposals: {}, replied: {} }; } };
const save = (s) => { fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true }); fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 1)); };
const nowS = () => Math.floor(Date.now() / 1000);
const nowSec = nowS;
function keeper() { const kp = core.loadKeypair(process.env.KEEPER_KEYPAIR); const conn = core.connection(); return { kp, conn, client: core.clientFor(kp, conn) }; }
function treasury() {
  const kp = core.loadKeypair(process.env.TREASURY_KEYPAIR || process.env.KEEPER_KEYPAIR); const conn = core.connection();
  return { kp, conn, client: core.clientFor(kp, conn) };
}

// ---- seed odds ----
const realizedVol = src.realizedVol;
async function pythSpot(feed) { return feed === 'ETHBTC' ? (await src.readPythRatio()).price : (await src.readPyth(feed)).price; }
async function seedPyth(feed, cmp, strike, endTs) {
  const spot = await pythSpot(feed); const k = strike == null ? spot : strike;
  const sigma = await realizedVol(feed); const years = Math.max(endTs - nowS(), 60) / (365 * 86400);
  const pAbove = src.probAbove(spot, k, sigma, years);
  return { spot, strike: k, sigma, seedBps: src.clampBps(cmp === 'above' ? pAbove : 1 - pAbove) };
}

/** Turn text or a tweet into a bet spec. text is the PARENT claim; mention is the challenger's reply (optional). */
async function buildSpec({ parentText, parentAuthor, parentId, addressed, mention, mentionAuthor, mentionId, now }) {
  now = now || nowS();
  const mm = mention ? parse.parseMention(mention, now) : { stake: null, yesBps: null, deadline: null, judge: null, takeYes: false, defaultedDeadline: true };
  if (!mm) return null;
  const cl = parse.classify(parentText, now);
  let yes = parentAuthor ? '@' + parentAuthor : null; let no = mentionAuthor ? '@' + mentionAuthor : 'open';
  // "You said BTC is going to 20K, take the bet": the claim is the addressed person's, the author is the challenger.
  if (addressed && /\b(you|your)\b[^.?!]{0,30}\b(said|think|thought|claimed|told|bet)\b/i.test(parentText)) { no = parentAuthor ? '@' + parentAuthor : 'open'; yes = '@' + addressed; }
  if (mm.takeYes) [yes, no] = [no, yes];
  // No real third-party X user is ever a party to a bet: only the owner's accounts and open seats are named.
  const spec = { tw: parentId || '0', by: mentionId || '0', yes: board.party(yes) || 'open', no: board.party(no) || 'open', judge: board.party(mm.judge), stakeUsdc: mm.stake || 20 };
  let endTs = mm.defaultedDeadline && cl.deadline ? cl.deadline : mm.deadline;
  if (cl.cls === 'pyth') {
    const s = await seedPyth(cl.feed, cl.cmp, cl.strike, endTs);
    const sym = cl.feed === 'ETHBTC' ? 'ETH/BTC' : cl.feed;
    const fmt = (x) => (x < 1 ? x.toFixed(6) : x >= 1000 ? Math.round(x).toLocaleString('en-US') : x.toFixed(2));
    const day = new Date(endTs * 1000).toISOString().slice(0, 10);
    Object.assign(spec, { src: 'pyth', params: { feed: cl.feed, cmp: cl.cmp, strike: +s.strike.toPrecision(7) }, question: sym + ' ' + cl.cmp + ' ' + fmt(s.strike) + ' on ' + day + '?', seedBps: mm.yesBps || s.seedBps, calcBps: s.seedBps, vol: s.sigma });
  } else if (cl.cls === 'espn') {
    const sb = await src.espnScoreboard(); const a = cl.teams[0], b = cl.teams[1];
    const ev = sb.events.find((e) => e.status === 'STATUS_SCHEDULED' && e.teams.some((t) => t.name === a) && (!b || e.teams.some((t) => t.name === b)));
    if (!ev) { Object.assign(spec, { src: 'judge', params: {}, question: parentText.replace(/@\w+/g, '').trim().slice(0, 60) + '?', seedBps: mm.yesBps || 5000 }); }
    else {
      const yt = ev.teams.find((t) => t.name === a), nt = ev.teams.find((t) => t.name !== a);
      const ml = ev.ml; const p = ml ? src.devig(yt.home ? ml.home : ml.away, yt.home ? ml.away : ml.home) : 0.5;
      endTs = Math.floor(new Date(ev.date).getTime() / 1000) + 3 * 3600 + 600;
      Object.assign(spec, { src: 'espn', params: { event: ev.id, yes: yt.abbr, no: nt.abbr }, question: yt.name.split(' ').pop() + ' beat ' + nt.name.split(' ').pop() + '? NFL ' + ev.date.slice(0, 10), seedBps: mm.yesBps || src.clampBps(p), calcBps: src.clampBps(p) });
    }
  } else {
    Object.assign(spec, { src: 'judge', params: {}, question: parentText.replace(/https?:\/\/\S+/g, '').replace(/@\w+/g, '').replace(/\s+/g, ' ').trim().slice(0, 62), seedBps: mm.yesBps || 5000 });
  }
  spec.endTs = endTs;
  return spec;
}
async function previewClaim(input) {
  const m = String(input).match(/status\/(\d+)/) || String(input).match(/^\s*(\d{8,})\s*$/);
  if (!m) { const text = String(input); const spec = await buildSpec({ parentText: text, mention: 'bet?' }); return { ...spec, parent: null }; }
  const t = await src.tweet(m[1]);
  const spec = await buildSpec({ parentText: t.text, parentAuthor: t.author, parentId: t.id, addressed: t.replyTo, mention: 'bet?' });
  return { ...spec, parent: { author: t.author, name: t.name, text: t.text, avatar: t.avatar, createdAt: t.createdAt } };
}

// ---- create ----
function memoOf(spec) {
  const m = { v: 1, tw: String(spec.tw || '0'), by: String(spec.by || '0'), yes: spec.yes, no: spec.no, src: spec.src, p: spec.params || {} };
  if (spec.judge) m.judge = spec.judge;
  if (spec.agreedBps) m.odds = spec.agreedBps;
  return m;
}
async function existing(conn, spec) {
  const bets = await board.listBets(conn);
  return bets.find((b) => b.tw === String(spec.tw) && b.by === String(spec.by) && b.name === spec.question && String(spec.tw) !== '0');
}
const SOL_FLOOR = 0.03; const LAUNCH_SOL = 0.028; const LONG_SOL = 0.031; const BET_SOL = 0.004;
/** Devnet SOL is scarce: refuse to create unless the keeper can still pay every pending launch and keep the floor. */
async function assertBudget(conn, kp, long) {
  const bal = (await conn.getBalance(kp.publicKey)) / 1e9;
  const pending = (await board.listBets(conn)).filter((b) => b.kind === 'bet' && !b.launched && b.phase !== 'void' && b.phase !== 'refund').length;
  const need = SOL_FLOOR + LAUNCH_SOL * (long ? pending : pending + 1) + (long ? LONG_SOL : BET_SOL);
  if (bal < need) throw new Error('SOL budget: keeper holds ' + bal.toFixed(4) + ' SOL, needs ' + need.toFixed(4) + ' (floor ' + SOL_FLOOR + ' + ' + pending + ' pending launches)');
}
async function createFromSpec(spec) {
  const { client, conn, kp } = keeper(); const tr = treasury();
  const dup = spec.tw && spec.tw !== '0' ? await existing(conn, spec) : null;
  if (dup) return { address: dup.address, sig: dup.createdSig, existing: true };
  const now = nowS(); const total = spec.endTs - now;
  const memo = memoOf(spec);
  await assertBudget(conn, kp, total > MAX_BET_SECS);
  if (total > MAX_BET_SECS) {
    const r = await core.createLong(client, { name: spec.question, endTs: spec.endTs, initialPriceBps: spec.seedBps, depositUsdc: spec.stakeUsdc >= 20 ? 50 : spec.stakeUsdc * 2.5, memo });
    return { address: r.market.toBase58(), sig: r.sig, mode: 'long' };
  }
  const commitSecs = spec.commitSecs || Math.min(COMMIT_SECS, Math.max(60, Math.floor(total * 0.3)));
  const marketSecs = total - commitSecs;
  if (marketSecs < MIN_MARKET_AFTER_LAUNCH) throw new Error('deadline too close: need at least ' + (commitSecs + MIN_MARKET_AFTER_LAUNCH) + 's, got ' + total);
  if (spec.yesBps === undefined && spec.agreedBps === undefined && spec.seedBps) spec.agreedBps = spec.seedBps;
  const r = await core.createBet(client, { name: spec.question, commitSecs, marketSecs, voidGraceSecs: spec.src === 'judge' ? 72 * 3600 : 6 * 3600, memo: memoOf(spec), resolver: client.walletPubkey() });
  // seed pot from the treasury at the seed odds so the board has a price from the first second
  const pot = spec.stakeUsdc || 20; const yes = Math.max(1, Math.round(pot * spec.seedBps / 10000 * 100) / 100); const no = Math.max(1, Math.round((pot - yes) * 100) / 100);
  // openSide leaves that seat for a visitor; topUp() fills it at the agreed odds if nobody takes it before stakes close.
  if (spec.openSide !== 'yes') await tr.client.send.betCommit(r.vault, 'yes', yes);
  if (spec.openSide !== 'no') await tr.client.send.betCommit(r.vault, 'no', no);
  return { address: r.vault.toBase58(), sig: r.sig, mode: 'bet', commitEndTs: now + commitSecs };
}

// ---- top-up to agreed odds, launch ----
async function topUp(bet) {
  if (!bet.agreed) return null;
  const tr = treasury(); const t = bet.agreed / 10000; const y = bet.yesTotal, n = bet.noTotal;
  let side = null, amt = 0;
  const wantYes = t * n / (1 - t), wantNo = y * (1 - t) / t;
  if (y < wantYes - 0.01) { side = 'yes'; amt = wantYes - y; } else if (n < wantNo - 0.01) { side = 'no'; amt = wantNo - n; }
  if (!side || amt < 0.01) return null;
  amt = Math.min(25, Math.max(1, Math.ceil(amt * 100) / 100));
  return tr.client.send.betCommit(new PublicKey(bet.address), side, amt);
}
async function launch(bet) {
  const { client } = keeper();
  if (bet.yesTotal <= 0 || bet.noTotal <= 0) return { skipped: 'one-sided: stakes refundable with refundBet' };
  return client.send.launchBetVault(new PublicKey(bet.address));
}

// ---- hold every live pool at its source model ----
const REPRICE_CAP = 60e6; // base units per swap; a bigger gap closes over several passes
const MIN_PRICED_LIFE = 900; // markets that live under 15 minutes are the e2e's own scratch markets
/** mUSDC (base units) and side that move the pool from its current price to `target`. */
function sizeToTarget(m, target, now = nowS()) {
  const f = core.math.i80f48ToNumber; const end = core.toNum(m.endTs); const last = core.toNum(m.lastAccrualTs);
  const s = Math.sqrt(Math.max(end - now, 1) / Math.max(end - last, 1));
  const x = f(m.reserveYes) * s, y = f(m.reserveNo) * s, L = f(m.lZero) * Math.sqrt(Math.max(end - now, 1));
  const side = target > core.priceOf(m) ? 'yes' : 'no';
  let lo = 0, hi = REPRICE_CAP;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2; const p = core.math.estimateSwapOutput(x, y, L, mid * 0.98, side).priceAfter;
    if (side === 'yes' ? p < target : p > target) lo = mid; else hi = mid;
  }
  return { side, amount: Math.floor(lo) };
}
/**
 * Swap a live pool back to its source model when it sits more than `minDrift` bps away.
 * `signer` is a market-maker key (keeper, or the devnet sponsor on the hosted app).
 */
async function reprice(bet, signer = keeper(), minDrift = 300) {
  if (bet.phase !== 'live' || !bet.market || bet.endTs - (bet.commitEndTs || 0) < MIN_PRICED_LIFE) return null;
  const mdl = await src.model(bet); if (!mdl) return null;
  const market = new PublicKey(bet.market); const client = core.clientFor(signer.kp, signer.conn);
  const m = await client.fetchMarket(market);
  if (!m || m.resolved || core.toNum(m.endTs) - nowS() < 120) return null;
  const from = Math.round(core.priceOf(m) * 10000);
  if (Math.abs(from - mdl.bps) <= minDrift) return null;
  const { side, amount } = sizeToTarget(m, mdl.bps / 10000);
  if (amount < 10000) return null;
  // Selling the opposite token this key already holds moves the price the same way and returns mUSDC for the next pass.
  const opposite = getAssociatedTokenAddressSync(side === 'yes' ? client.noMint(market) : client.yesMint(market), signer.kp.publicKey);
  const held = await signer.conn.getTokenAccountBalance(opposite).then((x) => Number(x.value.amount)).catch(() => 0);
  const direction = held >= 10000 ? (side === 'yes' ? 'noToUsdc' : 'yesToUsdc') : side === 'yes' ? 'usdcToYes' : 'usdcToNo';
  const amountIn = held >= 10000 ? Math.min(held, Math.floor(amount * 0.98)) : amount;
  const out = await simulateSwapOutput(client, signer.conn, signer.kp.publicKey, market, direction, amountIn);
  const sig = await client.send.swap(market, direction, amountIn, Math.floor(out * 0.97));
  return { from, model: mdl.bps, reading: mdl.reading, side, direction, usdc: amountIn / 1e6, sig };
}

// ---- resolution ----
function sideOfPyth(p, price) { return (p.cmp === 'above' ? price > p.strike : price < p.strike) ? 'yes' : 'no'; }
/** Returns {status:'wait'|'hold'|'ready', side, memo, why} */
async function readOutcome(bet) {
  const p = bet.params || {};
  if (bet.src === 'pyth') {
    // The settling price is the price AT the deadline: the open of the first 1-minute Coinbase candle at or after endTs.
    const dl = p.feed === 'ETHBTC' ? await src.coinbaseRatioOpenAfter(bet.endTs) : await src.coinbaseOpenAfter(p.feed, bet.endTs);
    if (!dl) return { status: 'wait', why: 'deadline candle not closed yet (endTs ' + bet.endTs + ')' };
    const sig = (x) => +x.toPrecision(8);
    const memo = { v: 1, res: 1, src: 'pyth', by: 'coinbase-1m-open', feed: p.feed, value: sig(dl.open), t: dl.time, url: dl.url.slice(0, 150), cmp: p.cmp, strike: p.strike };
    // Cross-check while the oracle is fresh: the Pyth push account against the Coinbase candle of its own publish minute.
    const late = nowSec() - bet.endTs;
    if (late <= 900) {
      const r = p.feed === 'ETHBTC' ? await src.readPythRatio() : await src.readPyth(p.feed);
      const cb = p.feed === 'ETHBTC' ? await src.coinbaseRatio(r.publishTime) : await src.coinbaseClose(p.feed, r.publishTime);
      const diff = Math.abs(cb.close - r.price) / r.price;
      if (diff > 0.005) return { status: 'hold', why: 'pyth ' + r.price + ' vs coinbase ' + cb.close + ' differ ' + (diff * 100).toFixed(2) + '%' };
      Object.assign(memo, { xchk: 'pyth', xv: sig(r.price), xslot: r.slot, xpub: r.publishTime, xacct: r.account.slice(0, 44) });
    } else memo.xchk = 'skipped-late';
    const side = sideOfPyth(p, dl.open); memo.side = side;
    return { status: 'ready', side, memo };
  }
  if (bet.src === 'espn') {
    const g = await src.espnGame(p.event);
    if (g.status !== 'STATUS_FINAL') return { status: 'wait', why: 'espn status ' + g.status };
    const w = g.teams.find((t) => t.winner);
    if (!w) return { status: 'hold', why: 'espn final with no winner (tie): void after grace' };
    const side = w.abbr === p.yes ? 'yes' : 'no';
    return { status: 'ready', side, memo: { v: 1, res: 1, src: 'espn', event: p.event, final: g.teams.map((t) => t.abbr + ' ' + t.score).join(' - '), winner: w.abbr, url: 'site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=' + p.event, side } };
  }
  if (bet.src === 'rpc') {
    const c = await src.countMarkets(core.connection());
    const side = c.count >= p.gte ? 'yes' : 'no';
    return { status: 'ready', side, memo: { v: 1, res: 1, src: 'rpc', count: c.count, slot: c.slot, gte: p.gte, side } };
  }
  return { status: 'wait', why: 'judge bets resolve by concession or arbiter ruling' };
}
async function resolveAndSettle(bet, outcome) {
  const { client } = keeper(); const side = outcome.side; const resolver = client.walletPubkey();
  const memo = core.memoIx(outcome.memo);
  let sig;
  if (bet.kind === 'bet') {
    const ix = await client.ix.resolveBetVault({ resolver, betVault: new PublicKey(bet.address), market: new PublicKey(bet.market), side });
    sig = await core.retry('resolve', () => client.sendIxs([ComputeBudgetProgram.setComputeUnitLimit({ units: 400000 }), ix, memo]));
    await core.sleep(1500);
    const settle = await core.retry('settle', () => client.send.settleBetVault(new PublicKey(bet.address)));
    return { resolveSig: sig, settleSig: settle };
  }
  const ix = await client.ix.resolveMarket({ signer: resolver, market: new PublicKey(bet.address), side });
  sig = await core.retry('resolve', () => client.sendIxs([ComputeBudgetProgram.setComputeUnitLimit({ units: 400000 }), ix, memo]));
  return { resolveSig: sig };
}
async function verifyConcession({ vault, side, wallet, signatureB58, message, resolve = true }) {
  const bet = await board.getBet(vault);
  if (!bet || bet.kind !== 'bet') return { ok: false, error: 'unknown bet' };
  if (bet.src !== 'judge') return { ok: false, error: 'concessions apply to judge bets only' };
  if (bet.phase !== 'ended') return { ok: false, error: 'bet is not awaiting resolution (phase ' + bet.phase + ')' };
  const want = 'takers:concede:' + vault + ':' + side + ':' + bet.endTs;
  if (message !== want) return { ok: false, error: 'message mismatch' };
  let good = false;
  try { good = nacl.sign.detached.verify(new TextEncoder().encode(message), bs58.decode(signatureB58), new PublicKey(wallet).toBytes()); } catch { good = false; }
  if (!good) return { ok: false, error: 'bad signature' };
  const { client } = keeper();
  const pos = await client.fetchBetPosition(new PublicKey(vault), new PublicKey(wallet));
  const stake = pos ? core.usd(side === 'yes' ? pos.yesAmount : pos.noAmount) : 0;
  const total = side === 'yes' ? bet.yesTotal : bet.noTotal;
  if (stake <= 0 || stake * 2 < total) return { ok: false, error: 'conceding wallet holds ' + stake + ' of ' + total + ' staked on ' + side + ' (needs at least half)' };
  const winner = side === 'yes' ? 'no' : 'yes';
  if (!resolve) return { ok: true, winner };
  const memo = { v: 1, res: 1, src: 'judge', how: 'concession', conceded: side, by: wallet, sigB58: signatureB58.slice(0, 88), side: winner };
  const r = await resolveAndSettle(bet, { side: winner, memo });
  return { ok: true, winner, ...r };
}
async function rule(vault, side, note) {
  const bet = await board.getBet(vault);
  if (!bet || bet.phase !== 'ended') throw new Error('not awaiting resolution');
  return resolveAndSettle(bet, { side, memo: { v: 1, res: 1, src: 'judge', how: 'arbiter', arbiter: keeper().kp.publicKey.toBase58(), note: (note || '').slice(0, 120), side } });
}
async function voidIfStale(bet) {
  const { client } = keeper();
  if (bet.kind !== 'bet' || bet.phase !== 'ended' || nowS() < bet.endTs + bet.voidGraceSecs) return null;
  return client.send.voidBetVault(new PublicKey(bet.address));
}

// ---- fund a visitor wallet (SOL for fees + mUSDC, both from the devnet sponsor) ----
const FUND_SOL = 0.012; const FUND_USDC = 30; const MIN_USDC = 20; const SPONSOR_FLOOR_SOL = 0.03;
/** Devnet-only gas sponsor: SPONSOR_SECRET_B64 (base64 of a 64-byte devnet secret, set in the host env) or else the keeper key. */
function sponsor() {
  if (process.env.SPONSOR_SECRET_B64) return { kp: require('@solana/web3.js').Keypair.fromSecretKey(Uint8Array.from(Buffer.from(process.env.SPONSOR_SECRET_B64, 'base64'))), conn: core.connection(), own: true };
  return { ...keeper(), own: false };
}
/** One transaction: SOL for fees plus mUSDC from the sponsor's own balance. A wallet that already holds enough of either gets none of it. */
async function fund(wallet) {
  const { kp, conn } = sponsor(); const pk = new PublicKey(wallet);
  const spl = require('@solana/spl-token');
  const ata = spl.getAssociatedTokenAddressSync(core.USDC, pk); const from = spl.getAssociatedTokenAddressSync(core.USDC, kp.publicKey);
  const [lamports, held, sponsorSol, sponsorUsdc] = await Promise.all([
    conn.getBalance(pk),
    conn.getTokenAccountBalance(ata).then((b) => Number(b.value.uiAmount || 0)).catch(() => 0),
    conn.getBalance(kp.publicKey),
    conn.getTokenAccountBalance(from).then((b) => Number(b.value.uiAmount || 0)).catch(() => 0),
  ]);
  const out = { sol: 0, musdc: 0 };
  const sendSol = lamports < 0.005 * 1e9; const sendUsdc = held < MIN_USDC;
  if (!sendSol && !sendUsdc) return { ...out, skipped: 'wallet already holds SOL and mUSDC' };
  const need = (sendSol ? FUND_SOL : 0) + (sendUsdc ? 0.003 : 0) + SPONSOR_FLOOR_SOL;
  if (sponsorSol / 1e9 < need) throw new Error('the devnet sponsor is out of SOL: ' + (sponsorSol / 1e9).toFixed(3));
  const topUsdc = Math.min(FUND_USDC - held, sponsorUsdc);
  if (sendUsdc && topUsdc < 1) throw new Error('the devnet sponsor is out of mUSDC');
  const tx = new Transaction();
  if (sendSol) tx.add(SystemProgram.transfer({ fromPubkey: kp.publicKey, toPubkey: pk, lamports: Math.round(FUND_SOL * 1e9) }));
  if (sendUsdc) tx.add(spl.createAssociatedTokenAccountIdempotentInstruction(kp.publicKey, ata, pk, core.USDC), spl.createTransferInstruction(from, ata, kp.publicKey, Math.round(topUsdc * 1e6)));
  const sig = await core.retry('fund', async () => { const s = await conn.sendTransaction(tx, [kp]); const c = await conn.confirmTransaction(s, 'confirmed'); if (c.value.err) throw new Error('fund tx failed ' + JSON.stringify(c.value.err)); return s; });
  return { sol: sendSol ? FUND_SOL : 0, musdc: sendUsdc ? topUsdc : 0, sig };
}

/**
 * Open a bet for a visitor with no X account. The sponsor pays the vault rent and signs create; the keeper key is
 * named resolver so the keeper resolves, launches and settles it like any other bet. No seed pot: the visitor's
 * burners stake both sides, so the opening odds are exactly the stakes they put in.
 */
async function createOpen(spec) {
  const { kp, conn } = sponsor(); const client = core.clientFor(kp, conn);
  const resolver = process.env.KEEPER_PUBKEY ? new PublicKey(process.env.KEEPER_PUBKEY) : keeper().kp.publicKey;
  const bal = (await conn.getBalance(kp.publicKey)) / 1e9;
  if (bal < SPONSOR_FLOOR_SOL + 0.01) throw new Error('the devnet sponsor is out of SOL');
  const total = spec.endTs - nowS();
  if (total > MAX_BET_SECS) throw new Error('visitor bets end within 29 days');
  const commitSecs = total <= 7200 ? 120 : Math.min(COMMIT_SECS, Math.max(120, Math.floor(total * 0.3)));
  if (total - commitSecs < MIN_MARKET_AFTER_LAUNCH) throw new Error('deadline too close: need at least ' + (commitSecs + MIN_MARKET_AFTER_LAUNCH) + 's, got ' + total);
  const r = await core.createBet(client, { name: spec.question, commitSecs, marketSecs: total - commitSecs, voidGraceSecs: spec.src === 'judge' ? 72 * 3600 : 6 * 3600, memo: memoOf(spec), resolver, tag: resolver });
  return { address: r.vault.toBase58(), sig: r.sig, mode: 'bet', commitEndTs: nowS() + commitSecs, sponsor: kp.publicKey.toBase58() };
}

/** One pass over every bet: topUp, launch, resolve, settle, void. Idempotent: state is re-derived from chain. */
async function tick(log = console.log) {
  const { conn } = keeper(); const st = state(); const bets = await core.retry('list', () => board.listBets(conn), 6); const now = nowS();
  const disputeSecs = Number(process.env.DISPUTE_SECS == null ? 3600 : process.env.DISPUTE_SECS);
  let holds = []; try { holds = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '.keeper', 'holds.json'), 'utf8')); } catch {}
  for (const b of bets) {
    try {
      if (b.kind === 'bet' && b.phase === 'opening' && b.params && now >= b.commitEndTs - 75) {
        const memoRaw = (await core.creationMemo(conn, new PublicKey(b.address))).memo;
        if (memoRaw.odds) { const s = await topUp({ ...b, agreed: memoRaw.odds }); if (s) log('topup', b.address, s); }
      }
      if (b.kind === 'bet' && b.phase === 'launching') { const r = await launch(b); log('launch', b.address, JSON.stringify(r)); }
      if ((b.phase === 'ended' || (b.kind === 'long' && b.phase === 'ended')) && b.src !== 'judge') {
        if (holds.includes(b.address)) continue;
        // The deadline reading is taken once and frozen: the dispute window and the resolve transaction reuse it.
        let prop = st.proposals[b.address];
        if (!prop) {
          const o = await readOutcome(b);
          if (o.status !== 'ready') { log(o.status, b.address, o.why); if (b.kind === 'bet') { const v = await voidIfStale(b); if (v) log('void', b.address, v); } continue; }
          prop = st.proposals[b.address] = { at: now, side: o.side, memo: o.memo }; save(st);
          log('proposed', b.address, o.side, JSON.stringify(o.memo), 'resolves after', disputeSecs + 's');
        }
        if (now < prop.at + disputeSecs) continue;
        const r = await resolveAndSettle(b, { side: prop.side, memo: prop.memo }); log('resolved', b.address, prop.side, JSON.stringify(r));
      } else if (b.phase === 'ended' && b.src === 'judge') {
        const v = await voidIfStale(b); if (v) log('void', b.address, v);
      } else if (b.kind === 'bet' && b.phase === 'resolved') {
        const s = await core.retry('settle', () => keeper().client.send.settleBetVault(new PublicKey(b.address))); log('settled', b.address, s);
      }
    } catch (e) { log('error', b.address, (e.logs ? e.logs.slice(-2).join(' | ') : e.message || String(e)).slice(0, 300)); }
  }
}

module.exports = { reprice, sizeToTarget, sideOfPyth, keeper, treasury, buildSpec, previewClaim, createFromSpec, topUp, launch, readOutcome, resolveAndSettle, verifyConcession, rule, voidIfStale, fund, createOpen, sponsor, tick, seedPyth, realizedVol, state, save, memoOf };
