// All day boundaries use the user's timezone (TRKR_TZ, default Europe/London).
export const TZ = process.env.TRKR_TZ || process.env.NEXT_PUBLIC_TRKR_TZ || "Europe/London";

/** YYYY-MM-DD for an instant in the user's timezone. */
export function localDate(d: Date = new Date(), tz = TZ) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/** Offset in minutes of `tz` at instant `d` (e.g. +60 for BST). */
function tzOffsetMinutes(d: Date, tz = TZ) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(d);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return Math.round((asUtc - d.getTime()) / 60000);
}

/** Start of a local calendar day (YYYY-MM-DD) as a UTC Date. */
export function startOfLocalDay(day: string, tz = TZ) {
  const [y, m, d] = day.split("-").map(Number);
  const guess = new Date(Date.UTC(y, m - 1, d));
  return new Date(guess.getTime() - tzOffsetMinutes(guess, tz) * 60000);
}

export function addDays(day: string, n: number) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Monday of the week containing `day`. */
export function startOfWeek(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  const dow = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
  return addDays(day, -dow);
}

/** [from, to) range for a period ending today. */
export function periodRange(period: "day" | "week" | "month", today = localDate()) {
  if (period === "day") return { from: today, to: addDays(today, 1) };
  if (period === "week") {
    const from = startOfWeek(today);
    return { from, to: addDays(from, 7) };
  }
  const from = today.slice(0, 8) + "01";
  const [y, m] = from.split("-").map(Number);
  return { from, to: new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10) };
}

export function parseWhen(value: string | undefined | null) {
  if (!value) return new Date();
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw new Error(`Invalid datetime: ${value}`);
  return d;
}
