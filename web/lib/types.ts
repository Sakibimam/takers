export type Phase = "opening" | "launching" | "live" | "ended" | "resolved" | "settled" | "void" | "refund";

export interface Parent { author: string; name: string; text: string; avatar?: string; createdAt?: string; id?: string }

export interface Resolution { sig: string; at: number | null; src?: string; url?: string; value?: unknown; price?: number; slot?: number; publish?: number; side?: string; how?: string; score?: string; note?: string; [k: string]: unknown }

export interface Bet {
  kind: "bet" | "long";
  address: string;
  name: string;
  phase: Phase;
  yes: string | null;
  no: string | null;
  src: "pyth" | "espn" | "rpc" | "judge";
  params: Record<string, unknown>;
  judge: string | null;
  tw: string | null;
  by: string | null;
  parent: Parent | null;
  createdSig: string | null;
  createdAt: number | null;
  yesTotal: number;
  noTotal: number;
  commitCount: number;
  commitEndTs: number | null;
  endTs: number;
  launched: boolean;
  market: string | null;
  priceBps: number;
  launchBps?: number;
  effectiveLpBps?: number;
  winningSide: number;
  settled: boolean;
  voided: boolean;
  payoutPool?: number;
  voidGraceSecs?: number;
  resolver?: string;
  resolution: Resolution | null;
  /** What the settlement source says the YES odds are, while the bet is open; null when the claim has no priced source. */
  model?: { bps: number; reading: string; at: number } | null;
  /** Stakers per side from their position accounts; null when unknown or not a vault. */
  holders?: Record<"yes" | "no", { wallet: string; usdc: number; who: "house" | "team" | "wallet" }[]> | null;
  /** ms epoch of the account read this record came from */
  readAt?: number;
}

export interface TrailPoint { t: number; p: number; sig?: string }
export interface Trade { sig: string; signer: string; time: number; usdc: number; buy: boolean; market?: string }

export interface Proof {
  bets: number; settled: number; committers: number; committersOutside: number;
  swapSigners: number; swapSignersOutside: number; trades: number; tradesOutside: number;
  volumeUsdc: number; feesUsdc: number; committedUsdc: number; teamWallets: string[]; outside?: { wallet: string; staked: number; trades: number; traded: number; last: number }[]; recent: Trade[]; at: number;
}
