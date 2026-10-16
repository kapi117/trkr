import { TZ } from "@/lib/time";
import type { SetEntry, WorkoutItem } from "./types";

/** 62.5 -> "62.5", 60 -> "60". */
export function fmtNum(n: number) {
  return String(Math.round(n * 100) / 100);
}

export function fmtKg(n: number | null | undefined) {
  return n == null || n === 0 ? "BW" : `${fmtNum(n)} kg`;
}

/** Seconds as m:ss. */
export function fmtClockS(totalS: number) {
  const s = Math.max(0, Math.round(totalS));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Seconds as "1 h 05 min" or "42 min". */
export function fmtDuration(totalS: number | null | undefined) {
  if (!totalS) return "0 min";
  const min = Math.round(totalS / 60);
  if (min < 60) return `${Math.max(1, min)} min`;
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")} min`;
}

export function fmtVolume(kg: number) {
  return Math.round(kg).toLocaleString("en-GB");
}

const dayFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "short", day: "numeric", month: "short" });
const timeFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export const fmtDay = (iso: string | Date) => dayFmt.format(new Date(iso));
export const fmtTime = (iso: string | Date) => timeFmt.format(new Date(iso));

/** "2026-10-12" -> "Mon 12 Oct". */
export function fmtLocalDate(ymd: string) {
  const [y, m, d] = ymd.split("-").map(Number);
  return dayFmt.format(new Date(Date.UTC(y, m - 1, d, 12)));
}

/** One set as text: "60 kg x 8", "BW x 12", "45 s". */
export function fmtSet(s: Pick<SetEntry, "reps" | "weightKg" | "durationS">) {
  if (s.durationS && (!s.reps || s.reps <= 1)) {
    return s.weightKg ? `${fmtNum(s.weightKg)} kg for ${s.durationS} s` : `${s.durationS} s`;
  }
  const w = s.weightKg ? `${fmtNum(s.weightKg)} kg` : "BW";
  return `${w} x ${s.reps ?? 0}`;
}

/** Timed exercises (holds, carries) log reps: 1 plus a duration. */
export function isTimedItem(item: Pick<WorkoutItem, "target" | "suggested" | "last" | "sets">) {
  if (item.suggested?.durationS != null) return true;
  if (item.sets.some((s) => s.durationS && (!s.reps || s.reps <= 1))) return true;
  if (item.last?.sets.some((s) => s.durationS && (!s.reps || s.reps <= 1))) return true;
  return item.target?.reps === 1 && !item.last?.bestSet;
}

/** "3 x 6-10". */
export function fmtTarget(t: WorkoutItem["target"], timed = false) {
  if (!t) return null;
  if (timed) return `${t.sets} x timed`;
  return `${t.sets} x ${t.repsMax && t.repsMax !== t.reps ? `${t.reps}-${t.repsMax}` : t.reps}`;
}
