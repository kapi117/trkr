"use client";

import { Minus, Plus } from "lucide-react";
import { Button, cn } from "@/components/ui";
import { DOZEN } from "@/lib/dozen";
import type { DozenCategory } from "@/components/today/types";

const SERVING = Object.fromEntries(DOZEN.map((d) => [d.key, d.serving])) as Record<string, string>;

/** Servings as small dots: filled up to what is logged, with a plain count beside it. */
export function Pips({ servings, target }: { servings: number; target: number }) {
  const filled = Math.floor(servings + 0.001);
  const half = servings - filled >= 0.5;
  return (
    <span className="flex items-center gap-1" aria-hidden>
      {Array.from({ length: target }, (_, i) => (
        <span
          key={i}
          className={cn(
            "size-3 rounded-pill border-2 border-line",
            i < filled ? "bg-nutrition" : i === filled && half ? "bg-nutrition/50" : "bg-surface",
          )}
        />
      ))}
      {servings > target ? <span className="ml-0.5 text-sm font-bold">+{Math.round((servings - target) * 10) / 10}</span> : null}
    </span>
  );
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10));

/** Full Daily Dozen list for the Food screen: serving guidance, plus and minus. */
export function DozenGrid({
  categories,
  activityMinutes,
  onAdjust,
}: {
  categories: DozenCategory[];
  activityMinutes: number;
  onAdjust: (key: string, delta: number) => void;
}) {
  return (
    <ul className="divide-y divide-hairline">
      {categories.map((c) => (
        <li key={c.key} className="flex flex-col gap-2 py-3">
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="font-display text-lg font-bold leading-6">{c.label}</p>
              <p className="flex items-center gap-2" aria-live="polite">
                <Pips servings={c.servings} target={c.target} />
                <span className="text-sm font-bold tabular-nums">
                  {fmt(c.servings)} of {c.target}
                </span>
              </p>
            </div>
            {c.key === "exercise" ? (
              <span className="text-sm font-bold text-ink-muted">Automatic</span>
            ) : (
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  size="icon"
                  aria-label={`Remove one serving of ${c.label}`}
                  disabled={c.servings <= 0}
                  onClick={() => onAdjust(c.key, -1)}
                >
                  <Minus className="size-5" aria-hidden />
                </Button>
                <Button size="icon" aria-label={`Add one serving of ${c.label}`} onClick={() => onAdjust(c.key, 1)}>
                  <Plus className="size-5" aria-hidden />
                </Button>
              </div>
            )}
          </div>
          <p className="text-sm text-ink-muted">
            {c.key === "exercise"
              ? `Counted from activities: ${activityMinutes} min today, 40 min or more counts.`
              : SERVING[c.key]}
          </p>
        </li>
      ))}
    </ul>
  );
}
