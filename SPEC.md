# Takers

**Promise:** Reply "bet?" under any argument on X and it becomes a funded, odds-set bet on Solana that strangers can take sides on until it settles.

Name: chosen with the product-naming skill. Users' own words on X today: "take the bet", "any takers?", "put your money where your mouth is". Filter run (`filter.sh`, context "bet", 2026-12-04): Takers = 6 letters, no buzzword, no DefiLlama clash, 0 GitHub repos named like it with "bet". Runners-up: Pinky, Putup, Shake, Mouth. Handle `@takersbet` returned no profile via `social user takersbet` on 2026-12-04 (reserve it first thing).

Slug / folder: `/Users/sakib/Desktop/revenue/pmhack/takers/`. Builder runs `git init` here and commits after every step (judges read commit dates; nothing before 2026-12-05 exists).

---

## 1. Who it is for

**Named segment:** crypto-Twitter arguers who already offer money on a claim in public and then stall on trust and terms. Read live on 2026-12-04 with `social search ... -s Latest` and re-read through `cdn.syndication.twimg.com/tweet-result`:

| Post | Who | Verbatim |
|---|---|---|
| https://x.com/ClemensCrypto/status/2128935088218153326 | @ClemensCrypto (3,025 followers, founder of Opal Dex) to @Yield_Strat | "want to bet $10k that eth will ourperform BTC over the next 6 months? Happy to find a trusted escrow for it. Put your money where your mouth is" |
| https://x.com/ClemensCrypto/status/2128924676000747911 | @ClemensCrypto to @GhostofMapl, @rgbmastermind | "want to bet $10k that ETH/BTC will be higher in 3 months from now than it is now? Happy to find a trusted escrow for it." |
| https://x.com/TheSurvivalPodc/status/2128906804591833206 | @TheSurvivalPodc (26,917 followers) to @ZG121015 | "You said BTC is going to 20K, take the bet or shut your fuckin mouth already." |
| https://x.com/alifaisaltrades/status/2128944190923125000 | @alifaisaltrades (1,476 followers) | "My final bet will be on the 0.786 Fibonacci level at $39,500." |
| https://x.com/harkl_/status/2128921477970010601 | @harkl_ (9,267 followers, bio "Jester @SolanaFndn") | "I just want a Solana native prediction market with deep liquidity so i can bet on all the stupidity tbh" |
| https://x.com/Knut1909/status/2128943975931220122 | @Knut1909 | "You wanna bet? I bet against it, i give it to jan/feb" |

Pattern: two people, one claim, a number, and the missing piece is a neutral escrow with terms both can see. Second segment (same mechanics, bigger volume): NFL Sunday takes, where "bet?" is the native reply.

**Product win gate (builder records it with `progress ... --product` before writing product code):**
- User: @ClemensCrypto-type arguer who asks for an escrow in public. Buyer: same person (stakes are theirs; the product earns half the 2% swap fee on long-mode markets).
- Direct alternative: find a "trusted escrow" (a mutual holding funds over DM), or a Polymarket market if one exists for that exact claim (it almost never does for a personal argument).
- New capability: escrow + agreed odds + a named settlement source + a live market for onlookers, created from one reply, with no trusted person holding the money. Measured delta: the alternative takes a DM negotiation and a third party; Takers takes one reply and one tap per side.
- Kill shot: by 2026-12-07 23:59 UTC no wallet outside the team has committed to any bet. Then it is a toy; stop seeding and report it.
- Evidence: the six posts above (three explicitly ask for an escrow or "take the bet").

---

## 2. Data sources (all verified live with curl on 2026-12-04 between 20:15 and 20:35 UTC)

### Market creation

| Source | Call | Verified result |
|---|---|---|
| X mentions of the bot | `social search "@takersbet bet" -s Latest -m 40 -a <bot account>` (the owner's `social` CLI, cookie auth, already on this machine; no paid X API) | returned JSON `.data.data[] {id, text, author.screenName, createdAtISO}` for live queries |
| Parent post text, author, reply target | `GET https://cdn.syndication.twimg.com/tweet-result?id=<id>&token=4` (no auth) | `{"id_str":"2128935088218153326","user":{"screen_name":"ClemensCrypto"},"in_reply_to_screen_name":"Yield_Strat","in_reply_to_status_id_str":"2128932971789078814","text":"@Yield_Strat want to bet $10k ..."}` |
| Replying on X | `social reply <tweetId> "<text>" -a <bot account>` | command present (`social --help`) |

Note: `publish.twitter.com/oembed` returned an empty body; do not use it. The syndication endpoint needs any `token` value; without one it answers `{"error":"Bad request."}`.

### Settlement (adapters, one per claim class)

| Adapter | Call | Verified result |
|---|---|---|
| `pyth` (price claims) | Solana mainnet `getAccountInfo` on the Pyth push-oracle PriceUpdateV2 accounts (owner `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`): SOL `7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE`, BTC `4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo`, ETH `42amVS4KgzR9rA28tkVYqVXjq9Qa8dcZQMbH5EYFX6XC`. Decode: skip 8 (disc) + 32 (write authority), verification level (1 byte if Full, 2 if Partial), feed id 32, price i64 LE, conf u64, expo i32, publish_time i64 | BTC 48,124.81 (publish 20:16:17Z, slot 477504713); ETH 1,537.12 (slot 477504719); SOL 61.50 (slot 477504708). Same BTC account exists on devnet (slot 529502921) |
| `pyth` cross-check | `GET https://api.exchange.coinbase.com/products/<BTC-USD>/candles?granularity=60&start=<iso>&end=<iso>` | daily candles returned; BTC-USD last close 48,289.1 |
| `espn` (NFL) | `GET https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=<id>` -> `.header.competitions[0].status.type.name` and `.competitors[].winner` | event 401873096 (KC @ LAR): `STATUS_FINAL`, KC 17 winner=true, LAR 10 |
| `espn` schedule + odds (creation) | `GET https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard` -> `.events[].competitions[0].odds[0].moneyline.{home,away}.close.odds` | 14 events, moneylines present for every scheduled game |
| `rpc` (on-chain counts) | `getProgramAccounts GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y {filters:[{dataSize:443}], dataSlice:{offset:0,length:0}}` | devnet 6,927 Market accounts at ~20:17Z and 6,936 at 20:23Z; mainnet 17 at ~20:17Z |
| `judge` (free text) | no public source. Concession or named arbiter, see section 6 | n/a |

Dead ends, do not build on them: `hermes.pyth.network` (latest and `/api/latest_price_feeds`) and `benchmarks.pyth.network` both answered `unauthorized` on 2026-12-04. Read Pyth from chain.

Devnet constants (from /tmp/pm-amm-ref/HACKATHON.md): program `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`, mUSDC `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ`, faucet `POST https://pm-amm-devnet.vercel.app/api/faucet {"wallet":"<pubkey>"}` (OPTIONS answered 204, CORS open; 1,000 mUSDC per wallet per hour, SOL drip for `role:"player"`).

---

## 3. Two modes, chosen by deadline

The bet vault caps `market_duration_secs` at 30 days (`MAX_MARKET_DURATION_SECS`, state.rs:435) and commit windows at 7 days. So:

- **Bet mode** (deadline within 30 days of commit end): Bet Vault v2. Both people commit stakes, **stakes set the odds** (`priceBps = yesTotal/total`), `lpBps` 5000 of the pot becomes a pm-AMM pool anyone can trade, the creator half of every swap fee flows back into the pot, winners take the pot pro-rata. `void_bet_vault` refunds everyone if nobody resolves.
- **Long mode** (deadline beyond that, e.g. "next 6 months"): plain binary market, `send.createMarket({ initialPriceBps: <agreed odds>, endTs })` + `depositLiquidity` from the treasury, each party buys their side with `send.swap`. Keeper key is `market.authority` and resolves with `send.resolveMarket`.

"Agreed odds" in bet mode: the reply can name them (`bet? 50 at 40%`, `bet? 3:1`). At commit end the keeper tops up the short side from the treasury (cap 25 mUSDC per vault) so the launch price equals the agreed odds, then calls `launchBetVault`. Without named odds, stakes decide.

Bet metadata lives on chain, no database: the create transaction carries an SPL Memo with `{"v":1,"tw":"<parent tweet id>","by":"<challenger tweet id>","yes":"@handle","no":"@handle","src":"pyth|espn|rpc|judge","p":{...adapter params, strike, feed, event id},"judge":"@handle"}`. Build the tx with `buildInitializeBetVault` / `ix` builders from `@pm-amm/sdk` (packages/sdk/src/ix/bet.ts) plus a Memo instruction. The app reads it back with `getSignaturesForAddress(vault)` (oldest signature). Idempotency key: (parent tweet id, challenger handle); the keeper checks existing memos before creating.

---

## 4. Market catalogue to launch on devnet now (2026-12-05)

Reference readings (Pyth on-chain, 2026-12-04 20:16 UTC): BTC 48,124.81, ETH 1,537.12, ETH/BTC 0.031940, SOL 61.50. 30-day realized vol from Coinbase daily closes: BTC 65.4%, ETH 59.5%, SOL 70.2%, ETH/BTC 42.8%. Price-claim seeds use a lognormal with drift -σ²/2 (median-neutral); NFL seeds are ESPN closing moneylines with the vig removed. Builder re-reads every input at creation time and recomputes the seed with the same formula; the numbers below are what the formula gave at the reference reading. Seed pot for each bet-mode vault: 20 mUSDC from the treasury split YES/NO at the seed odds, 6 h commit window, `lpBps` 5000. Long-mode markets: 50 mUSDC liquidity.

| # | Question (on-chain name, <= 64 bytes) | Anchor post (YES side vs NO side) | Mode | Settlement | Expiry (UTC) | Seed |
|---|---|---|---|---|---|---|
| T1 | ETH/BTC above 0.031940 on 2027-06-04? | 2128935088218153326: @ClemensCrypto vs @Yield_Strat | long | pyth ETH/BTC ratio, first push update with publish_time >= expiry | 2027-06-04 20:00 | 44.0% (4400 bps) |
| T2 | ETH/BTC above 0.031940 on 2027-03-04? | 2128924676000747911: @ClemensCrypto vs @GhostofMapl | long | pyth ratio | 2027-03-04 20:00 | 45.8% (4580) |
| T3 | BTC below $20,000 on 2027-06-30? | 2128906804591833206: @ZG121015 (said 20K) vs @TheSurvivalPodc | long | pyth BTC | 2027-06-30 23:59 | 6.3% (630) |
| T4 | BTC below $39,500 on 2026-12-31? | 2128944190923125000: @alifaisaltrades vs open | bet | pyth BTC | 2026-12-31 23:59 | 15.4% (1540) |
| T5 | Bills beat Patriots? NFL 2026-12-06 (ESPN 401873105) | NFL Sunday "bet?" reply found by search (section 9) | bet | espn | market end 2026-12-07 00:15 (kickoff 21:25 + 2h50) | 80.7% (8070) |
| T6 | Eagles beat Cardinals? NFL 2026-12-06 (ESPN 401873104) | same | bet | espn | 2026-12-06 23:55 | 65.3% (6530) |
| T7 | Texans beat Steelers? NFL 2026-12-07 (ESPN 401873107) | same | bet | espn | 2026-12-07 04:10 | 55.1% (5510) |
| T8 | Cowboys beat Seahawks? NFL 2026-12-08 (ESPN 401873108) | same | bet | espn | 2026-12-08 04:05 | 28.4% (2840) |
| T9 | 10,000+ pm-AMM devnet markets by 2026-12-08 21:00 UTC? | posted by the bot, aimed at the pm-AMM builders | bet | rpc gPA dataSize 443 on devnet | 2026-12-08 21:00 | linear extrapolation from two readings 1 h apart at creation; provisional 60% (6000) |
| T10 | Does @Predict_PM_AMM post a Takers bet by Dec 8 20:00 UTC? | posted by the bot | bet | judge (arbiter: owner account; evidence: syndication read of the post) | 2026-12-08 20:00 | 30% (3000) |

NFL moneylines read 2026-12-04 (away/home): BUF -523 / NE +398; PHI -212 / ARI +177; HOU -134 / PIT +114; DAL +239 / SEA -293. A tie or postponement means no resolution; `voidGraceSecs` for NFL vaults is 6 h so refunds open fast.

Mainnet (needs the owner's sign-off, it spends real USDC): T1 and T5 with 20 USDC each, same names. Mainnet had 17 Market accounts on 2026-12-04, so any outside trade on them is visible.

Expired or settled markets from the e2e script (section 8) stay listed as "settled" so the claim screen always has something to show.

---

## 5. pm-AMM instructions used, and why pm-AMM

| Flow | SDK call |
|---|---|
| create bet (bet mode) | `buildInitializeBetVault` + Memo (`resolver` = keeper key, `allowlist` = [] so anyone can join a side, `voidGraceSecs` 6 h sourced / 72 h judge) |
| join a side | `send.betCommit(vault, side, amount)` (min 1 mUSDC on chain) |
| open the market | treasury top-up `betCommit`, then `send.launchBetVault(vault)` |
| trade the argument | `send.swap({ market, direction, amountIn, minOutput })` with direction one of usdcToYes, usdcToNo, yesToUsdc, noToUsdc (raw 6-dp units, quote on 0.98 x amountIn) |
| settle | `buildResolveBetVault` + Memo with the source reading, then `send.settleBetVault` (permissionless) |
| payout | `send.claimBet(vault)` for bettors; `send.claimWinnings(market)` for outside traders |
| nobody resolves | `send.voidBetVault(vault)` (anyone, after end + grace), then `claimBet` refunds |
| long mode | `send.createMarket`, `send.depositLiquidity`, `send.swap`, `send.resolveMarket`, `send.claimWinnings` |
| price display | `L_eff = i80f48ToNumber(lZero) * sqrt(endTs - now)`, `priceFromReserves(x, y, L_eff)` from `@pm-amm/sdk/math` |

Why pm-AMM beats the alternatives for a bet between two people:

- **vs an escrow (what @ClemensCrypto asked for):** an escrow needs a trusted person, has no price, and nobody else can join. Here the pot is collateral in a program-owned vault and the vault PDA is the only resolver key path.
- **vs parimutuel:** parimutuel has no price until close and no exit. The bet vault keeps the part people like (stakes set the opening odds, winner takes the pot) and then hands half the pot to a pm-AMM pool, so the argument has live odds to screenshot and either side can sell out early.
- **vs order book:** a two-person bet has no market makers. Once the two fill each other the book is empty and onlookers have nothing to hit. The pot is the market maker.
- **vs LMSR:** LMSR needs a subsidy with a fixed worst-case loss and constant depth to the end. Here the liquidity is the bettors' own money, so its loss must be bounded and predictable. pm-AMM's `L_eff = L_0 sqrt(T - t)` gives uniform expected LVR in price and time (Paradigm, 2024), which is what lets Bet Vault v2 prove a winner never gets back less than their stake when `lpBps` is capped at the favourite's share (doc/bet-vault-v2.md, "The LP cap").
- **vs CPMM:** CPMM on YES/NO quotes badly near 0 and 1 and bleeds LPs as resolution nears. pm-AMM shrinks depth as the deadline approaches, which suits live NFL games, the case the paper was designed for.
- **Fees to the arguers:** the creator half of the 2% swap fee goes to `market.authority`, which is the bet vault, so every onlooker trade grows the pot the two arguers split.

Why Solana: a bet per reply costs about 0.02 SOL of rent, settles in seconds, mUSDC/USDC is native, and a Solana Action (Blink) lets someone trade from the X timeline.

---

## 6. Keeper and resolver

One Node (CommonJS, `require`) process, `keeper/index.cjs`, run under launchd on the owner's machine (the `social` CLI cookies live there). Keys: `KEEPER_KEYPAIR` path and `TREASURY_KEYPAIR` path in `.env`, placed by the owner. Never print or commit them.

Loops (each idempotent, state re-derived from chain every tick):

1. **ingest (60 s):** `social search "@takersbet bet" -s Latest`. For each new mention: fetch the mention and its parent via syndication; parse; create; reply once. Reply only to posts that tag the bot. Cap 30 bot replies per day.
2. **parse (pure function, unit tested):** grammar `bet? [<stake>] [at <p>% | <a>:<b>] [by <date>] [judge @handle]`. Claim class from the parent text: ticker in {BTC, ETH, SOL} + number (with k) + comparator (above, over, below, under, "going to", flip) -> `pyth`; NFL team name or abbreviation with a game in the next 7 days on the ESPN scoreboard -> `espn`; anything else -> `judge`. Date phrases: "by eoy", "next N months", "this week", "sunday", explicit dates; default deadline +7 days. YES side = parent author's claim, NO = challenger, unless the challenger writes "I take yes".
3. **create:** `pyth` and `espn` claims are created immediately (seed from section 4 formulas). `judge` claims are not created by the bot; the reply links to `/new?tw=<id>` where the challenger edits the 64-byte question and confirms in one tap. Long deadlines go to long mode.
4. **launch (at commitEndTs):** top up to the agreed odds (cap 25 mUSDC), `launchBetVault`. If one side is empty and no odds were named, `refundBet` path, reply "no takers, refunded".
5. **resolve:**
   - `pyth`: at endTs read the push account until `publish_time >= endTs`; cross-check the Coinbase 1-minute candle containing endTs; if they differ by more than 0.5% hold and hand to the arbiter. Otherwise post the proposed outcome on the bet page and as a reply, wait 1 h for a dispute, then `resolveBetVault` with Memo `src=pyth feed=<id> price=<p> publish=<t> slot=<s>`, then `settleBetVault`.
   - `espn`: from kickoff + 2h50 poll `summary?event=<id>` every 5 min until `STATUS_FINAL`; resolve from `winner`; Memo carries the final score. Ties: never resolve, void after the 6 h grace.
   - `rpc`: count at endTs, Memo carries count + slot.
   - `judge`: after endTs either side's page shows **Concede**. A concession is an `signMessage` from a wallet holding at least half that side's stake; the keeper verifies it and resolves for the other side at once. Without a concession the named arbiter (default the owner account) rules on the page; 24 h dispute window; a dispute signed by a staked wallet on the losing side blocks resolution, and the vault voids after the 72 h grace. Outside traders holding one side get nothing on a void; the page says so before they buy.
6. **claim nudge:** after settlement reply to the original thread: "@winner your pot is ready: <link>".
7. **void sweeper:** call `voidBetVault` on any keeper vault past end + grace that is still unresolved.

The keeper is the on-chain resolver (one key). Every resolution transaction carries the reading it used in a Memo, and `/b/<vault>` links that transaction.

---

## 7. Screens and the judge's 60-second path

Next.js (App Router) on Vercel, devnet, burner wallets from the kit (`curl -sO https://predict-pm-amm.dev/burner/burner.ts`, `useBurnerWallet.ts`, faucet with `role:"player"`), Phantom optional.

- `/` **The board.** Every open bet as the X argument itself: the parent post (author, text, timestamp from syndication) above a bar split between the two handles at the current odds, pot size, time left, a tiny price trail from swaps. Tabs: live, opening (commit phase), settled.
- `/b/<vault>` **The bet.** Top: the quoted argument and the two handles facing each other. Commit phase: "Back @ClemensCrypto" / "Back @Yield_Strat" with stake input and the odds that stake would produce. Live phase: YES/NO buy and sell with quote and fee shown, chart of YES price from swap signatures, the pot growing from fees. After the deadline: the source reading and its tx, Concede / Dispute (judge bets), Claim.
- `/new` paste an X link or type a claim; preview of question, source, deadline, seed odds; create.
- `/api/actions/b/<vault>` + `/actions.json` Solana Action so the link renders as a Blink where supported; `/og/<vault>` image card (argument text, two handles, odds) for X unfurls everywhere else.
- `/proof` live traction from chain: bets created, distinct committing wallets, distinct swap signers, trades, mUSDC volume, fees, minus a published list of team wallets.

**Judge's 60 seconds:** open the app (0 s) -> the board shows real X arguments with live odds (5 s) -> tap @ClemensCrypto vs @Yield_Strat; burner wallet funds itself (15 s) -> buy 10 mUSDC of "ETH beats BTC", odds bar moves, position shows (30 s) -> open a settled NFL bet: ESPN final score in the resolution Memo, Claim pays out (45 s) -> `/proof` counts outside wallets and trades read from chain (60 s).

Design: follow the user's ui-craft / anti-slop rules; the visual noun is two people facing off over a number, so the split odds bar between two avatars is the main element, not a generic market card.

---

## 8. E2E proof script

`scripts/e2e.cjs`, devnet, run with `node scripts/e2e.cjs`; about 12 minutes because commit windows are >= 60 s and markets >= 300 s; runs three vaults in parallel. Base it on /tmp/pm-amm-ref/scripts/e2e-bet-vault-devnet.cjs (retry with backoff; the public devnet RPC rate-limits).

1. Create burners alice, bob, carol, mallory; fund each through the faucet (`role:"player"`). Assert each mUSDC balance >= 1000.
2. Fetch tweet 2128935088218153326 via syndication; assert `user.screen_name == "ClemensCrypto"`. Run the parser on a fixture mention `"@takersbet bet? 30 at 60% by 6 minutes"`; assert class, odds 6000, deadline.
3. **Sourced vault A (pyth):** question "SOL above <reading> in 6 min?" (read the SOL push account first). Commit 60 s, market 300 s. alice YES 30, bob NO 20. Keeper launches; assert `priceBps == 6000`. carol buys 5 mUSDC YES; assert YES price rose and the vault's creator-fee account grew. After endTs keeper reads Pyth, resolves with Memo, settles. Each claims. Assert: the winning side's total payout > its stake, the losing side gets 0, market vault and bet vault both hold < 0.0001 mUSDC, Memo on the resolve tx contains the price and slot.
4. **Judge vault B:** free-text claim, alice YES 10, bob NO 10. After endTs bob signs Concede; keeper resolves YES; assert alice's claim = pot.
5. **Void vault C:** `voidGraceSecs` 300, nobody resolves; after end + grace mallory (a stranger) calls `voidBetVault`; alice and bob each get their stake back within dust.
6. **Must-fail checks** (each must throw, the script asserts the error code): mallory calls `resolveBetVault` on A (not the resolver); bob commits after commitEndTs (`CommitPhaseClosed`); a concession signed by carol (no stake in vault B) is rejected by the keeper; resolve before endTs is rejected.
7. Print every signature with a Solscan devnet link and write `proof/e2e-<timestamp>.json`.

Check-can-fail: break the payout assertion (expect the loser to get the pot), confirm red, restore, confirm green; record both runs in the commit message. Parser unit tests: `node --test keeper/parse.test.cjs` with the six real posts from section 1 as fixtures. Blind spot: devnet only; mainnet reruns step 3 with real USDC only after the owner's sign-off.

---

## 9. Traction plan (outside wallets trading by 2026-12-08 21:00 UTC = 4:00pm ET)

Target: 50 distinct outside wallets, 150 swaps across Takers markets, every number shown on `/proof` from chain.

- **12-05 morning:** reserve `@takersbet`; deploy; create T1 to T10. The owner's account (not the bot) quote-posts each anchor argument with the bet link: "@ClemensCrypto you wanted a trusted escrow for this. Here it is, both sides funded, odds 44%." Only posts that asked for a bet or an escrow get a quote; nothing unsolicited from the bot account.
- **12-05:** post in the pm-AMM builders' channel (Telegram @mathis_btc, named in HACKATHON.md); tag @Predict_PM_AMM (100 followers, "now looking for builders") and @JustSparkIdeas (7,514 followers) with T9 ("10,000+ pm-AMM devnet markets by close?"), the bet every hackathon builder has a view on. Reply to @harkl_ (Solana Foundation) with the board: he asked for exactly this.
- **12-05 to 12-06:** daily search `social search '"wanna bet" OR "take the bet" OR "bet?" (BTC OR ETH OR SOL OR NFL)' -s Latest`, pick at most 10 real arguments, quote them with a link. NFL Sunday 12-06: T5 to T8 plus any "bet?" under game takes; settled NFL bets give the claim screen real winners.
- **12-06:** message the authors of the ~40 pm-AMM hackathon repos (`gh search repos pm-amm`): each gets a Takers bet on their own project's devnet traction, which they will share.
- **12-07:** post the board as a leaderboard (open bets, odds, pots) from the owner's account; claim nudges to winners.
- **12-08 by 18:00 UTC:** freeze `/proof` numbers for the submission page; include the Solscan links.

Risks handled in the plan: the bot replies only when tagged (suspension risk); outreach goes from the owner's account at under 10 quotes a day; free-text bets need a concession or an arbiter, never the bot's guess.

---

## 10. Out of scope for the day

Multi-outcome bets, AI parsing of free text, a dispute token, and mainnet beyond two markets. Add when a real user asks for them.
