"use client";

import { useEffect, useState } from "react";
import { Skeleton } from "@/components/ui";
import { FormSheet } from "@/components/log/fields";
import { callTool } from "@/lib/api-client";
import { EntryForm } from "./entry-form";
import type { Tracker, TrackerEntry } from "./types";

/** Sheet to log a new entry (no `entry`) or edit one. Content remounts on each open. */
export function EntrySheet({
  open,
  onClose,
  tracker,
  entry,
  lastValue,
  tz,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  tracker: Tracker;
  entry?: TrackerEntry;
  lastValue?: number | null;
  tz: string;
  onSaved: (saved?: TrackerEntry) => void;
}) {
  return (
    <FormSheet open={open} onClose={onClose} title={entry ? `Edit ${tracker.name}` : `Log ${tracker.name}`}>
      <EntryForm
        tracker={tracker}
        entry={entry}
        lastValue={lastValue}
        tz={tz}
        onDone={(saved) => {
          onSaved(saved);
          onClose();
        }}
      />
    </FormSheet>
  );
}

/** Used by the Log timeline: the entry only carries a short tracker ref, so load the full definition. */
export function TrackerEntryEditor({ entry, tz, onDone }: { entry: TrackerEntry; tz: string; onDone: () => void }) {
  const [tracker, setTracker] = useState<Tracker | null>(null);
  const [error, setError] = useState<string | null>(null);
  const key = entry.tracker?.key;

  useEffect(() => {
    let alive = true;
    callTool<Tracker[]>("list_trackers", { includeArchived: true })
      .then((rows) => {
        if (!alive) return;
        const t = rows.find((r) => r.key === key);
        if (t) setTracker(t);
        else setError("This tracker no longer exists.");
      })
      .catch((e) => alive && setError(e instanceof Error ? e.message : "Could not load the tracker."));
    return () => {
      alive = false;
    };
  }, [key]);

  if (error)
    return (
      <p role="alert" className="font-medium text-danger">
        {error}
      </p>
    );
  if (!tracker) return <Skeleton className="h-40" />;
  return <EntryForm tracker={tracker} entry={entry} tz={tz} onDone={onDone} />;
}
