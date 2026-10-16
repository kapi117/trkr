import { fmtLocalDate, fmtNum } from "./format";

export type ChartPoint = { date: string; value: number };

/**
 * Quiet line chart of estimated 1RM per session. Hairline grid, ink line, flat
 * lemon dots with a 2px ink stroke. No shadow, no gradient. Inline SVG.
 */
export function E1rmChart({ points, unit = "kg" }: { points: ChartPoint[]; unit?: string }) {
  if (points.length === 0) return null;
  const W = 320;
  const H = 150;
  const padL = 36;
  const padR = 12;
  const padT = 12;
  const padB = 28;

  const values = points.map((p) => p.value);
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const span = Math.max(rawMax - rawMin, rawMax * 0.1, 1);
  const lo = Math.floor((rawMin - span * 0.15) / 5) * 5;
  const hi = Math.ceil((rawMax + span * 0.15) / 5) * 5;
  const x = (i: number) => (points.length === 1 ? (padL + W - padR) / 2 : padL + (i * (W - padL - padR)) / (points.length - 1));
  const y = (v: number) => padT + (1 - (v - lo) / (hi - lo || 1)) * (H - padT - padB);
  const ticks = [lo, (lo + hi) / 2, hi];
  const first = points[0];
  const last = points[points.length - 1];

  const label = `Estimated 1RM by session, from ${fmtNum(first.value)} ${unit} on ${fmtLocalDate(first.date)} to ${fmtNum(last.value)} ${unit} on ${fmtLocalDate(last.date)}.`;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className="h-auto w-full">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} stroke="var(--hairline)" strokeWidth="1" />
          <text x={padL - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--ink-muted)" style={{ fontVariantNumeric: "tabular-nums" }}>
            {fmtNum(t)}
          </text>
        </g>
      ))}
      {points.length > 1 ? (
        <polyline
          points={points.map((p, i) => `${x(i)},${y(p.value)}`).join(" ")}
          fill="none"
          stroke="var(--ink)"
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      ) : null}
      {points.map((p, i) => (
        <circle key={p.date + i} cx={x(i)} cy={y(p.value)} r={i === points.length - 1 ? 6 : 4.5} fill="var(--strength)" stroke="var(--ink)" strokeWidth="2" />
      ))}
      <text x={padL} y={H - 8} fontSize="11" fill="var(--ink-muted)">
        {fmtLocalDate(first.date)}
      </text>
      {points.length > 1 ? (
        <text x={W - padR} y={H - 8} fontSize="11" textAnchor="end" fill="var(--ink-muted)">
          {fmtLocalDate(last.date)}
        </text>
      ) : null}
    </svg>
  );
}
