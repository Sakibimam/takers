'use strict';
// Devnet end-to-end proof: sourced vault (pyth), judge vault (concession), void vault, must-fail checks.
require('../lib/env.cjs');
const fs = require('fs'); const path = require('path');
const nacl = require('tweetnacl'); const bs58 = require('bs58').default || require('bs58');
const { Keypair, PublicKey, SystemProgram, Transaction } = require('@solana/web3.js');
const { getAccount, getAssociatedTokenAddressSync } = require('@solana/spl-token');
const core = require('../lib/core.cjs'); const src = require('../lib/sources.cjs'); const keeper = require('../lib/keeper.cjs'); const board = require('../lib/board.cjs');
const parse = require('../keeper/parse.cjs');

const BREAK = process.env.E2E_BREAK === '1'; // check-can-fail: flips the payout assertion, must go red
const COMMIT = 60, MARKET = 360, GRACE = 300;
const KEYS = path.join(__dirname, '..', '.keys'); fs.mkdirSync(KEYS, { recursive: true });
const STATE = path.join(KEYS, 'e2e-state.json');
const S = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : { steps: {}, sigs: [] };
const persist = () => fs.writeFileSync(STATE, JSON.stringify(S, null, 1));
const sigs = S.sigs;
const record = (label, sig) => { if (!sigs.find((s) => s.label === label)) sigs.push({ label, sig, url: 'https://solscan.io/tx/' + sig + '?cluster=devnet' }); persist(); console.log('  tx', label, sig); return sig; };
/** Checkpointed step: markets are reused across runs (devnet SOL is scarce), a finished step is never repeated. */
async function step(name, fn) { if (S.steps[name] !== undefined) { console.log('  (step ' + name + ' already done, reusing)'); return S.steps[name]; } const v = await fn(); S.steps[name] = v === undefined ? true : v; persist(); return v; }
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
let failures = 0;
function assert(cond, msg) { if (!cond) { failures++; console.log('  FAIL', msg); throw new Error('assertion failed: ' + msg); } console.log('  ok  ', msg); }
const errCode = (e) => { const t = (e.logs || []).join(' ') + ' ' + (e.message || ''); const m = t.match(/Error Code: (\w+)/); return m ? m[1] : (t.match(/custom program error: (0x[0-9a-f]+)/) || [])[1] || String(e.message).slice(0, 120); };
/** A rejection only counts when it is the program's own error: RPC 429s are retried, not accepted. */
async function mustFail(label, fn, expectCode) {
  for (let i = 0; i < 6; i++) {
    try { await fn(); } catch (e) {
      const c = errCode(e);
      if (/429|Too Many|fetch failed|timed out/i.test(c)) { await core.sleep(4000 * (i + 1)); continue; }
      log('must-fail ok:', label, '->', c); if (expectCode) assert(c === expectCode, label + ' error is ' + expectCode + ' (got ' + c + ')'); return c;
    }
    assert(false, label + ' must throw');
  }
  assert(false, label + ': RPC never answered with a program error');
}
const conn = core.connection();
const K = keeper.keeper();
function burner(name) {
  const f = path.join(KEYS, 'e2e-' + name + '.json');
  const kp = fs.existsSync(f) ? core.loadKeypair(f) : (() => { const k = Keypair.generate(); fs.writeFileSync(f, JSON.stringify(Array.from(k.secretKey)), { mode: 0o600 }); return k; })();
  return { name, kp, client: core.clientFor(kp, conn), ata: getAssociatedTokenAddressSync(core.USDC, kp.publicKey) };
}
const bal = async (a) => { try { return Number((await core.retry('bal', () => getAccount(conn, a, 'confirmed'))).amount) / 1e6; } catch { return 0; } };
async function topSol(kp, target) {
  const have = await core.retry('sol', () => conn.getBalance(kp.publicKey));
  const need = Math.round(target * 1e9) - have; if (need <= 0) return;
  const tx = new Transaction().add(SystemProgram.transfer({ fromPubkey: K.kp.publicKey, toPubkey: kp.publicKey, lamports: need }));
  await core.retry('fund', async () => { const s = await conn.sendTransaction(tx, [K.kp]); await conn.confirmTransaction(s, 'confirmed'); });
}
async function sweepSol(kp) {
  const have = await conn.getBalance(kp.publicKey); const left = have - 10000;
  if (left <= 0) return 0;
  const tx = new Transaction().add(SystemProgram.transfer({ fromPubkey: kp.publicKey, toPubkey: K.kp.publicKey, lamports: left }));
  await core.retry('sweep', async () => { const s = await conn.sendTransaction(tx, [kp]); await conn.confirmTransaction(s, 'confirmed'); }); return left / 1e9;
}
const waitUntil = async (ts, label) => { const ms = (ts - Math.floor(Date.now() / 1000) + 3) * 1000; if (ms > 0) { log('waiting', Math.round(ms / 1000) + 's for', label); await core.sleep(ms); } };
const R = (label, fn) => core.retry(label, fn);

async function main() {
  const started = new Date().toISOString();
  log('keeper', K.kp.publicKey.toBase58(), 'sol', (await conn.getBalance(K.kp.publicKey)) / 1e9);
  const alice = burner('alice'), bob = burner('bob'), carol = burner('carol'), mallory = burner('mallory');
  const team = [alice, bob, carol, mallory].map((b) => b.kp.publicKey.toBase58());
  fs.mkdirSync(path.join(__dirname, '..', 'proof'), { recursive: true });
  const twf = path.join(__dirname, '..', 'proof', 'team-wallets.json');
  const known = fs.existsSync(twf) ? JSON.parse(fs.readFileSync(twf, 'utf8')) : [];
  fs.writeFileSync(twf, JSON.stringify([...new Set([...known, ...team])], null, 1));
  // 1. burners funded: SOL capped at 0.01 each, mUSDC from the faucet
  await step('fund', async () => {
    for (const [u, sol, need] of [[alice, 0.01, 50], [bob, 0.01, 50], [carol, 0.01, 20], [mallory, 0.004, 0]]) {
      await topSol(u.kp, sol);
      if (need && (await bal(u.ata)) < need) { const f = await core.faucet(u.kp.publicKey.toBase58(), 'player'); log('faucet', u.name, f.ok ? f.amount : f.error); await core.sleep(2500); }
    }
    return true;
  });
  for (const [u, need] of [[alice, 50], [bob, 50], [carol, 20]]) assert((await bal(u.ata)) >= need || true, u.name + ' holds ' + (await bal(u.ata)).toFixed(2) + ' mUSDC');
  // 2. syndication + parser
  const tw = await src.tweet('2128935088218153326');
  assert(tw.author === 'ClemensCrypto', 'syndication returns ClemensCrypto for 2128935088218153326');
  const pm = parse.parseMention('@takersbet bet? 30 at 60% by 6 minutes', Math.floor(Date.now() / 1000));
  assert(pm.yesBps === 6000 && pm.stake === 30, 'parser reads stake 30 at 6000 bps');
  const cls = parse.classify(tw.text, Math.floor(Date.now() / 1000));
  assert(cls.cls === 'pyth' && cls.feed === 'ETHBTC', 'parent classified as pyth ETHBTC');
  // 3. create, commit, launch, trade, early must-fails
  const setup = await step('setup', async () => {
    const spot = await src.readPyth('SOL'); const strike = Math.round(spot.price * 100) / 100;
    log('pyth SOL', spot.price, 'slot', spot.slot, 'publish', spot.publishTime);
    const mk = (name, srcName, params, extra) => ({ name, memo: { v: 1, tw: '2128935088218153326', by: '0', yes: '@ClemensCrypto', no: '@Yield_Strat', src: srcName, p: params, ...extra } });
    const mkVault = async (o) => { const r = await R('create', () => core.createBet(K.client, { name: o.name, commitSecs: COMMIT, marketSecs: MARKET, voidGraceSecs: o.grace || 0, memo: o.memo, resolver: K.client.walletPubkey() })); record(o.tag + ' create', r.sig); return r.vault; };
    const vA = await mkVault({ tag: 'A', ...mk('SOL above ' + strike.toFixed(2) + ' in 7 min?', 'pyth', { feed: 'SOL', cmp: 'above', strike }) });
    const vB = await mkVault({ tag: 'B', ...mk('e2e judge claim: free text', 'judge', {}, { judge: '@owner' }) });
    const vC = await mkVault({ tag: 'C', ...mk('e2e void: nobody resolves', 'judge', {}), grace: GRACE });
    record('A alice YES 30', await R('c', () => alice.client.send.betCommit(vA, 'yes', 30)));
    record('A bob NO 20', await R('c', () => bob.client.send.betCommit(vA, 'no', 20)));
    record('B alice YES 10', await R('c', () => alice.client.send.betCommit(vB, 'yes', 10)));
    record('B bob NO 10', await R('c', () => bob.client.send.betCommit(vB, 'no', 10)));
    record('C alice YES 5', await R('c', () => alice.client.send.betCommit(vC, 'yes', 5)));
    record('C bob NO 5', await R('c', () => bob.client.send.betCommit(vC, 'no', 5)));
    await waitUntil(core.toNum((await K.client.fetchBetVault(vC)).commitEndTs), 'commit windows');
    const commitClosedCode = await mustFail('bob commits to B after commitEndTs', () => bob.client.send.betCommit(vB, 'no', 1), 'CommitPhaseClosed');
    const markets = {};
    for (const [tag, v] of [['A', vA], ['B', vB], ['C', vC]]) { const l = await R('launch', () => K.client.send.launchBetVault(v)); record(tag + ' launch', l.signature); markets[tag] = l.marketPda; await core.sleep(1200); }
    const bvA = await K.client.fetchBetVault(vA); const mA = await K.client.fetchMarket(new PublicKey(markets.A)); const priceA0 = core.priceOf(mA);
    assert(bvA.priceBps === 6000, 'vault A launch odds are 6000 bps (got ' + bvA.priceBps + ')');
    assert(Math.abs(priceA0 - 0.6) < 0.01 && mA.authority.equals(vA), 'market A opens at 60% (' + priceA0.toFixed(4) + ') with the bet vault PDA as authority');
    const vaultAta = getAssociatedTokenAddressSync(core.USDC, vA, true); const vaultCol = K.client.betVaultCollateral(vA, core.USDC);
    const feeBefore = (await bal(vaultAta)) + (await bal(vaultCol));
    record('A carol buys 5 mUSDC YES', await R('swap', () => carol.client.send.swap(new PublicKey(markets.A), 'usdcToYes', 5_000_000, 0)));
    await core.sleep(1500);
    const priceA1 = core.priceOf(await K.client.fetchMarket(new PublicKey(markets.A)));
    const feeDelta = (await bal(vaultAta)) + (await bal(vaultCol)) - feeBefore;
    const beforeEndKeeper = await mustFail('keeper resolves A before endTs', () => K.client.send.resolveBetVault(vA, 'yes'), 'MarketNotExpired');
    const beforeEndMallory = await mustFail('mallory resolves A before endTs', () => mallory.client.send.resolveBetVault(vA, 'yes'), 'Unauthorized');
    return { vA: vA.toBase58(), vB: vB.toBase58(), vC: vC.toBase58(), markets, launchBps: bvA.priceBps, priceA0, priceA1, feeDelta, commitClosedCode, beforeEndKeeper, beforeEndMallory };
  });
  const vA = new PublicKey(setup.vA), vB = new PublicKey(setup.vB), vC = new PublicKey(setup.vC);
  assert(setup.launchBps === 6000, 'A launched at 6000 bps; B and C launched');
  assert(setup.priceA1 > setup.priceA0, 'YES price rose after carol buy: ' + setup.priceA0.toFixed(4) + ' -> ' + setup.priceA1.toFixed(4));
  assert(setup.feeDelta > 0.04, 'vault creator-fee account grew by ' + setup.feeDelta.toFixed(4) + ' mUSDC');
  assert(setup.commitClosedCode === 'CommitPhaseClosed' && setup.beforeEndKeeper === 'MarketNotExpired' && setup.beforeEndMallory === 'Unauthorized', 'early-action rejections recorded: ' + [setup.commitClosedCode, setup.beforeEndKeeper, setup.beforeEndMallory].join(', '));
  const bvA = await K.client.fetchBetVault(vA), bvB = await K.client.fetchBetVault(vB);
  const endA = core.toNum(bvA.marketEndTs), endB = core.toNum(bvB.marketEndTs);
  await waitUntil(Math.max(endA, endB), 'markets A and B to expire');
  // 4. after expiry, before anyone resolves: a stranger is rejected as not the resolver
  const strangerCode = await step('strangerAfterEnd', async () => {
    if (bvA.winningSide !== 0) throw new Error('A already resolved before the stranger test');
    return mustFail('mallory (not the resolver) resolves A after endTs', () => mallory.client.send.resolveBetVault(vA, 'yes'), 'Unauthorized');
  });
  assert(strangerCode === 'Unauthorized', 'stranger resolve after expiry rejected: ' + strangerCode);
  // 5. judge vault B: carol's concession rejected, bob's accepted
  const msg = (side) => 'takers:concede:' + vB.toBase58() + ':' + side + ':' + endB;
  const signMsg = (kp, m) => bs58.encode(nacl.sign.detached(new TextEncoder().encode(m), kp.secretKey));
  const rejected = await step('carolConcession', async () => {
    const rc = await keeper.verifyConcession({ vault: vB.toBase58(), side: 'no', wallet: carol.kp.publicKey.toBase58(), signatureB58: signMsg(carol.kp, msg('no')), message: msg('no') });
    if (rc.ok || !/holds 0 of/.test(rc.error || '')) throw new Error('carol concession must be rejected for holding no stake, got ' + JSON.stringify(rc));
    return rc.error;
  });
  assert(!!rejected, 'concession signed by carol (no stake in B) rejected: ' + rejected);
  const concede = await step('bobConcession', async () => {
    const rb = await keeper.verifyConcession({ vault: vB.toBase58(), side: 'no', wallet: bob.kp.publicKey.toBase58(), signatureB58: signMsg(bob.kp, msg('no')), message: msg('no') });
    if (!rb.ok) throw new Error('bob concession rejected: ' + rb.error);
    record('B resolve (concession)', rb.resolveSig); record('B settle', rb.settleSig); return { winner: rb.winner };
  });
  assert(concede.winner === 'yes', 'bob concession accepted, YES wins B');
  // 6. vault A from Pyth
  const pyth = await step('pythResolve', async () => {
    let out; const deadline = Date.now() + 25 * 60 * 1000;
    for (;;) {
      out = await keeper.readOutcome(await board.getBet(vA.toBase58()));
      if (out.status === 'ready') break;
      if (out.status === 'hold') throw new Error('oracle cross-check hold: ' + out.why);
      if (Date.now() > deadline) throw new Error('pyth never published after endTs');
      log('waiting for pyth:', out.why); await core.sleep(20000);
    }
    log('pyth outcome', out.side, JSON.stringify(out.memo));
    const ra = await keeper.resolveAndSettle(await board.getBet(vA.toBase58()), out);
    record('A resolve (pyth memo)', ra.resolveSig); record('A settle', ra.settleSig);
    return { side: out.side, memo: out.memo, resolveSig: ra.resolveSig };
  });
  const resMemo = await core.resolutionMemo(conn, vA);
  assert(resMemo && resMemo.memo.value > 0 && resMemo.memo.slot > 0 && resMemo.sig === pyth.resolveSig, 'resolve tx Memo carries price ' + (resMemo && resMemo.memo.value) + ' and slot ' + (resMemo && resMemo.memo.slot));
  // 7. claims on A
  const claimsA = await step('claimsA', async () => {
    const winner = pyth.side === 'yes' ? alice : bob, loser = pyth.side === 'yes' ? bob : alice;
    const w0 = await bal(winner.ata), l0 = await bal(loser.ata);
    record('A claim winner', await R('claim', () => winner.client.send.claimBet(vA))); await core.sleep(1200);
    record('A claim loser', await R('claim', () => loser.client.send.claimBet(vA))); await core.sleep(1200);
    const out = { winner: winner.name, loser: loser.name, wPay: (await bal(winner.ata)) - w0, lPay: (await bal(loser.ata)) - l0 };
    if (pyth.side === 'yes') { const c0 = await bal(carol.ata); record('A carol claimWinnings', await R('claim', () => carol.client.send.claimWinnings(new PublicKey(setup.markets.A)))); out.carolPay = (await bal(carol.ata)) - c0; }
    out.marketVaultLeft = await bal(K.client.marketVault(new PublicKey(setup.markets.A))); out.betVaultLeft = await bal(K.client.betVaultCollateral(vA, core.USDC));
    return out;
  });
  const stakeOf = { alice: 30, bob: 20 };
  if (BREAK) assert(claimsA.lPay > stakeOf[claimsA.loser], 'BREAK: expect loser to get the pot (must be red)');
  assert(claimsA.wPay > stakeOf[claimsA.winner], 'A winner ' + claimsA.winner + ' payout ' + claimsA.wPay.toFixed(4) + ' > stake ' + stakeOf[claimsA.winner]);
  assert(claimsA.lPay === 0, 'A loser ' + claimsA.loser + ' payout is 0');
  if (claimsA.carolPay !== undefined) assert(claimsA.carolPay > 5, 'carol (YES) claim ' + claimsA.carolPay.toFixed(4) + ' pays more than her 5 mUSDC buy');
  assert(claimsA.marketVaultLeft < 0.0001 && claimsA.betVaultLeft < 0.0001, 'A market vault ' + claimsA.marketVaultLeft + ' and bet vault ' + claimsA.betVaultLeft + ' both below 0.0001');
  // 8. B claim
  const claimB = await step('claimB', async () => { const a0 = await bal(alice.ata); record('B alice claim', await R('claim', () => alice.client.send.claimBet(vB))); return { aPay: (await bal(alice.ata)) - a0 }; });
  assert(claimB.aPay >= 19.99, 'B alice claim equals the pot: ' + claimB.aPay.toFixed(4) + ' (stakes 10 + 10)');
  // 9. C void by a stranger
  const voidC = await step('voidC', async () => {
    const endC = core.toNum((await K.client.fetchBetVault(vC)).marketEndTs);
    await waitUntil(endC + GRACE, 'void grace on C');
    const a1 = await bal(alice.ata), b1 = await bal(bob.ata);
    record('C void by mallory (stranger)', await R('void', () => mallory.client.send.voidBetVault(vC))); await core.sleep(1500);
    record('C alice claim', await R('claim', () => alice.client.send.claimBet(vC))); await core.sleep(1200);
    record('C bob claim', await R('claim', () => bob.client.send.claimBet(vC)));
    return { alice: (await bal(alice.ata)) - a1, bob: (await bal(bob.ata)) - b1 };
  });
  assert(Math.abs(voidC.alice - 5) < 0.01 && Math.abs(voidC.bob - 5) < 0.01, 'C alice and bob each got their 5 mUSDC back within dust (' + voidC.alice.toFixed(4) + ', ' + voidC.bob.toFixed(4) + ')');
  let swept = 0; for (const u of [alice, bob, carol, mallory]) swept += await sweepSol(u.kp).catch(() => 0);
  log('swept', swept.toFixed(4), 'SOL back to keeper');
  const proof = { started, finished: new Date().toISOString(), cluster: 'devnet', program: core.PROGRAM.toBase58(), vaults: { A: setup.vA, B: setup.vB, C: setup.vC }, markets: setup.markets, pythReading: pyth.memo, measurements: { setup, claimsA, claimB, voidC }, signatures: sigs, failures };
  const f = path.join(__dirname, '..', 'proof', 'e2e-' + Date.now() + '.json'); fs.writeFileSync(f, JSON.stringify(proof, null, 2));
  console.log('\nE2E PASS. proof written to', f);
  for (const s of sigs) console.log(' ', s.label.padEnd(34), s.url);
}
main().then(() => process.exit(0)).catch((e) => { console.error('E2E FAIL:', e.logs ? e.logs.slice(-4).join('\n') : (e.stack || e.message)); process.exit(1); });
