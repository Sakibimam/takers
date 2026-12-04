'use strict';
// Stale-market swap case: quote from the account snapshot vs what the program pays now, then a guarded swap.
// Usage: node scripts/takers-stale-swap.cjs <market> [minutes-stale-min]
require('../lib/env.cjs');
const fs = require('fs'); const path = require('path');
const { PublicKey } = require('@solana/web3.js');
const core = require('../lib/core.cjs'); const sim = require('../lib/simulate.cjs');
const { estimateSwapOutput, i80f48ToNumber } = core.math;
(async () => {
  const conn = core.connection(); const kp = core.loadKeypair(path.join(__dirname, '..', '.keys', 'e2e-carol.json')); const client = core.clientFor(kp, conn);
  const market = new PublicKey(process.argv[2]); const m = await client.fetchMarket(market);
  const idle = Math.floor(Date.now() / 1000) - core.toNum(m.lastAccrualTs);
  const raw = 2_000_000; const now = Math.floor(Date.now() / 1000);
  const lEff = i80f48ToNumber(m.lZero) * Math.sqrt(Math.max(core.toNum(m.endTs) - now, 1));
  const est = estimateSwapOutput(i80f48ToNumber(m.reserveYes), i80f48ToNumber(m.reserveNo), lEff, raw * 0.98, 'yes').output;
  const lAcc = i80f48ToNumber(m.lZero) * Math.sqrt(Math.max(core.toNum(m.endTs) - core.toNum(m.lastAccrualTs), 1));
  const estAcc = estimateSwapOutput(i80f48ToNumber(m.reserveYes), i80f48ToNumber(m.reserveNo), lAcc, raw * 0.98, 'yes').output;
  const simOut = await sim.simulateSwapOutput(client, conn, kp.publicKey, market, 'usdcToYes', raw);
  console.log('market idle for', idle, 's | formula quote', est.toFixed(0), '| program simulate', simOut, '| formula overstates by', ((est / simOut - 1) * 100).toFixed(3) + '%');
  console.log('accrual-aware quote (liquidity at last accrual)', estAcc.toFixed(0), '| off by', ((estAcc / simOut - 1) * 100).toFixed(3) + '%');
  const formulaMin = Math.floor(est * 0.99);
  const naive = simOut < formulaMin ? 'REVERTS (SlippageExceeded)' : 'would pass';
  console.log('formula minOut (99% of quote)', formulaMin, 'vs program output', simOut, '->', naive);
  const sig = await sim.swapWithGuard(client, conn, market, 'usdcToYes', raw, formulaMin);
  console.log('guarded swap landed', sig);
  process.exit(0);
})().catch((e) => { console.error('STALE-SWAP FAIL', e.logs ? e.logs.slice(-3) : e.message); process.exit(1); });
