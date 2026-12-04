'use strict';
const test = require('node:test'); const assert = require('node:assert');
const { parseMention, classify } = require('./parse.cjs');
const NOW = Date.UTC(2026, 11, 5, 12, 0) / 1000;
const POSTS = {
  clemens6m: '@Yield_Strat want to bet $10k that eth will ourperform BTC over the next 6 months? Happy to find a trusted escrow for it. Put your money where your mouth is',
  clemens3m: '@GhostofMapl @rgbmastermind want to bet $10k that ETH/BTC will be higher in 3 months from now than it is now? Happy to find a trusted escrow for it.',
  survival: '@ZG121015 You said BTC is going to 20K, take the bet or shut your fuckin mouth already.',
  fib: 'My final bet will be on the 0.786 Fibonacci level at $39,500.',
  harkl: 'I just want a Solana native prediction market with deep liquidity so i can bet on all the stupidity tbh',
  knut: 'You wanna bet? I bet against it, i give it to jan/feb',
};
test('six real posts classify', () => {
  const a = classify(POSTS.clemens6m, NOW);
  assert.deepStrictEqual([a.cls, a.feed, a.cmp, a.strikeSpot], ['pyth', 'ETHBTC', 'above', true]);
  assert.strictEqual(a.deadline, NOW + 6 * 30 * 86400);
  const b = classify(POSTS.clemens3m, NOW);
  assert.deepStrictEqual([b.cls, b.feed], ['pyth', 'ETHBTC']);
  assert.strictEqual(b.deadline, NOW + 3 * 30 * 86400);
  const c = classify(POSTS.survival, NOW);
  assert.deepStrictEqual([c.cls, c.feed, c.cmp, c.strike], ['pyth', 'BTC', 'below', 20000]);
  assert.strictEqual(classify(POSTS.fib, NOW).cls, 'judge');
  assert.strictEqual(classify(POSTS.harkl, NOW).cls, 'judge');
  assert.strictEqual(classify(POSTS.knut, NOW).cls, 'judge');
});
test('nfl claim is espn', () => {
  const x = classify('Bills beat the Patriots on Sunday, easy', NOW);
  assert.strictEqual(x.cls, 'espn'); assert.strictEqual(x.teams[0], 'Buffalo Bills');
});
test('mention grammar', () => {
  const m = parseMention('@takersbet bet? 30 at 60% by 6 minutes', NOW);
  assert.deepStrictEqual([m.stake, m.yesBps, m.deadline], [30, 6000, NOW + 360]);
  const r = parseMention('@takersbet bet? 3:1 by eoy judge @someone', NOW);
  assert.deepStrictEqual([r.yesBps, r.judge], [7500, '@someone']);
  assert.strictEqual(new Date(r.deadline * 1000).toISOString().slice(0, 10), '2026-12-31');
  const d = parseMention('@takersbet bet?', NOW);
  assert.deepStrictEqual([d.stake, d.yesBps, d.deadline, d.defaultedDeadline], [null, null, NOW + 7 * 86400, true]);
  assert.strictEqual(parseMention('@takersbet bet? 50 sunday', NOW).stake, 50);
  assert.strictEqual(parseMention('lol no', NOW), null);
});
test('check can fail: wrong expectation is red', () => {
  assert.notStrictEqual(classify(POSTS.survival, NOW).cmp, 'above');
});
