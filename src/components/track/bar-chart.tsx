export type Bar = { label: string; value: number; title: string; emphasis?: boolean };

const W = 336;
const H = 132;
const TOP = 18;
const BASE = H - 22;

/**
 * Quiet bar chart: flat lemon bars with a thin ink stroke, a hairline baseline and an
 * optional dashed target line. No grid, no shadow. `summary` is read by screen readers.
 */
export function BarChart({ bars, target, targetLabel, summary, showValues }: { bars: Bar[]; target?: number | null; targetLabel?: string; summary: string; showValues?: boolean }) {
  const max = Math.max(1, ...bars.map((b) => b.value), target ?? 0);
  const slot = W / bars.length;
  const bw = Math.min(28, slot - 6);
  const y = (v: number) => BASE - (v / max) * (BASE - TOP);
  const r = (n: number) => String(Math.round(n * 10) / 10);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={summary} className="h-auto w-full">
      <line x1="0" x2={W} y1={BASE} y2={BASE} stroke="var(--hairline)" strokeWidth="1.5" />
      {target ? (
        <g>
          <line x1="0" x2={W} y1={y(target)} y2={y(target)} stroke="var(--ink-muted)" strokeWidth="1.5" strokeDasharray="4 4" />
          <text x={0} y={y(target) - 4} textAnchor="start" fontSize="11" fontWeight="700" fill="var(--ink-muted)">
            {targetLabel ?? `target ${r(target)}`}
          </text>
        </g>
      ) : null}
      {bars.map((b, i) => {
        const x = i * slot + (slot - bw) / 2;
        const h = (b.value / max) * (BASE - TOP);
        return (
          <g key={i}>
            <title>{b.title}</title>
            {b.value > 0 ? (
              <rect x={x} y={BASE - h} width={bw} height={h} rx="3" fill="var(--strength)" stroke="var(--line)" strokeWidth="1.5" />
            ) : null}
            {showValues && b.value > 0 ? (
              <text x={x + bw / 2} y={BASE - h - 4} textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--ink)" className="tabular-nums">
                {r(b.value)}
              </text>
            ) : null}
            <text
              x={x + bw / 2}
              y={H - 6}
              textAnchor="middle"
              fontSize="11"
              fontWeight={b.emphasis ? 800 : 600}
              fill={b.emphasis ? "var(--ink)" : "var(--ink-muted)"}
            >
              {b.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
