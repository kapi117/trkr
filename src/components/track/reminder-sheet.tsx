"use client";

import { useState, type FormEvent } from "react";
import { Button, cn, Input, SegmentedControl } from "@/components/ui";
import { callTool } from "@/lib/api-client";
import { DeleteButton, FormError, FormSheet, SelectField } from "@/components/log/fields";
import { fromLocalInput, toLocalInput } from "@/components/log/format";
import { useAsync } from "@/components/log/use-async";
import { refreshPhoneReminders } from "./android";
import { WEEKDAYS } from "./format";
import { Switch } from "./switch";
import type { Reminder, TrackerRow } from "./types";

function Form({
  reminder,
  trackers,
  tz,
  onDone,
}: {
  reminder?: Reminder;
  trackers: TrackerRow[];
  tz: string;
  onDone: () => void;
}) {
  const [title, setTitle] = useState(reminder?.title ?? "");
  const [body, setBody] = useState(reminder?.body ?? "");
  const [repeat, setRepeat] = useState<"daily" | "once">(reminder?.repeat ?? "daily");
  const [time, setTime] = useState(reminder?.time ?? "21:00");
  const [days, setDays] = useState<number[]>(reminder?.weekdays ?? [1, 2, 3, 4, 5, 6, 7]);
  const [at, setAt] = useState(() => toLocalInput(reminder?.at ?? new Date(Date.now() + 3600_000), tz));
  const [trackerKey, setTrackerKey] = useState(reminder?.trackerKey ?? "");
  const [skip, setSkip] = useState(reminder?.skipIfLogged ?? false);
  const { busy, error, run, setError } = useAsync();

  const options = [
    { value: "", label: "None" },
    ...trackers.map((t) => ({ value: t.key, label: t.name })),
    // A linked tracker that is archived still has to show up.
    ...(trackerKey && !trackers.some((t) => t.key === trackerKey) ? [{ value: trackerKey, label: trackerKey }] : []),
  ];

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return setError("Give the reminder a title.");
    if (repeat === "daily" && !time) return setError("Pick a time.");
    if (repeat === "daily" && !days.length) return setError("Pick at least one day.");
    if (repeat === "once" && !at) return setError("Pick a date and time.");
    const ok = await run(() =>
      callTool("save_reminder", {
        id: reminder?.id,
        title: title.trim(),
        // Empty strings clear a value on update; the tool ignores undefined.
        body: reminder ? body.trim() : body.trim() || undefined,
        repeat,
        ...(repeat === "daily" ? { time, weekdays: days } : { at: fromLocalInput(at, tz) }),
        trackerKey: reminder ? trackerKey : trackerKey || undefined,
        skipIfLogged: Boolean(trackerKey) && skip,
      }),
    );
    if (ok) {
      refreshPhoneReminders();
      onDone();
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <Input label="Title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Reading time" autoComplete="off" />
      <Input label="Second line (optional)" value={body} onChange={(e) => setBody(e.target.value)} autoComplete="off" />
      <SegmentedControl
        aria-label="Repeat"
        value={repeat}
        onChange={setRepeat}
        options={[
          { value: "daily", label: "Repeats" },
          { value: "once", label: "Once" },
        ]}
      />
      {repeat === "daily" ? (
        <>
          <Input label="Time" type="time" value={time} onChange={(e) => setTime(e.target.value)} required />
          <div className="flex flex-col gap-2">
            <p className="label-caps text-ink">Days</p>
            <div className="grid grid-cols-7 gap-1.5">
              {WEEKDAYS.map((d) => {
                const on = days.includes(d.n);
                return (
                  <button
                    key={d.n}
                    type="button"
                    aria-pressed={on}
                    aria-label={d.name}
                    onClick={() => setDays((cur) => (on ? cur.filter((x) => x !== d.n) : [...cur, d.n].sort()))}
                    className={cn(
                      "nb-press nb-press-sm min-h-11 rounded-pill border-2 border-line font-display text-base font-extrabold",
                      on ? "bg-strength text-on-accent" : "bg-surface text-ink shadow-nb-sm",
                    )}
                  >
                    {d.letter}
                  </button>
                );
              })}
            </div>
          </div>
        </>
      ) : (
        <Input label="Date and time" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} required />
      )}
      <SelectField
        label="Logs to tracker"
        value={trackerKey}
        onChange={setTrackerKey}
        options={options}
        hint="The Done button on the notification logs one entry."
      />
      {trackerKey ? (
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="font-bold">Skip if already logged</p>
            <p className="text-sm text-ink-muted">No notification when this tracker has an entry today.</p>
          </div>
          <Switch checked={skip} onChange={setSkip} label="Skip if already logged" />
        </div>
      ) : null}
      <FormError message={error} />
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <Button type="submit" size="lg" loading={busy}>
          {reminder ? "Save reminder" : "Add reminder"}
        </Button>
        {reminder ? (
          <DeleteButton
            busy={busy}
            onConfirm={async () => {
              if (await run(() => callTool("delete_reminder", { id: reminder.id }))) {
                refreshPhoneReminders();
                onDone();
              }
            }}
          />
        ) : null}
      </div>
    </form>
  );
}

export function ReminderSheet({
  open,
  onClose,
  reminder,
  trackers,
  tz,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  reminder?: Reminder;
  trackers: TrackerRow[];
  tz: string;
  onSaved: () => void;
}) {
  return (
    <FormSheet open={open} onClose={onClose} title={reminder ? "Edit reminder" : "New reminder"}>
      <Form
        reminder={reminder}
        trackers={trackers}
        tz={tz}
        onDone={() => {
          onSaved();
          onClose();
        }}
      />
    </FormSheet>
  );
}
