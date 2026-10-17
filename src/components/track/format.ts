import type { EntryData, Period, TrackerField, TrackerKind } from "./types";

type Def = { kind: TrackerKind; unit: string | null; scaleMax?: number | null };

const r1 = (n: number) => Math.round(n * 10) / 10;

export function fmtMinutes(min: number) {
  const m = Math.round(min);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h}h ${m % 60}m` : `${h}h`;
}

/** An amount in the tracker's own unit: "90 min", "6 glasses", "3". */
export function fmtAmount(t: Def, n: number) {
  const v = r1(n);
  if (t.kind === "duration") return t.unit && t.unit !== "min" ? `${v} ${t.unit}` : fmtMinutes(v);
  return t.unit ? `${v} ${t.unit}` : String(v);
}

/** Headline for one entry, e.g. "30 min", "Rated 6/10", "Done", with extra field values appended. */
export function entryValueText(t: Def, value: number | null, data: EntryData = {}, fields: TrackerField[] = []) {
  const bits: string[] = [];
  switch (t.kind) {
    case "count":
      if (t.unit || (value ?? 1) !== 1) bits.push(t.unit ? fmtAmount(t, value ?? 1) : `${r1(value ?? 1)}x`);
      break;
    case "duration":
    case "number":
      if (value != null) bits.push(fmtAmount(t, value));
      break;
    case "scale":
      if (value != null) bits.push(`Rated ${r1(value)}${t.scaleMax ? `/${t.scaleMax}` : ""}`);
      break;
    case "boolean":
      bits.push(value === 0 ? "Skipped" : "Done");
      break;
    case "text":
      break;
  }
  for (const [k, v] of Object.entries(data)) {
    if (v === "" || v == null) continue;
    const label = fields.find((f) => f.key === k)?.label ?? (k[0].toUpperCase() + k.slice(1)).replace(/_/g, " ");
    bits.push(`${label} ${typeof v === "boolean" ? (v ? "yes" : "no") : v}`);
  }
  return bits.join(" · ") || (t.kind === "text" ? "Note" : "Logged");
}

/** This week's line for the list: "90 min this week". */
export function weekText(t: Def, p: Period) {
  switch (t.kind) {
    case "scale":
      return p.entries ? `${p.entries} logged, average ${p.average ?? "n/a"}` : "Nothing logged this week";
    case "boolean":
      return `${p.entries} ${p.entries === 1 ? "time" : "times"} this week`;
    case "text":
      return `${p.entries} ${p.entries === 1 ? "note" : "notes"} this week`;
    default:
      return `${fmtAmount(t, p.total)} this week`;
  }
}

export const PERIOD_LABEL = { day: "day", week: "week", month: "month" } as const;

export const WEEKDAYS = [
  { n: 1, letter: "M", name: "Monday" },
  { n: 2, letter: "T", name: "Tuesday" },
  { n: 3, letter: "W", name: "Wednesday" },
  { n: 4, letter: "T", name: "Thursday" },
  { n: 5, letter: "F", name: "Friday" },
  { n: 6, letter: "S", name: "Saturday" },
  { n: 7, letter: "S", name: "Sunday" },
] as const;

/** Short labels for known scales (Bristol stool chart). Falls back to numbers only. */
const SCALE_LABELS: Record<string, string[]> = {
  bristol: ["Hard lumps", "Lumpy sausage", "Cracked sausage", "Smooth sausage", "Soft blobs", "Mushy", "Liquid"],
};

export function scaleLabel(key: string, n: number) {
  return SCALE_LABELS[key]?.[n - 1] ?? null;
}

/** Compact label for the bars: "12" over "Oct". */
export function dayLetter(date: string) {
  const d = new Date(`${date}T00:00:00Z`);
  return ["S", "M", "T", "W", "T", "F", "S"][d.getUTCDay()];
}

export function shortDay(date: string) {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short" }).format(new Date(`${date}T00:00:00Z`));
}

/** Per-row chart value: the average for scales, the total otherwise. */
export function seriesValue(kind: TrackerKind, p: Period) {
  return kind === "scale" ? (p.average ?? 0) : p.total;
}
