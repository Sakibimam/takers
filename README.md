# Takers

Two people, one claim, a number. Takers turns an argument into a funded, odds-set bet on Solana that anyone can take a side on until it settles, with the settlement source and the reading written into the resolution transaction.

Live on devnet: https://takers-chi.vercel.app

## What you can do on the live app

- **The board.** Every bet is the argument itself: the quoted X post, the two handles facing each other, a bar split at the current odds, the pot and the time left. Odds are read from the pm-AMM pool on Solana and carry the time of the read.
- **Take a side.** Open a bet and buy or sell YES or NO against the pool with the built-in burner wallet (mUSDC comes from the pm-AMM faucet in the app) or with Phantom or Solflare on devnet. Every wallet needs a little devnet SOL for fees: the burner panel shows its address, and https://faucet.solana.com sends devnet SOL to it. The slippage guard comes from the program's own simulated answer, so a swap lands even on a market nobody has touched for minutes.
- **Read the settlement.** A settled bet shows the reading that decided it, the source, the candle time and the resolution transaction. Price claims settle on the opening price of the first one-minute Coinbase candle at or after the deadline, cross-checked against the Pyth price account on Solana. NFL claims settle on the ESPN final score. Free-text claims settle by a concession signed by the losing side or a named arbiter, and a bet nobody resolves is voided by any stranger after the grace window so every stake comes back.
- **Check the traction.** `/proof` counts bets, committing wallets, swap signers, trades, mUSDC volume and fees straight from chain, with the list of team wallets removed.

## Evidence on devnet

Program `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`, mock USDC `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ`.

| Bet | Settled by | What the chain shows |
|---|---|---|
| `DShGUpQY7PuMqSyD2Hfd8y6Zf9axQsKzgYuLBn33ybRV` SOL above 57.15 in 8 min | deadline candle | opening price 57.34 at the 23:41 UTC candle written into the resolve Memo, YES paid, loser paid 0, vaults drained to under 0.0001 mUSDC |
| `9vt4dVjR8k2cY8nfYn612gb5nT6vaxv8N4SPvYaN7CU1` SOL above 55.44 | deadline candle | opening price 56.42 at the 22:59 UTC candle, YES paid |

A free-text claim settled by a concession whose signature verifies offline from the Memo, and a bet voided by a stranger with every stake refunded, are re-verified from chain on every e2e run.

The program's own error codes reject committing after the window (`CommitPhaseClosed`), resolving before expiry (`MarketNotExpired`) and resolving from a stranger wallet (`Unauthorized`).

On a market left untouched for 160 seconds the snapshot formula quoted 7,453,961 YES base units where the program pays 2,891,993; a swap with the formula's `minOutput` reverts with `SlippageExceeded`, the guarded swap lands.

`pnpm e2e` re-reads every recorded bet from chain and runs a real swap on every run; `E2E_LIVE=1 pnpm e2e` also runs a fresh vault end to end and writes its signatures to `proof/`.

## Run it

```bash
pnpm install
cp .env.example .env.local      # KEEPER_KEYPAIR=<path to a keypair json>
pnpm test                       # parser tests against the six real posts
pnpm e2e                        # chain re-verification plus a guarded swap
E2E_LIVE=1 pnpm e2e             # fresh vault: commit, launch, trade, idle swap, resolve at the deadline, claim
node keeper/takers-keeper.cjs catalogue T1 T5 T6   # open bets from live readings
node keeper/takers-keeper.cjs run                  # launch, resolve, settle, void
pnpm --dir web dev                                 # the app on http://localhost:3000
```

## Where the pieces live

| Path | Job |
|---|---|
| `lib/core.cjs` | pm-AMM client, bet vault and market creation with Memo, chain reads |
| `lib/sources.cjs` | Coinbase candles, Pyth push-oracle decode, ESPN, X syndication |
| `lib/keeper.cjs` | seed odds, create, launch, deadline reading, resolve, settle, void, concession check |
| `lib/simulate.cjs` | simulated swap output and the guarded swap |
| `lib/board.cjs` | read model for the app and the traction numbers |
| `keeper/parse.cjs` | the `bet?` grammar and claim classifier |
| `scripts/takers-e2e.cjs` | devnet proof with must-fail checks |
| `web/` | the app: board, bet page, proof, Solana Action, OG card |

## Why pm-AMM

An escrow needs a trusted person and has no price. Parimutuel has no price until close and no exit. An order book is empty once the two arguers have filled each other. LMSR needs a subsidy with a fixed worst-case loss. pm-AMM depth shrinks as the deadline nears (L_eff = L_0 sqrt(T - t)), and Bet Vault v2 guarantees a winner never gets back less than their stake when the pool is capped at the favourite's share.
