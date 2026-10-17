"use client";

import { FormSheet } from "./fields";
import { ActivityForm, MetricForm, NoteForm, SleepForm } from "./entry-forms";
import { MealForm } from "@/components/food/meal-form";
import { TrackerEntryEditor } from "@/components/track/entry-sheet";
import type { Entry } from "./entries";

const TITLES = {
  activity: "Edit activity",
  meal: "Edit meal",
  sleep: "Sleep",
  metric: "Metric",
  note: "Note",
  tracker: "Edit entry",
} as const;

/** Edit or delete one timeline entry. Metrics and notes save through update_metric and update_note. */
export function EditSheet({
  entry,
  open,
  onClose,
  onChanged,
  tz,
  today,
}: {
  entry: Entry | null;
  open: boolean;
  onClose: () => void;
  onChanged: () => void;
  tz: string;
  today: string;
}) {
  const done = () => {
    onChanged();
    onClose();
  };
  return (
    <FormSheet open={open} onClose={onClose} title={entry ? TITLES[entry.kind] : "Entry"}>
      {entry?.kind === "activity" ? <ActivityForm activity={entry.data} tz={tz} onDone={done} /> : null}
      {entry?.kind === "meal" ? <MealForm meal={entry.data} tz={tz} today={today} onDone={done} /> : null}
      {entry?.kind === "sleep" ? <SleepForm sleep={entry.data} today={today} onDone={done} /> : null}
      {entry?.kind === "metric" ? <MetricForm metric={entry.data} tz={tz} onDone={done} /> : null}
      {entry?.kind === "tracker" ? <TrackerEntryEditor entry={entry.data} tz={tz} onDone={done} /> : null}
      {entry?.kind === "note" ? <NoteForm note={entry.data} tz={tz} onDone={done} /> : null}
    </FormSheet>
  );
}
