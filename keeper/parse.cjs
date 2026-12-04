'use strict';
// Pure parsers: mention grammar and claim classification. No I/O.
const DAY = 86400;
const MONTH = 30 * DAY;
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const UNIT = { minute: 60, min: 60, hour: 3600, day: DAY, week: 7 * DAY, month: MONTH, year: 365 * DAY };
const num = (s) => parseFloat(String(s).replace(/,/g, ''));

function endOfDayUtc(ts) { return Math.floor(ts / DAY) * DAY + DAY - 60; }
function monthIndex(s) { return ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(s.slice(0, 3).toLowerCase()); }

/** Date phrase to unix seconds, or null. */
function parseDeadline(t, now) {
  let m;
  if ((m = t.match(/\b(?:by|in|within|over|for)?\s*(?:the\s+)?(?:next\s+)?(\d+(?:\.\d+)?)\s*(minute|min|hour|day|week|month|year)s?\b(?:\s+from\s+now)?/i))) {
    return now + Math.round(num(m[1]) * UNIT[m[2].toLowerCase()]);
  }
  if ((m = t.match(/\b(\d{4})-(\d{2})-(\d{2})\b/))) return endOfDayUtc(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 1000);
  if ((m = t.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?\b/i))) {
    const y = m[3] ? +m[3] : new Date(now * 1000).getUTCFullYear();
    let ts = endOfDayUtc(Date.UTC(y, monthIndex(m[1]), +m[2]) / 1000);
    if (!m[3] && ts < now) ts = endOfDayUtc(Date.UTC(y + 1, monthIndex(m[1]), +m[2]) / 1000);
    return ts;
  }
  if (/\b(eoy|end of (the )?year)\b/i.test(t)) {
    const y = new Date(now * 1000).getUTCFullYear();
    let ts = Date.UTC(y, 11, 31, 23, 59) / 1000;
    if (ts < now + DAY) ts = Date.UTC(y + 1, 11, 31, 23, 59) / 1000;
    return ts;
  }
  if (/\bthis week\b/i.test(t)) { const d = new Date(now * 1000); return endOfDayUtc(now + ((7 - d.getUTCDay()) % 7) * DAY); }
  for (let i = 0; i < 7; i++) {
    if (new RegExp('\\b' + WEEKDAYS[i] + '\\b', 'i').test(t)) {
      const d = new Date(now * 1000); let add = (i - d.getUTCDay() + 7) % 7; if (add === 0) add = 7;
      return endOfDayUtc(now + add * DAY);
    }
  }
  return null;
}

/** Mention grammar: bet? [stake] [at p% | a:b] [by date] [judge @handle] [I take yes] */
function parseMention(text, now) {
  const body = text.replace(/@takersbet/gi, ' ');
  const m = body.match(/\bbet\?\s*(.*)$/is);
  if (!m) return null;
  const rest = m[1];
  const out = { stake: null, yesBps: null, deadline: null, judge: null, takeYes: false, defaultedDeadline: false };
  let r;
  if ((r = rest.match(/\bat\s+(\d{1,2}(?:\.\d+)?)\s*%/i))) out.yesBps = Math.round(num(r[1]) * 100);
  else if ((r = rest.match(/\b(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)\b/))) out.yesBps = Math.round(num(r[1]) / (num(r[1]) + num(r[2])) * 10000);
  if (out.yesBps !== null && (out.yesBps < 100 || out.yesBps > 9900)) out.yesBps = null;
  const stakeText = rest.replace(/\bat\s+\d+(?:\.\d+)?\s*%/i, ' ').replace(/\b\d+\s*:\s*\d+\b/, ' ');
  if ((r = stakeText.match(/^\s*\$?\s*(\d+(?:[.,]\d+)?)\s*(k)?\b(?!\s*(?:minute|min|hour|day|week|month|year))/i))) out.stake = num(r[1]) * (r[2] ? 1000 : 1);
  if ((r = rest.match(/\bjudge\s+@([A-Za-z0-9_]{1,15})/i))) out.judge = '@' + r[1];
  if (/\bi\s+take\s+yes\b/i.test(rest)) out.takeYes = true;
  const dl = parseDeadline(rest.replace(/\bjudge\s+@\w+/i, ''), now);
  if (dl) out.deadline = dl; else { out.deadline = now + 7 * DAY; out.defaultedDeadline = true; }
  return out;
}

const TICKERS = [[/\bETH\s*\/\s*BTC\b/i, 'ETHBTC'], [/\b(?:eth|ethereum)\b[^.?!]{0,40}\b(?:outperform|ourperform|beat|flip|higher than|over|above)\w*\s+(?:btc|bitcoin)\b/i, 'ETHBTC'], [/\b(?:btc|bitcoin)\b/i, 'BTC'], [/\b(?:eth|ethereum)\b/i, 'ETH'], [/\b(?:sol|solana)\b/i, 'SOL']];
const NFL = { 'Arizona Cardinals': ['cardinals', 'ari'], 'Atlanta Falcons': ['falcons', 'atl'], 'Baltimore Ravens': ['ravens', 'bal'], 'Buffalo Bills': ['bills', 'buf'], 'Carolina Panthers': ['panthers', 'car'], 'Chicago Bears': ['bears', 'chi'], 'Cincinnati Bengals': ['bengals', 'cin'], 'Cleveland Browns': ['browns', 'cle'], 'Dallas Cowboys': ['cowboys', 'dal'], 'Denver Broncos': ['broncos', 'den'], 'Detroit Lions': ['lions', 'det'], 'Green Bay Packers': ['packers', 'gb'], 'Houston Texans': ['texans', 'hou'], 'Indianapolis Colts': ['colts', 'ind'], 'Jacksonville Jaguars': ['jaguars', 'jax'], 'Kansas City Chiefs': ['chiefs', 'kc'], 'Las Vegas Raiders': ['raiders', 'lv'], 'Los Angeles Chargers': ['chargers', 'lac'], 'Los Angeles Rams': ['rams', 'lar'], 'Miami Dolphins': ['dolphins', 'mia'], 'Minnesota Vikings': ['vikings', 'min'], 'New England Patriots': ['patriots', 'pats', 'ne'], 'New Orleans Saints': ['saints', 'no'], 'New York Giants': ['giants', 'nyg'], 'New York Jets': ['jets', 'nyj'], 'Philadelphia Eagles': ['eagles', 'phi'], 'Pittsburgh Steelers': ['steelers', 'pit'], 'San Francisco 49ers': ['49ers', 'niners', 'sf'], 'Seattle Seahawks': ['seahawks', 'sea'], 'Tampa Bay Buccaneers': ['buccaneers', 'bucs', 'tb'], 'Tennessee Titans': ['titans', 'ten'], 'Washington Commanders': ['commanders', 'was'] };
function teamsIn(t) {
  const hits = [];
  for (const [name, keys] of Object.entries(NFL)) {
    for (const k of keys) {
      const re = k.length <= 3 ? new RegExp('\\b' + k.toUpperCase() + '\\b') : new RegExp('\\b' + k + '\\b', 'i');
      const mm = t.match(re);
      if (mm) { hits.push({ name, at: mm.index }); break; }
    }
  }
  return hits.sort((a, b) => a.at - b.at).map((h) => h.name);
}

/** Classify the parent post into a settlement class. */
function classify(parentText, now) {
  const t = parentText.replace(/@\w+/g, ' ');
  const teams = teamsIn(t);
  if (teams.length >= 1 && /\b(beat|beats|win|wins|over|cover|lose|loses|upset)\b/i.test(t)) return { cls: 'espn', teams };
  let tick = null;
  for (const [re, sym] of TICKERS) if (re.test(t)) { tick = sym; break; }
  if (tick === 'ETHBTC') {
    const rel = /(outperform|ourperform|beat|higher|flip|above|more than|better)/i.test(t);
    if (rel) return { cls: 'pyth', feed: 'ETHBTC', cmp: 'above', strike: null, strikeSpot: true, deadline: parseDeadline(t.replace(/\$?\d+\s*k\b/gi, ''), now) };
  }
  let n = t.match(/\$\s*(\d[\d,]*(?:\.\d+)?)\s*(k|m)?\b/i) || t.match(/\b(\d[\d,]*(?:\.\d+)?)\s*(k)\b/i);
  if (tick && tick !== 'ETHBTC' && n) {
    const strike = num(n[1]) * (/k/i.test(n[2] || '') ? 1000 : /m/i.test(n[2] || '') ? 1e6 : 1);
    const below = /\b(below|under|drop|dump|crash|fall|going to \d|down to|less than)\b/i.test(t) || (/going to/i.test(t) && strike < ({ BTC: 60000, ETH: 2000, SOL: 100 }[tick]));
    const cmp = below ? 'below' : 'above';
    return { cls: 'pyth', feed: tick, cmp, strike, strikeSpot: false, deadline: parseDeadline(t, now) };
  }
  return { cls: 'judge' };
}

module.exports = { parseMention, classify, parseDeadline, teamsIn };
