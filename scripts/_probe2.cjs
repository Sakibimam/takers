require('../lib/env.cjs');
const c = require('../lib/core.cjs'); const { PublicKey } = require('@solana/web3.js');
(async () => {
  const conn = c.connection(); const kp = c.loadKeypair(process.env.KEEPER_KEYPAIR); const cl = c.clientFor(kp, conn);
  const r = await c.createBet(cl, { name: 'probe2: SOL above 61.50 in 6 min?', commitSecs: 60, marketSecs: 370, memo: { v: 1, tw: '0', by: '0', yes: '@a', no: '@b', src: 'judge', p: {} } });
  const vault = r.vault;
  await cl.send.betCommit(vault, 'yes', 3); await cl.send.betCommit(vault, 'no', 2);
  const v = await cl.fetchBetVault(vault); const wait = Number(v.commitEndTs) - Math.floor(Date.now()/1000) + 2;
  console.log('vault', vault.toBase58(), 'wait', wait); await c.sleep(Math.max(0, wait) * 1000);
  const b1 = await conn.getBalance(kp.publicKey);
  const l = await cl.send.launchBetVault(vault); const b2 = await conn.getBalance(kp.publicKey);
  console.log('launch', l.marketPda, l.signature, 'cost SOL', (b1 - b2) / 1e9);
  const m = await cl.fetchMarket(new PublicKey(l.marketPda)); console.log('price', c.priceOf(m), 'name', c.decodeName(m.name), 'end', m.endTs.toString());
})().catch((e) => { console.error('ERR', e.logs ? e.logs.slice(-3) : e.message); process.exit(1); });
