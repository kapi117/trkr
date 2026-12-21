import { and, eq, gt, lt, notInArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";

// One gym session, two rows: the sets the user logged in trkr (app or assistant) and the
// watch's "Strength" recording with heart rate. They become one activity: the trkr row
// keeps its id, title, notes, RPE, template and sets, and takes the watch's identity
// (source garmin, external id), timing, heart rate and calories. The Garmin row is
// deleted. Both originals are kept in raw._merge, so a merge can be undone by hand.

const SLACK_MS = 20 * 60 * 1000;

type Activity = typeof schema.activities.$inferSelect;

const endOf = (a: Pick<Activity, "startedAt" | "endedAt" | "durationS">) =>
  a.endedAt ?? new Date(a.startedAt.getTime() + (a.durationS ?? 3600) * 1000);

/** The completed trkr-logged strength session that overlaps a Garmin strength recording, if any. */
async function trkrTwin(garmin: Activity) {
  const start = garmin.startedAt;
  const end = endOf(garmin);
  const rows = await db
    .select()
    .from(schema.activities)
    .where(
      and(
        eq(schema.activities.type, "strength"),
        eq(schema.activities.status, "completed"),
        notInArray(schema.activities.source, ["garmin", "phone"]),
        lt(schema.activities.startedAt, new Date(end.getTime() + SLACK_MS)),
        gt(schema.activities.startedAt, new Date(start.getTime() - 4 * 3600 * 1000)),
      ),
    );
  // Overlap with some slack: the watch is often started a few minutes after the app, or stopped late
  const overlapping = rows.filter((r) => endOf(r).getTime() + SLACK_MS > start.getTime());
  if (!overlapping.length) return null;
  const mid = (start.getTime() + end.getTime()) / 2;
  return overlapping.sort((a, b) => Math.abs(a.startedAt.getTime() - mid) - Math.abs(b.startedAt.getTime() - mid))[0];
}

/**
 * Merge a Garmin strength row into the trkr session it duplicates. Returns the surviving
 * activity id, or null when there is nothing to merge. Safe to call on any Garmin row.
 */
export async function mergeGarminStrength(garminId: string): Promise<string | null> {
  const garmin = await db.query.activities.findFirst({ where: eq(schema.activities.id, garminId) });
  if (!garmin || garmin.source !== "garmin" || garmin.type !== "strength" || !garmin.externalId) return null;
  // A Garmin row that already carries sets is a session in its own right
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.sets).where(eq(schema.sets.activityId, garmin.id));
  if (n > 0) return null;
  const twin = await trkrTwin(garmin);
  if (!twin) return null;

  const { raw: garminRaw, ...garminRow } = garmin;
  const { raw: trkrRaw, ...trkrRow } = twin;
  const merge = {
    at: new Date().toISOString(),
    garminRow,
    trkrBefore: {
      source: trkrRow.source,
      startedAt: trkrRow.startedAt,
      endedAt: trkrRow.endedAt,
      durationS: trkrRow.durationS,
      avgHr: trkrRow.avgHr,
      maxHr: trkrRow.maxHr,
      calories: trkrRow.calories,
      raw: trkrRaw,
    },
  };
  await db.transaction(async (tx) => {
    await tx.delete(schema.activities).where(eq(schema.activities.id, garmin.id));
    await tx
      .update(schema.activities)
      .set({
        source: "garmin",
        externalId: garmin.externalId,
        startedAt: garmin.startedAt,
        endedAt: endOf(garmin),
        durationS: garmin.durationS ?? twin.durationS,
        avgHr: garmin.avgHr,
        maxHr: garmin.maxHr,
        calories: garmin.calories,
        title: twin.title ?? garmin.title,
        raw: { ...((garminRaw as object) ?? {}), _merge: merge },
        updatedAt: new Date(),
      })
      .where(eq(schema.activities.id, twin.id));
  });
  return twin.id;
}

/** Merge every unmerged Garmin strength row in a window. Returns [{ garminId, into }]. */
export async function mergeGarminStrengthSince(since: Date) {
  const rows = await db
    .select({ id: schema.activities.id })
    .from(schema.activities)
    .where(and(eq(schema.activities.source, "garmin"), eq(schema.activities.type, "strength"), gt(schema.activities.startedAt, since)));
  const out: { garminId: string; into: string }[] = [];
  for (const r of rows) {
    const into = await mergeGarminStrength(r.id);
    if (into) out.push({ garminId: r.id, into });
  }
  return out;
}
