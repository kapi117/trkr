import { ArrowDownRight, ArrowUpRight, Minus, type LucideIcon } from "lucide-react";
import { useId } from "react";
import { cn } from "@/components/ui";

export type TrendPoint = { weekStart: string; value: number | null; n: number };

type Props = {
  label: string;
  icon: LucideIcon;
  /** CSS colour token for the fill, e.g. var(--sleep). Fill only, never text. */
  token: string;
  mode: "line" | "bars";
  points: TrendPoint[];
  unit: string;
  decimals?: number;
  /** A soft reference line, e.g. the sleep target. */
  reference?: { value: number; label: string };
  className?: string;
};

const W = 320;
const H = 132;
const PAD = { l: 8, r: 8, t: 22, b: 24 };

function shortDay(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short" }).format(new Date(Date.UTC(y, m - 1, d)));
}

const fmt = (n: number, decimals = 0) => (decimals ? n.toFixed(decimals) : String(Math.round(n)));

/**
 * Quiet weekly trend: hairline baseline, flat accent fill with a 2px ink stroke,
 * the latest value labelled directly. Gaps stay gaps (weeks without data).
 */
export function TrendChart({ label, icon: Icon, token, mode, points, unit, decimals = 0, reference, className }: Props) {
  const titleId = useId();
  const withData = points.filter((p) => p.value != null) as (TrendPoint & { value: number })[];
  const last = withData[withData.length - 1];
  const prev = withData[withData.length - 2];

  const vals = withData.map((p) => p.value);
  if (reference) vals.push(reference.value);
  let lo = vals.length ? Math.min(...vals) : 0;
  let hi = vals.length ? Math.max(...vals) : 1;
  if (mode === "bars") lo = 0;
  else {
    const span = hi - lo || Math.max(1, Math.abs(hi) * 0.1);
    lo -= span * 0.2;
    hi += span * 0.2;
  }
  if (hi === lo) hi = lo + 1;

  const n = points.length;
  const innerW = W - PAD.l - PAD.r;
  const innerH = H - PAD.t - PAD.b;
  const slot = innerW / n;
  const x = (i: number) => PAD.l + slot * i + slot / 2;
  const y = (v: number) => PAD.t + innerH - ((v - lo) / (hi - lo)) * innerH;
  const base = PAD.t + innerH;

  // Line path with breaks at empty weeks.
  let path = "";
  let open = false;
  points.forEach((p, i) => {
    if (p.value == null) {
      open = false;
      return;
    }
    path += `${open ? "L" : "M"}${x(i).toFixed(1)} ${y(p.value).toFixed(1)} `;
    open = true;
  });

  const lastIdx = last ? points.findIndex((p) => p.weekStart === last.weekStart) : -1;
  const summary = withData.length
    ? `${label} by week, ${shortDay(points[0].weekStart)} to ${shortDay(points[n - 1].weekStart)}: ${points
        .map((p) => (p.value == null ? "no data" : `${fmt(p.value, decimals)} ${unit}`))
        .join(", ")}.`
    : `${label}: no data in this period.`;

  const delta = last && prev ? last.value - prev.value : null;
  const DeltaIcon = delta == null || Math.abs(delta) < Math.pow(10, -decimals) / 2 ? Minus : delta > 0 ? ArrowUpRight : ArrowDownRight;

  return (
    <figure className={cn("flex min-w-0 flex-col gap-2", className)}>
      <figcaption className="flex items-center gap-2">
        <span
          className="grid size-8 shrink-0 place-items-center rounded-pill border-2 border-line text-on-accent"
          style={{ background: token }}
        >
          <Icon className="size-4" aria-hidden />
        </span>
        <span className="font-display font-bold">{label}</span>
        <span className="ml-auto text-right font-display text-xl font-extrabold tabular-nums">
          {last ? (
            <>
              {fmt(last.value, decimals)}
              <span className="ml-1 text-sm font-bold text-ink-muted">{unit}</span>
            </>
          ) : (
            <span className="text-base font-bold text-ink-muted">No data</span>
          )}
        </span>
      </figcaption>
      {last ? (
        <p className="flex items-center gap-1 text-sm text-ink-muted">
          <DeltaIcon className="size-4" aria-hidden />
          {delta == null
            ? `Week of ${shortDay(last.weekStart)}`
            : `${delta > 0 ? "+" : ""}${fmt(delta, decimals)} ${unit} vs the week before`}
        </p>
      ) : (
        <p className="text-sm text-ink-muted">Fills in as data comes from Garmin or the assistant.</p>
      )}
      {last ? (
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby={titleId} className="h-auto w-full overflow-visible">
        <title id={titleId}>{summary}</title>
        <line x1={PAD.l} x2={W - PAD.r} y1={base} y2={base} stroke="var(--hairline)" strokeWidth="1" />
        {reference ? (
          <g>
            <line
              x1={PAD.l}
              x2={W - PAD.r}
              y1={y(reference.value)}
              y2={y(reference.value)}
              stroke="var(--ink-muted)"
              strokeWidth="1"
              strokeDasharray="4 4"
            />
            <text x={PAD.l} y={y(reference.value) - 4} fontSize="12" fill="var(--ink-muted)">
              {reference.label}
            </text>
          </g>
        ) : null}
        {mode === "bars"
          ? points.map((p, i) =>
              p.value == null ? (
                <line key={p.weekStart} x1={x(i) - 3} x2={x(i) + 3} y1={base} y2={base} stroke="var(--ink-muted)" strokeWidth="2" />
              ) : (
                <rect
                  key={p.weekStart}
                  x={x(i) - slot * 0.3}
                  width={slot * 0.6}
                  y={y(p.value)}
                  height={Math.max(2, base - y(p.value))}
                  rx="3"
                  fill={token}
                  stroke="var(--line)"
                  strokeWidth="2"
                />
              ),
            )
          : null}
        {mode === "line" ? (
          <>
            <path d={path} fill="none" stroke="var(--line)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            {points.map((p, i) =>
              p.value == null ? null : (
                <circle
                  key={p.weekStart}
                  cx={x(i)}
                  cy={y(p.value)}
                  r={i === lastIdx ? 5.5 : 4}
                  fill={token}
                  stroke="var(--line)"
                  strokeWidth="2"
                />
              ),
            )}
          </>
        ) : null}
        {last && lastIdx >= 0 ? (
          <text
            x={x(lastIdx)}
            y={y(last.value) - 10}
            textAnchor={lastIdx > n - 3 ? "end" : "middle"}
            fontSize="12"
            fontWeight="700"
            fill="var(--ink)"
          >
            {fmt(last.value, decimals)}
          </text>
        ) : null}
        <text x={PAD.l} y={H - 6} fontSize="12" fill="var(--ink-muted)">
          {shortDay(points[0].weekStart)}
        </text>
        <text x={W - PAD.r} y={H - 6} fontSize="12" textAnchor="end" fill="var(--ink-muted)">
          {shortDay(points[n - 1].weekStart)}
        </text>
      </svg>
      ) : null}
    </figure>
  );
}
