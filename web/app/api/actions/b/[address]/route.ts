// server first: it loads the uuid shim before anything pulls in web3.js
import { getBet, lib, rootRequire } from "@/lib/server";
import { simulateSwapOutput } from "@/lib/simulate";
import { corners, headline, pct, sideLabel, usd } from "@/lib/format";
import type { Bet } from "@/lib/types";

export const dynamic = "force-dynamic";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Action-Version, X-Blockchain-Ids",
  "Access-Control-Expose-Headers": "X-Action-Version, X-Blockchain-Ids",
  "X-Action-Version": "2.4",
  "X-Blockchain-Ids": "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1",
  "content-type": "application/json",
};
const out = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: CORS });
const valid = (a: string) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a);

export async function OPTIONS() { return new Response(null, { status: 204, headers: CORS }); }

export async function GET(req: Request, { params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  if (!valid(address)) return out({ message: "bad address" }, 400);
  const bet = await getBet(address).catch(() => null);
  if (!bet) return out({ message: "no Takers bet at this address" }, 404);
  const origin = new URL(req.url).origin;
  const c = corners(bet);
  const open = bet.phase === "opening" || bet.phase === "live";
  const verb = bet.phase === "opening" ? "Back" : "Buy";
  const base = `/api/actions/b/${address}`;
  return out({
    type: "action",
    icon: `${origin}/og/${address}`,
    title: headline(bet),
    description: `YES, ${c.yes}: ${pct(bet.priceBps)}%. NO, ${c.no}: ${100 - pct(bet.priceBps)}%.${bet.kind === "bet" ? ` Pot ${usd(bet.yesTotal + bet.noTotal)} mUSDC on Solana devnet.` : ""}`,
    label: open ? "Take a side" : "Settled",
    disabled: !open,
    ...(open ? {} : { error: { message: "This bet no longer takes positions. Open it on Takers to claim." } }),
    links: {
      actions: open ? [
        { type: "transaction", label: `${verb} ${sideLabel(bet, "yes")}, 10 mUSDC`, href: `${base}?side=yes&amount=10` },
        { type: "transaction", label: `${verb} ${sideLabel(bet, "no")}, 10 mUSDC`, href: `${base}?side=no&amount=10` },
        {
          type: "transaction", label: verb, href: `${base}?side={side}&amount={amount}`,
          parameters: [
            { type: "radio", name: "side", label: "Side", required: true, options: [{ label: sideLabel(bet, "yes"), value: "yes" }, { label: sideLabel(bet, "no"), value: "no" }] },
            { type: "number", name: "amount", label: "mUSDC", required: true, min: 1 },
          ],
        },
      ] : [],
    },
  });
}

export async function POST(req: Request, { params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  const u = new URL(req.url);
  const side = u.searchParams.get("side");
  const amount = Number(u.searchParams.get("amount"));
  const body = await req.json().catch(() => ({}));
  if (!valid(address) || (side !== "yes" && side !== "no") || !(amount >= 1 && amount <= 100000) || typeof body.account !== "string" || !valid(body.account)) {
    return out({ message: "side yes|no, amount >= 1 and a base58 account are required" }, 400);
  }
  const bet: Bet | null = await getBet(address).catch(() => null);
  if (!bet) return out({ message: "no Takers bet at this address" }, 404);
  try {
    const core = lib("core");
    const { PublicKey, Transaction, ComputeBudgetProgram } = rootRequire("@solana/web3.js");
    const spl = rootRequire("@solana/spl-token");
    const math = rootRequire("@pm-amm/sdk/math");
    const { PROTOCOL_DAO } = rootRequire("@pm-amm/sdk");
    const conn = core.connection();
    const client = core.readClient(conn);
    const signer = new PublicKey(body.account);
    const raw = Math.floor(amount * 1e6);
    const ixs = [ComputeBudgetProgram.setComputeUnitLimit({ units: 400000 })];
    const ata = (mint: unknown, owner: unknown) => spl.createAssociatedTokenAccountIdempotentInstruction(signer, spl.getAssociatedTokenAddressSync(mint, owner, true), owner, mint);
    let message: string;
    const c = corners(bet);
    if (bet.phase === "opening" && bet.kind === "bet") {
      ixs.push(await client.ix.betCommit({ signer, betVault: new PublicKey(address), side, amount: raw }));
      message = `You backed ${side.toUpperCase()}, ${c[side]}, with ${amount} mUSDC.`;
    } else if (bet.phase === "live" && bet.market) {
      if (lib("board").teamWallets().includes(body.account)) return out({ message: "Takers team wallets never trade a live bet." }, 403);
      const mk = new PublicKey(bet.market);
      const m = await client.fetchMarket(mk);
      const now = Math.floor(Date.now() / 1000);
      const x = math.i80f48ToNumber(m.reserveYes), y = math.i80f48ToNumber(m.reserveNo);
      const lEff = math.i80f48ToNumber(m.lZero) * Math.sqrt(Math.max(bet.endTs - now, 1));
      const est = math.estimateSwapOutput(x, y, lEff, raw * 0.98, side);
      const simOut = await simulateSwapOutput(client, conn, signer, mk, side === "yes" ? "usdcToYes" : "usdcToNo", raw);
      const minOutput = simOut != null ? Math.floor(simOut * 0.95) : Math.floor(est.output * 0.9);
      ixs.push(ata(core.USDC, signer), ata(client.yesMint(mk), signer), ata(client.noMint(mk), signer), ata(core.USDC, m.authority), ata(core.USDC, PROTOCOL_DAO));
      ixs.push(await client.ix.swap({ signer, market: mk, direction: side === "yes" ? "usdcToYes" : "usdcToNo", amountIn: raw, minOutput, creatorAuthority: m.authority }));
      message = `Bought ${usd(est.output / 1e6)} ${side.toUpperCase()} shares.`;
    } else {
      return out({ message: "This bet no longer takes positions." }, 400);
    }
    const { blockhash } = await conn.getLatestBlockhash("confirmed");
    const tx = new Transaction({ feePayer: signer, recentBlockhash: blockhash }).add(...ixs);
    return out({ type: "transaction", transaction: tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64"), message });
  } catch (e) {
    return out({ message: (e instanceof Error ? e.message : String(e)).slice(0, 200) }, 500);
  }
}
