'use strict';
// Stale-market e2e: a short market left untouched for 3 minutes, then quote-vs-program comparison and a guarded swap.
// Creates one bet vault (about 0.034 SOL of rent): pass a market address to skip creation and reuse it.
require('../lib/env.cjs');
const { PublicKey } = require('@solana/web3.js');
const core = require('../lib/core.cjs'); const src = require('../lib/sources.cjs'); const K = require('../lib/keeper.cjs');
const { execFileSync } = require('child_process');
const IDLE = Number(process.env.IDLE_SECS || 180);
(async () => {
  let market = process.argv[2];
  if (!market) {
    const spot = await src.readPyth('SOL'); const strike = Math.round(spot.price * 100) / 100;
    const s = await K.seedPyth('SOL', 'above', strike, Math.floor(Date.now() / 1000) + 600);
    const commitSecs = 60; const endTs = Math.floor(Date.now() / 1000) + commitSecs + 430;
    const r = await K.createFromSpec({ tw: '0', by: '0', yes: '@takersbet', no: 'open', src: 'pyth', params: { feed: 'SOL', cmp: 'above', strike }, question: 'SOL above ' + strike.toFixed(2) + ' in 8 min?', seedBps: s.seedBps, endTs, stakeUsdc: 20, commitSecs });
    console.log('created', r.address);
    const { client, conn } = K.keeper(); const vault = new PublicKey(r.address);
    const v = await client.fetchBetVault(vault); await core.sleep(Math.max(0, (core.toNum(v.commitEndTs) - Math.floor(Date.now() / 1000) + 2) * 1000));
    let l; try { l = await core.retry('launch', () => client.send.launchBetVault(vault)); market = l.marketPda; console.log('launched', market, l.signature); }
    catch (e) { const b = await client.fetchBetVault(vault); if (!b.launched) throw e; market = b.market.toBase58(); console.log('launched by the keeper loop', market); }
  }
  console.log('leaving the market untouched for', IDLE, 's');
  await core.sleep(IDLE * 1000);
  execFileSync('node', [__dirname + '/takers-stale-swap.cjs', market], { stdio: 'inherit' });
  process.exit(0);
})().catch((e) => { console.error('STALE-E2E FAIL', e.logs ? e.logs.slice(-3) : e.message); process.exit(1); });
