import { z } from "zod";
import { and, desc, eq, gte, lt } from "drizzle-orm";
import { db, schema } from "@/db";
import { defineTool, isoDate, isoDateTime, sourceInput, uuid, ToolError } from "./registry";
import { parseWhen, startOfLocalDay } from "@/lib/time";

const activityType = z.enum(schema.activityTypeEnum.enumValues);

const activityFields = {
  type: activityType.describe("strength=gym, climb=bouldering/climbing, run, ride=cycling, walk, hike, swim, mobility, yoga, sport, other"),
  title: z.string().optional(),
  startedAt: isoDateTime.optional(),
  durationMin: z.number().positive().optional().describe("Duration in minutes"),
  distanceKm: z.number().nonnegative().optional(),
  elevationGainM: z.number().optional(),
  avgHr: z.number().int().optional(),
  maxHr: z.number().int().optional(),
  calories: z.number().int().optional(),
  rpe: z.number().min(1).max(10).optional().describe("Session effort 1-10"),
  isCommute: z.boolean().optional().describe("True for cycling/walking to the office"),
  notes: z.string().optional(),
};

export const logActivity = defineTool({
  name: "log_activity",
  description:
    "Log a completed activity (run, ride, bouldering session, gym session without set detail, walk...). For gym sets use log_workout; for climbs with grades use log_climbing_session.",
  input: z.object({ ...activityFields, source: sourceInput }),
  async run(i, ctx) {
    const startedAt = parseWhen(i.startedAt);
    const durationS = i.durationMin ? Math.round(i.durationMin * 60) : null;
    const [row] = await db
      .insert(schema.activities)
      .values({
        type: i.type,
        title: i.title,
        startedAt,
        endedAt: durationS ? new Date(startedAt.getTime() + durationS * 1000) : null,
        durationS,
        distanceM: i.distanceKm != null ? i.distanceKm * 1000 : null,
        elevationGainM: i.elevationGainM,
        avgHr: i.avgHr,
        maxHr: i.maxHr,
        calories: i.calories,
        rpe: i.rpe,
        isCommute: i.isCommute ?? false,
        notes: i.notes,
        source: i.source ?? (ctx.channel === "app" ? "manual" : "agent"),
      })
      .returning();
    return row;
  },
});

export const listActivities = defineTool({
  name: "list_activities",
  description: "List activities, newest first, optionally filtered by type and local date range [from, to).",
  readOnly: true,
  input: z.object({
    type: activityType.optional(),
    from: isoDate.optional(),
    to: isoDate.optional(),
    limit: z.number().int().min(1).max(200).default(30),
  }),
  async run(i) {
    const where = [];
    if (i.type) where.push(eq(schema.activities.type, i.type));
    if (i.from) where.push(gte(schema.activities.startedAt, startOfLocalDay(i.from)));
    if (i.to) where.push(lt(schema.activities.startedAt, startOfLocalDay(i.to)));
    return db
      .select()
      .from(schema.activities)
      .where(and(...where))
      .orderBy(desc(schema.activities.startedAt))
      .limit(i.limit);
  },
});

export const getActivity = defineTool({
  name: "get_activity",
  description: "Get one activity with its strength sets and climbs.",
  readOnly: true,
  input: z.object({ id: uuid }),
  async run({ id }) {
    const activity = await db.query.activities.findFirst({ where: eq(schema.activities.id, id) });
    if (!activity) throw new ToolError("Activity not found", 404);
    const sets = await db
      .select({ set: schema.sets, exercise: { id: schema.exercises.id, name: schema.exercises.name } })
      .from(schema.sets)
      .innerJoin(schema.exercises, eq(schema.sets.exerciseId, schema.exercises.id))
      .where(eq(schema.sets.activityId, id))
      .orderBy(schema.sets.createdAt);
    const climbs = await db.select().from(schema.climbs).where(eq(schema.climbs.activityId, id));
    return { ...activity, raw: undefined, sets, climbs };
  },
});

export const updateActivity = defineTool({
  name: "update_activity",
  description: "Update fields on an activity.",
  input: z.object({ id: uuid, ...z.object(activityFields).partial().shape }),
  async run({ id, durationMin, distanceKm, startedAt, ...rest }) {
    const patch: Partial<typeof schema.activities.$inferInsert> = { ...rest, updatedAt: new Date() };
    if (durationMin != null) patch.durationS = Math.round(durationMin * 60);
    if (distanceKm != null) patch.distanceM = distanceKm * 1000;
    if (startedAt) patch.startedAt = parseWhen(startedAt);
    const [row] = await db.update(schema.activities).set(patch).where(eq(schema.activities.id, id)).returning();
    if (!row) throw new ToolError("Activity not found", 404);
    return row;
  },
});

export const deleteActivity = defineTool({
  name: "delete_activity",
  description: "Delete an activity and its sets/climbs.",
  input: z.object({ id: uuid }),
  async run({ id }) {
    const rows = await db.delete(schema.activities).where(eq(schema.activities.id, id)).returning({ id: schema.activities.id });
    if (!rows.length) throw new ToolError("Activity not found", 404);
    return { deleted: id };
  },
});

export default [logActivity, listActivities, getActivity, updateActivity, deleteActivity];
