import { ImageResponse } from "next/og";
import { getBet } from "@/lib/server";
import { corners, party, pct, pot, usd, PHASE_LABEL } from "@/lib/format";

export const dynamic = "force-dynamic";

const fontCache = new Map<string, ArrayBuffer | null>();
/** TTF from the Google Fonts CSS API (no user agent gets truetype URLs). Falls back to the default face when offline. */
async function gfont(family: string, axes: string): Promise<ArrayBuffer | null> {
  const key = family + axes;
  if (fontCache.has(key)) return fontCache.get(key)!;
  let buf: ArrayBuffer | null = null;
  try {
    const css = await fetch(`https://fonts.googleapis.com/css2?family=${family}:${axes}`).then((r) => r.text());
    const url = css.match(/src: url\((.+?)\) format\('(?:truetype|opentype)'\)/)?.[1];
    if (url) buf = await fetch(url).then((r) => r.arrayBuffer());
  } catch { buf = null; }
  fontCache.set(key, buf);
  return buf;
}

const C = { paper: "#f2eee5", ink: "#17150f", ink2: "#5c5648", signal: "#ff4a17", rule: "#cbc2af" };

export async function GET(_req: Request, { params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  const bet = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address) ? await getBet(address).catch(() => null) : null;
  const [display, quote] = await Promise.all([gfont("Archivo", "wdth,wght@62.5,900"), gfont("Newsreader", "wght@500")]);
  const fonts = [
    ...(display ? [{ name: "Display", data: display, weight: 900 as const }] : []),
    ...(quote ? [{ name: "Quote", data: quote, weight: 500 as const }] : []),
  ];
  if (!bet) {
    return new ImageResponse(<div style={{ width: "100%", height: "100%", background: C.paper, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 120, fontFamily: "Display", color: C.ink }}>TAKERS?</div>, { width: 1200, height: 630, fonts });
  }
  const c = corners(bet);
  const y = Math.min(99, Math.max(1, pct(bet.priceBps)));
  const text = (bet.parent?.text || bet.name).replace(/^(@\w+\s+)+/, "");
  const said = text.length > 150 ? text.slice(0, 147) + "..." : text;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", background: C.paper, display: "flex", flexDirection: "column", padding: "56px 64px", color: C.ink }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: `4px solid ${C.ink}`, paddingBottom: 16 }}>
          <div style={{ fontFamily: "Display", fontSize: 44, display: "flex" }}>TAKERS<span style={{ color: C.signal }}>?</span></div>
          <div style={{ fontSize: 22, color: C.ink2, display: "flex" }}>{PHASE_LABEL[bet.phase]}{bet.kind === "bet" ? ` · pot ${usd(pot(bet))} mUSDC` : ""}</div>
        </div>
        <div style={{ fontFamily: "Quote", fontSize: 42, lineHeight: 1.25, marginTop: 36, display: "flex", flexGrow: 1 }}>
          {bet.parent ? `\u201C${said}\u201D` : said}
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
          <div style={{ display: "flex", flexDirection: "column", maxWidth: "46%" }}>
            <div style={{ fontFamily: "Display", fontSize: 110, lineHeight: 0.9, color: C.signal, display: "flex" }}>{y}%</div>
            <div style={{ fontSize: 30, fontWeight: 700, display: "flex" }}>YES · {c.yes}</div>
          </div>
          <div style={{ fontFamily: "Display", fontSize: 32, color: C.ink2, display: "flex", paddingBottom: 40 }}>{party(bet.yes) || party(bet.no) ? "VS" : "OR"}</div>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", maxWidth: "46%" }}>
            <div style={{ fontFamily: "Display", fontSize: 110, lineHeight: 0.9, display: "flex" }}>{100 - y}%</div>
            <div style={{ fontSize: 30, fontWeight: 700, display: "flex", textAlign: "right" }}>NO · {c.no}</div>
          </div>
        </div>
        <div style={{ display: "flex", height: 30, marginTop: 20, background: C.ink, borderRadius: 3 }}>
          <div style={{ width: `${y}%`, background: C.signal, display: "flex" }} />
          <div style={{ width: 5, background: C.paper, display: "flex" }} />
        </div>
        <div style={{ fontSize: 22, color: C.ink2, marginTop: 14, display: "flex" }}>{bet.name}</div>
      </div>
    ),
    { width: 1200, height: 630, fonts, headers: { "cache-control": "public, max-age=60" } },
  );
}
