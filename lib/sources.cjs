'use strict';
// Real public data sources. Every function returns the reading plus the URL/account it came from.
const { Connection, PublicKey } = require('@solana/web3.js');

const MAINNET_RPC = process.env.MAINNET_RPC || 'https://api.mainnet-beta.solana.com';
const PYTH_PUSH_OWNER = 'rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ';
const PYTH_ACCOUNTS = {
  SOL: '7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE',
  BTC: '4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo',
  ETH: '42amVS4KgzR9rA28tkVYqVXjq9Qa8dcZQMbH5EYFX6XC',
};
const COINBASE = { SOL: 'SOL-USD', BTC: 'BTC-USD', ETH: 'ETH-USD' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getJson(url, tries = 4) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': 'takers-keeper/0.1', accept: 'application/json' } });
      if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + url);
      return await r.json();
    } catch (e) { if (i >= tries) throw e; await sleep(1500 * i); }
  }
}

/** Decode a Pyth PriceUpdateV2 account (push oracle). */
function decodePyth(buf) {
  let o = 8 + 32;
  const full = buf[o] === 1; o += full ? 1 : 2;
  const feedId = buf.subarray(o, o + 32).toString('hex'); o += 32;
  const price = buf.readBigInt64LE(o); o += 8;
  const conf = buf.readBigUInt64LE(o); o += 8;
  const expo = buf.readInt32LE(o); o += 4;
  const publishTime = Number(buf.readBigInt64LE(o)); o += 8;
  o += 8 + 8 + 8; // prev_publish_time, ema_price, ema_conf
  const slot = Number(buf.readBigUInt64LE(o));
  return { feedId, price: Number(price) * Math.pow(10, expo), conf: Number(conf) * Math.pow(10, expo), expo, publishTime, slot };
}
async function readPyth(sym, conn) {
  const c = conn || new Connection(MAINNET_RPC, 'confirmed');
  const addr = PYTH_ACCOUNTS[sym];
  if (!addr) throw new Error('no pyth account for ' + sym);
  let info;
  for (let i = 1; ; i++) {
    try { info = await c.getAccountInfo(new PublicKey(addr), 'confirmed'); break; } catch (e) { if (i >= 5) throw e; await sleep(2000 * i); }
  }
  if (!info || info.owner.toBase58() !== PYTH_PUSH_OWNER) throw new Error('pyth account not owned by the push oracle: ' + addr);
  return { sym, account: addr, ...decodePyth(Buffer.from(info.data)) };
}
/** Ratio ETH/BTC from the two push accounts. */
async function readPythRatio(conn) {
  const [e, b] = await Promise.all([readPyth('ETH', conn), readPyth('BTC', conn)]);
  return { sym: 'ETHBTC', account: e.account + '/' + b.account, price: e.price / b.price, publishTime: Math.min(e.publishTime, b.publishTime), slot: Math.max(e.slot, b.slot), parts: [e, b] };
}
async function coinbaseClose(sym, ts) {
  const minute = Math.floor(ts / 60) * 60;
  const iso = (t) => new Date(t * 1000).toISOString();
  const url = 'https://api.exchange.coinbase.com/products/' + COINBASE[sym] + '/candles?granularity=60&start=' + iso(minute) + '&end=' + iso(minute + 60);
  const rows = await getJson(url);
  const row = rows.find((r) => r[0] === minute) || rows[0];
  if (!row) throw new Error('no coinbase candle at ' + iso(minute));
  return { url, time: row[0], close: row[4] };
}
/** Open of the first 1-minute Coinbase candle starting at or after ts: the first trade price at the deadline. null while that minute is still running. */
async function coinbaseOpenAfter(sym, ts) {
  const first = Math.ceil(ts / 60) * 60;
  if (Date.now() / 1000 < first + 65) return null;
  for (let k = 0; k < 5; k++) {
    const start = first + 60 * k; const iso = (t) => new Date(t * 1000).toISOString();
    const url = 'https://api.exchange.coinbase.com/products/' + COINBASE[sym] + '/candles?granularity=60&start=' + iso(start) + '&end=' + iso(start + 60);
    const rows = await getJson(url); const row = rows.find((r) => r[0] === start);
    if (row) return { url, time: start, open: row[3] };
  }
  throw new Error('no coinbase candle within 5 minutes after ' + ts);
}
async function coinbaseRatioOpenAfter(ts) {
  const [e, b] = await Promise.all([coinbaseOpenAfter('ETH', ts), coinbaseOpenAfter('BTC', ts)]);
  if (!e || !b) return null;
  return { url: e.url + ' | ' + b.url, time: Math.max(e.time, b.time), open: e.open / b.open };
}
async function coinbaseRatio(ts) {
  const [e, b] = await Promise.all([coinbaseClose('ETH', ts), coinbaseClose('BTC', ts)]);
  return { url: e.url + ' | ' + b.url, time: e.time, close: e.close / b.close };
}

// ---- ESPN ----
const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl';
async function espnGame(eventId) {
  const url = ESPN + '/summary?event=' + eventId;
  const j = await getJson(url);
  const comp = j.header.competitions[0];
  const status = comp.status.type.name;
  const teams = comp.competitors.map((c) => ({ id: c.team.id, name: c.team.displayName, abbr: c.team.abbreviation, score: Number(c.score), winner: c.winner === true, home: c.homeAway === 'home' }));
  return { url, status, teams, date: comp.date };
}
async function espnScoreboard() {
  const url = ESPN + '/scoreboard';
  const j = await getJson(url);
  return { url, events: j.events.map((e) => {
    const c = e.competitions[0];
    const odds = c.odds && c.odds[0];
    return { id: e.id, date: e.date, name: e.name, status: c.status.type.name,
      teams: c.competitors.map((t) => ({ name: t.team.displayName, abbr: t.team.abbreviation, home: t.homeAway === 'home' })),
      ml: odds && odds.moneyline ? { home: Number(odds.moneyline.home.close.odds), away: Number(odds.moneyline.away.close.odds) } : null };
  }) };
}
const mlProb = (ml) => (ml < 0 ? -ml / (-ml + 100) : 100 / (ml + 100));
/** De-vigged probability that 'pickHome' side wins. */
function devig(mlA, mlB) { const a = mlProb(mlA), b = mlProb(mlB); return a / (a + b); }

// ---- on chain count (devnet pm-AMM market accounts) ----
async function countMarkets(conn) {
  const slotInfo = await conn.getSlot('confirmed');
  const r = await conn.getProgramAccounts(new PublicKey('GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y'), { filters: [{ dataSize: 443 }], dataSlice: { offset: 0, length: 0 }, commitment: 'confirmed' });
  return { count: r.length, slot: slotInfo };
}

// ---- X syndication (no auth) ----
async function tweet(id) {
  const url = 'https://cdn.syndication.twimg.com/tweet-result?id=' + id + '&token=4';
  const j = await getJson(url);
  if (!j || !j.user) throw new Error('tweet not readable: ' + id);
  return { url, id: j.id_str, text: j.text, author: j.user.screen_name, name: j.user.name, avatar: j.user.profile_image_url_https, createdAt: j.created_at, replyTo: j.in_reply_to_screen_name, replyToId: j.in_reply_to_status_id_str };
}

// ---- seed odds (lognormal, median-neutral: ln S_T ~ N(ln S - s^2 T/2, s^2 T)) ----
function phi(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp(-x * x / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
}
/** P(price at T is above K). */
function probAbove(spot, strike, sigma, years) {
  const sd = sigma * Math.sqrt(years);
  return phi((Math.log(spot / strike) - sigma * sigma * years / 2) / sd);
}
const clampBps = (p) => Math.max(100, Math.min(9900, Math.round(p * 10000)));

// ---- settlement model: what the source that settles a claim says the odds are right now ----
const memoTtl = new Map();
function ttl(key, ms, fn) {
  const e = memoTtl.get(key);
  if (e && Date.now() - e.at < ms) return e.p;
  const p = fn(); memoTtl.set(key, { at: Date.now(), p }); p.catch(() => memoTtl.delete(key));
  return p;
}
const legs = (feed) => (feed === 'ETHBTC' ? ['ETH-USD', 'BTC-USD'] : [COINBASE[feed]]);
const coinbaseSpot = async (feed) => {
  const px = await Promise.all(legs(feed).map((p) => ttl('tick:' + p, 10000, () => getJson('https://api.exchange.coinbase.com/products/' + p + '/ticker').then((j) => Number(j.price)))));
  return px.length > 1 ? px[0] / px[1] : px[0];
};
/** Annualised volatility from 30 daily Coinbase closes. */
const realizedVol = (feed) => ttl('vol:' + feed, 3600000, async () => {
  const rows = await Promise.all(legs(feed).map((p) => getJson('https://api.exchange.coinbase.com/products/' + p + '/candles?granularity=86400')));
  const closes = rows[0].slice(0, 31).map((r) => { if (rows.length === 1) return [r[0], r[4]]; const o = rows[1].find((x) => x[0] === r[0]); return o ? [r[0], r[4] / o[4]] : null; }).filter(Boolean).sort((a, b) => a[0] - b[0]);
  const rets = []; for (let i = 1; i < closes.length; i++) rets.push(Math.log(closes[i][1] / closes[i - 1][1]));
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  return Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / (rets.length - 1)) * Math.sqrt(365);
});
/** ESPN odds for the home team: live win probability once the game runs, the de-vigged moneyline before it. */
const espnHomeProb = (event) => ttl('espn:' + event, 15000, async () => {
  const j = await getJson(ESPN + '/summary?event=' + event);
  const comp = j.header.competitions[0]; const home = comp.competitors.find((c) => c.homeAway === 'home');
  const state = comp.status.type.name;
  if (state === 'STATUS_FINAL') return { p: home.winner ? 1 : 0, home: home.team.abbreviation, how: 'final score' };
  const wp = j.winprobability;
  if (state !== 'STATUS_SCHEDULED' && wp && wp.length) return { p: wp[wp.length - 1].homeWinPercentage, home: home.team.abbreviation, how: 'live win probability' };
  const o = (j.pickcenter || []).find((x) => x.homeTeamOdds && x.homeTeamOdds.moneyLine && x.awayTeamOdds && x.awayTeamOdds.moneyLine);
  return o ? { p: devig(o.homeTeamOdds.moneyLine, o.awayTeamOdds.moneyLine), home: home.team.abbreviation, how: 'moneyline' } : null;
});
/** {bps, reading, at} for a price or NFL claim; null for claims with no priced source (judge, on-chain count). */
async function model({ src, params: p, endTs }) {
  if (src === 'pyth' && p && p.feed && p.strike) {
    const [spot, sigma] = await Promise.all([coinbaseSpot(p.feed), realizedVol(p.feed)]);
    const up = probAbove(spot, p.strike, sigma, Math.max(endTs - Date.now() / 1000, 60) / (365 * 86400));
    return { bps: clampBps(p.cmp === 'above' ? up : 1 - up), reading: 'Coinbase ' + +spot.toPrecision(spot < 1 ? 5 : 6), at: Date.now() };
  }
  if (src === 'espn' && p && p.event) {
    const e = await espnHomeProb(p.event); if (!e) return null;
    return { bps: clampBps(p.yes === e.home ? e.p : 1 - e.p), reading: 'ESPN ' + e.how, at: Date.now() };
  }
  return null;
}

module.exports = { model, coinbaseSpot, realizedVol, coinbaseOpenAfter, coinbaseRatioOpenAfter, PYTH_ACCOUNTS, MAINNET_RPC, decodePyth, readPyth, readPythRatio, coinbaseClose, coinbaseRatio, espnGame, espnScoreboard, devig, mlProb, countMarkets, tweet, probAbove, clampBps, getJson, phi };
