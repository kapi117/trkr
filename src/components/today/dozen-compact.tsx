"use client";

import { useState, type Dispatch, type SetStateAction } from "react";
import Link from "next/link";
import { Plus, Undo2 } from "lucide-react";
import { cn } from "@/components/ui";
import { Pips } from "@/components/food/dozen-grid";
import { useDozenTaps } from "@/components/food/use-dozen";
import type { DozenDay } from "./types";

/** Compact Daily Dozen: each tile is one button, one tap adds a serving. */
export function DozenCompact({
  date,
  dozen,
  setDozen,
}: {
  date: string;
  dozen: DozenDay;
  setDozen: Dispatch<SetStateAction<DozenDay>>;
}) {
  const { adjust, error } = useDozenTaps(date, setDozen);
  const [last, setLast] = useState<{ key: string; label: string } | null>(null);

  return (
    <section aria-labelledby="dozen-h">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="dozen-h" className="font-display text-xl font-extrabold tracking-tight">
          Daily Dozen
        </h2>
        <p className="text-sm tabular-nums text-ink-muted">
          <span className="font-bold text-ink">{dozen.pct}%</span>
          {dozen.calories ? ` · ${new Intl.NumberFormat("en-GB").format(dozen.calories)} kcal` : ""} · {Math.round(dozen.proteinG)} g protein
        </p>
      </div>
      <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {dozen.categories.map((c) => {
          const auto = c.key === "exercise";
          const body = (
            <>
              <span className="flex items-start justify-between gap-2">
                <span className="font-display text-base font-bold leading-5">{c.label}</span>
                {auto ? null : <Plus className="mt-0.5 size-5 shrink-0" aria-hidden />}
              </span>
              <span className="flex items-center justify-between gap-2">
                <Pips servings={c.servings} target={c.target} />
                <span className="text-sm font-bold tabular-nums">
                  {Number.isInteger(c.servings) ? c.servings : Math.round(c.servings * 10) / 10}/{c.target}
                </span>
              </span>
            </>
          );
          return (
            <li key={c.key}>
              {auto ? (
                <div className="flex min-h-[4.25rem] flex-col justify-between gap-1 rounded-md border-2 border-hairline p-3 text-ink-muted">
                  <span className="font-display text-base font-bold leading-5">{c.label}</span>
                  <span className="text-sm font-medium">{c.servings >= 1 ? "Done via activity" : "From activities"}</span>
                </div>
              ) : (
                <button
                  type="button"
                  aria-label={`Add one serving of ${c.label}. ${c.servings} of ${c.target} so far.`}
                  onClick={() => {
                    setLast({ key: c.key, label: c.label });
                    adjust(c.key, 1);
                  }}
                  className={cn(
                    "nb-press nb-press-sm flex min-h-[4.25rem] w-full flex-col justify-between gap-1 rounded-md border-2 border-line bg-surface p-3 text-left shadow-nb-sm",
                  )}
                >
                  {body}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <div className="mt-3 flex min-h-12 flex-wrap items-center gap-x-4 text-sm text-ink-muted" aria-live="polite">
        {error ? <span className="font-medium text-danger">{error}</span> : null}
        {last && !error ? (
          <>
            <span>Added 1 serving of {last.label.toLowerCase()}.</span>
            <button
              type="button"
              className="inline-flex min-h-12 items-center gap-1.5 font-bold text-ink underline underline-offset-4"
              onClick={() => {
                adjust(last.key, -1);
                setLast(null);
              }}
            >
              <Undo2 className="size-4" aria-hidden />
              Undo
            </button>
          </>
        ) : null}
        <Link href="/food" className="inline-flex min-h-12 items-center font-bold text-ink underline underline-offset-4">
          Open Food for servings and meals
        </Link>
      </div>
    </section>
  );
}
