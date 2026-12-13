# takers: design

What the user sees and does, screen by screen, and the visual system it uses.

## The core loop

See an argument on X, reply bet?, the bot answers with a link, each side commits a stake in one tap, onlookers trade the live odds, a named source settles it, the winner claims.

## Screens

- / the board: each open bet as the X post itself above a bar split between the two handles at current odds, with pot, time left and a price trail. Tabs for live, opening and settled.
- /b/vault the bet: the argument and two handles facing each other; commit phase offers Back each handle with the odds a stake would produce; live phase has buy and sell with quote and fee; after the deadline the source reading, its transaction, Concede or Dispute for judge bets, and Claim.
- /new: paste an X link or type a claim, preview question, source, deadline and seed odds, create.
- /proof: bets created, distinct committing wallets, swap signers, trades and volume read from chain.

## States (empty, loading, error, success)

Empty board shows how to start a bet from X. Loading shows the argument text first and the odds after the chain read. Error names the failing source call. Success shows the transaction link.

## Visual system

The noun is two people facing off over a number, so a split odds bar between two avatars is the main element rather than a generic market card. Type and colour follow the ui-craft rules, one accent per side.
