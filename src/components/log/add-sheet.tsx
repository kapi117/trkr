"use client";

import { Activity, Apple, Gauge, Moon, StickyNote } from "lucide-react";
import { useState } from "react";
import { Chip } from "@/components/ui";
import { MealForm } from "@/components/food/meal-form";
import { FormSheet } from "./fields";
import { ActivityForm, MetricForm, NoteForm, SleepForm, type ActivityDefaults } from "./entry-forms";

export type EntryKind = "activity" | "meal" | "sleep" | "metric" | "note";

const KINDS = [
  { value: "activity", label: "Activity", icon: Activity },
  { value: "meal", label: "Meal", icon: Apple },
  { value: "sleep", label: "Sleep", icon: Moon },
  { value: "metric", label: "Metric", icon: Gauge },
  { value: "note", label: "Note", icon: StickyNote },
] as const;

/**
 * Manual entry for when the assistant is not handy. Pass `defaults` to prefill an
 * activity (used by plan items on Today).
 */
export function AddEntrySheet({
  open,
  onClose,
  onSaved,
  tz,
  today,
  initialKind = "activity",
  defaults,
  date,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  tz: string;
  today: string;
  initialKind?: EntryKind;
  defaults?: ActivityDefaults;
  /** Day for new meals, defaults to today. */
  date?: string;
}) {
  const [kind, setKind] = useState<EntryKind>(initialKind);
  const [lastInitial, setLastInitial] = useState(initialKind);
  if (lastInitial !== initialKind) {
    setLastInitial(initialKind);
    setKind(initialKind);
  }

  const done = () => {
    onSaved();
    onClose();
  };

  return (
    <FormSheet open={open} onClose={onClose} title="Add entry">
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Entry type">
          {KINDS.map((k) => (
            <Chip key={k.value} selected={kind === k.value} onClick={() => setKind(k.value)}>
              <k.icon className="size-4" aria-hidden />
              {k.label}
            </Chip>
          ))}
        </div>
        {kind === "activity" ? <ActivityForm key="a" tz={tz} defaults={defaults} onDone={done} /> : null}
        {kind === "meal" ? <MealForm key="m" tz={tz} date={date} today={today} onDone={done} /> : null}
        {kind === "sleep" ? <SleepForm key="s" today={today} onDone={done} /> : null}
        {kind === "metric" ? <MetricForm key="x" tz={tz} onDone={done} /> : null}
        {kind === "note" ? <NoteForm key="n" tz={tz} onDone={done} /> : null}
      </div>
    </FormSheet>
  );
}
