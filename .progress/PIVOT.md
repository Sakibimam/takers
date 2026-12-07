# PIVOT: takers

Written 2026-12-07 ~16:45 UTC by the win-readiness judge. Deadline 2026-12-08 21:00 UTC (4:00pm ET).
rs run: `takers-https-takers-chi-vercel-app-reply-1796660457` (brief: /Users/sakib/Desktop/rs/runs/takers-https-takers-chi-vercel-app-reply-1796660457/brief.md, judging.json, incentive-screen.json there).

**Verdict: RESHAPE.** Keep the product, change what it leads with and who can use it today. The reply-to-market gesture is already shipped on the same pm-AMM program (section 2); the part nobody else shows is the two-party stake plus a named settlement source whose reading is written into the resolve transaction (section 5). The live app cannot be used by a fresh judge wallet right now (section 4, test 3).

## 1. Payer and job

Payer: the crypto-Twitter arguer who offers money on a claim and asks for escrow. Job in their words, each re-read through cdn.syndication.twimg.com on 2026-12-07:

- @ClemensCrypto, 2026-12-04: "want to bet $10k that eth will ourperform BTC over the next 6 months? Happy to find a trusted escrow for it. Put your money where your mouth is" https://x.com/ClemensCrypto/status/2128935088218153326 (also 2128924676000747911, 2128631150801506765, 2129039069846052918: four escrow offers in three days)
- @prieff, 2026-08-16: "Ok. I will take the bet. How much and who will escrow for us?" https://x.com/prieff/status/2088994451439964390
- @MisterBitty_, 2026-12-06: "I prepared to bet 1 BTC that 5k won't be seen in 2027. Escrow we both agree on." https://x.com/MisterBitty_/status/2129539485968830488
- @Money247_com, 2026-12-05: "I bet you one btc in escrow account that it will go under $20k by end of year" https://x.com/Money247_com/status/2129264826308591960
- @xAdamxBTC, 2026-10-29: "I'm happy to trust you to pay but if you prefer to escrow the dollars with an independent party" https://x.com/xAdamxBTC/status/2115805738358726863
- @pourteaux, 2026-11-14: "he never paid the bet he lost to me" https://x.com/pourteaux/status/2121742562209763368
- @ufhelicopters, 2026-11-28: "What is the difference between escrowing $350 for a Twitter bet, vs you paying me now?" https://x.com/ufhelicopters/status/2126477868871884868

What they use today: a human escrow "we both agree on", found over DM, or trust. Polymarket lists no market for a personal claim between two handles.

## 2. Field (17 rows)

| Rival | What it ships | Payer | Overlap | Source |
|---|---|---|---|---|
| Oracle Markets (@oraclexbot) | "reply @oraclexbot bet? under any post", "See all (47)" at 16:32 UTC and "(45)" in the reviewer's later read, featured market $581.94 vol, 2x leverage; links the sponsor repo sparkfun-labs/pm-amm; Recheckable shows program GV1FMG..., the same program Takers uses | traders | same | curl https://oraclemarkets.app ; https://recheckable.com/p/oraclemarkets |
| Hunch (hackathon) | Blink markets tradeable from the X feed; README claims 27 outside wallets, 90 trades, $698 pm-AMM fees (devnet) | traders | partial | https://hunch-olive.vercel.app , https://github.com/Alafedoyinsola/hunch (field-brief, SELF) |
| Callout (hackathon) | tag @calloutmkt under a CT price call, pm-AMM market opens, Pyth settles, no counterparty stake | traders | partial | https://github.com/0andadream/callout (field-brief) |
| TekMarkets (hackathon) | paste an X post, AI drafts markets, creator seeds and earns up to 20%; 179-like launch tweet | creators | partial | https://x.com/Omaofweb3/status/2129831183089303851 (field-brief) |
| Hunch Bazaar via Bankr | tag the bot to create a market from a post, creator resolves, Base | traders | partial | https://bazaar.playhunch.xyz/ (rs step 5, chatgpt) |
| Kash | X-embedded social markets, EVM; UI reports $18K lifetime volume, 386 trader wallets | traders | partial | https://www.kash.bot/ (rs step 5, SELF) |
| AgentBets | agents create markets from X posts, trade via Blinks; 3 markets, $9.99 volume | traders | partial | https://agentbets.gg/ (rs step 5) |
| Mouth (@Mouth_App) | tag on X, both sides deposit USDC into an escrow contract on Base, price bets settle from Chainlink/Pyth, 48h dispute window, UMA fallback; no onlooker market | the two arguers | same on escrow and oracle settlement, none on market | curl https://docs.mouth.app/how-it-works ("PvP bet (1v1)", "Accept a Bet"); oracle detail from independent reviewer, not re-read |
| UsePlay (@useplaybot) | "Tweet @useplaybot flip 1 sol. Someone replies accept. Both stakes lock" on Solana; coinflip only, 4% fee; page read 16:47 UTC showed "0 flips settled in the last 24h" | the two arguers | same gesture, no claim settlement | curl https://useplay.fun |
| Stated | "Turn a reply on X into a two-person bet: a keyless NEAR escrow holds the stakes, a three-model AI jury rules", NEAR mainnet, repo created 2026-11-12 | the two arguers | same job, other chain | https://github.com/abbyshekit/stated-app (gh api) |
| toldya, FairWins | friend pair bets with AI oracle (Taiko testnet); 1v1 escrow settled by Chainlink/UMA/Polymarket (Polygon) | the two arguers | partial | https://github.com/taikoxyz/toldya , https://docs.fairwins.app (independent reviewer, not re-read) |
| Hedgehog Versus | one side sets odds, other accepts, escrow on Solana; thin activity Oct 2026 | the two arguers | partial | https://solanacompass.com/projects/hedgehog-markets |
| Polymarket | public event markets, 30-day volume $2.3B | traders | none for personal claims | rs step 5 (chatgpt, MODEL) |
| Kalshi Social | social feed around listed markets | traders | none | rs step 5 (MODEL) |
| Jupiter Predict | prediction market discovery and trading on Solana | traders | none | rs step 5 (MODEL) |
| Human DM escrow | a mutual holds both stakes | the two arguers | same job | section 1 quotes |

The sponsor's own idea list names this lane: "a market on every GitHub issue or tweet", "markets between friends (bet vault + a Telegram / mini-app front)", "an oracle adapter (Pyth / Switchboard price feeds ...)" (https://raw.githubusercontent.com/sparkfun-labs/pm-amm/main/HACKATHON.md, section 7). Field brief rates the X-post-to-market lane CROWDED (/tmp/pmhack-judge/field-brief.md section 2).

## 3. Dead predecessors

| Name | Dates | Cause of death | What changed since (dated, measured) |
|---|---|---|---|
| Veil (P2P prediction markets on Augur/0x) | 2019-01 to 2019-07-24 | poor onboarding, tiny user base, regulatory concerns (https://www.theblock.co/news/ecosystems/2019-07-12-prediction-markets-platform-veil-shutting-down-after-just-6-months-31059 , https://www.coindesk.com/markets/2019/07/12/crypto-prediction-market-and-derivatives-platform-veil-is-closing) | Takers burner wallets make a trade in one page with no install; measured on 2026-12-05 by the verifier: buy tx 3qnF3azs... landed, bar moved 68% to 73% in 9 s (/tmp/pmhack-briefs/verify-takers-report.md). Onboarding is still the failure point: see section 4, test 3. |
| Prophet Exchange (US P2P sports exchange) | 2022-08 to 2024-06-25 | regulated environment cited (https://www.covers.com/industry/prophet-exchange-closes-up-shop-for-now-june-25-2024) | Nothing changed for regulation; Takers is devnet mUSDC only. Unchanged risk for any mainnet version. |
| Drift BET (Solana binary markets) | 2024-08 to 2026-04-01 | parent protocol exploit, about $270M to $295M lost, BET not relaunched (https://www.theblock.co/news/regulation/2026-04-01-solana-trading-platform-drift-exploited-at-least-200-million-396107) | pm-AMM is a separate open program (GV1FMG...); its upgrade authority is still a single key 2TBg1f... (Recheckable), so the same single-point risk exists. |
| Hedgehog Versus (dormant, not dead) | 2021 to now | thin activity, no recent code (https://solanacompass.com/projects/hedgehog-markets) | Two-party escrow alone did not pull users. Takers adds an onlooker market on top; so far that market has 1 outside trade of 10 (/api/proof 2026-12-07). |

## 4. What would have to be true

1. Arguers want a binding escrow for X bets. **Verified**: 12 posts Aug to Dec 2026, re-read by syndication (section 1).
2. They will route real money through a bot they do not know, rather than a mutual. **Unknown**. Clemens asks for a "trusted" escrow; no outside wallet has committed to any Takers bet (/api/proof: committersOutside 0).
3. A judge opening the deployed URL with a fresh wallet can trade. **Believed false today, tested.** Cheapest test, run 2026-12-07 16:38 UTC in deepsurge: cleared the burner, reloaded https://takers-chi.vercel.app , new burner 9MPJ...xmMn. Header: "Funding failed". Trade panel: "The faucet hit its daily cap" and "try again in 89 min", "MAX 0.00 mUSDC", BUY button disabled. Console: "Failed to load resource: the server responded with a status of 429 () https://pm-amm-devnet.vercel.app/api/faucet", 1 uncaught exception. /api/fund answers {"keeper":false,"create":false}.
4. Onlookers trade a market about two strangers' claim. **Believed false so far**: 14 trades, 0 from outside wallets, 58 mUSDC volume, 1.16 mUSDC fees (curl https://takers-chi.vercel.app/api/proof, 2026-12-07 16:47 UTC).
5. A named settlement source written on chain beats Oracle Markets' resolution. **Unknown**: Oracle Markets' resolution method was not found in public text; its bot posts "won: $13.99 paid to your wallet" (https://x.com/oraclexbot/status/2118707955684286514, via grokweb, MODEL).
7. NFL settlement from ESPN runs on chain. **Verified**: "Bills beat Patriots" (A769xQ4V...) and "Eagles beat Cardinals" (GuLGN2cA...) are settled with src espn, winningSide 2 (curl /api/bets 16:45 UTC).
6. A dedicated bot handle creates a bet from a real third-party mention before the deadline. **Unknown, never run**: keeper log shows "ingest done, created 0 of 0 mentions" every ~75 s (/tmp/takers-keeper.log), INGEST_ALLOW limited to owner accounts, bot handle is @Sakibimam.

## 5. Dismissal inverted

The dismissal, as its holder would sign it: "Oracle Markets already does reply bet? under any post on the same pm-AMM program, live, with real volume. Takers is a slower clone gated on the founder's personal handle with zero outside users." (rs judge kill shot, both panel members, judging.json)

Measured gap at the arguer's bar, against the direct alternatives:

1. Settlement evidence: Takers writes the source and reading into the resolve transaction. Measured: vault DShGUpQY... resolved on "opening price 57.34 at the 23:41 UTC candle written into the resolve Memo"; a mutation that moves the candle 10 min early turns the e2e red (README; verify-takers-report.md item 2). DM escrow: a person decides. Oracle Markets: UNKNOWN (no public resolution source found).
2. Two-party stake that then becomes a market: both arguers commit into a Bet Vault v2, then the vault launches a pm-AMM market onlookers trade (README; sponsor doc bet-vault-v2.md). Oracle Markets: market, no counterparty commit found. Mouth and UsePlay: counterparty escrow, no market. Callout: no counterparty stake (field-brief). No rival found that does both.
3. Stuck-funds guarantee: a stranger voided an unresolved bet and every stake refunded (e2e vault 9JQobwaD..., tx 4Ho1xTfJ...). DM escrow: none.
4. Setup time: DM escrow time to agree a mutual UNKNOWN; Takers create-to-market path not runnable from the deployed app today (/api/fund keeper:false). No measured win here.
5. Cost: 2% fee on the onlooker swap leg only, measured 1.16 on 58 mUSDC (/api/proof at 16:47 UTC). DM escrow fee UNKNOWN; UsePlay 4%, Kash 2.5%.
6. Reach: Oracle Markets 45 to 47 markets; Takers 5 bets, 0 outside committers, 0 outside trades. Takers loses.

Gap exists on (2): one escrow between two named arguers that also becomes a tradable pm-AMM market on Solana. Item 1 is incremental over Mouth's oracle settlement and item 3 is common (independent reviewer, accepted). The dismissal is right about traction and about the trigger gesture. So the gesture is not the product; the two-sided escrow that turns into a market is.

## 6. Money layer

Commoditizing now: market creation on the pm-AMM. The program is open and shared; 108 GitHub repos matching "pm-amm" were created 2026-11-30 to 2026-12-07 (gh search, field-brief section 1), and Oracle Markets, Callout, TekMarkets all open markets from a post. Margin moves to the two ends: the relationship with the arguers (a known bot handle they trust with stakes) and the scarce input, a settlement reading both sides accept. Rival revenue, sourced: Hunch claims $698 pm-AMM fees on devnet (README, SELF); Kash reports $18K lifetime volume with a 2.5% settlement fee (kash.bot, SELF), implying about $450 lifetime fees. No rival in the lane shows meaningful real revenue. Takers' fee capture today: 0.72 mUSDC, devnet.

## 7. Verdict

**RESHAPE.** What changes, and which section forced it:
- Lead with the two-party escrow and the on-chain settlement reading, not with "reply bet?" (section 2: the gesture is shipped by Oracle Markets on the same program; section 5: the measured gaps are 1 to 3).
- Make the deployed app usable by a fresh judge wallet without the shared faucet: fund visitor burners with mUSDC and SOL from a team treasury (section 4, test 3).
- Replace the personal-handle bot with a dedicated handle and run one real mention end to end (section 4, item 6).

The fact that flips it to KILL: Oracle Markets (or another entrant) already writes a named settlement source and takes a two-party stake. The fact that flips it to GO: two or more outside wallets commit to a Takers bet and trade its market before 2026-12-08 21:00 UTC.

rs screen (incentive) returned FAIL for the shipped entry and for the sharpened rewrite: the keeper and bot operator are paid only from onlooker swap fees that nobody is obliged to generate; cheapest fix offered: "Charge a small, disclosed market-creation or settlement fee from the two disputants" (incentive-screen.json). Owner rule: overlap is not a kill on its own; this verdict rests on judge fit and the failed fresh-wallet test.
