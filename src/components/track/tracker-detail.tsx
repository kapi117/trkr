"use client";

import { ChevronLeft, Pencil } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import { Button, EmptyState, PageHeader } from "@/components/ui";
import { callTool } from "@/lib/api-client";
import { dayOf, formatDayLabel, formatTime } from "@/components/log/format";
import { BarChart, type Bar } from "./bar-chart";
import { EntrySheet } from "./entry-sheet";
import { dayLetter, entryValueText, fmtAmount, PERIOD_LABEL, seriesValue, shortDay, weekText } from "./format";
import { QuickLog } from "./quick-log";
import { TargetBar } from "./track-view";
import { TrackerSheet } from "./tracker-sheet";
import { loadDetail, type DetailData } from "./load";
import type { TrackerEntry, TrackerRow } from "./types";
import { useRefresh } from "./use-refresh";

function H2({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <h2 id={id} className="font-display text-xl font-extrabold tracking-tight">
      {children}
    </h2>
  );
}

export function TrackerDetail({ initial, tz, today }: { initial: DetailData; tz: string; today: string }) {
  const router = useRouter();
  const [data, setData] = useState(initial);
  const [editTracker, setEditTracker] = useState(false);
  const [editing, setEditing] = useState<TrackerEntry | undefined>();
  const [entryOpen, setEntryOpen] = useState(false);
  const seq = useRef(0);
  const key = initial.summary.tracker.key;

  const refresh = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const next = await loadDetail(callTool, key);
      if (mine === seq.current) setData(next);
    } catch {
      /* keep what is on screen */
    }
  }, [key]);
  useRefresh(() => void refresh());

  const { summary, entries } = data;
  const t = summary.tracker;
  const weekNow = summary.weekly[summary.weekly.length - 1];
  const row: TrackerRow = { ...t, thisWeek: weekNow, lastEntry: entries[0] ?? null };
  const weekTarget = t.target != null && t.targetPeriod === "week" ? t.target : null;
  const dayTarget = t.target != null && t.targetPeriod === "day" ? t.target : null;
  const avgLabel = t.kind === "scale" ? "average" : "";

  const dailyBars: Bar[] = summary.daily.map((d) => ({
    label: dayLetter(d.date),
    value: seriesValue(t.kind, d),
    title: `${shortDay(d.date)}: ${d.entries ? (t.kind === "scale" ? `${d.average} average` : fmtAmount(t, d.total)) : "nothing"}`,
    emphasis: d.date === today,
  }));
  const weeklyBars: Bar[] = summary.weekly.map((w, i) => ({
    label: shortDay(w.weekStart),
    value: seriesValue(t.kind, w),
    title: `Week of ${shortDay(w.weekStart)}: ${w.entries ? (t.kind === "scale" ? `${w.average} average` : fmtAmount(t, w.total)) : "nothing"}`,
    emphasis: i === summary.weekly.length - 1,
  }));
  const sum14 = summary.daily.reduce((a, d) => a + d.total, 0);
  const days14 = summary.daily.filter((d) => d.entries > 0).length;

  const averages = t.fields.filter((f) => summary.fieldAverages[f.key] != null);

  const subtitle = [
    t.kind === "boolean" ? "Done or not" : t.kind === "text" ? "Notes" : t.kind[0].toUpperCase() + t.kind.slice(1),
    t.target != null && t.targetPeriod ? `target ${fmtAmount(t, t.target)} per ${PERIOD_LABEL[t.targetPeriod]}` : null,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <>
      <Link href="/track" className="mt-2 inline-flex min-h-12 items-center gap-1 font-bold md:mt-6">
        <ChevronLeft className="size-5" aria-hidden />
        Track
      </Link>
      <PageHeader
        title={t.name}
        description={subtitle}
        className="pt-0 md:pt-0"
        actions={
          <Button variant="secondary" size="icon" aria-label="Edit tracker" onClick={() => setEditTracker(true)}>
            <Pencil className="size-5" aria-hidden />
          </Button>
        }
      />

      <div className="flex flex-col gap-8">
        <section aria-label="This week" className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-lg font-bold tabular-nums">
              {weekTarget != null
                ? `${fmtAmount(t, t.kind === "scale" || t.kind === "text" ? 0 : weekNow.total)} of ${fmtAmount(t, weekTarget)} this week`
                : weekText(t, weekNow)}
            </p>
            <QuickLog tracker={row} tz={tz} onChanged={() => void refresh()} />
          </div>
          {weekTarget != null ? <TargetBar value={weekNow.total} max={weekTarget} label={`${t.name} this week`} /> : null}
        </section>

        <section aria-labelledby="d14-h" className="flex flex-col gap-3">
          <H2 id="d14-h">Last 14 days</H2>
          <BarChart
            bars={dailyBars}
            target={dayTarget}
            targetLabel={dayTarget ? `target ${dayTarget}` : undefined}
            summary={`${t.name}, last 14 days. ${days14} days with entries.`}
          />
          <p className="text-sm text-ink-muted">
            {t.kind === "scale"
              ? `${days14} of 14 days with a rating.`
              : t.kind === "boolean" || t.kind === "text"
                ? `${days14} of 14 days.`
                : `${fmtAmount(t, sum14)} in total, ${days14} of 14 days.`}
          </p>
        </section>

        <section aria-labelledby="w8-h" className="flex flex-col gap-3">
          <H2 id="w8-h">Last 8 weeks</H2>
          <BarChart
            bars={weeklyBars}
            target={weekTarget}
            targetLabel={weekTarget ? `target ${weekTarget}` : undefined}
            summary={`${t.name}, last 8 weeks, ${avgLabel || "total"} per week.`}
            showValues
          />
          {t.kind === "scale" ? <p className="text-sm text-ink-muted">Weekly average rating.</p> : null}
        </section>

        {averages.length ? (
          <section aria-labelledby="avg-h" className="flex flex-col gap-2">
            <H2 id="avg-h">Averages</H2>
            <dl className="divide-y divide-hairline border-t-2 border-line">
              {averages.map((f) => (
                <div key={f.key} className="flex min-h-12 items-center justify-between gap-3 py-2">
                  <dt className="font-bold">{f.label}</dt>
                  <dd className="font-display text-xl font-extrabold tabular-nums">{summary.fieldAverages[f.key]}</dd>
                </div>
              ))}
            </dl>
            <p className="text-sm text-ink-muted">Over the last 14 days.</p>
          </section>
        ) : null}

        <section aria-labelledby="entries-h" className="flex flex-col gap-1">
          <H2 id="entries-h">Entries</H2>
          {entries.length === 0 ? (
            <EmptyState title="No entries yet" description="Tap Log above, or tell the assistant." />
          ) : (
            <ul className="divide-y divide-hairline border-t-2 border-line">
              {entries.map((e) => (
                <li key={e.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(e);
                      setEntryOpen(true);
                    }}
                    className="flex min-h-16 w-full flex-col justify-center py-3 text-left transition-colors duration-150 hover:bg-sunken active:bg-sunken"
                  >
                    <span className="text-sm font-bold text-ink-muted">
                      {formatDayLabel(dayOf(e.at, tz), today)}, {formatTime(e.at, tz)}
                    </span>
                    <span className="font-medium">{entryValueText(t, e.value, e.data, t.fields)}</span>
                    {e.note ? <span className="text-sm text-ink-muted">{e.note}</span> : null}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <TrackerSheet
        open={editTracker}
        onClose={() => setEditTracker(false)}
        tracker={t}
        onSaved={(_saved, archived) => {
          if (archived) router.push("/track");
          else void refresh();
        }}
      />
      {editing ? (
        <EntrySheet
          open={entryOpen}
          onClose={() => setEntryOpen(false)}
          tracker={t}
          entry={editing}
          tz={tz}
          onSaved={() => void refresh()}
        />
      ) : null}
    </>
  );
}
