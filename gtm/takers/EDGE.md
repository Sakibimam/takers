# takers: tools that put us ahead

swept: 2026-12-04

What shipped recently (SDKs, protocol features, precompiles, papers, APIs, models) that teams on the
default stack are not using. Each entry ends adopted, spiked, rejected with a reason, or candidate.

### Pyth push-oracle PriceUpdateV2 read straight from Solana RPC (SDK pyth-solana-receiver 0.17.0)
https://www.npmjs.com/package/@pythnetwork/pyth-solana-receiver
released: 2026-10-26
edge: price claims settle from an on-chain account with publish time and slot, no Hermes key needed; the Memo carries the reading
competitors: gh code search "pyth-solana-receiver" returned 100 hits (cap), so the SDK is common; reading the account bytes with no HTTP dependency is the part few use
status: spike spikes/pyth-push-read/read.cjs

### Uniform-Loss Automated Market Making for Prediction Markets
https://arxiv.org/abs/2607.17428
released: 2026-07-19
edge: a pricing rule with proportional loss at every price and time, which bounds what the pot loses when it seeds a pool
competitors: arxiv query "loss-versus-rebalancing" prediction market found this paper as the only match; no product cites it yet
status: candidate

### pm-AMM: A Uniform AMM for Prediction Markets (Paradigm)
https://www.paradigm.xyz/2024/11/pm-amm
released: 2024-11-05
edge: depth that shrinks as the deadline nears, so a live argument keeps a sane price near 0 and 1
competitors: gh search repos "pm-amm" returned 99 repos, all hackathon builds; none pair it with an escrowed bet between two named people
status: candidate

### @solana/kit 8.6.0
https://www.npmjs.com/package/@solana/kit
released: 2026-10-28
edge: tree-shakeable client for the web app
competitors: every Solana frontend can use it, so it is the default and not an edge
status: rejected the pm-amm SDK pins its own client library and a second one adds weight

### @solana/pay 1.2.0
https://www.npmjs.com/package/@solana/pay
released: 2026-12-02
edge: transfer request links
competitors: payment links move funds once; a bet needs commit, launch and claim instructions
status: rejected transfer requests cannot express a side, odds or a settlement source

### @solana/spl-memo 0.3.0
https://www.npmjs.com/package/@solana/spl-memo
released: 2026-09-15
edge: bet metadata (tweet ids, handles, source, params) lives in the create transaction, so the app needs no database
competitors: npm search "solana actions blinks" returned 20 packages, none that stores bet terms in a memo
status: candidate

### @solana/actions 1.6.6 (Blinks)
https://www.npmjs.com/package/@solana/actions
released: 2024-11-05
edge: a bet link renders as a tradeable card where Blinks are supported
competitors: gh search repos "solana blinks bet" returned 1 repo, a pm-AMM hackathon entry named hunch
status: candidate

### @pythnetwork/hermes-client 3.1.0
https://www.npmjs.com/package/@pythnetwork/hermes-client
released: 2026-02-06
edge: price updates over HTTP
competitors: hermes.pyth.network answered unauthorized on 2026-12-04, so teams using it depend on a key
status: rejected chain reads need no key and are what the Memo cites

### ParlayMarket: Automated Market Making for Parlay-style Joint Contracts
https://arxiv.org/abs/2603.22596
released: 2026-03-23
edge: joint contracts for multi-leg arguments
competitors: no implementation found in gh search repos "parlay market amm"
status: candidate

## Sweep log

- gh "pm-amm" -> 99 hits, hackathon repos updated this week including oddsay, hunch, strikebook
- gh "solana blinks bet" -> 1 hits, hunch
- gh code "pyth-solana-receiver" -> 100 hits, capped, the receiver SDK is widely used
- arxiv "prediction market automated market maker" -> 8 hits listed, newest is the uniform-loss paper from 2026-07
- arxiv "loss-versus-rebalancing" -> 1 hits, the same paper
- hn "prediction market friends bet" -> 18 hits, friend-group markets are asked for
- hn "solana blinks" -> 8 hits, no bet product
- npm "pyth solana" -> 20 hits, receiver 0.17.0 dated 2026-10-26
- npm "solana actions blinks" -> 20 hits, @solana/actions last published 2024-11-05
