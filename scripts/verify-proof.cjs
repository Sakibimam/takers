'use strict';
// Re-reads the latest e2e proof from chain (no new transactions, no SOL) and re-asserts the payout facts.
// E2E_BREAK=1 flips the payout expectation so the check must go red.
require('../lib/env.cjs');
const fs = require('fs'); const path = require('path');
const core = require('../lib/core.cjs');
const BREAK = process.env.E2E_BREAK === '1';
const dir = path.join(__dirname, '..', 'proof');
const file = fs.readdirSync(dir).filter((f) => /^e2e-\d+\.json$/.test(f)).sort().pop();
const proof = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
const conn = core.connection();
const sig = (label) => (proof.signatures.find((s) => s.label === label) || {}).sig;
async function delta(label) {
  const s = sig(label); if (!s) throw new Error('no signature for ' + label);
  const tx = await core.retry('tx', () => conn.getTransaction(s, { maxSupportedTransactionVersion: 0, commitment: 'confirmed' }));
  const owner = tx.transaction.message.staticAccountKeys[0].toBase58();
  const sum = (a) => (a || []).filter((b) => b.owner === owner && b.mint === core.USDC.toBase58()).reduce((x, b) => x + Number(b.uiTokenAmount.amount), 0);
  return { owner, usdc: (sum(tx.meta.postTokenBalances) - sum(tx.meta.preTokenBalances)) / 1e6, sig: s };
}
let bad = 0; const ok = (c, m) => { console.log((c ? '  ok   ' : '  FAIL ') + m); if (!c) bad++; };
(async () => {
  console.log('verifying', file);
  const w = await delta('A claim winner'), l = await delta('A claim loser');
  const c = new (require('@solana/web3.js').PublicKey)(proof.vaults.A); const rm = await core.resolutionMemo(conn, c);
  const stake = rm && rm.memo.side === 'yes' ? 30 : 20;
  ok(w.usdc > stake, 'A winner claim ' + w.usdc.toFixed(4) + ' mUSDC exceeds its ' + stake + ' stake (resolved ' + (rm && rm.memo.side) + ')');
  ok(BREAK ? l.usdc > 20 : l.usdc === 0, BREAK ? 'BREAK: expects loser to receive the pot' : 'A loser claim pays 0 (got ' + l.usdc + ')');
  const b = await delta('B alice claim'); ok(b.usdc >= 19.99, 'B alice claim equals pot ' + b.usdc.toFixed(4));
  const ca = await delta('C alice claim'), cb = await delta('C bob claim');
  ok(Math.abs(ca.usdc - 5) < 0.01 && Math.abs(cb.usdc - 5) < 0.01, 'C void refunds 5 and 5: ' + ca.usdc.toFixed(4) + ', ' + cb.usdc.toFixed(4));
  ok(rm && rm.memo.value > 0 && rm.memo.slot > 0, 'A resolution memo on chain: price ' + (rm && rm.memo.value) + ' slot ' + (rm && rm.memo.slot));
  console.log(bad ? 'VERIFY FAIL (' + bad + ')' : 'VERIFY PASS'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e.message); process.exit(2); });
