import type { Activity, Meal, Metric, Note, SleepRow } from "@/components/today/types";
import { ACTIVITY, toActivityKind, type ActivityKind } from "@/components/ui";
import { trackerIcon } from "@/components/track/icons";
import { entryValueText } from "@/components/track/format";
import type { TrackerEntry } from "@/components/track/types";
import type { LucideIcon } from "lucide-react";
import { capitalize, dayOf, formatDuration, humanize, round1 } from "./format";

export type Entry =
  | { kind: "activity"; id: string; at: string; day: string; data: Activity }
  | { kind: "meal"; id: string; at: string; day: string; data: Meal }
  | { kind: "sleep"; id: string; at: string; day: string; data: SleepRow }
  | { kind: "metric"; id: string; at: string; day: string; data: Metric }
  | { kind: "note"; id: string; at: string; day: string; data: Note }
  | { kind: "tracker"; id: string; at: string; day: string; data: TrackerEntry };

export type RawLog = {
  activities: Activity[];
  meals: Meal[];
  sleep: SleepRow[];
  metrics: Metric[];
  notes: Note[];
  /** Custom tracker entries. Optional so older callers keep working. */
  trackerEntries?: TrackerEntry[];
};

/** Meals named "dozen" are quick-add taps from the Daily Dozen grid, summarised per day instead. */
export const isQuickAdd = (m: Meal) => m.name === "dozen";

export function buildEntries(raw: RawLog, tz: string): Entry[] {
  const out: Entry[] = [];
  for (const a of raw.activities) out.push({ kind: "activity", id: a.id, at: a.startedAt, day: dayOf(a.startedAt, tz), data: a });
  for (const m of raw.meals) if (!isQuickAdd(m)) out.push({ kind: "meal", id: m.id, at: m.eatenAt, day: dayOf(m.eatenAt, tz), data: m });
  for (const s of raw.sleep) {
    // Sleep belongs to its wake-up date; use the wake time for ordering inside the day.
    out.push({ kind: "sleep", id: s.id, at: s.wakeTime ?? `${s.date}T07:00:00Z`, day: s.date, data: s });
  }
  for (const m of raw.metrics) out.push({ kind: "metric", id: m.id, at: m.recordedAt, day: dayOf(m.recordedAt, tz), data: m });
  for (const n of raw.notes) out.push({ kind: "note", id: n.id, at: n.at, day: dayOf(n.at, tz), data: n });
  for (const t of raw.trackerEntries ?? []) out.push({ kind: "tracker", id: t.id, at: t.at, day: dayOf(t.at, tz), data: t });
  return out.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}

export function entryKind(e: Entry): ActivityKind | undefined {
  if (e.kind === "activity") return toActivityKind(e.data.type);
  if (e.kind === "meal") return "nutrition";
  if (e.kind === "sleep") return "sleep";
  return undefined;
}

/** Icon override for entries without an activity colour (custom trackers). */
export function entryIcon(e: Entry): LucideIcon | undefined {
  return e.kind === "tracker" ? trackerIcon(null, e.data.tracker?.kind ?? "count") : undefined;
}

export function entryLabel(e: Entry) {
  if (e.kind === "activity") {
    const k = toActivityKind(e.data.type);
    return k ? ACTIVITY[k].label : capitalize(e.data.type);
  }
  if (e.kind === "meal") return e.data.name ? capitalize(e.data.name) : "Meal";
  if (e.kind === "sleep") return "Sleep";
  if (e.kind === "metric") return "Metric";
  if (e.kind === "tracker") return e.data.tracker?.name ?? "Tracker";
  return "Note";
}

/** [headline, detail] for one timeline row. */
export function entrySummary(e: Entry): [string, string] {
  switch (e.kind) {
    case "activity": {
      const a = e.data;
      const bits = [
        formatDuration(a.durationS),
        a.distanceM ? `${round1(a.distanceM / 1000)} km` : "",
        a.setCount ? `${a.setCount} sets` : "",
        a.climbCount ? `${a.climbCount} climbs` : "",
        a.status === "in_progress" ? "In progress" : "",
        a.isCommute ? "Commute" : "",
      ].filter(Boolean);
      return [a.title || capitalize(a.type), bits.join(" · ")];
    }
    case "meal": {
      const m = e.data;
      const bits = [m.proteinG ? `${Math.round(m.proteinG)} g protein` : "", m.calories ? `${m.calories} kcal` : ""].filter(Boolean);
      return [m.description, bits.join(" · ")];
    }
    case "sleep": {
      const s = e.data;
      const bits = [
        s.score != null ? `Score ${s.score}` : "",
        s.avgHrv != null ? `HRV ${Math.round(s.avgHrv)} ms` : "",
        s.restingHr != null ? `Resting ${s.restingHr} bpm` : "",
        s.quality != null ? `Rested ${s.quality}/5` : "",
      ].filter(Boolean);
      return [s.durationS ? formatDuration(s.durationS) : "Sleep", bits.join(" · ")];
    }
    case "metric": {
      const m = e.data;
      return [`${humanize(m.kind)} ${round1(m.value)}${m.unit ? ` ${m.unit}` : ""}`, m.notes ?? ""];
    }
    case "tracker": {
      const t = e.data.tracker;
      return [t ? entryValueText(t, e.data.value, e.data.data) : "Entry", e.data.note ?? ""];
    }
    case "note":
      return [e.data.text, e.data.tags.join(", ")];
  }
}
