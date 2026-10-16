import { and, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { localDate } from "@/lib/time";
import { bestSetOf, volumeOf, type SetLike } from "./progression";

export type Session = {
  activityId: string;
  date: string;
  title: string | null;
  sets: (SetLike & { setIndex: number })[];
  workingSets: number;
  volumeKg: number;
  bestSet: ReturnType<typeof bestSetOf>;
};

/** Most recent completed sessions that include an exercise, newest first. */
export async function recentSessions(exerciseId: string, limit: number): Promise<Session[]> {
  const acts = await db
    .select({ id: schema.activities.id, startedAt: schema.activities.startedAt, title: schema.activities.title })
    .from(schema.sets)
    .innerJoin(schema.activities, eq(schema.sets.activityId, schema.activities.id))
    .where(
      and(
        eq(schema.sets.exerciseId, exerciseId),
        eq(schema.sets.completed, true),
        eq(schema.activities.status, "completed"),
      ),
    )
    .groupBy(schema.activities.id, schema.activities.startedAt, schema.activities.title)
    .orderBy(desc(schema.activities.startedAt))
    .limit(limit);
  if (!acts.length) return [];

  const rows = await db
    .select()
    .from(schema.sets)
    .where(
      and(
        eq(schema.sets.exerciseId, exerciseId),
        eq(schema.sets.completed, true),
        inArray(
          schema.sets.activityId,
          acts.map((a) => a.id),
        ),
      ),
    )
    .orderBy(schema.sets.setIndex, schema.sets.createdAt);

  return acts.map((a) => {
    const sets = rows
      .filter((r) => r.activityId === a.id)
      .map((r) => ({
        setIndex: r.setIndex,
        reps: r.reps,
        weightKg: r.weightKg,
        durationS: r.durationS,
        rpe: r.rpe,
        isWarmup: r.isWarmup,
      }));
    return {
      activityId: a.id,
      date: localDate(a.startedAt),
      title: a.title,
      sets,
      workingSets: sets.filter((s) => !s.isWarmup).length,
      volumeKg: volumeOf(sets),
      bestSet: bestSetOf(sets),
    };
  });
}
