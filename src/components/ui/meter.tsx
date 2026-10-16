import { cn } from "./cn";
import { ACTIVITY, type ActivityKind } from "./activity";

type MeterProps = {
  value: number;
  /** Goal or target. Progress is value / max, clamped to the track. */
  max: number;
  label: string;
  /** Text shown at the right, e.g. "3 of 5". Defaults to "value / max". */
  display?: string;
  kind?: ActivityKind;
  className?: string;
};

/** Goal progress bar. Progress toward a target, never a streak counter. */
export function Meter({ value, max, label, display, kind, className }: MeterProps) {
  const ratio = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm font-bold">{label}</span>
        <span className="text-sm tabular-nums text-ink-muted">{display ?? `${value} / ${max}`}</span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={Math.min(value, max)}
        aria-valuetext={display}
        className="h-4 overflow-hidden rounded-pill border-2 border-line bg-surface"
      >
        <div
          className={cn(
            "h-full origin-left transition-[width] duration-500 ease-[var(--ease-out)] motion-reduce:transition-none",
            kind ? ACTIVITY[kind].bg : "bg-strength",
            ratio > 0 && "border-r-2 border-line",
          )}
          style={{ width: `${ratio * 100}%` }}
        />
      </div>
    </div>
  );
}

export { Meter as ProgressBar };
