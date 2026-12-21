import { z } from "zod";
import { and, asc, eq, gte, lt, max } from "drizzle-orm";
import { db, schema } from "@/db";
import { defineTool, isoDate, sourceInput, uuid, ToolError } from "./registry";
import { addDays, localDate, startOfLocalDay } from "@/lib/time";
import { findTracker } from "./trackers";
import { deleteRemote, mirror, pullIfStale, pushNew, pushRow } from "./todoist";

// Freeform day planner: "today I want to go to the office, pick up my kit, run to the
// gym, train, sauna, buy a drying rack on the way home." Stored per day, ticked off by
// hand, or automatically when a matching activity gets logged. Nothing carries over
// or nags: unfinished items simply stay on their day unless moved.

const ACTIVITY_KINDS = new Set<string>(schema.activityTypeEnum.enumValues);

const taskInput = z.object({
  title: z.string().min(1).describe("Short and concrete, in the user's words: 'Pick up sports suit from the office'"),
  notes: z.string().optional(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional().describe("Optional HH:MM"),
  kind: z
    .string()
    .optional()
    .describe(
      "Optional link: an activity type (run, strength, ride, walk, climb, swim, yoga, mobility...) so the item ticks itself off when that activity is logged that day, or 'tracker:<key>' (e.g. tracker:sauna) so ticking it logs an entry. Omit for errands.",
    ),
  templateId: uuid.optional().describe("Workout template for a gym item (e.g. today's planned Strength C)"),
});

type Task = typeof schema.dayTasks.$inferSelect;

/** Tasks for a day, with activity-linked ones marked done if a matching activity exists. */
async function tasksFor(date: string) {
  const tasks = await db
    .select()
    .from(schema.dayTasks)
    .where(eq(schema.dayTasks.date, date))
    .orderBy(asc(schema.dayTasks.sortOrder), asc(schema.dayTasks.createdAt));
  const kinds = [...new Set(tasks.map((t) => t.kind).filter((k): k is string => !!k && ACTIVITY_KINDS.has(k)))];
  const logged = new Set<string>();
  if (kinds.length) {
    const acts = await db
      .select({ type: schema.activities.type })
      .from(schema.activities)
      .where(and(gte(schema.activities.startedAt, startOfLocalDay(date)), lt(schema.activities.startedAt, startOfLocalDay(addDays(date, 1)))));
    for (const a of acts) logged.add(a.type);
  }
  return tasks.map((t) => ({ ...t, autoDone: !t.done && !!t.kind && logged.has(t.kind) }));
}

export const getDayPlan = defineTool({
  name: "get_day_plan",
  description:
    "The user's freeform plan for a day (default today): an ordered checklist with done state. autoDone means a matching activity was logged (e.g. the run). Use for 'what's my plan today' or 'what's left'.",
  readOnly: true,
  input: z.object({ date: isoDate.optional() }),
  async run({ date }) {
    const d = date ?? localDate();
    await mirror(() => pullIfStale(d), 5000); // Todoist mirror, best effort
    return { date: d, tasks: await tasksFor(d) };
  },
});

export const planDay = defineTool({
  name: "plan_day",
  description:
    "Store the user's plan for a day from what they say, as an ordered list. 'Today I want to: go to the office, pick up my sports suit, run to the gym, do the gym session, sauna, buy a drying rack on the way back' becomes six items in that order, with kind 'run' on the run, 'strength' plus today's templateId on the gym session (see get_week_plan), 'tracker:sauna' on the sauna. mode 'replace' (default) rewrites that day's list, 'append' adds to the end.",
  input: z.object({
    date: isoDate.optional().describe("Default today"),
    tasks: z.array(taskInput).min(1).max(40),
    mode: z.enum(["replace", "append"]).default("replace"),
    source: sourceInput,
  }),
  async run({ date, tasks, mode, source }, ctx) {
    const d = date ?? localDate();
    let start = 0;
    let removed: string[] = [];
    if (mode === "replace") {
      const gone = await db.delete(schema.dayTasks).where(eq(schema.dayTasks.date, d)).returning({ todoistId: schema.dayTasks.todoistId });
      removed = gone.flatMap((r) => (r.todoistId ? [r.todoistId] : []));
    } else {
      const [m] = await db.select({ m: max(schema.dayTasks.sortOrder) }).from(schema.dayTasks).where(eq(schema.dayTasks.date, d));
      start = (m.m ?? -1) + 1;
    }
    const added = await db
      .insert(schema.dayTasks)
      .values(
        tasks.map((t, i) => ({
          date: d,
          sortOrder: start + i,
          title: t.title,
          notes: t.notes ?? null,
          time: t.time ?? null,
          kind: t.kind ?? null,
          templateId: t.templateId ?? null,
          source: source ?? (ctx.channel === "app" ? "manual" : "agent"),
        })),
      )
      .returning({ id: schema.dayTasks.id });
    await mirror(async () => {
      await deleteRemote(removed);
      await pushNew(added.map((r) => r.id));
    });
    return { date: d, tasks: await tasksFor(d) };
  },
});

export const updateDayTask = defineTool({
  name: "update_day_task",
  description:
    "Tick off, untick, rename, retime, move to another day, or reorder one item of the day plan. Ticking an item with kind 'tracker:<key>' also logs an entry to that tracker.",
  input: z.object({
    id: uuid,
    done: z.boolean().optional(),
    title: z.string().min(1).optional(),
    notes: z.string().nullable().optional(),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
    date: isoDate.optional().describe("Move it to another day (goes to the end of that list)"),
    sortOrder: z.number().int().optional(),
  }),
  async run({ id, done, date, ...rest }, ctx) {
    const current = await db.query.dayTasks.findFirst({ where: eq(schema.dayTasks.id, id) });
    if (!current) throw new ToolError("Plan item not found", 404);
    const patch: Partial<Task> = { ...rest, updatedAt: new Date() };
    if (done !== undefined) {
      patch.done = done;
      patch.doneAt = done ? new Date() : null;
    }
    if (date && date !== current.date) {
      const [m] = await db.select({ m: max(schema.dayTasks.sortOrder) }).from(schema.dayTasks).where(eq(schema.dayTasks.date, date));
      patch.date = date;
      patch.sortOrder = (m.m ?? -1) + 1;
    }
    const [row] = await db.update(schema.dayTasks).set(patch).where(eq(schema.dayTasks.id, id)).returning();

    let logged: string | null = null;
    if (done && !current.done && current.kind?.startsWith("tracker:")) {
      const key = current.kind.slice("tracker:".length);
      const t = await findTracker(key);
      const tracker =
        t ??
        (
          await db
            .insert(schema.trackers)
            .values({ key, name: key.charAt(0).toUpperCase() + key.slice(1).replace(/_/g, " "), kind: "count" })
            .returning()
        )[0];
      await db.insert(schema.trackerEntries).values({
        trackerId: tracker.id,
        at: new Date(),
        value: tracker.kind === "count" || tracker.kind === "boolean" ? 1 : null,
        note: current.title,
        source: ctx.channel === "app" ? "manual" : "agent",
      });
      logged = tracker.key;
    }
    await mirror(() => pushRow(row, [...Object.keys(rest), ...(done !== undefined ? ["done"] : []), ...(patch.date ? ["date"] : [])]));
    return { ...row, loggedTracker: logged };
  },
});

export const deleteDayTask = defineTool({
  name: "delete_day_task",
  description: "Remove one item from a day plan.",
  input: z.object({ id: uuid }),
  async run({ id }) {
    const rows = await db.delete(schema.dayTasks).where(eq(schema.dayTasks.id, id)).returning({ todoistId: schema.dayTasks.todoistId });
    if (!rows.length) throw new ToolError("Plan item not found", 404);
    if (rows[0].todoistId) await mirror(() => deleteRemote([rows[0].todoistId!]));
    return { deleted: id };
  },
});

export default [getDayPlan, planDay, updateDayTask, deleteDayTask];
