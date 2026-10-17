"use client";

import { Check, ChevronDown, Timer } from "lucide-react";
import { useState } from "react";
import { Card, cn } from "@/components/ui";
import { ExerciseImage } from "./exercise-image";
import type { GeneralWarmup } from "./types";

function readChecked(key: string): string[] {
  try {
    const raw = window.localStorage.getItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

const stepKey = (s: GeneralWarmup["steps"][number]) => (s.type === "cardio" ? "cardio" : s.slug);

/** Read-only list of the general warm-up, for the template preview. */
export function GeneralWarmupList({ warmup }: { warmup: GeneralWarmup }) {
  return (
    <ol className="flex flex-col">
      {warmup.steps.map((s) => (
        <li key={stepKey(s)} className="flex items-center gap-3 border-t border-hairline py-3 first:border-t-0">
          {s.type === "drill" ? (
            <ExerciseImage src={s.image} alt="" className="size-12" />
          ) : (
            <span className="grid size-12 shrink-0 place-items-center rounded-md border-2 border-line bg-sunken">
              <Timer className="size-5" aria-hidden />
            </span>
          )}
          <span className="min-w-0 flex-1">
            <span className="block font-bold leading-tight">{s.name}</span>
            <span className="block text-sm tabular-nums text-ink-muted">
              {s.type === "cardio" ? `${s.minutes} min. ${s.note}` : `${s.prescription}. ${s.cue}`}
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}

/**
 * Collapsible checklist at the top of a live session. Ticks are remembered on this device
 * for the session, so they survive a reload.
 */
export function GeneralWarmupCard({ warmup, sessionId, started }: { warmup: GeneralWarmup; sessionId: string; started: boolean }) {
  const storeKey = `trkr:warmup:${sessionId}`;
  const [checked, setChecked] = useState<string[]>(() => readChecked(storeKey));
  const [open, setOpen] = useState(() => checked.length === 0 && !started);

  const toggle = (k: string) => {
    setChecked((cur) => {
      const next = cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k];
      try {
        window.localStorage.setItem(storeKey, JSON.stringify(next));
      } catch {
        // storage blocked: the ticks just last until reload
      }
      return next;
    });
  };

  const total = warmup.steps.length;
  const done = warmup.steps.filter((s) => checked.includes(stepKey(s))).length;

  return (
    <Card as="section" padded={false} aria-label="Warm-up">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex min-h-16 w-full items-center gap-3 rounded-card p-4 text-left"
      >
        <span className="grid size-10 shrink-0 place-items-center rounded-pill border-2 border-line bg-surface">
          <Timer className="size-5" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-display text-lg font-bold leading-tight">Warm-up</span>
          <span className="block text-sm tabular-nums text-ink-muted">
            About {warmup.minutes} min, {done} of {total} done
          </span>
        </span>
        <ChevronDown className={cn("size-5 shrink-0 transition-transform duration-200", open && "rotate-180")} aria-hidden />
      </button>
      {open ? (
        <ul className="border-t-2 border-hairline px-4 py-1">
          {warmup.steps.map((s) => {
            const k = stepKey(s);
            const on = checked.includes(k);
            return (
              <li key={k} className="border-t border-hairline first:border-t-0">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  onClick={() => toggle(k)}
                  className="flex min-h-14 w-full items-center gap-3 py-2 text-left active:bg-sunken"
                >
                  <span
                    className={cn(
                      "grid size-7 shrink-0 place-items-center rounded-sm border-2 border-line",
                      on ? "bg-strength text-on-accent" : "bg-surface",
                    )}
                  >
                    {on ? <Check className="size-4" aria-hidden /> : null}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={cn("block font-bold leading-tight", on && "text-ink-muted line-through")}>{s.name}</span>
                    <span className="block text-sm text-ink-muted">
                      <span className="tabular-nums">{s.type === "cardio" ? `${s.minutes} min` : s.prescription}</span>
                      {". "}
                      {s.type === "cardio" ? s.note : s.cue}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </Card>
  );
}
