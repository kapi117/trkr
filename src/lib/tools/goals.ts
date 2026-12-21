import { z } from "zod";
import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { defineTool, isoDate, uuid, ToolError } from "./registry";
import { addDays, localDate, startOfWeek } from "@/lib/time";
import { applyMoves, dismissSuggestion, matchWeek, planActivities, planSuggestions, readMoves } from "@/lib/plan";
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
    "The weekly training plan for the current week (or the week containing weekStart): always 7 days, weekday 0=Monday. Each day has { weekday, date, isToday, items }. Each item is a plan item placed on this week's day (movedFrom is the usual weekday when it was moved for this week only) plus `done` and `activityId`: one real session satisfies one item. It must match the item's type, cover a fair share of the planned minutes, fit its template or 'Strength A/B' letter, be an interval for an interval item, and not be a phone-detected fragment (those only count for commute rides). A session on another day of the week still ticks its item, and then `doneOn` is that date. For the current week `suggestions` lists ways to adjust the rest of the week (missed items, today's session repeating one from the last two days), each with `moves` to pass to move_plan_item. Use save_plan_item to change the recurring plan.",
  readOnly: true,
  input: z.object({ weekStart: isoDate.optional().describe("Any date in the target week, default today") }),
  async run({ weekStart }) {
    const today = localDate();
    const monday = startOfWeek(weekStart ?? today);
    const end = addDays(monday, 7);
    const [items, acts, cfg] = await Promise.all([
      db.select().from(schema.planItems).orderBy(schema.planItems.sortOrder, schema.planItems.createdAt),
      // Two days before Monday too, so Monday's "repeats Saturday" check can see the weekend
      planActivities(addDays(monday, -2), end),
      readMoves(),
    ]);
    const inWeek = acts.filter((a) => localDate(a.startedAt) >= monday);
    const matched = matchWeek(items, inWeek, monday, cfg.moves?.[monday] ?? {});
    const days = Array.from({ length: 7 }, (_, weekday) => {
      const date = addDays(monday, weekday);
      return { weekday, date, isToday: date === today, items: matched.filter((it) => it.weekday === weekday) };
    });
    const current = today >= monday && today < end;
    const suggestions = current ? await planSuggestions(matched, monday, today, acts, cfg.dismissed?.[monday]) : [];
    return { weekStart: monday, weekEnd: addDays(monday, 6), days, suggestions };
  },
});

export const movePlanItem = defineTool({
  name: "move_plan_item",
  description:
    "Move planned sessions to another day for ONE week only (default the current week); the recurring plan stays as it is. moves: [{itemId, toWeekday}] with weekday 0=Monday, or toWeekday null to put an item back on its usual day. Pass several moves to swap two days. Use this when the user does a different session than planned, misses one, or wants to shuffle this week; the suggestions from get_week_plan come with ready-made moves. Use save_plan_item only for permanent plan changes. To hide a suggestion without moving anything, pass dismiss with its key.",
  input: z.object({
    moves: z.array(z.object({ itemId: uuid, toWeekday: z.number().int().min(0).max(6).nullable() })).default([]),
    weekStart: isoDate.optional().describe("Any date in the target week, default today"),
    dismiss: z.string().optional().describe("A suggestion key from get_week_plan to hide for this week"),
  }),
  async run({ moves, weekStart, dismiss }, ctx) {
    const monday = startOfWeek(weekStart ?? localDate());
    if (!moves.length && !dismiss) throw new ToolError("Nothing to do: pass moves or dismiss", 422);
    if (moves.length) {
      const ids = moves.map((m) => m.itemId);
      const found = await db.select({ id: schema.planItems.id }).from(schema.planItems).where(inArray(schema.planItems.id, ids));
      const missing = ids.filter((id) => !found.some((f) => f.id === id));
      if (missing.length) throw new ToolError(`Plan item not found: ${missing.join(", ")}`, 404);
      await applyMoves(monday, moves);
    }
    if (dismiss) await dismissSuggestion(monday, dismiss);
    return getWeekPlan.run({ weekStart: monday }, ctx);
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

export default [listGoals, saveGoal, deleteGoal, getWeekPlan, movePlanItem, savePlanItem, deletePlanItem];
