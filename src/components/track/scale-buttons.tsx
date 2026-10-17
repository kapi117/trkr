"use client";

import { cn } from "@/components/ui";

/** Tap a number on a scale. 48px buttons; a short label for the chosen step sits underneath. */
export function ScaleButtons({
  label,
  min = 1,
  max,
  value,
  onChange,
  labelFor,
}: {
  label: string;
  min?: number;
  max: number;
  value: string;
  onChange: (v: string) => void;
  labelFor?: (n: number) => string | null;
}) {
  const steps = Array.from({ length: Math.max(0, max - min + 1) }, (_, i) => min + i);
  const chosen = Number(value);
  const hint = value && labelFor ? labelFor(chosen) : null;
  return (
    <div className="flex flex-col gap-2">
      <p className="label-caps text-ink">{label}</p>
      <div
        role="radiogroup"
        aria-label={label}
        className={cn("grid gap-1.5", steps.length <= 7 ? "grid-cols-7" : "grid-cols-5")}
      >
        {steps.map((n) => {
          const on = value !== "" && chosen === n;
          return (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(on ? "" : String(n))}
              className={cn(
                "nb-press nb-press-sm min-h-12 rounded-md border-2 border-line font-display text-lg font-extrabold tabular-nums",
                on ? "bg-strength text-on-accent" : "bg-surface text-ink shadow-nb-sm hover:bg-sunken",
              )}
            >
              {n}
            </button>
          );
        })}
      </div>
      <p className="min-h-5 text-sm text-ink-muted" aria-live="polite">
        {hint ? `${chosen}: ${hint}` : ""}
      </p>
    </div>
  );
}
