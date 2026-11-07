import { Card, cn } from "@/components/ui";
import type { DozenDay } from "@/components/today/types";

export type NutritionTargets = { calories: number; proteinG: number; carbsG: number; fatG: number; fiberG: number; proteinFromGoal: boolean };

type MacroValues = { calories?: number | null; proteinG?: number | null; carbsG?: number | null; fatG?: number | null; fiberG?: number | null };

const g = (n: number | null | undefined) => (n == null ? null : Math.round(n));

/** "520 kcal · 25 g protein · 60 g carbs · 18 g fat · 12 g fibre", skipping what is unknown. */
export function macroLine(m: MacroValues) {
  return [
    m.calories != null ? `${Math.round(m.calories)} kcal` : null,
    m.proteinG != null ? `${g(m.proteinG)} g protein` : null,
    m.carbsG != null ? `${g(m.carbsG)} g carbs` : null,
    m.fatG != null ? `${g(m.fatG)} g fat` : null,
    m.fiberG != null ? `${g(m.fiberG)} g fibre` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

const fmt = (n: number) => new Intl.NumberFormat("en-GB").format(Math.round(n));

/** The day's energy and macros against targets, the way food trackers show them. */
export function MacroCard({ day, targets, className }: { day: DozenDay; targets: NutritionTargets; className?: string }) {
  const kcal = day.calories ?? 0;
  const left = targets.calories - kcal;
  const rows = [
    { key: "protein", label: "Protein", value: day.proteinG ?? 0, target: targets.proteinG, fill: "bg-climb" },
    { key: "carbs", label: "Carbs", value: day.carbsG ?? 0, target: targets.carbsG, fill: "bg-strength" },
    { key: "fat", label: "Fat", value: day.fatG ?? 0, target: targets.fatG, fill: "bg-run" },
    { key: "fiber", label: "Fibre", value: day.fiberG ?? 0, target: targets.fiberG, fill: "bg-nutrition" },
  ];
  return (
    <Card className={cn("flex flex-col gap-5", className)}>
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="label-caps text-ink-muted">Energy</p>
          <p className="mt-1 font-display text-4xl font-extrabold leading-none tabular-nums">
            {fmt(kcal)}
            <span className="ml-1.5 text-base font-bold text-ink-muted">of {fmt(targets.calories)} kcal</span>
          </p>
        </div>
        <p className="shrink-0 text-right text-sm tabular-nums text-ink-muted">
          <span className="block font-display text-xl font-extrabold text-ink">{fmt(Math.abs(left))}</span>
          {left >= 0 ? "left" : "over"}
        </p>
      </div>
      <Bar value={kcal} target={targets.calories} fill="bg-ink" label="Energy" display={`${fmt(kcal)} of ${fmt(targets.calories)} kcal`} tall />
      <div className="grid grid-cols-2 gap-x-5 gap-y-4">
        {rows.map((r) => (
          <div key={r.key} className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-sm font-bold">{r.label}</span>
              <span className="text-sm tabular-nums text-ink-muted">
                <span className="font-bold text-ink">{Math.round(r.value)}</span> / {Math.round(r.target)} g
              </span>
            </div>
            <Bar value={r.value} target={r.target} fill={r.fill} label={r.label} display={`${Math.round(r.value)} of ${Math.round(r.target)} g`} />
          </div>
        ))}
      </div>
      {day.mealCount > 0 && kcal === 0 ? (
        <p className="text-sm text-ink-muted">Meals so far have no calories yet. Ask the assistant to estimate them, or add foods from the database.</p>
      ) : null}
    </Card>
  );
}

function Bar({ value, target, fill, label, display, tall }: { value: number; target: number; fill: string; label: string; display: string; tall?: boolean }) {
  const ratio = target > 0 ? Math.min(1, Math.max(0, value / target)) : 0;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={Math.round(target)}
      aria-valuenow={Math.round(Math.min(value, target))}
      aria-valuetext={display}
      className={cn("overflow-hidden rounded-pill border-2 border-line bg-surface", tall ? "h-5" : "h-3.5")}
    >
      <div
        className={cn(
          "h-full transition-[width] duration-500 ease-[var(--ease-out)] motion-reduce:transition-none",
          fill,
          ratio > 0 && ratio < 1 && "border-r-2 border-line",
        )}
        style={{ width: `${ratio * 100}%` }}
      />
    </div>
  );
}
