# Takers

Reply "bet?" under any argument on X and it becomes a funded, odds-set bet on Solana that strangers can take sides on until it settles.

Two people, one claim, a number. Takers holds the stakes in a program-owned vault on the pm-AMM program, sets the opening odds from the stakes (or from the odds the challenger names), and hands half the pot to a live pm-AMM pool so onlookers can trade the argument while it runs. The winner takes the pot. Nobody holds the money, and every settlement is read from a public source the keeper fetches and writes into the resolution transaction.

## What happens to a reply

1. `@takersbet bet? 50 at 40% by eoy` lands under a claim. The keeper reads the mention and the parent post.
2. The claim is classified by its settlement source: a price claim (BTC, ETH, SOL, ETH/BTC) settles from the Pyth push oracle read on chain, cross-checked against the Coinbase minute candle; an NFL claim settles from the ESPN final score; an on-chain count settles from a `getProgramAccounts` read; a free-text claim settles by concession or a named arbiter.
3. A bet vault opens with the parent post, both handles, the source and the deadline written into an SPL Memo on the create transaction. The app rebuilds every card from chain, no database.
4. Anyone backs a side during the commit window. At the close the keeper launches the market at the stakes' odds, or at the odds the challenger named.
5. Onlookers buy and sell YES or NO against the pm-AMM curve. The creator half of the 2% swap fee flows back into the pot the two arguers split.
6. At the deadline the keeper reads the source, writes the reading into the Memo on the resolve transaction, settles, and every winner claims. A bet nobody resolves is voided by any stranger after the grace window and everyone is refunded.

## Run it

```bash
pnpm install
cp .env.example .env.local      # KEEPER_KEYPAIR=<path to a keypair json>, never the key itself
pnpm test                       # parser tests against the six real posts
pnpm e2e                        # devnet: create, commit, launch, trade, resolve from Pyth, concede, void, claim
node scripts/verify-proof.cjs   # re-reads the latest proof from chain, no new transactions
node keeper/takers-keeper.cjs catalogue # launch catalogue from live readings
node keeper/takers-keeper.cjs run       # keeper loop: ingest mentions, launch, resolve, settle, void
pnpm --dir web dev              # the app on http://localhost:3000
```

`LIVE_REPLIES=1` turns on replies from the bot account; without it the keeper logs the reply it would send.

## Where the pieces live

| Path | Job |
|---|---|
| `lib/core.cjs` | pm-AMM client, bet vault and market creation with Memo, chain reads |
| `lib/sources.cjs` | Pyth push-oracle decode, Coinbase candles, ESPN scoreboard and summary, X syndication |
| `lib/keeper.cjs` | seed odds, create, top-up, launch, resolve, settle, void, concession check |
| `lib/board.cjs` | read model for the app and the traction numbers |
| `keeper/parse.cjs` | the `bet?` grammar and claim classifier |
| `scripts/takers-e2e.cjs` | devnet proof with must-fail checks |
| `web/` | the app: board, bet page, new, proof, Solana Action |

## Why pm-AMM

An escrow needs a trusted person and has no price. Parimutuel has no price until close and no exit. An order book is empty once the two arguers have filled each other. LMSR needs a subsidy with a fixed worst-case loss. pm-AMM depth shrinks as the deadline nears (L_eff = L_0 sqrt(T - t)), the case the Paradigm paper was written for, and Bet Vault v2 proves a winner never gets back less than their stake when the pool is capped at the favourite's share.
