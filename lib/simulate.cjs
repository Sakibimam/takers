'use strict';
// Node twin of web/lib/simulate.ts: minOutput from the program's own simulated answer.
const { ComputeBudgetProgram, PublicKey, TransactionMessage, VersionedTransaction } = require('@solana/web3.js');
const { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync } = require('@solana/spl-token');
const { PROTOCOL_DAO } = require('@pm-amm/sdk');
const tokenAmount = (d) => Number(Buffer.from(d).readBigUInt64LE(64));

async function simulateSwapOutput(client, conn, signer, market, direction, amountIn) {
  const m = await client.fetchMarket(market); if (!m) return null;
  const mint = m.collateralMint; const yes = client.yesMint(market), no = client.noMint(market);
  const outMint = direction === 'usdcToYes' ? yes : direction === 'usdcToNo' ? no : mint;
  const outAta = getAssociatedTokenAddressSync(outMint, signer);
  const idem = (owner, mt, off) => createAssociatedTokenAccountIdempotentInstruction(signer, getAssociatedTokenAddressSync(mt, owner, !!off), owner, mt);
  const ixs = [ComputeBudgetProgram.setComputeUnitLimit({ units: 1400000 }), idem(signer, yes), idem(signer, no), idem(signer, mint), idem(PROTOCOL_DAO, mint, true),
    ...(m.authority.equals(signer) ? [] : [idem(m.authority, mint, true)]),
    await client.ix.swap({ signer, market, direction, amountIn, minOutput: 0, creatorAuthority: m.authority })];
  const msg = new TransactionMessage({ payerKey: signer, recentBlockhash: PublicKey.default.toBase58(), instructions: ixs }).compileToV0Message();
  const pre = await conn.getAccountInfo(outAta, 'confirmed');
  const sim = await conn.simulateTransaction(new VersionedTransaction(msg), { sigVerify: false, replaceRecentBlockhash: true, commitment: 'confirmed', accounts: { encoding: 'base64', addresses: [outAta.toBase58()] } });
  if (sim.value.err) throw new Error('simulation failed: ' + JSON.stringify(sim.value.err) + ' ' + (sim.value.logs || []).slice(-3).join(' | '));
  const post = sim.value.accounts && sim.value.accounts[0]; if (!post) return null;
  return tokenAmount(Buffer.from(post.data[0], 'base64')) - (pre ? tokenAmount(pre.data) : 0);
}
async function swapWithGuard(client, conn, market, direction, amountIn, formulaMinOut) {
  const signer = client.walletPubkey(); let last;
  for (const keep of [0.985, 0.96, 0.9]) {
    let sim = null; try { sim = await simulateSwapOutput(client, conn, signer, market, direction, amountIn); } catch {}
    const minOut = sim != null ? Math.floor(sim * keep) : Math.floor(formulaMinOut * 0.9 * keep);
    try { return await client.send.swap(market, direction, amountIn, minOut); } catch (e) {
      last = e; if (!/SlippageExceeded|slippage/i.test(String(e.message || e) + (e.logs || []).join(' '))) throw e;
    }
  }
  throw last;
}
module.exports = { simulateSwapOutput, swapWithGuard };
