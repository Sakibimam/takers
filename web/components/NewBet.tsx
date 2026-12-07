"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTakersWallet } from "./WalletProvider";
import { clientFor, fundAndWait, keypairWallet, loadSecondBurner } from "@/lib/burner";
import { PublicKey } from "@solana/web3.js";
import Post from "./Post";
import FaceOff from "./FaceOff";
import { BOT_HANDLE, SRC_LABEL, dateUtc } from "@/lib/format";
import type { Bet, Parent } from "@/lib/types";

interface Spec {
  question: string; src: Bet["src"]; params: Record<string, unknown>; endTs: number; yes: string | null; no: string | null;
  tw?: string; by?: string; judge?: string | null; seedBps: number; parent: Parent | null; calcBps?: number;
}
const bytes = (s: string) => new TextEncoder().encode(s).length;
const toLocal = (ts: number) => new Date(ts * 1000).toISOString().slice(0, 16);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** The vault was just created on a node that may not have it yet: retry the stake until it lands. */
async function withRetry<T>(fn: () => Promise<T>) {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e) { if (i >= 5) throw e; await sleep(2500); }
  }
}

export default function NewBet({ tw }: { tw?: string }) {
  const router = useRouter();
  const w = useTakersWallet();
  const [step, setStep] = useState<string>("");
  const [input, setInput] = useState(tw ? `https://x.com/i/status/${tw}` : "");
  const [spec, setSpec] = useState<Spec | null>(null);
  const [busy, setBusy] = useState<"" | "preview" | "create">("");
  const [err, setErr] = useState<string | null>(null);
  // Only a host holding the keeper key signs creates; elsewhere the bet opens from a "bet?" reply on X.
  const [canCreate, setCanCreate] = useState<boolean | null>(null);
  useEffect(() => {
    fetch("/api/fund").then((r) => r.json()).then((j) => setCanCreate(Boolean(j.create ?? j.keeper))).catch(() => setCanCreate(false));
  }, []);

  const preview = async (text = input) => {
    setBusy("preview"); setErr(null);
    try {
      const r = await fetch("/api/preview", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ input: text }) });
      const j = await r.json();
      if (!r.ok || j.error) throw new Error(j.error || "could not read that claim");
      if (!j.question) throw new Error("Takers could not find a claim in that text");
      setSpec(j);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); setSpec(null); }
    finally { setBusy(""); }
  };
  useEffect(() => { if (tw) preview(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const create = async () => {
    if (!spec) return;
    setBusy("create"); setErr(null);
    try {
      const r = await fetch("/api/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(spec) });
      const j = await r.json();
      if (!r.ok || j.error) throw new Error(j.error || "creation failed");
      // Hosted app: no seed pot. This burner takes YES and a second burner takes NO, at the opening odds, so the market has both sides.
      if (j.sponsor && w.client) {
        const pot = 20, yes = Math.min(pot - 1, Math.max(1, Math.round((pot * spec.seedBps) / 10000))), no = pot - yes;
        const vault = new PublicKey(j.address);
        setStep("Your burner stakes " + yes + " mUSDC on YES");
        await withRetry(() => w.client!.send.betCommit(vault, "yes", yes));
        setStep("Funding the second burner");
        const kp2 = loadSecondBurner();
        await fundAndWait(w.connection, kp2.publicKey, no);
        setStep("The second burner stakes " + no + " mUSDC on NO");
        await withRetry(() => clientFor(w.connection, keypairWallet(kp2)).send.betCommit(vault, "no", no));
      }
      router.push(`/b/${j.address}`);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); setBusy(""); }
  };

  const qb = spec ? bytes(spec.question) : 0;
  const draft: Bet | null = spec ? {
    kind: "bet", address: "", name: spec.question, phase: "opening", yes: spec.yes, no: spec.no, src: spec.src, params: spec.params, judge: spec.judge ?? null,
    tw: spec.tw ?? null, by: null, parent: spec.parent, createdSig: null, createdAt: null, yesTotal: 0, noTotal: 0, commitCount: 0, commitEndTs: null,
    endTs: spec.endTs, launched: false, market: null, priceBps: spec.seedBps, winningSide: 0, settled: false, voided: false, resolution: null,
  } : null;

  return (
    <div className="bet-grid compose" style={{ marginTop: 0 }}>
      <div style={{ minWidth: 0 }}>
        <form className="composer" onSubmit={(e) => { e.preventDefault(); preview(); }}>
          <label className="kicker" htmlFor="claim">X link or the claim itself</label>
          <textarea id="claim" value={input} onChange={(e) => setInput(e.target.value)} placeholder="https://x.com/handle/status/1234567890123456789" />
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="btn" type="submit" disabled={!input.trim() || busy !== ""}>{busy === "preview" ? "Reading the claim" : "Read the claim"}</button>
          </div>
          {err ? <p className="err" role="alert">{err}</p> : null}
        </form>

        {spec && draft ? (
          <section style={{ marginTop: 40 }} aria-label="Preview">
            <span className="kicker">How it lands on the board</span>
            <div style={{ marginTop: 12 }}>
              {spec.parent ? <Post parent={spec.parent} tw={spec.tw} /> : <p className="question">{spec.question}</p>}
              <FaceOff bet={draft} />
            </div>
          </section>
        ) : null}
      </div>

      {spec ? (
        <div className="panel">
          <h3>The terms</h3>
          <div className="composer" style={{ marginTop: 0 }}>
            <label className="field" style={{ margin: 0 }}>
              <span style={{ display: "flex", justifyContent: "space-between", fontSize: 12, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--ink-2)" }}>
                <span>Question on chain</span><span className="mono" style={{ color: qb > 64 ? "var(--loss)" : undefined }}>{qb}/64 bytes</span>
              </span>
              <input type="text" value={spec.question} onChange={(e) => setSpec({ ...spec, question: e.target.value })} />
            </label>
            <div className="two">
              <label><span className="kicker">Yes side</span><input type="text" value={spec.yes ?? ""} onChange={(e) => setSpec({ ...spec, yes: e.target.value || null })} placeholder="@handle" /></label>
              <label><span className="kicker">No side</span><input type="text" value={spec.no ?? ""} onChange={(e) => setSpec({ ...spec, no: e.target.value || null })} placeholder="@handle, or open for anyone" /></label>
            </div>
            <label><span className="kicker">Deadline, UTC</span>
              <input type="datetime-local" value={toLocal(spec.endTs)} onChange={(e) => { const t = Date.parse(e.target.value + ":00Z"); if (t) setSpec({ ...spec, endTs: Math.floor(t / 1000) }); }} />
            </label>
            <label>
              <span className="kicker" style={{ display: "flex", justifyContent: "space-between" }}><span>Opening odds for yes</span><span className="mono">{Math.round(spec.seedBps / 100)}%</span></span>
              <input type="range" min={100} max={9900} step={100} value={spec.seedBps} onChange={(e) => setSpec({ ...spec, seedBps: Number(e.target.value) })} style={{ width: "100%", accentColor: "var(--signal)" }} />
            </label>
          </div>
          <dl className="ledger">
            <div><dt>Settled by</dt><dd>{SRC_LABEL[spec.src]}</dd></div>
            <div><dt>Deadline</dt><dd>{dateUtc(spec.endTs)}</dd></div>
            {spec.calcBps ? <div><dt>Model odds from the source</dt><dd>{Math.round(spec.calcBps / 100)}%</dd></div> : null}
            <div><dt>Pot, staked by two burners</dt><dd>20 mUSDC</dd></div>
          </dl>
          {canCreate === false ? (
            <>
              <a className="btn signal block" target="_blank" rel="noreferrer"
                href={spec.tw ? `https://x.com/intent/tweet?in_reply_to=${spec.tw}&text=${encodeURIComponent(`bet? ${BOT_HANDLE}`)}` : `https://x.com/intent/tweet?text=${encodeURIComponent(`${spec.question} bet? ${BOT_HANDLE}`)}`}>
                Reply bet? on X
              </a>
              <p style={{ fontSize: 13, color: "var(--ink-2)", marginBottom: 0 }}>Bets open from X: reply <b>bet?</b> under the claim and tag <b>{BOT_HANDLE}</b>. The Takers keeper reads the reply, writes these terms into the create transaction and opens the bet on Solana.</p>
            </>
          ) : (
            <>
              <button className="btn signal block" disabled={busy !== "" || qb < 1 || qb > 64 || canCreate === null || w.status !== "ready"} onClick={create}>{busy === "create" ? (step || "Opening the bet on Solana") : "Open this bet and stake both sides"}</button>
              <p style={{ fontSize: 13, color: "var(--ink-2)", marginBottom: 0 }}>Takers signs the create transaction and writes the terms into its memo. Your burner stakes YES and a second burner stakes NO at these odds, so the pot is funded by two wallets before the market opens. Anyone can back either side until stakes close.</p>
            </>
          )}
        </div>
      ) : (
        <aside className="panel quiet">
          <h3>What Takers reads</h3>
          <ol className="howto">
            <li><span>Price claims on BTC, ETH or SOL settle from the Coinbase price at the deadline, checked against the Pyth feed on Solana.</span></li>
            <li><span>NFL games in the next week settle from the ESPN final score.</span></li>
            <li><span>Anything else settles by concession from the losing side or a named arbiter.</span></li>
            <li><span>On X, reply <b>bet?</b> under the claim and tag <b>{BOT_HANDLE}</b>; the keeper opens the bet from that reply.</span></li>
          </ol>
        </aside>
      )}
    </div>
  );
}
