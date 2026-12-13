'use strict';
// Devnet e2e. Default mode re-reads chain state and re-runs live swaps on every run (no cached numbers):
//   node scripts/takers-e2e.cjs            re-verify every recorded vault from chain + a guarded swap on a live market
//   E2E_LIVE=1 node scripts/takers-e2e.cjs also runs a fresh vault end to end (about 0.04 SOL of rent): commit, launch,
//                                          trade, idle swap on a short market, resolve at the deadline, claim
require('../lib/env.cjs');
const fs = require('fs'); const path = require('path');
const nacl = require('tweetnacl'); const bs58 = require('bs58').default || require('bs58');
const { Keypair, PublicKey, SystemProgram, Transaction } = require('@solana/web3.js');
const { getAccount, getAssociatedTokenAddressSync } = require('@solana/spl-token');
const core = require('../lib/core.cjs'); const src = require('../lib/sources.cjs'); const keeper = require('../lib/keeper.cjs'); const board = require('../lib/board.cjs');
const sim = require('../lib/simulate.cjs'); const parse = require('../keeper/parse.cjs');

const LIVE = process.env.E2E_LIVE === '1';
const COMMIT = 60, MARKET = 420;
const ROOT = path.join(__dirname, '..'); const KEYS = path.join(ROOT, '.keys'); const PROOF = path.join(ROOT, 'proof');
fs.mkdirSync(KEYS, { recursive: true }); fs.mkdirSync(PROOF, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sigs = []; const record = (label, sig) => { sigs.push({ label, sig, url: 'https://solscan.io/tx/' + sig + '?cluster=devnet' }); console.log('  tx', label, sig); return sig; };
function assert(cond, msg) { if (!cond) { console.log('  FAIL', msg); throw new Error('assertion failed: ' + msg); } console.log('  ok  ', msg); }
const errCode = (e) => { const t = (e.logs || []).join(' ') + ' ' + (e.message || ''); const m = t.match(/Error Code: (\w+)/); return m ? m[1] : (t.match(/custom program error: (0x[0-9a-f]+)/) || [])[1] || String(e.message).slice(0, 120); };
async function mustFail(label, fn, expectCode) {
  for (let i = 0; i < 6; i++) {
    try { await fn(); } catch (e) {
      const c = errCode(e);
      if (/429|Too Many|fetch failed|timed out/i.test(c)) { await core.sleep(4000 * (i + 1)); continue; }
      log('must-fail ok:', label, '->', c); assert(c === expectCode, label + ' error is ' + expectCode + ' (got ' + c + ')'); return c;
    }
    assert(false, label + ' must throw');
  }
  assert(false, label + ': RPC never answered with a program error');
}
const conn = core.connection(); const K = keeper.keeper();
function burner(name) {
  const f = path.join(KEYS, 'e2e-' + name + '.json');
  const kp = fs.existsSync(f) ? core.loadKeypair(f) : (() => { const k = Keypair.generate(); fs.writeFileSync(f, JSON.stringify(Array.from(k.secretKey)), { mode: 0o600 }); return k; })();
  return { name, kp, client: core.clientFor(kp, conn), ata: getAssociatedTokenAddressSync(core.USDC, kp.publicKey) };
}
const bal = async (a) => { try { return Number((await core.retry('bal', () => getAccount(conn, a, 'confirmed'))).amount) / 1e6; } catch { return 0; } };
const R = (label, fn) => core.retry(label, fn);
async function topSol(kp, target) {
  const have = await core.retry('sol', () => conn.getBalance(kp.publicKey)); const need = Math.round(target * 1e9) - have; if (need <= 0) return;
  const tx = new Transaction().add(SystemProgram.transfer({ fromPubkey: K.kp.publicKey, toPubkey: kp.publicKey, lamports: need }));
  await core.retry('fund', async () => { const s = await conn.sendTransaction(tx, [K.kp]); await conn.confirmTransaction(s, 'confirmed'); });
}
const waitUntil = async (ts, label) => { const ms = (ts - Math.floor(Date.now() / 1000) + 3) * 1000; if (ms > 0) { log('waiting', Math.round(ms / 1000) + 's for', label); await core.sleep(ms); } };
/** mUSDC delta of the fee payer in a past transaction, read from chain. */
async function usdcDelta(sig) {
  const tx = await core.retry('tx', () => conn.getTransaction(sig, { maxSupportedTransactionVersion: 0, commitment: 'confirmed' }));
  if (!tx) throw new Error('transaction not found: ' + sig);
  const owner = tx.transaction.message.staticAccountKeys[0].toBase58();
  const sum = (a) => (a || []).filter((b) => b.owner === owner && b.mint === core.USDC.toBase58()).reduce((x, b) => x + Number(b.uiTokenAmount.amount), 0);
  return { owner, usdc: (sum(tx.meta.postTokenBalances) - sum(tx.meta.preTokenBalances)) / 1e6, programs: tx.transaction.message.compiledInstructions.map((i) => tx.transaction.message.staticAccountKeys[i.programIdIndex].toBase58()) };
}
/** Independent side computation from the public Coinbase candle (separate code path from the keeper). */
async function independentSide(params, endTs) {
  const first = Math.ceil(endTs / 60) * 60;
  const iso = (t) => new Date(t * 1000).toISOString();
  const open = async (product) => {
    for (let k = 0; k < 5; k++) { const st = first + 60 * k; const rows = await src.getJson('https://api.exchange.coinbase.com/products/' + product + '/candles?granularity=60&start=' + iso(st) + '&end=' + iso(st + 60)); const r = rows.find((x) => x[0] === st); if (r) return r[3]; }
    throw new Error('no candle');
  };
  const price = params.feed === 'ETHBTC' ? (await open('ETH-USD')) / (await open('BTC-USD')) : await open(params.feed + '-USD');
  const above = price > params.strike; const yes = params.cmp === 'above' ? above : price < params.strike;
  return { price, side: yes ? 'yes' : 'no' };
}

// ---------- chain re-verification (every run) ----------
async function verifyVault(addr, label, expect) {
  const pk = new PublicKey(addr);
  const info = await R('acct', () => conn.getAccountInfo(pk, 'confirmed'));
  assert(info && info.owner.equals(core.PROGRAM), label + ': vault account is owned by the pm-AMM program ' + core.PROGRAM.toBase58().slice(0, 8) + '...');
  const v = await K.client.fetchBetVault(pk);
  assert(v && v.launched, label + ': bet vault decodes through the SDK and launched');
  return { pk, v };
}
async function verifyRecorded(proofFiles) {
  for (const f of proofFiles) {
    const p = JSON.parse(fs.readFileSync(path.join(PROOF, f), 'utf8'));
    const sg = (l) => (p.signatures.find((s) => s.label === l) || {}).sig;
    log('re-verifying from chain:', f);
    if (p.vaults.B) {
      const { v } = await verifyVault(p.vaults.B, 'B judge'); assert(v.settled && v.winningSide === 1, 'B settled for YES');
      const rm = await core.resolutionMemo(conn, new PublicKey(p.vaults.B));
      assert(rm && rm.memo.how === 'concession' && rm.memo.side === 'yes', 'B resolve Memo records a concession and YES');
      const sigOk = nacl.sign.detached.verify(new TextEncoder().encode('takers:concede:' + p.vaults.B + ':' + rm.memo.conceded + ':' + (await K.client.fetchBetVault(new PublicKey(p.vaults.B))).marketEndTs.toString()), bs58.decode(rm.memo.sigB58), new PublicKey(rm.memo.by).toBytes());
      assert(sigOk, 'B concession signature verifies offline against the conceding wallet ' + rm.memo.by.slice(0, 8) + '...');
      assert((await usdcDelta(sg('B alice claim'))).usdc >= 19.99, 'B winner claim paid the whole pot (read from the claim transaction)');
    }
    if (p.vaults.C) {
      const { v } = await verifyVault(p.vaults.C, 'C void'); assert(v.voided, 'C is voided on chain');
      const a = await usdcDelta(sg('C alice claim')), b = await usdcDelta(sg('C bob claim'));
      assert(Math.abs(a.usdc - 5) < 0.01 && Math.abs(b.usdc - 5) < 0.01, 'C refunds 5 and 5 read from the claim transactions (' + a.usdc.toFixed(4) + ', ' + b.usdc.toFixed(4) + ')');
      const vt = await usdcDelta(sg('C void by mallory (stranger)')).catch(() => null);
      assert(vt && vt.owner !== K.kp.publicKey.toBase58(), 'C was voided by a stranger wallet, not the resolver');
    }
    if (p.pyth) {
      const { v } = await verifyVault(p.pyth.vault, 'pyth vault ' + p.pyth.vault.slice(0, 6)); assert(v.settled, 'pyth vault settled');
      const bet = await board.getBet(p.pyth.vault); const rm = bet.resolution;
      assert(rm && rm.by === 'coinbase-1m-open' && rm.t >= bet.endTs && rm.t < bet.endTs + 360, 'resolution reading is the deadline candle: t=' + (rm && rm.t) + ' endTs=' + (bet && bet.endTs));
      const re = await keeper.readOutcome(bet);
      assert(re.status === 'ready' && re.memo.t === rm.t && Math.abs(re.memo.value - rm.value) / rm.value < 1e-9, 'keeper deadline-candle code reproduces the recorded reading now: t=' + (re.memo && re.memo.t) + ' value=' + (re.memo && re.memo.value));
      const ind = await independentSide(bet.params, bet.endTs);
      assert(Math.abs(ind.price - rm.value) / rm.value < 1e-6, 'recorded deadline price ' + rm.value + ' equals the Coinbase candle open re-fetched now ' + ind.price);
      assert(keeper.sideOfPyth(bet.params, rm.value) === ind.side && rm.side === ind.side, 'keeper side logic, Memo side and independent side all say ' + ind.side);
      assert(v.winningSide === (ind.side === 'yes' ? 1 : 2), 'on-chain winning side matches the deadline reading');
      if (p.pyth.claimWinner) { const w = await usdcDelta(sg(p.pyth.claimWinner)); assert(w.usdc > p.pyth.winnerStake, 'winner claim ' + w.usdc.toFixed(4) + ' mUSDC exceeds its ' + p.pyth.winnerStake + ' stake (read from chain)'); }
      if (p.pyth.claimLoser) { const l = await usdcDelta(sg(p.pyth.claimLoser)); assert(l.usdc === 0, 'loser claim pays 0 (read from chain)'); }
    }
  }
}
/** Program-executed simulation of the exact swap on a live market: no state change, no buy on a demo market. */
async function simSwapCheck(marketAddr, who) {
  const market = new PublicKey(marketAddr); const m = await who.client.fetchMarket(market);
  assert(m && !m.resolved && core.toNum(m.endTs) > Date.now() / 1000 + 120, 'live market ' + marketAddr.slice(0, 6) + ' is open');
  const raw = 1_000_000; const f = core.math.i80f48ToNumber;
  const lAcc = f(m.lZero) * Math.sqrt(Math.max(core.toNum(m.endTs) - core.toNum(m.lastAccrualTs), 1));
  const quote = core.math.estimateSwapOutput(f(m.reserveYes), f(m.reserveNo), lAcc, raw * 0.98, 'yes').output;
  const simOut = await sim.simulateSwapOutput(who.client, conn, who.kp.publicKey, market, 'usdcToYes', raw);
  assert(simOut > 0, 'the program, run by simulateTransaction, pays ' + simOut + ' base units for 1 mUSDC of YES');
  assert(Math.abs(quote / simOut - 1) < 0.05, 'accrual-aware quote ' + quote.toFixed(0) + ' is within 5% of the program output (' + ((quote / simOut - 1) * 100).toFixed(2) + '%)');
}

async function live(alice, bob, carol, mallory) {
  const spot = await src.readPyth('SOL'); const strike = Math.round(spot.price * 100) / 100;
  const memo = { v: 1, tw: '0', by: '0', yes: '@sakibimam', no: '@aarav1656', src: 'pyth', p: { feed: 'SOL', cmp: 'above', strike } };
  const created = await R('create', () => core.createBet(K.client, { name: 'SOL above ' + strike.toFixed(2) + ' in 8 min?', commitSecs: COMMIT, marketSecs: MARKET, memo, resolver: K.client.walletPubkey() }));
  const vault = created.vault; record('L create', created.sig); log('live vault', vault.toBase58());
  record('L alice YES 30', await R('c', () => alice.client.send.betCommit(vault, 'yes', 30)));
  record('L bob NO 20', await R('c', () => bob.client.send.betCommit(vault, 'no', 20)));
  await waitUntil(core.toNum((await K.client.fetchBetVault(vault)).commitEndTs), 'commit window');
  await mustFail('bob commits after commitEndTs', () => bob.client.send.betCommit(vault, 'no', 1), 'CommitPhaseClosed');
  const l = await R('launch', () => K.client.send.launchBetVault(vault)); record('L launch', l.signature); const market = new PublicKey(l.marketPda);
  const bv = await K.client.fetchBetVault(vault); const m0 = await K.client.fetchMarket(market);
  assert(bv.priceBps === 6000 && Math.abs(core.priceOf(m0) - 0.6) < 0.01 && m0.authority.equals(vault), 'launch odds 6000 bps, market authority is the vault PDA');
  record('L carol buys 5 mUSDC YES', await R('swap', () => carol.client.send.swap(market, 'usdcToYes', 5_000_000, 0))); await core.sleep(1500);
  assert(core.priceOf(await K.client.fetchMarket(market)) > core.priceOf(m0), 'YES price rose after carol buy');
  await mustFail('keeper resolves before endTs', () => K.client.send.resolveBetVault(vault, 'yes'), 'MarketNotExpired');
  await mustFail('mallory resolves before endTs', () => mallory.client.send.resolveBetVault(vault, 'yes'), 'Unauthorized');
  // stale market case: nobody touches the market for minutes, then a naive formula minOutput must revert while the guard lands
  const idleUntil = Math.floor(Date.now() / 1000) + Number(process.env.IDLE_SECS || 150); await waitUntil(idleUntil, 'idle period (market left untouched)');
  const m1 = await K.client.fetchMarket(market); const now = Math.floor(Date.now() / 1000); const f = core.math.i80f48ToNumber;
  const idle = now - core.toNum(m1.lastAccrualTs);
  const naiveL = f(m1.lZero) * Math.sqrt(Math.max(core.toNum(m1.endTs) - now, 1));
  const naive = core.math.estimateSwapOutput(f(m1.reserveYes), f(m1.reserveNo), naiveL, 2e6 * 0.98, 'yes').output;
  const simOut = await sim.simulateSwapOutput(carol.client, conn, carol.kp.publicKey, market, 'usdcToYes', 2_000_000);
  assert(idle >= 120, 'market last accrued ' + idle + 's ago');
  assert(naive * 0.99 > simOut * 1.02, 'snapshot-formula minOutput (' + Math.floor(naive * 0.99) + ') exceeds what the program pays (' + simOut + '): the old path would revert');
  await mustFail('swap with the formula minOutput on the idle market', () => carol.client.send.swap(market, 'usdcToYes', 2_000_000, Math.floor(naive * 0.99)), 'SlippageExceeded');
  record('L carol guarded swap on the idle market', await sim.swapWithGuard(carol.client, conn, market, 'usdcToYes', 2_000_000, Math.floor(naive * 0.99)));
  const end = core.toNum(bv.marketEndTs); await waitUntil(end, 'expiry');
  await mustFail('mallory (not the resolver) resolves after expiry', () => mallory.client.send.resolveBetVault(vault, 'yes'), 'Unauthorized');
  let out; const stop = Date.now() + 20 * 60 * 1000;
  for (;;) { out = await keeper.readOutcome(await board.getBet(vault.toBase58())); if (out.status === 'ready') break; if (out.status === 'hold') assert(false, 'oracle cross-check hold: ' + out.why); if (Date.now() > stop) assert(false, 'no deadline reading'); log('waiting:', out.why); await core.sleep(15000); }
  const ind = await independentSide({ feed: 'SOL', cmp: 'above', strike }, end);
  assert(out.side === ind.side, 'keeper deadline reading says ' + out.side + ' and the independent Coinbase read says ' + ind.side + ' (price ' + ind.price + ' vs strike ' + strike + ')');
  const ra = await keeper.resolveAndSettle(await board.getBet(vault.toBase58()), out); record('L resolve (deadline reading memo)', ra.resolveSig); record('L settle', ra.settleSig);
  const winner = ind.side === 'yes' ? alice : bob, loser = ind.side === 'yes' ? bob : alice; const stake = { alice: 30, bob: 20 };
  const w0 = await bal(winner.ata), l0 = await bal(loser.ata);
  const cw = record('L claim winner', await R('claim', () => winner.client.send.claimBet(vault))); await core.sleep(1200);
  const cl = record('L claim loser', await R('claim', () => loser.client.send.claimBet(vault))); await core.sleep(1200);
  assert((await bal(winner.ata)) - w0 > stake[winner.name] && (await bal(loser.ata)) - l0 === 0, 'winner ' + winner.name + ' paid more than its stake, loser paid 0');
  if (ind.side === 'yes') { const c0 = await bal(carol.ata); record('L carol claimWinnings', await R('claim', () => carol.client.send.claimWinnings(market))); assert((await bal(carol.ata)) - c0 > 5, 'carol (YES) claim pays more than her buys'); }
  assert((await bal(K.client.marketVault(market))) < 0.0001 && (await bal(K.client.betVaultCollateral(vault, core.USDC))) < 0.0001, 'market vault and bet vault both below 0.0001 after all claims');
  const f2 = path.join(PROOF, 'e2e-live-' + Date.now() + '.json');
  fs.writeFileSync(f2, JSON.stringify({ finished: new Date().toISOString(), cluster: 'devnet', program: core.PROGRAM.toBase58(), vaults: {}, pyth: { vault: vault.toBase58(), market: market.toBase58(), winnerStake: stake[winner.name], claimWinner: 'L claim winner', claimLoser: 'L claim loser' }, signatures: sigs }, null, 2));
  log('live proof written', f2);
}

async function main() {
  log('keeper', K.kp.publicKey.toBase58(), 'sol', (await conn.getBalance(K.kp.publicKey)) / 1e9, LIVE ? 'LIVE mode' : 'verify mode');
  const alice = burner('alice'), bob = burner('bob'), carol = burner('carol'), mallory = burner('mallory');
  const twf = path.join(PROOF, 'team-wallets.json'); const known = fs.existsSync(twf) ? JSON.parse(fs.readFileSync(twf, 'utf8')) : [];
  fs.writeFileSync(twf, JSON.stringify([...new Set([...known, ...[alice, bob, carol, mallory].map((u) => u.kp.publicKey.toBase58())])], null, 1));
  const tw = await src.tweet('2128935088218153326'); assert(tw.author === 'ClemensCrypto', 'syndication returns ClemensCrypto for 2128935088218153326');
  const pm = parse.parseMention('@Sakibimam bet? 30 at 60% by 6 minutes', Math.floor(Date.now() / 1000)); assert(pm.yesBps === 6000 && pm.stake === 30, 'parser reads stake 30 at 6000 bps');
  const files = fs.readdirSync(PROOF).filter((f) => /^e2e-(live-)?\d+\.json$/.test(f)).sort();
  assert(files.length > 0, 'recorded proof files exist: ' + files.join(', '));
  const hidden = board.hiddenVaults(); assert(hidden.size >= 3, 'test vaults opened under real handles are hidden from the board');
  const bets = await board.listBets(conn); assert(!bets.some((b) => hidden.has(b.address)), 'board lists none of the hidden vaults (' + bets.length + ' bets listed)');
  assert(bets.every((b) => [b.yes, b.no, b.judge].every((h) => !h || board.PARTY_ALLOW.has(String(h).toLowerCase()))), 'every party on the board is an owner account or an open seat (no third-party X user)');
  assert((await board.getBet('8p1TuHqwNFiJXefiqiCDwyRnr7A2P9wpwwt6J78gZCPu')) === null, 'a hidden vault answers null on direct lookup');
  await verifyRecorded(files);
  let priced = 0;
  for (const b of bets.filter((x) => x.phase === 'live')) {
    const mdl = await src.model(b); if (!mdl) continue; priced++;
    const pool = Math.round(core.priceOf(await K.client.fetchMarket(new PublicKey(b.market))) * 10000);
    assert(Math.abs(pool - mdl.bps) <= 500, 'pool ' + pool + ' bps within 500 of the source model ' + mdl.bps + ' (' + mdl.reading + '): ' + b.name);
  }
  assert(priced > 0, priced + ' live priced bets checked against their source');
  const settled = bets.filter((b) => b.settled);
  assert(settled.length > 0 && settled.every((b) => b.resolution && b.resolution.sig && b.resolution.url), 'all ' + settled.length + ' settled bets carry a source URL and a resolve transaction');
  for (const b of bets.filter((x) => x.kind === 'bet' && (x.phase === 'live' || x.phase === 'opening'))) {
    assert(b.holders && ['yes', 'no'].every((s) => Math.abs(b.holders[s].reduce((a, h) => a + h.usdc, 0) - b[s + 'Total']) < 0.01), 'seat holders add up to the staked totals: ' + b.name);
  }
  const liveMarket = bets.find((b) => b.market && b.phase === 'live' && b.endTs > Date.now() / 1000 + 600);
  assert(!!liveMarket, 'a live market exists for the simulation check');
  await simSwapCheck(liveMarket.market, carol);
  if (LIVE) { for (const [u, sol] of [[alice, 0.01], [bob, 0.01], [carol, 0.01], [mallory, 0.004]]) await topSol(u.kp, sol); await live(alice, bob, carol, mallory); }
  console.log('\nE2E PASS' + (LIVE ? ' (live run)' : ' (chain re-verification)'));
  for (const s of sigs) console.log(' ', s.label.padEnd(40), s.url);
}
main().then(() => process.exit(0)).catch((e) => { console.error('E2E FAIL:', e.logs ? e.logs.slice(-4).join('\n') : (e.stack || e.message)); process.exit(1); });
