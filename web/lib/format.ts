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

/** YES and NO corner names. A long market without memo handles still has two sides. */
export function corners(b: Bet) {
  return { yes: handle(b.yes, "Yes"), no: handle(b.no, b.no === "open" ? "Anyone" : "No") };
}

export function tab(b: Bet): "live" | "opening" | "settled" {
  if (b.phase === "opening" || b.phase === "launching") return "opening";
  if (b.phase === "live") return "live";
  return "settled";
}

export function winnerName(b: Bet) {
  const c = corners(b);
  if (b.winningSide === 1) return c.yes;
  if (b.winningSide === 2) return c.no;
  return null;
}
