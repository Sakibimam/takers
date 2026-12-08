# Takers

Two people, one claim, a number. Both stake into a Bet Vault escrow on Solana. The vault launches a pm-AMM market that anyone can trade, and the source, the reading and the candle time that settle the claim are written into the resolve transaction.

Live on devnet: https://takers-chi.vercel.app

## What you can do on the live app

- **Open the app and trade in under a minute.** The built-in burner wallet is funded on first open with 30 mUSDC and 0.012 SOL by a devnet sponsor, with no external faucet. A buy lands on the pm-AMM program and the bar moves.
- **Start a bet without X.** Paste a claim at `/new`. Takers names the settlement source and prices the odds, the sponsor signs the create, your burner stakes YES and a second burner stakes NO, and the market opens when stakes close.- **The board.** Every bet is the argument itself: the quoted X post, the two sides facing each other, a bar split at the current odds, the pot and the time left. Odds are read from the pm-AMM pool on Solana, with the time of the read and the source model beside them. A house market maker swaps each live pool back to its model (Coinbase spot and 30-day volatility for price claims, ESPN odds and win probability for games) whenever it drifts more than 3 points. Each side names who holds it, from the position accounts.
- **Take an open seat.** In a bet still taking stakes, "Take this side" pre-fills the stake that matches the other side at the opening odds. One signature puts your wallet on the card.
- **Take a side.** Open a bet and buy or sell YES or NO against the pool with the burner wallet or with Phantom or Solflare on devnet. The slippage guard comes from the program's own simulated answer, so a swap lands even on a market nobody has touched for minutes.
- **Read the settlement.** Every card on the Settled tab links the source reading and the resolve transaction. A settled bet shows the reading that decided it, the source, the candle time and the resolution transaction. Price claims settle on the opening price of the first one-minute Coinbase candle at or after the deadline, cross-checked against the Pyth price account on Solana. NFL claims settle on the ESPN final score. Free-text claims settle by a concession signed by the losing side or a named arbiter, and a bet nobody resolves is voided by any stranger after the grace window so every stake comes back.
- **Check the traction.** `/stats` lists every outside wallet with its stake and trades, straight from chain and refreshed every 10 minutes by the keeper, with every team wallet, the keeper and the sponsor removed. `/proof` shows the same counts with the latest trades.

## Evidence on devnet

Program `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`, mock USDC `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ`.

| Bet | Settled by | What the chain shows |
|---|---|---|
| `DShGUpQY7PuMqSyD2Hfd8y6Zf9axQsKzgYuLBn33ybRV` SOL above 57.15 in 8 min | deadline candle | opening price 57.34 at the 23:41 UTC candle written into the resolve Memo, YES paid, loser paid 0, vaults drained to under 0.0001 mUSDC |
| `9vt4dVjR8k2cY8nfYn612gb5nT6vaxv8N4SPvYaN7CU1` SOL above 55.44 | deadline candle | opening price 56.42 at the 22:59 UTC candle, YES paid |
| `A769xQ4V` Bills beat Patriots | ESPN final | final NE 26 - BUF 24 from ESPN event 401873105 written into the resolve Memo, NO paid |
| `GuLGN2cA` Eagles beat Cardinals | ESPN final | final ARI 39 - PHI 38 from ESPN event 401873104 written into the resolve Memo, NO paid |

A free-text claim settled by a concession whose signature verifies offline from the Memo, and a bet voided by a stranger with every stake refunded, are re-verified from chain on every e2e run.

The program's own error codes reject committing after the window (`CommitPhaseClosed`), resolving before expiry (`MarketNotExpired`) and resolving from a stranger wallet (`Unauthorized`).

On a market left untouched for 160 seconds the snapshot formula quoted 7,453,961 YES base units where the program pays 2,891,993; a swap with the formula's `minOutput` reverts with `SlippageExceeded`, the guarded swap lands.

`pnpm e2e` re-reads every recorded bet from chain and runs a real swap on every run; `E2E_LIVE=1 pnpm e2e` also runs a fresh vault end to end and writes its signatures to `proof/`.

## Run it

```bash
pnpm install
cp .env.example .env.local      # KEEPER_KEYPAIR=<path to a keypair json>, SPONSOR_SECRET_B64 for visitor funding
pnpm test                       # parser tests against the six real posts
pnpm e2e                        # chain re-verification plus a guarded swap
pnpm price-check                # every live pool against its source model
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
| `keeper/parse.cjs` | claim classifier and the stake, odds and deadline grammar |
| `scripts/takers-e2e.cjs` | devnet proof with must-fail checks |
| `web/` | the app: board, bet page, start a bet, stats, proof, funding route, Solana Action, OG card |

## Why pm-AMM

An escrow needs a trusted person and has no price. Parimutuel has no price until close and no exit. An order book is empty once the two arguers have filled each other. LMSR needs a subsidy with a fixed worst-case loss. pm-AMM depth shrinks as the deadline nears (L_eff = L_0 sqrt(T - t)), and Bet Vault v2 guarantees a winner never gets back less than their stake when the pool is capped at the favourite's share.
