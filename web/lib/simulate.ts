// Swap guard: the pm-AMM program pays from reserves it accrues on every touch, so a quote taken from
// the account snapshot overstates the output on a market nobody has traded for a while. The guard asks
// the program itself (simulateTransaction) and derives minOutput from what it would pay right now.
import { ComputeBudgetProgram, PublicKey, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import type { Connection } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PROTOCOL_DAO } from "@pm-amm/sdk";

type Dir = "usdcToYes" | "usdcToNo" | "yesToUsdc" | "noToUsdc";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Client = any;

const tokenAmount = (data: Buffer) => Number(data.readBigUInt64LE(64));

/** Raw output the program would pay for this swap right now, or null when the simulation cannot run. */
export async function simulateSwapOutput(client: Client, conn: Connection, signer: PublicKey, market: PublicKey, direction: Dir, amountIn: number): Promise<number | null> {
  try {
    const m = await client.fetchMarket(market);
    if (!m) return null;
    const mint = m.collateralMint as PublicKey;
    const yes = client.yesMint(market) as PublicKey, no = client.noMint(market) as PublicKey;
    const outMint = direction === "usdcToYes" ? yes : direction === "usdcToNo" ? no : mint;
    const outAta = getAssociatedTokenAddressSync(outMint, signer);
    const idem = (owner: PublicKey, mt: PublicKey, off = false) => createAssociatedTokenAccountIdempotentInstruction(signer, getAssociatedTokenAddressSync(mt, owner, off), owner, mt);
    const ixs = [
      ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
      idem(signer, yes), idem(signer, no), idem(signer, mint), idem(PROTOCOL_DAO, mint, true),
      ...(m.authority.equals(signer) ? [] : [idem(m.authority, mint, true)]),
      await client.ix.swap({ signer, market, direction, amountIn, minOutput: 0, creatorAuthority: m.authority }),
    ];
    const msg = new TransactionMessage({ payerKey: signer, recentBlockhash: PublicKey.default.toBase58(), instructions: ixs }).compileToV0Message();
    const pre = await conn.getAccountInfo(outAta, "confirmed");
    const sim = await conn.simulateTransaction(new VersionedTransaction(msg), { sigVerify: false, replaceRecentBlockhash: true, commitment: "confirmed", accounts: { encoding: "base64", addresses: [outAta.toBase58()] } });
    if (sim.value.err) return null;
    const post = sim.value.accounts?.[0];
    if (!post) return null;
    const out = tokenAmount(Buffer.from(post.data[0], "base64")) - (pre ? tokenAmount(Buffer.from(pre.data)) : 0);
    return out > 0 ? out : null;
  } catch {
    return null;
  }
}

/** Swap with a minOutput taken from the program's own answer; retries wider when the price moves between simulate and send. */
export async function swapWithGuard(client: Client, conn: Connection, market: PublicKey, direction: Dir, amountIn: number, formulaMinOut: number): Promise<string> {
  const signer = client.walletPubkey() as PublicKey;
  const tolerances = [0.985, 0.96, 0.9];
  let last: unknown;
  for (const keep of tolerances) {
    const sim = await simulateSwapOutput(client, conn, signer, market, direction, amountIn);
    const minOut = sim != null ? Math.floor(sim * keep) : Math.floor(formulaMinOut * 0.9 * keep);
    try {
      return await client.send.swap(market, direction, amountIn, minOut);
    } catch (e) {
      last = e;
      if (!/SlippageExceeded|slippage|0x1775|0x1770/i.test(String((e as { message?: string })?.message ?? e) + ((e as { logs?: string[] })?.logs ?? []).join(" "))) throw e;
    }
  }
  throw last;
}
