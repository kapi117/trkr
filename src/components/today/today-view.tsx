"use client";

import { Check, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ACTIVITY, Button, Card, EmptyState, Meter, PageHeader, Stat, toActivityKind } from "@/components/ui";
import { callTool } from "@/lib/api-client";
import { AddEntrySheet } from "@/components/log/add-sheet";
import type { ActivityDefaults } from "@/components/log/entry-forms";
import { EditSheet } from "@/components/log/edit-sheet";
import { buildEntries, entryIcon, entryKind, entryLabel, entrySummary, type Entry } from "@/components/log/entries";
import { KindMark } from "@/components/log/fields";
import { capitalize, formatDuration, formatLongDate, formatShortDate, formatTime, round1, weekdayName } from "@/components/log/format";
import { AssistantSlot } from "./assistant-slot";
import { BriefCard } from "./brief-card";
import { DayPlanCard } from "./day-plan-card";
import { DozenCompact } from "./dozen-compact";
import { PlanSuggestions } from "./plan-suggestions";
import { UsualsRow } from "@/components/food/usuals";
import { TrackersCard } from "./trackers-card";
import { useWeather, WeatherStrip } from "./weather-strip";
import { templatePreviewHref } from "@/components/train/links";
import { loadToday, type TodayData } from "./load";
import type { DozenDay, GoalProgress, PlanItem } from "./types";

const MAX_ROWS = 8;

export function TodayView({ initial, tz }: { initial: TodayData; tz: string }) {
  const [data, setData] = useState(initial);
  const [dozen, setDozen] = useState<DozenDay>(initial.day.dozen);
  const [addOpen, setAddOpen] = useState(false);
  const [defaults, setDefaults] = useState<ActivityDefaults | undefined>();
  const [editing, setEditing] = useState<Entry | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [starting, setStarting] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const alive = useRef(true);
  const router = useRouter();
  const weather = useWeather();
  const today = data.day.date;

  /** Start (or resume) the linked template and open the session. Train handles resume. */
  async function startPlanned(item: PlanItem) {
    if (!item.templateId) return;
    setStarting(item.id);
    setStartError(null);
    try {
      const res = await callTool<{ activity: { id: string } }>("start_workout", { templateId: item.templateId });
      router.push(`/train/session/${res.activity.id}`);
    } catch (e) {
      setStartError(e instanceof Error ? e.message : "Could not start the workout. Try again.");
      setStarting(null);
    }
  }

  const refresh = useCallback(async () => {
    try {
      const next = await loadToday(callTool);
      if (!alive.current) return;
      setData(next);
      setDozen(next.day.dozen);
    } catch {
      /* keep what is on screen; the next refresh will try again */
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const onChanged = () => void refresh();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onChanged);
    // The assistant announces its writes with this event.
    window.addEventListener("trkr:data-changed", onChanged);
    // Slow on purpose: focus and assistant events cover most refreshes, and a
    // frequent poll would keep the Neon free-tier compute from suspending.
    const timer = window.setInterval(onVisible, 10 * 60_000);
    return () => {
      alive.current = false;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onChanged);
      window.removeEventListener("trkr:data-changed", onChanged);
      window.clearInterval(timer);
    };
  }, [refresh]);

  const entries = useMemo(
    () =>
      buildEntries(
        { activities: data.day.activities, meals: data.day.meals, sleep: [], metrics: data.day.metrics, notes: data.day.notes, trackerEntries: data.day.entries },
        tz,
      ),
    [data.day, tz],
  );

  function openLog(item?: PlanItem) {
    setDefaults(item ? { type: item.type, title: item.title, durationMin: item.minutes ?? undefined } : undefined);
    setAddOpen(true);
  }

  return (
    <>
      <PageHeader title="Today" description={formatLongDate(today)} className="pb-4" />
      <WeatherStrip state={weather.state} loading={weather.loading} tz={tz} />
      <AssistantSlot />
      <DayPlanCard tasks={data.dayTasks} onChanged={() => void refresh()} />
      <BriefCard version={data} weather={weather.state} tz={tz} onSleepLogged={() => void refresh()} />

      <div className="mt-8 grid gap-8 md:grid-cols-[3fr_2fr] md:gap-10">
        <div className="flex min-w-0 flex-col gap-8">
          <section aria-labelledby="plan-h">
            <h2 id="plan-h" className="font-display text-xl font-extrabold tracking-tight">
              Today&rsquo;s plan
            </h2>
            {startError ? (
              <p role="alert" className="mt-1 text-sm font-medium text-danger">
                {startError}
              </p>
            ) : null}
            {data.plan && data.plan.items.length ? (
              <ul className="mt-2 divide-y divide-hairline border-t-2 border-line">
                {data.plan.items.map((it) => {
                  const kind = toActivityKind(it.type);
                  return (
                    <li key={it.id} className="flex min-h-[4.5rem] items-center gap-3 py-3">
                      <KindMark kind={kind} fallback="activity" />
                      {/* A templated session opens its preview: exercises, warm-up, time */}
                      {it.templateId ? (
                        <Link href={templatePreviewHref(it.templateId)} className="min-w-0 flex-1 rounded-sm hover:underline">
                          <p className="font-display text-lg font-bold leading-6">{it.title}</p>
                          <p className="text-sm text-ink-muted">
                            {kind ? ACTIVITY[kind].label : capitalize(it.type)}
                            {it.minutes ? ` · ${it.minutes} min` : ""}
                            {it.movedFrom != null ? ` · Moved from ${weekdayName(it.movedFrom)}` : ""} · See exercises
                          </p>
                        </Link>
                      ) : (
                        <div className="min-w-0 flex-1">
                          <p className="font-display text-lg font-bold leading-6">{it.title}</p>
                          <p className="text-sm text-ink-muted">
                            {kind ? ACTIVITY[kind].label : capitalize(it.type)}
                            {it.minutes ? ` · ${it.minutes} min` : ""}
                            {it.movedFrom != null ? ` · Moved from ${weekdayName(it.movedFrom)}` : ""}
                          </p>
                        </div>
                      )}
                      {it.done ? (
                        <span className="inline-flex min-h-12 items-center gap-1.5 font-bold">
                          <Check className="size-5" aria-hidden />
                          Done
                        </span>
                      ) : it.type === "strength" && it.templateId ? (
                        <Button size="sm" loading={starting === it.id} onClick={() => void startPlanned(it)}>
                          Start
                        </Button>
                      ) : it.type === "strength" ? (
                        <Button href="/train" size="sm">
                          Start
                        </Button>
                      ) : (
                        <Button variant="secondary" size="sm" onClick={() => openLog(it)}>
                          Log
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mt-2 border-t-2 border-line pt-3 text-ink-muted">
                Nothing planned today. The week&rsquo;s plan lives in{" "}
                <Link href="/insights" className="font-bold text-ink underline underline-offset-4">
                  Insights
                </Link>
                .
              </p>
            )}
            <PlanSuggestions suggestions={data.planSuggestions} onChanged={() => void refresh()} />
          </section>

          <section aria-labelledby="logged-h">
            <div className="flex items-center justify-between gap-3">
              <h2 id="logged-h" className="font-display text-xl font-extrabold tracking-tight">
                Logged today
              </h2>
              <Button variant="ghost" size="sm" onClick={() => openLog()}>
                <Plus className="size-4" aria-hidden />
                Add
              </Button>
            </div>
            {entries.length === 0 ? (
              <EmptyState
                className="mt-2"
                title="Nothing logged yet"
                description="Tell the assistant above what you did or ate, or add an entry by hand."
              />
            ) : (
              <>
                <ul className="mt-1 divide-y divide-hairline border-t-2 border-line">
                  {entries.slice(0, MAX_ROWS).map((e) => {
                    const [head, detail] = entrySummary(e);
                    return (
                      <li key={`${e.kind}-${e.id}`}>
                        <button
                          type="button"
                          onClick={() => {
                            setEditing(e);
                            setEditOpen(true);
                          }}
                          className="flex min-h-16 w-full items-center gap-3 py-3 text-left transition-colors duration-150 hover:bg-sunken active:bg-sunken"
                        >
                          <KindMark kind={entryKind(e)} icon={entryIcon(e)} fallback={e.kind === "metric" ? "metric" : e.kind === "activity" ? "activity" : "note"} />
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-bold text-ink-muted">
                              {entryLabel(e)} · {formatTime(e.at, tz)}
                            </span>
                            <span className="block truncate font-medium">{head}</span>
                            {detail ? <span className="block truncate text-sm text-ink-muted">{detail}</span> : null}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {entries.length > MAX_ROWS ? (
                  <Link href="/log" className="mt-2 inline-flex min-h-12 items-center font-bold underline underline-offset-4">
                    See all {entries.length} in Log
                  </Link>
                ) : null}
              </>
            )}
          </section>

          <TrackersCard trackers={data.trackers} tz={tz} onChanged={() => void refresh()} />

          <UsualsRow hideWhenEmpty tz={tz} onLogged={() => void refresh()} />

          <DozenCompact date={today} dozen={dozen} setDozen={setDozen} />
        </div>

        <div className="flex min-w-0 flex-col gap-8">
          <SleepCard data={data} today={today} />
          <GoalsCard goals={data.goals} />
        </div>
      </div>

      <AddEntrySheet
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onSaved={() => void refresh()}
        tz={tz}
        today={today}
        defaults={defaults}
        initialKind="activity"
      />
      <EditSheet
        entry={editing}
        open={editOpen}
        onClose={() => setEditOpen(false)}
        onChanged={() => void refresh()}
        tz={tz}
        today={today}
      />
    </>
  );
}

function SleepCard({ data, today }: { data: TodayData; today: string }) {
  const s = data.sleep;
  if (!s) {
    return (
      <Card>
        <div className="flex items-center gap-3">
          <KindMark kind="sleep" />
          <h2 className="font-display text-xl font-extrabold tracking-tight">Last night</h2>
        </div>
        <p className="mt-3 text-ink-muted">
          No sleep yet. Garmin syncs it after you wake, or tell the assistant how you slept.
        </p>
      </Card>
    );
  }
  const stale = s.date !== today;
  return (
    <Card aria-labelledby="sleep-h">
      <div className="flex items-center gap-3">
        <KindMark kind="sleep" />
        <h2 id="sleep-h" className="font-display text-xl font-extrabold tracking-tight">
          {stale ? `Sleep on ${formatShortDate(s.date)}` : "Last night"}
        </h2>
      </div>
      <div className="mt-4 flex flex-col gap-4">
        <Stat label="Slept" kind="sleep" size="lg" value={s.durationS ? formatDuration(s.durationS).replace(/ min$/, "m") : "n/a"} />
        {s.score != null || s.avgHrv != null || s.restingHr != null || s.quality != null ? (
          <dl className="grid grid-cols-3 gap-3 border-t-2 border-hairline pt-4">
            {s.score != null ? <Mini label="Score" value={String(s.score)} /> : null}
            {s.avgHrv != null ? <Mini label="HRV" value={String(Math.round(s.avgHrv))} unit="ms" /> : null}
            {s.restingHr != null ? <Mini label="Resting HR" value={String(s.restingHr)} unit="bpm" /> : null}
            {s.quality != null && s.score == null ? <Mini label="Rested" value={`${s.quality}/5`} /> : null}
          </dl>
        ) : null}
        {stale ? <p className="text-sm text-ink-muted">Today&rsquo;s night has not synced yet.</p> : null}
      </div>
    </Card>
  );
}

function Mini({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div className="min-w-0">
      <dt className="label-caps truncate text-ink-muted">{label}</dt>
      <dd className="font-display text-xl font-extrabold tabular-nums">
        {value}
        {unit ? <span className="ml-1 text-sm font-bold text-ink-muted">{unit}</span> : null}
      </dd>
    </div>
  );
}

export function goalDisplay(g: GoalProgress) {
  const cur = g.current == null ? null : round1(g.current);
  const unit = g.goal.unit ? ` ${g.target === 1 ? g.goal.unit.replace(/sessions$/, "session") : g.goal.unit}` : "";
  const max = g.goal.direction === "at_most" ? " max" : "";
  if (cur == null) return `No data yet, target ${g.target}${unit}${max}`;
  return `${cur} of ${g.target}${unit}${max}`;
}

function GoalsCard({ goals }: { goals: GoalProgress[] }) {
  return (
    <Card aria-labelledby="goals-h">
      <h2 id="goals-h" className="font-display text-xl font-extrabold tracking-tight">
        This week
      </h2>
      {goals.length === 0 ? (
        <p className="mt-3 text-ink-muted">
          No goals yet. Add some in{" "}
          <Link href="/insights" className="font-bold text-ink underline underline-offset-4">
            Insights
          </Link>
          .
        </p>
      ) : (
        <div className="mt-4 flex flex-col gap-5">
          {goals.map((g) => (
            <Meter
              key={g.goal.id}
              label={g.goal.title}
              value={g.current ?? 0}
              max={g.target}
              display={goalDisplay(g)}
              kind={toActivityKind(g.goal.filter?.type)}
            />
          ))}
        </div>
      )}
    </Card>
  );
}
