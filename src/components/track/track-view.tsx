"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useCallback, useRef, useState } from "react";
import { Button, EmptyState, PageHeader } from "@/components/ui";
import { callTool } from "@/lib/api-client";
import { KindMark } from "@/components/log/fields";
import { formatDayLabel, dayOf, formatTime } from "@/components/log/format";
import { trackerIcon } from "./icons";
import { entryValueText, fmtAmount, weekText } from "./format";
import { loadTrack, type TrackData } from "./load";
import { QuickLog } from "./quick-log";
import { RemindersSection } from "./reminders-section";
import { TrackerSheet } from "./tracker-sheet";
import type { TrackerRow } from "./types";
import { useRefresh } from "./use-refresh";

/** Thin progress bar for a weekly target. Quiet: no label row, the text above carries the numbers. */
export function TargetBar({ value, max, label }: { value: number; max: number; label: string }) {
  const ratio = max > 0 ? Math.min(1, value / max) : 0;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.min(value, max)}
      className="h-3 overflow-hidden rounded-pill border-2 border-line bg-surface"
    >
      <div
        className="h-full bg-strength transition-[width] duration-500 ease-[var(--ease-out)] motion-reduce:transition-none"
        style={{ width: `${ratio * 100}%`, borderRight: ratio > 0 ? "2px solid var(--line)" : undefined }}
      />
    </div>
  );
}

function TrackerItem({ t, tz, today, onChanged }: { t: TrackerRow; tz: string; today: string; onChanged: () => void }) {
  const weekTarget = t.target != null && t.targetPeriod === "week" ? t.target : null;
  const progress = t.kind === "scale" || t.kind === "text" ? 0 : t.thisWeek.total;
  const last = t.lastEntry;
  return (
    <li className="flex items-center gap-3 py-3">
      <Link href={`/track/${encodeURIComponent(t.key)}`} className="flex min-h-16 min-w-0 flex-1 items-center gap-3">
        <KindMark icon={trackerIcon(t.icon, t.kind)} />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="truncate font-display text-lg leading-6 font-bold">{t.name}</span>
          {weekTarget ? (
            <>
              <span className="text-sm tabular-nums text-ink-muted">
                {fmtAmount(t, progress)} of {fmtAmount(t, weekTarget)} this week
              </span>
              <TargetBar value={progress} max={weekTarget} label={`${t.name} this week`} />
            </>
          ) : (
            <span className="text-sm tabular-nums text-ink-muted">
              {weekText(t, t.thisWeek)}
              {t.target != null && t.targetPeriod ? `, target ${fmtAmount(t, t.target)} per ${t.targetPeriod}` : ""}
            </span>
          )}
          <span className="truncate text-sm text-ink-muted">
            {last
              ? `Last: ${formatDayLabel(dayOf(last.at, tz), today)}, ${formatTime(last.at, tz)} · ${entryValueText(t, last.value, last.data, t.fields)}`
              : "Nothing logged yet"}
          </span>
        </span>
      </Link>
      <QuickLog tracker={t} tz={tz} onChanged={onChanged} />
    </li>
  );
}

export function TrackView({ initial, tz, today }: { initial: TrackData; tz: string; today: string }) {
  const [data, setData] = useState(initial);
  const [newOpen, setNewOpen] = useState(false);
  const seq = useRef(0);

  const refresh = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const next = await loadTrack(callTool);
      if (mine === seq.current) setData(next);
    } catch {
      /* keep what is on screen; the next refresh will try again */
    }
  }, []);
  useRefresh(() => void refresh());

  return (
    <>
      <PageHeader
        title="Track"
        description="Anything you want to count, time or rate."
        actions={
          <Button onClick={() => setNewOpen(true)}>
            <Plus className="size-5" aria-hidden />
            New
          </Button>
        }
      />

      <section aria-label="Trackers">
        {data.trackers.length === 0 ? (
          <EmptyState
            title="No trackers yet"
            description="Create one here, or ask the assistant, e.g. 'track my reading'. Weekly totals show up here, no streaks."
            action={
              <Button variant="secondary" onClick={() => setNewOpen(true)}>
                <Plus className="size-5" aria-hidden />
                New tracker
              </Button>
            }
          />
        ) : (
          <ul className="divide-y divide-hairline border-t-2 border-line">
            {data.trackers.map((t) => (
              <TrackerItem key={t.id} t={t} tz={tz} today={today} onChanged={() => void refresh()} />
            ))}
          </ul>
        )}
      </section>

      <RemindersSection reminders={data.reminders} trackers={data.trackers} tz={tz} onChanged={() => void refresh()} />

      <TrackerSheet open={newOpen} onClose={() => setNewOpen(false)} onSaved={() => void refresh()} />
    </>
  );
}
