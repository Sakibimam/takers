import type { TrailPoint } from "@/lib/types";

/** YES price trail. Points come from swap transactions on chain; nothing is interpolated or invented. */
export default function Spark({ pts, w = 140, h = 32, axis = false }: { pts: TrailPoint[]; w?: number; h?: number; axis?: boolean }) {
  if (pts.length < 2) return null;
  const pad = axis ? 28 : 2;
  const t0 = pts[0].t, t1 = Math.max(pts[pts.length - 1].t, t0 + 1);
  const x = (t: number) => pad + ((t - t0) / (t1 - t0)) * (w - pad - 2);
  const yv = (p: number) => 2 + (1 - p) * (h - 4 - (axis ? 14 : 0));
  const d = pts.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${yv(p.p).toFixed(1)}`).join(" ");
  const last = pts[pts.length - 1];
  return (
    <svg className="spark" width="100%" viewBox={`0 0 ${w} ${h}`} style={{ maxWidth: w, height: "auto" }} role="img" aria-label={`YES price trail, ${pts.length} points, now ${Math.round(last.p * 100)} percent`}>
      {axis ? (
        <g fontSize="10" fill="var(--ink-3)" fontFamily="var(--font-mono)">
          {[1, 0.5, 0].map((g) => (
            <g key={g}>
              <line x1={pad} x2={w} y1={yv(g)} y2={yv(g)} stroke="var(--rule)" strokeDasharray={g === 0.5 ? "3 3" : undefined} />
              <text x={0} y={yv(g) + 3}>{Math.round(g * 100)}%</text>
            </g>
          ))}
          <text x={pad} y={h - 2}>{new Date(t0 * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}</text>
          <text x={w} y={h - 2} textAnchor="end">now</text>
        </g>
      ) : (
        <line x1={0} x2={w} y1={yv(0.5)} y2={yv(0.5)} stroke="var(--rule)" strokeDasharray="2 3" />
      )}
      <path d={d} fill="none" stroke="var(--signal)" strokeWidth={axis ? 2 : 1.6} strokeLinejoin="round" />
      {pts.slice(1, -1).map((p) => axis ? <circle key={p.sig || p.t} cx={x(p.t)} cy={yv(p.p)} r={2.5} fill="var(--signal)" /> : null)}
      <circle cx={x(last.t)} cy={yv(last.p)} r={axis ? 4 : 2.6} fill="var(--ink)" />
    </svg>
  );
}
