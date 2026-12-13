'use strict';
// Takers keeper. Commands: run | tick | ingest | catalogue | rule <vault> yes|no [note] | hold <vault> | proof
require('../lib/env.cjs');
const { execFile } = require('child_process');
const K = require('../lib/keeper.cjs'); const core = require('../lib/core.cjs'); const src = require('../lib/sources.cjs'); const board = require('../lib/board.cjs');
const APP = process.env.APP_URL || 'http://localhost:3000';
// The bot is an owner account that exists in the social CLI; a dedicated @takersbet handle is an owner step.
const BOT = (process.env.BOT_HANDLE || 'Sakibimam').replace(/^@/, '');
// Only mentions from these accounts open bets: threads between the owner's own accounts.
const INGEST_ALLOW = (process.env.INGEST_ALLOW || 'sakibimam,aarav1656').toLowerCase().split(',').filter(Boolean);
const LIVE = process.env.LIVE_REPLIES === '1';
const DAILY_CAP = 30;
const nowS = () => Math.floor(Date.now() / 1000);
const sh = (cmd, args) => new Promise((res, rej) => execFile(cmd, args, { maxBuffer: 16 << 20 }, (e, out, err) => (e ? rej(new Error(err || e.message)) : res(out))));
const log = (...a) => console.log(new Date().toISOString(), ...a);

async function social(args) { return JSON.parse(await sh('social', args.concat(process.env.SOCIAL_ACCOUNT ? ['-a', process.env.SOCIAL_ACCOUNT] : []))); }
async function reply(id, text) {
  if (!LIVE) { log('would reply (LIVE_REPLIES off) to', id, '::', text); return null; }
  const st = K.state(); const day = new Date().toISOString().slice(0, 10);
  st.replyCount = st.replyCount || {}; if ((st.replyCount[day] || 0) >= DAILY_CAP) { log('daily reply cap reached'); return null; }
  const r = await social(['reply', String(id), text]); st.replyCount[day] = (st.replyCount[day] || 0) + 1; K.save(st); return r;
}

/** Mentions of the bot that say "bet?": create the bet from the parent post, reply once. */
async function ingest() {
  const res = await social(['search', '@' + BOT + ' bet?', '-s', 'Latest', '-m', '40']);
  const items = (res.data && res.data.data) || [];
  const st = K.state(); st.replied = st.replied || {};
  let made = 0;
  for (const m of items) {
    const text = m.text || '';
    const who = ((m.author && m.author.screenName) || '').toLowerCase();
    if (st.replied[m.id] || !new RegExp('@' + BOT, 'i').test(text) || !/\bbet\?/i.test(text) || !INGEST_ALLOW.includes(who)) continue;
    try {
      const mt = await src.tweet(m.id); if (!mt.replyToId) { st.replied[m.id] = 'no-parent'; continue; }
      const pt = await src.tweet(mt.replyToId);
      const spec = await K.buildSpec({ parentText: pt.text, parentAuthor: pt.author, parentId: pt.id, addressed: pt.replyTo, mention: text, mentionAuthor: (m.author && m.author.screenName) || mt.author, mentionId: m.id });
      if (!spec) { st.replied[m.id] = 'unparsed'; continue; }
      if (spec.src === 'judge') {
        await reply(m.id, 'Open the terms and confirm in one tap: ' + APP + '/new?tw=' + pt.id);
        st.replied[m.id] = 'judge-link'; continue;
      }
      const r = await K.createFromSpec(spec);
      await reply(m.id, 'Bet open at ' + (spec.seedBps / 100).toFixed(0) + '% for ' + spec.yes + '. ' + spec.question + ' Settles from ' + spec.src + '. ' + APP + '/b/' + r.address);
      st.replied[m.id] = r.address; made++;
    } catch (e) { log('ingest error', m.id, e.message); }
    K.save(st);
  }
  log('ingest done, created', made, 'of', items.length, 'mentions');
}

/** The launch catalogue: real claims, seeds recomputed from live readings at creation time. */
async function catalogue(only) {
  const now = nowS(); const created = [];
  const sb = await src.espnScoreboard();
  const game = (a, b) => sb.events.find((e) => e.status === 'STATUS_SCHEDULED' && e.teams.some((t) => t.name.includes(a)) && e.teams.some((t) => t.name.includes(b)));
  const nfl = async (id, a, b, tw) => {
    const ev = game(a, b); if (!ev) throw new Error('no scheduled game ' + a + ' v ' + b);
    const yt = ev.teams.find((t) => t.name.includes(a)), nt = ev.teams.find((t) => !t.name.includes(a)); const ml = ev.ml;
    const p = src.devig(yt.home ? ml.home : ml.away, yt.home ? ml.away : ml.home);
    return { tw: tw || '0', by: '0', yes: 'open', no: 'open', src: 'espn', params: { event: ev.id, yes: yt.abbr, no: nt.abbr }, question: yt.name.split(' ').pop() + ' beat ' + nt.name.split(' ').pop() + '? NFL ' + ev.date.slice(0, 10), seedBps: src.clampBps(p), endTs: Math.floor(new Date(ev.date).getTime() / 1000) + 3 * 3600 + 600, stakeUsdc: 20 };
  };
  const pyth = async (tw, yes, no, feed, cmp, strike, endDate, mult) => {
    const endTs = Math.floor(Date.parse(endDate) / 1000); const s = await K.seedPyth(feed, cmp, strike, endTs); const sym = feed === 'ETHBTC' ? 'ETH/BTC' : feed;
    const fmt = (x) => (x < 1 ? x.toFixed(6) : Math.round(x).toLocaleString('en-US'));
    return { tw, by: '0', yes, no, src: 'pyth', params: { feed, cmp, strike: +s.strike.toPrecision(7) }, question: sym + ' ' + cmp + ' ' + fmt(s.strike) + ' on ' + endDate.slice(0, 10) + '?', seedBps: s.seedBps, endTs, stakeUsdc: mult || 20 };
  };
  const SPECS = {
    T5: () => nfl('T5', 'Bills', 'Patriots'), T6: () => nfl('T6', 'Eagles', 'Cardinals'), T7: () => nfl('T7', 'Texans', 'Steelers'), T8: () => nfl('T8', 'Cowboys', 'Seahawks'),
    T4: () => pyth('2128944190923125000', 'open', 'open', 'BTC', 'below', 39500, '2026-12-31T23:59:00Z'),
    T1: () => pyth('2128935088218153326', 'open', 'open', 'ETHBTC', 'above', null, '2027-06-04T20:00:00Z'),
    T2: () => pyth('2128924676000747911', 'open', 'open', 'ETHBTC', 'above', null, '2027-03-04T20:00:00Z'),
    T3: () => pyth('2128906804591833206', 'open', 'open', 'BTC', 'below', 20000, '2027-06-30T23:59:00Z'),
    // Open seats: the house stakes one side at the model odds and leaves the other to whoever takes it before stakes close.
    S1: async () => ({ ...(await pyth('0', 'open', 'open', 'BTC', 'above', 47000, '2026-12-22T20:00:00Z')), openSide: 'no', commitSecs: Date.parse('2026-12-14T20:00:00Z') / 1000 - nowS() }),
    S2: async () => ({ ...(await pyth('0', 'open', 'open', 'ETH', 'above', 1450, '2026-12-22T20:00:00Z')), openSide: 'yes', commitSecs: Date.parse('2026-12-14T20:00:00Z') / 1000 - nowS() }),
    S3: async () => ({ ...(await pyth('0', 'open', 'open', 'SOL', 'above', 60, '2026-12-23T20:00:00Z')), openSide: 'no', commitSecs: Date.parse('2026-12-14T20:00:00Z') / 1000 - nowS() }),
    T9: async () => {
      // two readings: the getProgramAccounts count in SPEC section 2 (6,936 at 20:23Z on 2026-12-04) and the live one now
      const c = await src.countMarkets(core.connection()); const prior = { count: 6936, ts: Date.parse('2026-12-04T20:23:00Z') / 1000 };
      const endTs = Math.floor(Date.parse('2026-12-08T21:00:00Z') / 1000); const rate = (c.count - prior.count) / (nowS() - prior.ts);
      const projected = c.count + rate * (endTs - nowS()); const ratio = projected / 10000;
      const seedBps = ratio >= 1.5 ? 8500 : ratio >= 1.2 ? 7500 : ratio >= 1 ? 6000 : ratio >= 0.8 ? 4000 : 2000;
      return { tw: '0', by: '0', yes: 'open', no: 'open', src: 'rpc', params: { gte: 10000, at: c.count, slot: c.slot, perH: Math.round(rate * 3600) }, question: '10,000+ pm-AMM devnet markets by 2026-12-08 21:00 UTC?', seedBps, endTs, stakeUsdc: 20 };
    },
    T10: async () => ({ tw: '0', by: '0', yes: 'open', no: 'open', src: 'judge', judge: '@owner', params: {}, question: 'Does @Predict_PM_AMM post a Takers bet by Dec 8 20:00 UTC?', seedBps: 3000, endTs: Math.floor(Date.parse('2026-12-08T20:00:00Z') / 1000), stakeUsdc: 20 }),
  };
  for (const id of (only && only.length ? only : Object.keys(SPECS))) {
    const spec = await SPECS[id](); const r = await K.createFromSpec(spec); created.push({ id, ...r, question: spec.question, seedBps: spec.seedBps });
    log('created', id, r.address, spec.question, spec.seedBps + 'bps', r.existing ? '(existing)' : r.sig);
  }
  return created;
}

/** A full chain read every 10 minutes, written to proof/snapshot.json and published to the gist the hosted /stats page serves from. */
let lastPublish = 0;
async function publish() {
  if (Date.now() - lastPublish < 600000) return; lastPublish = Date.now();
  const p = await board.proof(); const f = require('path').join(__dirname, '..', 'proof', 'snapshot.json');
  require('fs').writeFileSync(f, JSON.stringify(p, null, 1));
  if (process.env.SNAPSHOT_GIST) await sh('gh', ['gist', 'edit', process.env.SNAPSHOT_GIST, '-f', 'snapshot.json', f]);
  log('published snapshot', p.at, 'bets', p.bets, 'outside stakers', p.committersOutside, 'outside traders', p.swapSignersOutside);
}

/** One market-maker pass: every live pool back to its source model. The list of bets is re-read every 5 minutes, the pools every pass. */
let known = { at: 0, bets: [] };
async function repricePass() {
  if (Date.now() - known.at > 300000) known = { at: Date.now(), bets: await core.retry('list', () => board.listBets()) };
  const now = nowS();
  for (const b of known.bets) {
    if (!b.market || now >= b.endTs || b.settled || b.voided) continue;
    try {
      const r = await K.reprice({ ...b, phase: 'live' });
      if (r) log('reprice', b.address, b.name, r.from, '->', r.model, r.reading, r.side, r.usdc.toFixed(2), r.sig);
    } catch (e) { log('reprice error', b.address, (e.message || String(e)).slice(0, 200)); }
  }
}

async function main() {
  const [cmd, ...a] = process.argv.slice(2);
  if (cmd === 'team') { // team add <wallet...>: wallets used for QA or testing never count as outside traction
    const f = require('path').join(__dirname, '..', 'proof', 'team-wallets.json'); const cur = JSON.parse(require('fs').readFileSync(f, 'utf8'));
    const next = [...new Set(cur.concat(a.slice(1)))]; require('fs').writeFileSync(f, JSON.stringify(next, null, 1)); return log('team wallets', next.length);
  }
  if (cmd === 'tick') return K.tick(log);
  if (cmd === 'reprice') return repricePass();
  if (cmd === 'ingest') return ingest();
  if (cmd === 'catalogue') return catalogue(a);
  if (cmd === 'rule') return log(JSON.stringify(await K.rule(a[0], a[1], a.slice(2).join(' '))));
  if (cmd === 'publish') { lastPublish = 0; return publish(); }
  if (cmd === 'proof') { const p = await board.proof(); require('fs').writeFileSync(require('path').join(__dirname, '..', 'proof', 'snapshot.json'), JSON.stringify(p, null, 1)); return log(JSON.stringify(p, null, 1)); }
  if (cmd === 'run') {
    let lastIngest = 0;
    // Its own loop: a slow ingest or publish must not leave a moved price on the board.
    (async () => { for (;;) { try { await repricePass(); } catch (e) { log('reprice loop error', e.message); } await core.sleep(15000); } })();
    for (;;) {
      try { await K.tick(log); if (Date.now() - lastIngest > 60000) { lastIngest = Date.now(); await ingest(); } } catch (e) { log('loop error', e.message); }
      try { await publish(); } catch (e) { log('publish error', e.message); }
      await core.sleep(30000);
    }
  }
  console.log('usage: node keeper/takers-keeper.cjs run|tick|ingest|catalogue [T1..T10]|rule <vault> yes|no [note]|proof');
}
main().then(() => process.exit(0)).catch((e) => { console.error(e.stack || e.message); process.exit(1); });
