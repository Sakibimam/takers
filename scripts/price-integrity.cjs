'use strict';
// Every live priced bet must sit within 5 points of its source model. Reads chain and the source, exits 1 on a miss.
//   node scripts/price-integrity.cjs            table of pool vs model
//   node scripts/price-integrity.cjs attack     a team wallet buys 5 mUSDC YES on a live bet straight on the program,
//                                               then the price must be back within 5 points inside 90 s (needs the keeper loop)
require('../lib/env.cjs');
const path = require('path');
const { PublicKey } = require('@solana/web3.js');
const core = require('../lib/core.cjs'); const src = require('../lib/sources.cjs'); const board = require('../lib/board.cjs'); const sim = require('../lib/simulate.cjs');
const LIMIT = 500;

async function table(conn) {
  const client = core.readClient(conn); const rows = [];
  for (const b of await board.listBets(conn)) {
    if (b.phase !== 'live') continue;
    const mdl = await src.model(b); if (!mdl) continue;
    const pool = Math.round(core.priceOf(await client.fetchMarket(new PublicKey(b.market))) * 10000);
    rows.push({ bet: b, pool, model: mdl.bps, reading: mdl.reading, gap: Math.abs(pool - mdl.bps) });
  }
  return rows;
}
const print = (rows) => { console.log('read at', new Date().toISOString()); for (const r of rows) console.log((r.gap <= LIMIT ? 'ok  ' : 'FAIL'), (r.pool / 100).toFixed(2).padStart(6) + '% pool', (r.model / 100).toFixed(2).padStart(6) + '% model', 'gap', (r.gap / 100).toFixed(2), '|', r.bet.name, '|', r.reading, '|', r.bet.address); };

async function attack(conn, rows) {
  // the most balanced bet moves the furthest for the same stake
  const t = rows.slice().sort((a, b) => Math.abs(a.model - 5000) - Math.abs(b.model - 5000))[0];
  const kp = core.loadKeypair(path.join(__dirname, '..', '.keys', 'e2e-carol.json'));
  if (!board.teamWallets().includes(kp.publicKey.toBase58())) throw new Error('attacker is not a team wallet');
  const client = core.clientFor(kp, conn); const market = new PublicKey(t.bet.market);
  const sig = await sim.swapWithGuard(client, conn, market, 'usdcToYes', 5_000_000, 0);
  const price = async () => Math.round(core.priceOf(await client.fetchMarket(market)) * 10000);
  const moved = await price();
  console.log('team buy on', t.bet.name, sig, '| price', t.pool, '->', moved, 'bps');
  const start = Date.now();
  for (;;) {
    const now = await price(); const mdl = (await src.model(t.bet)).bps;
    if (Math.abs(now - mdl) <= LIMIT) { console.log('ok   restored to', now, 'bps (model', mdl + ') after', Math.round((Date.now() - start) / 1000), 's'); return Math.abs(moved - t.model) > LIMIT; }
    if (Date.now() - start > 90000) { console.log('FAIL price still', now, 'bps, model', mdl, 'after 90 s'); return false; }
    await core.sleep(4000);
  }
}

(async () => {
  const conn = core.connection(); const rows = await table(conn); print(rows);
  if (!rows.length) { console.log('FAIL no live priced bet to check'); process.exit(1); }
  if (process.argv[2] === 'attack') process.exit((await attack(conn, rows)) ? 0 : 1);
  process.exit(rows.every((r) => r.gap <= LIMIT) ? 0 : 1);
})().catch((e) => { console.error(e.message); process.exit(1); });
