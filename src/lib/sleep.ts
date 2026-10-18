import { and, gte, lt } from "drizzle-orm";
import { db, schema } from "@/db";

// One night can arrive from several places: the watch (Garmin), the phone (Health Connect,
// which often mirrors Garmin), and the assistant when he says how he slept. Measurements
// win over estimates, and a row with real bed and wake times wins within the same source.
// Every reader that turns sleep into a number per night goes through pickSleep.

export type SleepRow = typeof schema.sleep.$inferSelect;

const SOURCE_RANK: Record<string, number> = { garmin: 0, health_connect: 1, import: 2, manual: 3, agent: 4, phone: 5 };

export function pickSleep<T extends Pick<SleepRow, "source" | "wakeTime" | "durationS">>(rows: T[]): T | null {
  const usable = rows.filter((r) => r.durationS || r.wakeTime);
  if (!usable.length) return rows[0] ?? null;
  return [...usable].sort(
    (a, b) =>
      (SOURCE_RANK[a.source] ?? 9) - (SOURCE_RANK[b.source] ?? 9) ||
      (b.wakeTime ? 1 : 0) - (a.wakeTime ? 1 : 0) ||
      (b.durationS ?? 0) - (a.durationS ?? 0),
  )[0];
}

/** The chosen row per wake date in [from, to). */
export async function sleepByDay(from: string, to: string) {
  const rows = await db
    .select()
    .from(schema.sleep)
    .where(and(gte(schema.sleep.date, from), lt(schema.sleep.date, to)));
  const byDate = new Map<string, SleepRow[]>();
  for (const r of rows) byDate.set(r.date, [...(byDate.get(r.date) ?? []), r]);
  const out = new Map<string, SleepRow>();
  for (const [d, rs] of byDate) {
    const p = pickSleep(rs);
    if (p) out.set(d, p);
  }
  return out;
}
