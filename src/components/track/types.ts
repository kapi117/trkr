export type TrackerKind = "count" | "duration" | "scale" | "boolean" | "number" | "text";
export type TargetPeriod = "day" | "week" | "month";

export type TrackerField = {
  key: string;
  label: string;
  type: "number" | "scale" | "text" | "choice";
  options?: string[];
  min?: number;
  max?: number;
};

export type EntryData = Record<string, number | string | boolean>;

export type TrackerRef = { key: string; name: string; kind: TrackerKind; unit: string | null };

export type TrackerEntry = {
  id: string;
  trackerId: string;
  at: string;
  value: number | null;
  data: EntryData;
  note: string | null;
  source: string;
  tracker?: TrackerRef;
};

export type Tracker = {
  id: string;
  key: string;
  name: string;
  description: string | null;
  kind: TrackerKind;
  unit: string | null;
  scaleMax: number | null;
  fields: TrackerField[];
  target: number | null;
  targetPeriod: TargetPeriod | null;
  icon: string | null;
  archived: boolean;
};

export type Period = { entries: number; total: number; average: number | null };

export type TrackerRow = Tracker & { thisWeek: Period; lastEntry: TrackerEntry | null };

export type Reminder = {
  id: string;
  title: string;
  body: string | null;
  repeat: "daily" | "once";
  time: string | null;
  weekdays: number[];
  at: string | null;
  trackerKey: string | null;
  skipIfLogged: boolean;
  active: boolean;
};

export type Summary = {
  tracker: Tracker;
  daily: ({ date: string } & Period)[];
  weekly: ({ weekStart: string } & Period)[];
  fieldAverages: Record<string, number | null>;
};

/** Row shape returned by list_entries. */
export type EntryRow = { entry: TrackerEntry; tracker: TrackerRef };

/** Flatten list_entries rows to the same shape get_day returns. */
export const flattenEntries = (rows: EntryRow[]): TrackerEntry[] => rows.map((r) => ({ ...r.entry, tracker: r.tracker }));
