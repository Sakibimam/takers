# Takers DESIGN.md

Primary job per screen: see who is arguing, at what odds, and take a side in one tap.
Visual thesis: a printed fight card. Two people face each other across one number; the split bar between them is the page.

## Tokens
- Surface: newsprint paper, not a dark exchange shell.
  --paper #F2EEE5, --paper-2 #E9E3D6 (panels), --paper-3 #DED6C5 (pressed), --rule #CBC2AF (hairlines)
  --ink #17150F (text, NO corner), --ink-2 #5C5648 (secondary), --ink-3 #8A8373 (tertiary)
- One accent: --signal #FF4A17 (YES corner, primary action). NO corner is ink. Never used for status.
- Semantic only: --win #1E7A4C (profit, settled win), --warn #A86A0C (deadline, void risk), --loss #B3261E (loss, error).
- Fonts (next/font/google, self-hosted at build): Archivo variable (wdth 62..125, wght 400..900) for UI and the
  condensed scoreboard numerals; Newsreader for the quoted argument; IBM Plex Mono for addresses, amounts, signatures.
- Type scale px: 12 / 14 / 16 / 20 / 28 / 40 / 64. Tabular numerals on every number.
- Spacing 4px base: 4 8 12 16 24 32 48 64. Radius: 2px controls, 6px panels, full circle avatars only.
- Borders: 1px --rule hairlines. No shadows except the focused input ring.

## Layout
- Board: one 640px column of face-offs (post, then the bar), left rail with wordmark, tabs, wallet. Never a card grid.
- Bet page: argument on top, corners left and right with the price between them, action panel under the bar.
- Mobile: rail collapses to a top bar; corners stack avatars above the bar, number stays centered.

## Status
Phase chips with text: LIVE (ink on signal tint), OPENING (ink outline), SETTLED (win tint), VOID / REFUND (warn tint).
