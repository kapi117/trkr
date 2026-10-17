"use client";

import { MapIcon, Plus } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, EmptyState, Input, PageHeader, SegmentedControl, Skeleton } from "@/components/ui";
import { callTool } from "@/lib/api-client";
import { AddEntrySheet } from "./add-sheet";
import { EditSheet } from "./edit-sheet";
import { KindMark } from "./fields";
import { buildEntries, entryIcon, entryKind, entryLabel, entrySummary, isQuickAdd, type Entry, type RawLog } from "./entries";
import { flattenEntries, type EntryRow } from "@/components/track/types";
import { dayOf, formatDayLabel, formatShortDate, formatTime, shiftDay } from "./format";

type Preset = "7" | "30" | "90" | "custom";

async function loadRange(from: string, to: string): Promise<RawLog> {
  const [activities, meals, sleep, metrics, notes, trackerRows] = await Promise.all([
    callTool<RawLog["activities"]>("list_activities", { from, to, limit: 200 }),
    callTool<RawLog["meals"]>("list_meals", { from, to, limit: 500 }),
    callTool<RawLog["sleep"]>("list_sleep", { from, to, limit: 365 }),
    callTool<RawLog["metrics"]>("list_metrics", { from, to, limit: 1000 }),
    callTool<RawLog["notes"]>("list_notes", { from, to, limit: 200 }),
    callTool<EntryRow[]>("list_entries", { from, to, limit: 500 }),
  ]);
  return { activities, meals, sleep, metrics, notes, trackerEntries: flattenEntries(trackerRows) };
}

export function LogView({ initial, today, tz }: { initial: RawLog; today: string; tz: string }) {
  const [raw, setRaw] = useState(initial);
  const [preset, setPreset] = useState<Preset>("7");
  const [from, setFrom] = useState(shiftDay(today, -6));
  const [to, setTo] = useState(today); // inclusive in the UI
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [editing, setEditing] = useState<Entry | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const seq = useRef(0);

  const fetchRange = useCallback(async (f: string, t: string) => {
    const mine = ++seq.current;
    setLoading(true);
    setError(null);
    try {
      const data = await loadRange(f, shiftDay(t, 1));
      if (mine === seq.current) setRaw(data);
    } catch (e) {
      if (mine === seq.current) setError(e instanceof Error ? e.message : "Could not load the log.");
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, []);

  function choosePreset(p: Preset) {
    setPreset(p);
    if (p === "custom") return;
    const f = shiftDay(today, -(Number(p) - 1));
    setFrom(f);
    setTo(today);
    void fetchRange(f, today);
  }

  function changeCustom(f: string, t: string) {
    setFrom(f);
    setTo(t);
    if (f && t && f <= t) void fetchRange(f, t);
  }

  // The server page may not pass tracker entries; fetch them once on mount in that case.
  const needsTrackers = useRef(initial.trackerEntries === undefined);
  useEffect(() => {
    if (!needsTrackers.current) return;
    needsTrackers.current = false;
    void fetchRange(from, to);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const entries = useMemo(() => buildEntries(raw, tz), [raw, tz]);
  const quickByDay = useMemo(() => {
    const m = new Map<string, number>();
    for (const meal of raw.meals) {
      if (!isQuickAdd(meal)) continue;
      const day = dayOf(meal.eatenAt, tz);
      const n = Object.values(meal.dozen).reduce((a, b) => a + b, 0);
      m.set(day, (m.get(day) ?? 0) + n);
    }
    return m;
  }, [raw.meals, tz]);

  const groups = useMemo(() => {
    const byDay = new Map<string, Entry[]>();
    for (const e of entries) byDay.set(e.day, [...(byDay.get(e.day) ?? []), e]);
    for (const d of quickByDay.keys()) if (!byDay.has(d)) byDay.set(d, []);
    return [...byDay.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1));
  }, [entries, quickByDay]);

  return (
    <>
      <PageHeader
        title="Log"
        description="Everything you have recorded, newest first."
        actions={
          <>
            <Button href="/log/map" variant="secondary">
              <MapIcon className="size-5" aria-hidden />
              Map
            </Button>
            <Button onClick={() => setAddOpen(true)}>
              <Plus className="size-5" aria-hidden />
              Add
            </Button>
          </>
        }
      />

      <div className="flex flex-col gap-4">
        <SegmentedControl
          aria-label="Range"
          value={preset}
          onChange={choosePreset}
          options={[
            { value: "7", label: "7 days" },
            { value: "30", label: "30 days" },
            { value: "90", label: "90 days" },
            { value: "custom", label: "Custom" },
          ]}
        />
        {preset === "custom" ? (
          <div className="grid grid-cols-2 gap-3">
            <Input label="From" type="date" value={from} max={to} onChange={(e) => changeCustom(e.target.value, to)} />
            <Input label="To" type="date" value={to} min={from} onChange={(e) => changeCustom(from, e.target.value)} />
          </div>
        ) : null}
      </div>

      <div className="mt-8" aria-busy={loading}>
        {error ? (
          <p role="alert" className="mb-4 font-medium text-danger">
            {error}
          </p>
        ) : null}
        {loading && !groups.length ? (
          <div className="flex flex-col gap-3">
            <Skeleton className="h-6 w-32" />
            <Skeleton className="h-16" />
            <Skeleton className="h-16" />
          </div>
        ) : groups.length === 0 ? (
          <EmptyState
            title="Nothing logged in this range"
            description="Tell the assistant on Today what you did, or add an entry here. Garmin syncs fill in sleep and activities."
            action={
              <Button variant="secondary" onClick={() => setAddOpen(true)}>
                <Plus className="size-5" aria-hidden />
                Add entry
              </Button>
            }
          />
        ) : (
          <div className={loading ? "opacity-60 transition-opacity" : "transition-opacity"}>
            {groups.map(([day, items]) => (
              <section key={day} className="mb-8" aria-labelledby={`day-${day}`}>
                <h2 id={`day-${day}`} className="mb-1 font-display text-xl font-extrabold tracking-tight">
                  {formatDayLabel(day, today)}
                  {formatDayLabel(day, today) !== formatShortDate(day) ? (
                    <span className="ml-2 text-base font-bold text-ink-muted">{formatShortDate(day)}</span>
                  ) : null}
                </h2>
                <ul className="divide-y divide-hairline border-t-2 border-line">
                  {items.map((e) => {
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
                              {entryLabel(e)}
                              {e.kind !== "sleep" ? ` · ${formatTime(e.at, tz)}` : ""}
                            </span>
                            <span className="block truncate font-medium">{head}</span>
                            {detail ? <span className="block truncate text-sm text-ink-muted">{detail}</span> : null}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                  <li className="py-3 text-sm">
                    <Link href={`/log/map?date=${day}`} className="font-bold text-ink underline underline-offset-4">
                      Map of this day
                    </Link>
                  </li>
                  {quickByDay.has(day) ? (
                    <li className="py-3 text-sm text-ink-muted">
                      Daily Dozen quick adds: {Math.round((quickByDay.get(day) ?? 0) * 10) / 10} servings.{" "}
                      <Link href="/food" className="font-bold text-ink underline underline-offset-4">
                        Open Food
                      </Link>
                    </li>
                  ) : null}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>

      <AddEntrySheet
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onSaved={() => void fetchRange(from, to)}
        tz={tz}
        today={today}
      />
      <EditSheet
        entry={editing}
        open={editOpen}
        onClose={() => setEditOpen(false)}
        onChanged={() => void fetchRange(from, to)}
        tz={tz}
        today={today}
      />
    </>
  );
}
