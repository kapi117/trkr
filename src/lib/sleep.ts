import { and, gte, lt } from "drizzle-orm";
import { db, schema } from "@/db";

// One night can arrive from several places: the watch (Garmin), the phone (Health Connect,
// which often mirrors Garmin), and the assistant when the user says how they slept. Measurements
// win over estimates, and a row with real bed and wake times wins within the same source.
// Except: what the user says after the watch has reported is a correction and wins (some
// older watches often miss the time they fell asleep). A correction without times borrows the
// watch's bed and wake times, so the energy curve still knows when they woke.
// Every reader that turns sleep into a number per night goes through pickSleep.

export type SleepRow = typeof schema.sleep.$inferSelect;

const SOURCE_RANK: Record<string, number> = { garmin: 0, health_connect: 1, import: 2, manual: 3, agent: 4, phone: 5 };
const MEASURED = new Set(["garmin", "health_connect", "import"]);

type Pickable = Pick<SleepRow, "id" | "source" | "bedtime" | "wakeTime" | "durationS"> & { createdAt?: Date | string; updatedAt?: Date | string };

const time = (d: Date | string | undefined) => (d ? new Date(d).getTime() : 0);

export function pickSleep<T extends Pickable>(rows: T[]): T | null {
  const usable = rows.filter((r) => r.durationS || r.wakeTime);
  if (!usable.length) return rows[0] ?? null;
  const ranked = [...usable].sort(
    (a, b) =>
      (SOURCE_RANK[a.source] ?? 9) - (SOURCE_RANK[b.source] ?? 9) ||
      (b.wakeTime ? 1 : 0) - (a.wakeTime ? 1 : 0) ||
      (b.durationS ?? 0) - (a.durationS ?? 0),
  );
  const best = ranked[0];
  if (!MEASURED.has(best.source)) return best;
  const measuredAt = Math.max(...usable.filter((r) => MEASURED.has(r.source)).map((r) => time(r.createdAt)));
  const correction = usable
    .filter((r) => !MEASURED.has(r.source) && time(r.updatedAt) > measuredAt)
    .sort((a, b) => time(b.updatedAt) - time(a.updatedAt))[0];
  if (!correction) return best;
  const own = Object.fromEntries(Object.entries(correction).filter(([, v]) => v != null));
  return { ...best, ...own } as T;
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
