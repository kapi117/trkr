import type { CallTool } from "@/components/today/types";
import { flattenEntries, type EntryRow, type Reminder, type Summary, type TrackerEntry, type TrackerRow } from "./types";

export type TrackData = { trackers: TrackerRow[]; reminders: Reminder[] };

/** Everything the Track screen shows. Works with serverTool (first render) and callTool (refresh). */
export async function loadTrack(call: CallTool): Promise<TrackData> {
  const [trackers, reminders] = await Promise.all([
    call<TrackerRow[]>("list_trackers", {}),
    call<Reminder[]>("list_reminders", { includeInactive: true }),
  ]);
  return { trackers, reminders };
}

export type DetailData = { summary: Summary; entries: TrackerEntry[] };

/** One tracker's 14-day and 8-week totals plus its latest entries. */
export async function loadDetail(call: CallTool, key: string): Promise<DetailData> {
  const [summary, rows] = await Promise.all([
    call<Summary>("tracker_summary", { tracker: key, days: 14, weeks: 8 }),
    call<EntryRow[]>("list_entries", { tracker: key, limit: 100 }),
  ]);
  return { summary, entries: flattenEntries(rows) };
}
