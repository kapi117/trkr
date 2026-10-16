import { localDate } from "@/lib/time";

const pad = (n: number) => String(n).padStart(2, "0");

function zoned(d: Date, tz: string) {
  const p = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(d);
  const g = (t: string) => Number(p.find((x) => x.type === t)?.value);
  return { y: g("year"), m: g("month"), d: g("day"), h: g("hour"), mi: g("minute"), s: g("second") };
}

function offsetMs(d: Date, tz: string) {
  const z = zoned(d, tz);
  return Date.UTC(z.y, z.m - 1, z.d, z.h, z.mi, z.s) - d.getTime();
}

/** Value for <input type="datetime-local"> showing an instant in the user's timezone. */
export function toLocalInput(value: string | Date, tz: string) {
  const z = zoned(typeof value === "string" ? new Date(value) : value, tz);
  return `${z.y}-${pad(z.m)}-${pad(z.d)}T${pad(z.h)}:${pad(z.mi)}`;
}

/** Reverse of toLocalInput: a wall-clock string in `tz` to an ISO instant. */
export function fromLocalInput(value: string, tz: string) {
  const [date, time = "00:00"] = value.split("T");
  const [y, m, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  let result = guess - offsetMs(new Date(guess), tz);
  result = guess - offsetMs(new Date(result), tz);
  return new Date(result).toISOString();
}

export function formatTime(iso: string, tz: string) {
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(
    new Date(iso),
  );
}

export function dayOf(iso: string, tz: string) {
  return localDate(new Date(iso), tz);
}

function utcDate(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function shiftDay(day: string, n: number) {
  const dt = utcDate(day);
  dt.setUTCDate(dt.getUTCDate() + n);
  return dt.toISOString().slice(0, 10);
}

export function formatShortDate(day: string) {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).format(
    utcDate(day),
  );
}

export function formatLongDate(day: string) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(utcDate(day));
}

/** "Today", "Yesterday", else "Wed 14 Oct". */
export function formatDayLabel(day: string, today: string) {
  if (day === today) return "Today";
  if (day === shiftDay(today, -1)) return "Yesterday";
  return formatShortDate(day);
}

export function formatDuration(seconds: number | null | undefined) {
  if (!seconds) return "";
  const mins = Math.round(seconds / 60);
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export function round1(n: number) {
  return Math.round(n * 10) / 10;
}

export function capitalize(s: string) {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

export function humanize(s: string) {
  return capitalize(s.replace(/_/g, " "));
}

/** Parse a text field to a number, undefined when empty or invalid. */
export function num(s: string) {
  const t = s.trim().replace(",", ".");
  if (!t) return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : undefined;
}

export function weekdayName(i: number) {
  return ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"][i] ?? "";
}
