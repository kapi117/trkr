"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { Button, Card, Stat, cn, ACTIVITY, toActivityKind } from "@/components/ui";
import { callTool } from "@/lib/api-client";
import { KindMark } from "@/components/log/fields";
import { capitalize, formatDuration, formatShortDate, shiftDay } from "@/components/log/format";

export type WeekSummaryData = {
  weekStart: string;
  weekEnd: string;
  activity: {
    totalMinutes: number;
    totalCount: number;
    byType: { type: string; count: number; minutes: number; distanceKm: number }[];
    commuteKm: number;
    strengthSessions: number;
  };
  sleep: { avgHours: number | null; nights: number };
  dozen: { avgPct: number | null; daysLogged: number };
  protein: { avgG: number | null; daysLogged: number };
  previous: {
    activity: { totalMinutes: number; totalCount: number };
    sleep: { avgHours: number | null };
    dozen: { avgPct: number | null };
    protein: { avgG: number | null };
  };
  change: {
    totalMinutes: number;
    totalCount: number;
    sleepAvgHours: number | null;
    dozenAvgPct: number | null;
    proteinAvgG: number | null;
  };
};

function delta(change: number | null, unit: string, hasPrev: boolean) {
  if (change == null || !hasPrev) return { text: "No data last week", dir: "flat" as const };
  const dir = change > 0 ? ("up" as const) : change < 0 ? ("down" as const) : ("flat" as const);
  const abs = Math.abs(change);
  return { text: change === 0 ? `Same as last week` : `${change > 0 ? "+" : "-"}${abs}${unit} vs last week`, dir };
}

export function WeekSummary({ initial, currentWeek }: { initial: WeekSummaryData; currentWeek: string }) {
  const [week, setWeek] = useState(initial);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function go(weekStart: string) {
    setLoading(true);
    setError(null);
    try {
      setWeek(await callTool<WeekSummaryData>("get_week_summary", { weekStart }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load that week.");
    } finally {
      setLoading(false);
    }
  }

  const isCurrent = week.weekStart >= currentWeek;
  const maxMin = Math.max(1, ...week.activity.byType.map((t) => t.minutes));
  const prev = week.previous;
  const mins = delta(week.change.totalMinutes, " min", prev.activity.totalMinutes > 0 || week.activity.totalMinutes > 0);

  return (
    <section aria-labelledby="week-h">
      <div className="flex items-center justify-between gap-3">
        <h2 id="week-h" className="font-display text-2xl font-extrabold tracking-tight">
          {isCurrent ? "This week" : `Week of ${formatShortDate(week.weekStart)}`}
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
        {formatShortDate(week.weekStart)} to {formatShortDate(week.weekEnd)}, compared with the week before.
      </p>
      {error ? (
        <p role="alert" className="mt-2 font-medium text-danger">
          {error}
        </p>
      ) : null}

      <Card className={cn("mt-4 flex flex-col gap-6", loading && "opacity-60")} aria-busy={loading}>
        <Stat
          size="lg"
          label="Active time"
          kind="strength"
          value={formatDuration(week.activity.totalMinutes * 60).replace(/ min$/, "m") || "0m"}
          delta={mins.text}
          deltaDirection={mins.dir}
        />
        <div className="grid grid-cols-2 gap-x-4 gap-y-6 border-t-2 border-hairline pt-6 sm:grid-cols-3">
          <Stat
            label="Sessions"
            value={week.activity.totalCount}
            {...pick(delta(week.change.totalCount, "", true))}
          />
          <Stat
            label="Sleep"
            kind="sleep"
            value={week.sleep.avgHours ?? "n/a"}
            unit={week.sleep.avgHours != null ? "h avg" : undefined}
            {...pick(delta(week.change.sleepAvgHours, " h", prev.sleep.avgHours != null && week.sleep.avgHours != null))}
          />
          <Stat
            label="Daily Dozen"
            kind="nutrition"
            value={week.dozen.avgPct ?? "n/a"}
            unit={week.dozen.avgPct != null ? "% avg" : undefined}
            {...pick(delta(week.change.dozenAvgPct, "%", prev.dozen.avgPct != null && week.dozen.avgPct != null))}
          />
          <Stat
            label="Protein"
            value={week.protein.avgG ?? "n/a"}
            unit={week.protein.avgG != null ? "g/day" : undefined}
            {...pick(delta(week.change.proteinAvgG, " g", prev.protein.avgG != null && week.protein.avgG != null))}
          />
          <Stat label="Strength" kind="strength" value={week.activity.strengthSessions} unit="sessions" />
          <Stat label="Commute" kind="ride" value={week.activity.commuteKm} unit="km" />
        </div>
        {week.activity.byType.length ? (
          <ul className="flex flex-col gap-3 border-t-2 border-hairline pt-6" aria-label="Time by activity">
            {week.activity.byType.map((t) => {
              const kind = toActivityKind(t.type);
              return (
                <li key={t.type} className="flex items-center gap-3">
                  <KindMark kind={kind} fallback="activity" className="size-8" />
                  <span className="w-24 shrink-0 text-sm font-bold">{kind ? ACTIVITY[kind].label : capitalize(t.type)}</span>
                  <span className="h-3 min-w-0 flex-1 overflow-hidden rounded-pill bg-sunken">
                    <span
                      className={cn("block h-full rounded-pill border-2 border-line", kind ? ACTIVITY[kind].bg : "bg-surface")}
                      style={{ width: `${Math.max(6, (t.minutes / maxMin) * 100)}%` }}
                    />
                  </span>
                  <span className="w-16 shrink-0 text-right text-sm tabular-nums text-ink-muted">{formatDuration(t.minutes * 60)}</span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="border-t-2 border-hairline pt-6 text-ink-muted">No activity logged this week yet.</p>
        )}
      </Card>
    </section>
  );
}

function pick(d: { text: string; dir: "up" | "down" | "flat" }) {
  return { delta: d.text, deltaDirection: d.dir };
}
