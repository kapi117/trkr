"use client";

import { Bell, Plus } from "lucide-react";
import { useState } from "react";
import { Button, cn, EmptyState } from "@/components/ui";
import { callTool } from "@/lib/api-client";
import { formatShortDate, formatTime, dayOf } from "@/components/log/format";
import { refreshPhoneReminders } from "./android";
import { WEEKDAYS } from "./format";
import { ReminderSheet } from "./reminder-sheet";
import { Switch } from "./switch";
import type { Reminder, TrackerRow } from "./types";

function DayDots({ days }: { days: number[] }) {
  const names = WEEKDAYS.filter((d) => days.includes(d.n)).map((d) => d.name);
  return (
    <span role="img" aria-label={days.length === 7 ? "Every day" : names.join(", ")} className="flex gap-1">
      {WEEKDAYS.map((d) => {
        const on = days.includes(d.n);
        return (
          <span
            key={d.n}
            aria-hidden
            className={cn(
              "grid size-6 place-items-center rounded-pill border-2 text-xs leading-none font-bold",
              on ? "border-line bg-strength text-on-accent" : "border-hairline text-ink-muted",
            )}
          >
            {d.letter}
          </span>
        );
      })}
    </span>
  );
}

export function RemindersSection({
  reminders,
  trackers,
  tz,
  onChanged,
}: {
  reminders: Reminder[];
  trackers: TrackerRow[];
  tz: string;
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState<Reminder | undefined>();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const names = new Map(trackers.map((t) => [t.key, t.name]));

  async function toggle(r: Reminder, active: boolean) {
    setError(null);
    try {
      await callTool("save_reminder", { id: r.id, title: r.title, active });
      refreshPhoneReminders();
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update the reminder. Try again.");
    }
  }

  return (
    <section aria-labelledby="reminders-h" className="mt-12">
      <div className="flex items-center justify-between gap-3">
        <h2 id="reminders-h" className="font-display text-2xl font-extrabold tracking-tight">
          Reminders
        </h2>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            setEditing(undefined);
            setOpen(true);
          }}
        >
          <Plus className="size-4" aria-hidden />
          Add
        </Button>
      </div>
      <p className="mt-1 text-sm text-ink-muted">Reminders arrive on your phone through the trkr Android app.</p>
      {error ? (
        <p role="alert" className="mt-2 text-sm font-medium text-danger">
          {error}
        </p>
      ) : null}

      {reminders.length === 0 ? (
        <EmptyState
          className="mt-3"
          title="No reminders yet"
          description="Add one here, or ask the assistant, e.g. 'remind me to read every evening at 21:30'."
        />
      ) : (
        <ul className="mt-3 divide-y divide-hairline border-t-2 border-line">
          {reminders.map((r) => {
            const linked = r.trackerKey ? (names.get(r.trackerKey) ?? r.trackerKey) : null;
            return (
              <li key={r.id} className={cn("flex items-center gap-2", !r.active && "opacity-60")}>
                <button
                  type="button"
                  onClick={() => {
                    setEditing(r);
                    setOpen(true);
                  }}
                  className="flex min-h-20 min-w-0 flex-1 flex-col items-start justify-center gap-1.5 py-3 text-left transition-colors duration-150 hover:bg-sunken active:bg-sunken"
                >
                  <span className="flex items-baseline gap-3">
                    <span className="font-display text-2xl leading-none font-extrabold tabular-nums">
                      {r.repeat === "once" ? (r.at ? formatTime(r.at, tz) : "") : (r.time ?? "")}
                    </span>
                    <span className="truncate font-bold">{r.title}</span>
                  </span>
                  {r.repeat === "daily" ? (
                    <DayDots days={r.weekdays} />
                  ) : (
                    <span className="text-sm text-ink-muted">Once, {r.at ? formatShortDate(dayOf(r.at, tz)) : ""}</span>
                  )}
                  {linked ? (
                    <span className="flex items-center gap-1.5 text-sm text-ink-muted">
                      <Bell className="size-3.5 shrink-0" aria-hidden />
                      Logs to {linked}
                      {r.skipIfLogged ? ", skipped if logged" : ""}
                    </span>
                  ) : null}
                </button>
                <Switch checked={r.active} onChange={(v) => void toggle(r, v)} label={`${r.title} on`} />
              </li>
            );
          })}
        </ul>
      )}

      <ReminderSheet
        open={open}
        onClose={() => setOpen(false)}
        reminder={editing}
        trackers={trackers}
        tz={tz}
        onSaved={onChanged}
      />
    </section>
  );
}
