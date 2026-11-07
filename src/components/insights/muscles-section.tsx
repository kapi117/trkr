"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { Button, Card, cn } from "@/components/ui";
import { callTool } from "@/lib/api-client";
import { formatShortDate, shiftDay } from "@/components/log/format";
import { LEVEL_FILL, MuscleMap, WEEK_STEPS, fmtSets, levelsFrom } from "@/components/train/muscle-map";
import type { MuscleVolume } from "@/lib/strength/muscles";

export type MuscleWeek = { weekStart: string; weekEnd: string; sessions: number; muscles: MuscleVolume[] };

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Hard sets per muscle for a week, on the body and as a list, so gaps (a 0) stand out. */
export function MusclesSection({ initial, currentWeek }: { initial: MuscleWeek; currentWeek: string }) {
  const [week, setWeek] = useState(initial);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function go(weekStart: string) {
    setLoading(true);
    setError(null);
    try {
      setWeek(await callTool<MuscleWeek>("muscle_volume", { weekStart }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load that week.");
    } finally {
      setLoading(false);
    }
  }

  const isCurrent = week.weekStart >= currentWeek;
  const worked = week.muscles.filter((m) => m.sets > 0);
  const missed = week.muscles.filter((m) => m.sets === 0).map((m) => m.muscle);
  const maxSets = Math.max(1, ...week.muscles.map((m) => m.sets));

  return (
    <section aria-labelledby="muscles-h">
      <div className="flex items-center justify-between gap-3">
        <h2 id="muscles-h" className="font-display text-2xl font-extrabold tracking-tight">
          {isCurrent ? "Muscles this week" : `Muscles, week of ${formatShortDate(week.weekStart)}`}
        </h2>
        <div className="flex gap-2">
          <Button variant="secondary" size="icon" aria-label="Previous week" onClick={() => go(shiftDay(week.weekStart, -7))} disabled={loading}>
            <ChevronLeft className="size-6" aria-hidden />
          </Button>
          <Button variant="secondary" size="icon" aria-label="Next week" onClick={() => go(shiftDay(week.weekStart, 7))} disabled={loading || isCurrent}>
            <ChevronRight className="size-6" aria-hidden />
          </Button>
        </div>
      </div>
      <p className="mt-1 text-ink-muted">
        Hard sets from {week.sessions} strength {week.sessions === 1 ? "session" : "sessions"}. Direct sets count 1, assisting sets half. Climbing is not counted.
      </p>
      {error ? (
        <p role="alert" className="mt-2 font-medium text-danger">
          {error}
        </p>
      ) : null}

      <Card className={cn("mt-4 flex flex-col gap-5", loading && "opacity-60")} aria-busy={loading}>
        <MuscleMap
          levels={levelsFrom(week.muscles, WEEK_STEPS)}
          className="mx-auto h-64 w-full max-w-sm"
          label={worked.length ? `Sets per muscle: ${worked.map((m) => `${m.muscle} ${fmtSets(m.sets)}`).join(", ")}` : "No strength sets this week"}
        />
        <Legend />
        <ul className="flex flex-col gap-2 border-t-2 border-hairline pt-5" aria-label="Sets per muscle">
          {week.muscles.map((m) => (
            <li key={m.muscle} className="flex items-center gap-3 text-sm">
              <span className={cn("w-28 shrink-0 font-bold", m.sets === 0 && "font-normal text-ink-muted")}>{cap(m.muscle)}</span>
              <span className="h-3 min-w-0 flex-1 overflow-hidden rounded-pill bg-sunken">
                {m.sets > 0 ? (
                  <span className="block h-full rounded-pill border-2 border-line bg-strength" style={{ width: `${Math.max(6, (m.sets / maxSets) * 100)}%` }} />
                ) : null}
              </span>
              <span className={cn("w-10 shrink-0 text-right tabular-nums", m.sets === 0 ? "text-ink-muted" : "font-bold")}>{fmtSets(m.sets)}</span>
            </li>
          ))}
        </ul>
        {worked.length && missed.length ? <p className="text-sm text-ink-muted">Not trained yet: {missed.join(", ")}.</p> : null}
      </Card>
    </section>
  );
}

function Legend() {
  const items: [string, string][] = [
    [LEVEL_FILL[1], `Under ${WEEK_STEPS[0]} sets`],
    [LEVEL_FILL[2], `${WEEK_STEPS[0]} to ${WEEK_STEPS[1] - 1}`],
    [LEVEL_FILL[3], `${WEEK_STEPS[1]} or more`],
  ];
  return (
    <ul className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-ink-muted" aria-hidden>
      {items.map(([fill, label]) => (
        <li key={label} className="flex items-center gap-1.5">
          <span className="size-3 rounded-sm border-2 border-line" style={{ background: fill }} />
          {label}
        </li>
      ))}
    </ul>
  );
}
