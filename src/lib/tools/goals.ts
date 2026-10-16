import { z } from "zod";
import { and, eq, gte, lt, ne } from "drizzle-orm";
import { db, schema } from "@/db";
import { defineTool, isoDate, uuid, ToolError } from "./registry";
import { addDays, localDate, startOfLocalDay, startOfWeek } from "@/lib/time";
import { activeGoalProgress, GOAL_METRICS, GOAL_METRIC_HELP } from "@/lib/goals";

const activityType = z.enum(schema.activityTypeEnum.enumValues);

export const listGoals = defineTool({
  name: "list_goals",
  description:
    "List goals with live progress for the current period (day, week or month, in the user's timezone). Each entry: { goal, current, target, pct, met, period: { name, from, to } } where `to` is exclusive, current is null when there is no data yet, and pct = current/target as a percentage (not capped; for at_most goals it is how much of the limit is used). Active goals only unless includeInactive is true.",
  readOnly: true,
  input: z.object({ includeInactive: z.boolean().default(false) }),
  async run({ includeInactive }) {
    return activeGoalProgress(localDate(), includeInactive);
  },
});

const goalFilter = z
  .object({
    type: activityType.optional(),
    isCommute: z.boolean().optional(),
    kind: z.string().optional(),
  })
  .describe("Narrows the metric: {type?} activity type, {isCommute?} for activity_minutes, {kind} required for metric_latest");

export const saveGoal = defineTool({
  name: "save_goal",
  description:
    "Create a goal (omit id; title, metric and target are required) or update one (send id plus fields to change). A goal is a target for a metric over a day, week or month, computed live from data. No streaks. Metrics: " +
    GOAL_METRICS.map((m) => `${m} (${GOAL_METRIC_HELP[m].help})`).join("; ") +
    ". direction at_least (default) means reach the target; at_most means stay under it. unit defaults from the metric.",
  input: z.object({
    id: uuid.optional(),
    title: z.string().min(1).optional().describe("e.g. 'Run 2 times a week'"),
    metric: z.enum(GOAL_METRICS).optional(),
    target: z.number().optional(),
    unit: z.string().optional(),
    period: z.enum(["day", "week", "month"]).optional().describe("Default week"),
    direction: z.enum(["at_least", "at_most"]).optional().describe("Default at_least"),
    filter: goalFilter.optional(),
    why: z.string().optional().describe("Why this goal matters to the user"),
    active: z.boolean().optional(),
  }),
  async run({ id, ...rest }) {
    if (rest.metric === "metric_latest" && rest.filter && !rest.filter.kind) {
      throw new ToolError("metric_latest needs filter.kind, e.g. { kind: 'weight' }", 422);
    }
    if (!id) {
      if (!rest.title || !rest.metric || rest.target == null) {
        throw new ToolError("title, metric and target are required when creating a goal", 422);
      }
      if (rest.metric === "metric_latest" && !rest.filter?.kind) {
        throw new ToolError("metric_latest needs filter.kind, e.g. { kind: 'weight' }", 422);
      }
      const [row] = await db
        .insert(schema.goals)
        .values({
          ...rest,
          title: rest.title,
          metric: rest.metric,
          target: rest.target,
          unit: rest.unit ?? (GOAL_METRIC_HELP[rest.metric].unit || undefined),
        })
        .returning();
      return row;
    }
    const patch: Partial<typeof schema.goals.$inferInsert> = { ...rest, updatedAt: new Date() };
    const [row] = await db.update(schema.goals).set(patch).where(eq(schema.goals.id, id)).returning();
    if (!row) throw new ToolError("Goal not found", 404);
    return row;
  },
});

export const deleteGoal = defineTool({
  name: "delete_goal",
  description: "Remove a goal. It is deactivated (active=false), not erased, and disappears from list_goals.",
  input: z.object({ id: uuid }),
  async run({ id }) {
    const [row] = await db
      .update(schema.goals)
      .set({ active: false, updatedAt: new Date() })
      .where(eq(schema.goals.id, id))
      .returning({ id: schema.goals.id });
    if (!row) throw new ToolError("Goal not found", 404);
    return { deleted: id, active: false };
  },
});

export const getWeekPlan = defineTool({
  name: "get_week_plan",
  description:
    "The weekly training plan for the current week (or the week containing weekStart): always 7 days, weekday 0=Monday. Each day has { weekday, date, isToday, items } and each item is a plan item plus `done`, true when an activity of the same type happened that local day (one activity satisfies one item). Use save_plan_item to change the plan.",
  readOnly: true,
  input: z.object({ weekStart: isoDate.optional().describe("Any date in the target week, default today") }),
  async run({ weekStart }) {
    const today = localDate();
    const monday = startOfWeek(weekStart ?? today);
    const end = addDays(monday, 7);
    const [items, acts] = await Promise.all([
      db.select().from(schema.planItems).orderBy(schema.planItems.sortOrder, schema.planItems.createdAt),
      db
        .select({ id: schema.activities.id, type: schema.activities.type, startedAt: schema.activities.startedAt })
        .from(schema.activities)
        .where(
          and(
            gte(schema.activities.startedAt, startOfLocalDay(monday)),
            lt(schema.activities.startedAt, startOfLocalDay(end)),
            ne(schema.activities.status, "in_progress"),
          ),
        ),
    ]);
    const available = new Map<string, string[]>(); // `${date}|${type}` -> activity ids
    for (const a of acts) {
      const key = `${localDate(a.startedAt)}|${a.type}`;
      available.set(key, [...(available.get(key) ?? []), a.id]);
    }
    const days = Array.from({ length: 7 }, (_, weekday) => {
      const date = addDays(monday, weekday);
      const dayItems = items
        .filter((it) => it.weekday === weekday)
        .map((it) => {
          const pool = available.get(`${date}|${it.type}`) ?? [];
          const activityId = pool.shift();
          return { ...it, done: activityId != null, activityId: activityId ?? null };
        });
      return { weekday, date, isToday: date === today, items: dayItems };
    });
    return { weekStart: monday, weekEnd: addDays(monday, 6), days };
  },
});

const planFields = {
  weekday: z.number().int().min(0).max(6).describe("0=Monday ... 6=Sunday"),
  type: activityType,
  title: z.string().min(1).describe("e.g. 'Upper body strength'"),
  minutes: z.number().int().positive().optional(),
  templateId: uuid.optional().describe("Optional workout template to link"),
  notes: z.string().optional(),
  sortOrder: z.number().int().optional().describe("Order within the day"),
};

export const savePlanItem = defineTool({
  name: "save_plan_item",
  description:
    "Add a planned session to the weekly plan (omit id; weekday, type and title required) or update one (send id plus fields to change). weekday 0=Monday.",
  input: z.object({ id: uuid.optional(), ...z.object(planFields).partial().shape }),
  async run({ id, ...rest }) {
    if (!id) {
      if (rest.weekday == null || !rest.type || !rest.title) {
        throw new ToolError("weekday, type and title are required when creating a plan item", 422);
      }
      const [row] = await db
        .insert(schema.planItems)
        .values({ ...rest, weekday: rest.weekday, type: rest.type, title: rest.title })
        .returning();
      return row;
    }
    if (!Object.keys(rest).length) throw new ToolError("Nothing to update", 422);
    const [row] = await db.update(schema.planItems).set(rest).where(eq(schema.planItems.id, id)).returning();
    if (!row) throw new ToolError("Plan item not found", 404);
    return row;
  },
});

export const deletePlanItem = defineTool({
  name: "delete_plan_item",
  description: "Remove a planned session from the weekly plan.",
  input: z.object({ id: uuid }),
  async run({ id }) {
    const rows = await db.delete(schema.planItems).where(eq(schema.planItems.id, id)).returning({ id: schema.planItems.id });
    if (!rows.length) throw new ToolError("Plan item not found", 404);
    return { deleted: id };
  },
});

export default [listGoals, saveGoal, deleteGoal, getWeekPlan, savePlanItem, deletePlanItem];
