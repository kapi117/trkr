"use client";

import { Minus, Plus } from "lucide-react";
import { useId } from "react";
import { cn } from "@/components/ui";
import { fmtNum } from "./format";

type StepperProps = {
  label: string;
  /** Text value so partial typing like "62." survives. */
  value: string;
  onChange: (v: string) => void;
  step: number;
  min?: number;
  max?: number;
  unit?: string;
  placeholder?: string;
  decimal?: boolean;
  /** Smaller buttons for dense editors. */
  compact?: boolean;
  className?: string;
};

/** Large minus and plus buttons around a typeable value. 56px targets by default. */
export function Stepper({
  label,
  value,
  onChange,
  step,
  min = 0,
  max = 100000,
  unit,
  placeholder,
  decimal,
  compact,
  className,
}: StepperProps) {
  const id = useId();
  const num = Number.parseFloat(value.replace(",", "."));
  const current = Number.isFinite(num) ? num : null;

  const bump = (dir: 1 | -1) => {
    const base = current ?? 0;
    const next = Math.min(max, Math.max(min, Math.round((base + dir * step) * 100) / 100));
    onChange(fmtNum(next));
  };

  const btn = cn(
    "nb-press nb-press-sm grid shrink-0 place-items-center rounded-pill border-2 border-line bg-surface shadow-nb-sm hover:bg-sunken disabled:opacity-40",
    compact ? "size-11" : "size-14",
  );

  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <label htmlFor={id} className="label-caps text-ink-muted">
        {label}
      </label>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className={btn}
          aria-label={`Decrease ${label.toLowerCase()}`}
          disabled={current != null && current <= min}
          onClick={() => bump(-1)}
        >
          <Minus className="size-5" aria-hidden />
        </button>
        <div className="relative min-w-0 flex-1">
          <input
            id={id}
            value={value}
            placeholder={placeholder}
            onChange={(e) => onChange(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            inputMode={decimal ? "decimal" : "numeric"}
            enterKeyHint="done"
            autoComplete="off"
            className={cn(
              "w-full rounded-md border-2 border-line bg-surface px-1 text-center font-display font-extrabold tabular-nums focus-visible:outline-none focus-visible:shadow-[0_0_0_3px_var(--canvas),0_0_0_6px_var(--focus)]",
              compact ? "min-h-11 text-lg" : "min-h-14 text-2xl",
              unit && "pr-6",
            )}
          />
          {unit ? (
            <span className="pointer-events-none absolute inset-y-0 right-2 grid place-items-center text-sm font-bold text-ink-muted">
              {unit}
            </span>
          ) : null}
        </div>
        <button
          type="button"
          className={btn}
          aria-label={`Increase ${label.toLowerCase()}`}
          disabled={current != null && current >= max}
          onClick={() => bump(1)}
        >
          <Plus className="size-5" aria-hidden />
        </button>
      </div>
    </div>
  );
}
