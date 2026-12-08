import type { Bet, Phase } from "./types";

export const PROGRAM_ID = "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y";
export const USDC_MINT = "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ";
export const txUrl = (sig: string) => `https://solscan.io/tx/${sig}?cluster=devnet`;
export const acctUrl = (a: string) => `https://solscan.io/account/${a}?cluster=devnet`;
export const tweetUrl = (author: string, id: string) => `https://x.com/${author}/status/${id}`;

export const short = (a: string, n = 4) => (a.length > 2 * n + 1 ? a.slice(0, n) + "…" + a.slice(-n) : a);
export const isOpen = (h: string | null | undefined) => !h || h === "open";
export const handle = (h: string | null | undefined, fallback: string) => (isOpen(h) ? fallback : h!.startsWith("@") ? h! : "@" + h);
export const bare = (h: string) => h.replace(/^@/, "");
export const pct = (bps: number) => Math.round(bps / 100);
export const usd = (n: number, dp = 2) => n.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });

export function timeLeft(endTs: number, now = Math.floor(Date.now() / 1000)) {
  const s = endTs - now;
  if (s <= 0) return "ended";
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  if (d >= 2) return `${d}d left`;
  if (d === 1) return `1d ${h}h left`;
  if (h > 0) return `${h}h ${m}m left`;
  if (m > 0) return `${m}m left`;
  return `${s}s left`;
}

export function ago(ts: number, now = Math.floor(Date.now() / 1000)) {
  const s = now - ts;
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return new Date(ts * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

export const dateUtc = (ts: number) =>
  new Date(ts * 1000).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC", hour12: false }) + " UTC";

export const PHASE_LABEL: Record<Phase, string> = {
  opening: "Taking stakes", launching: "Opening market", live: "Live", ended: "Awaiting result",
  resolved: "Result in", settled: "Settled", void: "Void, refunds open", refund: "Refunds open",
};

export const SRC_LABEL: Record<Bet["src"], string> = {
  pyth: "Coinbase price at the deadline", espn: "ESPN final score", rpc: "Solana RPC count", judge: "Concession or named arbiter",
};

/** "23:41:05 UTC" from a ms epoch; same string on server and client. */
export const clock = (ms: number) => new Date(ms).toISOString().slice(11, 19) + " UTC";
const iso = (secs: number) => new Date(secs * 1000).toISOString().replace("T", " ").slice(0, 19) + " UTC";
export const isoUtc = iso;

export function pot(b: Bet) {
  return b.kind === "bet" ? b.yesTotal + b.noTotal : 0;
}

export type Side = "yes" | "no";
/** What a face shows when no person holds the side: a price level crossed up or down, or a short tag (team, YES, NO). */
export type Mark = { kind: "level"; dir: "up" | "down" } | { kind: "tag"; text: string };
export interface Outcome { title: string; tag: string; mark: Mark }

const num = (n: unknown) => (typeof n === "number" && isFinite(n) ? n.toLocaleString("en-US", { maximumSignificantDigits: 6 }) : String(n ?? ""));
const pairName = (f: string) => f.match(/^([A-Z]{2,5}?)(BTC|ETH|SOL|USD)$/)?.slice(1).join("/") ?? f;

/** The two outcomes of a bet in plain words, from the parsed claim the vault was created with. */
export function outcomes(b: Bet): Record<Side, Outcome> {
  const p = b.params || {};
  if (b.src === "pyth" && (p.cmp === "above" || p.cmp === "below")) {
    const k = b.name.match(/\b(?:above|below)\s+\$?([\d,]+(?:\.\d+)?)/i)?.[1] ?? num(p.strike);
    const tag = pairName(String(p.feed ?? ""));
    const up = p.cmp === "above";
    return {
      yes: { title: `finishes ${p.cmp} ${k}`, tag, mark: { kind: "level", dir: up ? "up" : "down" } },
      no: { title: `finishes at or ${up ? "below" : "above"} ${k}`, tag, mark: { kind: "level", dir: up ? "down" : "up" } },
    };
  }
  if (b.src === "espn" && typeof p.yes === "string" && typeof p.no === "string") {
    const t = b.name.match(/^(.+?) beat (.+?)\?/);
    const [a, z] = t ? [t[1], t[2]] : [p.yes, p.no];
    return {
      yes: { title: `${a} win`, tag: "NFL", mark: { kind: "tag", text: p.yes } },
      no: { title: `${z} win`, tag: "NFL", mark: { kind: "tag", text: p.no } },
    };
  }
  if (b.src === "rpc" && typeof p.gte === "number") {
    return {
      yes: { title: `reaches ${num(p.gte)}`, tag: "on chain", mark: { kind: "level", dir: "up" } },
      no: { title: `stays under ${num(p.gte)}`, tag: "on chain", mark: { kind: "level", dir: "down" } },
    };
  }
  return {
    yes: { title: "it happens", tag: "as claimed", mark: { kind: "tag", text: "YES" } },
    no: { title: "it does not", tag: "against the claim", mark: { kind: "tag", text: "NO" } },
  };
}

/** The handle holding a side, or null for an open seat or an onlooker market. */
export const party = (h: string | null | undefined) => (isOpen(h) ? null : handle(h, ""));

/** One name per side: the person who took it, otherwise the outcome it wins on. Never a bare "Yes" or "Anyone". */
export function corners(b: Bet): Record<Side, string> {
  const o = outcomes(b);
  return { yes: party(b.yes) ?? o.yes.title, no: party(b.no) ?? o.no.title };
}

/** "YES: finishes above 0.031395" or "YES: @Sakibimam". */
export const sideLabel = (b: Bet, s: Side) => `${s.toUpperCase()}: ${corners(b)[s]}`;

/** Short title for links and cards: two named people face each other, otherwise the claim itself. */
export function headline(b: Bet) {
  const y = Math.min(99, Math.max(1, pct(b.priceBps)));
  const a = party(b.yes), z = party(b.no);
  return a && z ? `${a} vs ${z}: ${b.name}` : `${b.name} ${y}% YES`;
}

/** The one price line under every unsettled bet: where the number comes from, when it was read, and what the source says. */
export function priceLine(b: Bet, at = b.readAt) {
  const from = b.market ? "Pool price" : b.yesTotal > 0 && b.noTotal > 0 ? "Odds from the stakes" : "Opening odds";
  const read = at ? ` read ${clock(at)}` : "";
  const model = b.model ? `. Source model ${(b.model.bps / 100).toFixed(1)}% YES from ${b.model.reading}` : "";
  return `${from} ${(b.priceBps / 100).toFixed(1)}% YES${read}${model}`;
}

/** The reading that decided a bet, in a few words, and the public URL it can be checked at. */
export function proofOf(b: Bet) {
  const r = b.resolution;
  if (!r) return null;
  const raw = typeof r.url === "string" ? r.url.split(" | ")[0] : "";
  const url = raw ? (raw.startsWith("http") ? raw : "https://" + raw) : null;
  const reading = typeof r.final === "string" ? `ESPN final ${r.final}`
    : r.by === "coinbase-1m-open" ? `Coinbase ${String(r.feed)} opened at ${String(r.value)}${typeof r.t === "number" ? `, ${dateUtc(r.t)}` : ""}`
    : typeof r.count === "number" ? `${r.count.toLocaleString("en-US")} on chain`
    : r.how === "concession" ? "Signed concession" : r.how === "arbiter" ? "Arbiter ruling" : "Resolution reading";
  return { reading, url, sig: r.sig };
}

export function tab(b: Bet): "live" | "opening" | "settled" {
  if (b.phase === "opening" || b.phase === "launching") return "opening";
  if (b.phase === "live") return "live";
  return "settled";
}

/** The winning side: who took it, if anyone, and the outcome it won on. */
export function winner(b: Bet) {
  const s: Side | null = b.winningSide === 1 ? "yes" : b.winningSide === 2 ? "no" : null;
  return s ? { side: s, S: s.toUpperCase(), who: party(b[s]), title: outcomes(b)[s].title } : null;
}
