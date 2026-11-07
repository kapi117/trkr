import { and, desc, eq, gte, lt, ne } from "drizzle-orm";
import { sleepByDay } from "@/lib/sleep";
import { db, schema } from "@/db";
import { DOZEN, type DozenKey } from "@/lib/dozen";
import { addDays, localDate, periodRange, startOfLocalDay } from "@/lib/time";

// Goal progress and the shared day-level aggregates (Daily Dozen, protein,
// sleep, activity minutes). Day boundaries are in the user's timezone.
// No streaks: everything here is a total or average over a fixed period.

export const GOAL_METRICS = [
  "activity_minutes",
  "activity_count",
  "distance_km",
  "zone2_minutes",
  "sleep_avg_hours",
  "dozen_avg_pct",
  "protein_avg_g",
  "metric_latest",
] as const;
export type GoalMetric = (typeof GOAL_METRICS)[number];

export const GOAL_METRIC_HELP: Record<GoalMetric, { unit: string; help: string }> = {
  activity_minutes: { unit: "min", help: "Total activity minutes in the period. filter: {type?, isCommute?}" },
  activity_count: { unit: "sessions", help: "Number of activities in the period. filter: {type?}" },
  distance_km: { unit: "km", help: "Total distance in km. filter: {type?} (e.g. run or ride)" },
  zone2_minutes: {
    unit: "min",
    help: "Approximation: minutes of runs, rides and hikes, plus walks only when the watch saw a brisk heart rate (avg 110 bpm or more). Casual walks are left out.",
  },
  sleep_avg_hours: { unit: "h", help: "Average sleep hours per night (by wake date) in the period." },
  dozen_avg_pct: {
    unit: "%",
    help: "Average Daily Dozen score (0-100) over days in the period that have any food logged.",
  },
  protein_avg_g: { unit: "g", help: "Average protein grams per day, over days with protein logged." },
  metric_latest: { unit: "", help: "Latest value of a metric kind. filter: {kind} is required (e.g. weight)." },
};

/** Run/ride/walk/hike, the approximation used for zone 2 minutes. */
export const ZONE2_TYPES = ["run", "ride", "walk", "hike"] as const;
/** A walk counts as zone 2 only at this average heart rate or above; strolls and phone-detected walks don't. */
export const ZONE2_WALK_MIN_HR = 110;

export function isZone2(a: { type: string; avgHr: number | null }) {
  if (!(ZONE2_TYPES as readonly string[]).includes(a.type)) return false;
  return a.type !== "walk" || (a.avgHr ?? 0) >= ZONE2_WALK_MIN_HR;
}

export type GoalFilter = { type?: string; isCommute?: boolean; kind?: string };
type GoalRow = typeof schema.goals.$inferSelect;

const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;

// ---------- Day-level aggregates ----------

async function activitiesBetween(from: string, to: string) {
  return db
    .select({
      type: schema.activities.type,
      startedAt: schema.activities.startedAt,
      durationS: schema.activities.durationS,
      distanceM: schema.activities.distanceM,
      isCommute: schema.activities.isCommute,
      avgHr: schema.activities.avgHr,
    })
    .from(schema.activities)
    .where(
      and(
        gte(schema.activities.startedAt, startOfLocalDay(from)),
        lt(schema.activities.startedAt, startOfLocalDay(to)),
        ne(schema.activities.status, "in_progress"),
      ),
    );
}

export type ActivityLite = Awaited<ReturnType<typeof activitiesBetween>>[number];
export { activitiesBetween };

/** Activity minutes per local day, keyed YYYY-MM-DD. */
export async function activityMinutesByDay(from: string, to: string) {
  const out = new Map<string, number>();
  for (const a of await activitiesBetween(from, to)) {
    const day = localDate(a.startedAt);
    out.set(day, (out.get(day) ?? 0) + (a.durationS ?? 0) / 60);
  }
  return out;
}

export type DayNutrition = {
  servings: Partial<Record<DozenKey, number>>;
  mealCount: number;
  proteinG: number;
  calories: number;
  carbsG: number;
  fatG: number;
  fiberG: number;
};

/** Meals aggregated per local day, keyed YYYY-MM-DD. Dozen servings are summed from meals.dozen. */
export async function nutritionByDay(from: string, to: string) {
  const rows = await db
    .select({
      eatenAt: schema.meals.eatenAt,
      dozen: schema.meals.dozen,
      proteinG: schema.meals.proteinG,
      calories: schema.meals.calories,
      carbsG: schema.meals.carbsG,
      fatG: schema.meals.fatG,
      fiberG: schema.meals.fiberG,
    })
    .from(schema.meals)
    .where(and(gte(schema.meals.eatenAt, startOfLocalDay(from)), lt(schema.meals.eatenAt, startOfLocalDay(to))));
  const out = new Map<string, DayNutrition>();
  for (const r of rows) {
    const day = localDate(r.eatenAt);
    const d = out.get(day) ?? { servings: {}, mealCount: 0, proteinG: 0, calories: 0, carbsG: 0, fatG: 0, fiberG: 0 };
    d.mealCount += 1;
    d.proteinG += r.proteinG ?? 0;
    d.calories += r.calories ?? 0;
    d.carbsG += r.carbsG ?? 0;
    d.fatG += r.fatG ?? 0;
    d.fiberG += r.fiberG ?? 0;
    for (const [k, v] of Object.entries((r.dozen ?? {}) as Record<string, unknown>)) {
      if (typeof v === "number" && Number.isFinite(v)) {
        d.servings[k as DozenKey] = (d.servings[k as DozenKey] ?? 0) + v;
      }
    }
    out.set(day, d);
  }
  return out;
}

/**
 * Daily Dozen score for one day. The single definition of "pct":
 * the average over the 12 categories of min(servings / target, 1), as 0-100.
 * Exercise is credited 1 serving automatically when the day has >= 40 min of activity.
 */
export function summarizeDozen(servings: Partial<Record<DozenKey, number>>, activityMinutes: number) {
  const categories = DOZEN.map((d) => {
    const logged = Math.max(0, servings[d.key] ?? 0);
    const auto = d.key === "exercise" && activityMinutes >= 40 && logged < 1;
    const s = auto ? 1 : logged;
    return {
      key: d.key,
      label: d.label,
      target: d.target,
      servings: round2(s),
      pct: Math.round(Math.min(s / d.target, 1) * 100),
      auto,
    };
  });
  const fraction = DOZEN.reduce((sum, d, i) => sum + Math.min(categories[i].servings / d.target, 1), 0) / DOZEN.length;
  return { categories, pct: Math.round(fraction * 100), score: fraction * 100 };
}

export async function dozenForDay(date: string) {
  const next = addDays(date, 1);
  const [nutrition, minutes] = await Promise.all([nutritionByDay(date, next), activityMinutesByDay(date, next)]);
  const n = nutrition.get(date);
  const activityMinutes = Math.round(minutes.get(date) ?? 0);
  const s = summarizeDozen(n?.servings ?? {}, activityMinutes);
  return {
    date,
    categories: s.categories,
    pct: s.pct,
    totalServings: round2(s.categories.reduce((a, c) => a + c.servings, 0)),
    mealCount: n?.mealCount ?? 0,
    proteinG: round1(n?.proteinG ?? 0),
    calories: Math.round(n?.calories ?? 0),
    carbsG: round1(n?.carbsG ?? 0),
    fatG: round1(n?.fatG ?? 0),
    fiberG: round1(n?.fiberG ?? 0),
    activityMinutes,
  };
}

/** Per local day Daily Dozen scores (0-100) for days with any food logged. */
export async function dozenScoresByDay(from: string, to: string) {
  const [nutrition, minutes] = await Promise.all([nutritionByDay(from, to), activityMinutesByDay(from, to)]);
  const out = new Map<string, number>();
  for (const [day, n] of nutrition) {
    if (n.mealCount > 0) out.set(day, summarizeDozen(n.servings, minutes.get(day) ?? 0).score);
  }
  return out;
}

/** Protein grams per local day, for days with protein logged. */
export async function proteinByDay(from: string, to: string) {
  const out = new Map<string, number>();
  for (const [day, n] of await nutritionByDay(from, to)) if (n.proteinG > 0) out.set(day, n.proteinG);
  return out;
}

/** Sleep hours per wake date. When several sources exist for a date, the longest wins. */
export async function sleepHoursByDay(from: string, to: string) {
  const out = new Map<string, number>();
  for (const [d, r] of await sleepByDay(from, to)) if (r.durationS) out.set(d, r.durationS / 3600);
  return out;
}

export const mean = (xs: Iterable<number>) => {
  const a = [...xs];
  return a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
};

// ---------- Goal progress ----------

export async function metricValue(
  metric: string,
  filter: GoalFilter,
  from: string,
  to: string,
): Promise<number | null> {
  switch (metric) {
    case "activity_minutes":
    case "activity_count":
    case "distance_km":
    case "zone2_minutes": {
      let acts = await activitiesBetween(from, to);
      if (metric === "zone2_minutes") acts = acts.filter(isZone2);
      if (filter.type) acts = acts.filter((a) => a.type === filter.type);
      if (filter.isCommute != null) acts = acts.filter((a) => a.isCommute === filter.isCommute);
      if (metric === "activity_count") return acts.length;
      if (metric === "distance_km") return round1(acts.reduce((s, a) => s + (a.distanceM ?? 0), 0) / 1000);
      return Math.round(acts.reduce((s, a) => s + (a.durationS ?? 0), 0) / 60);
    }
    case "sleep_avg_hours": {
      const m = mean((await sleepHoursByDay(from, to)).values());
      return m == null ? null : round1(m);
    }
    case "dozen_avg_pct": {
      const m = mean((await dozenScoresByDay(from, to)).values());
      return m == null ? null : Math.round(m);
    }
    case "protein_avg_g": {
      const m = mean((await proteinByDay(from, to)).values());
      return m == null ? null : Math.round(m);
    }
    case "metric_latest": {
      if (!filter.kind) return null;
      const [row] = await db
        .select({ value: schema.metrics.value })
        .from(schema.metrics)
        .where(eq(schema.metrics.kind, filter.kind))
        .orderBy(desc(schema.metrics.recordedAt))
        .limit(1);
      return row?.value ?? null;
    }
    default:
      return null;
  }
}

export type GoalProgress = {
  goal: GoalRow;
  /** Value so far in the period, null when there is no data yet. */
  current: number | null;
  target: number;
  /** current / target as a percentage (not capped). For at_most goals it is how much of the limit is used. */
  pct: number | null;
  /** at_least: current >= target. at_most: current <= target (true while there is no data). */
  met: boolean;
  period: { name: string; from: string; to: string };
};

/** Progress for one goal. `today` selects which period applies (default: now). `to` is exclusive. */
export async function goalProgress(goal: GoalRow, today: string = localDate()): Promise<GoalProgress> {
  const name = (["day", "week", "month"] as const).includes(goal.period as "day") ? (goal.period as "day" | "week" | "month") : "week";
  const range = periodRange(name, today);
  const current = await metricValue(goal.metric, (goal.filter ?? {}) as GoalFilter, range.from, range.to);
  const pct = current != null && goal.target > 0 ? Math.round((current / goal.target) * 100) : null;
  const met = goal.direction === "at_most" ? (current ?? 0) <= goal.target : current != null && current >= goal.target;
  return { goal, current, target: goal.target, pct, met, period: { name, ...range } };
}

export async function activeGoalProgress(today: string = localDate(), includeInactive = false) {
  const rows = await db
    .select()
    .from(schema.goals)
    .where(includeInactive ? undefined : eq(schema.goals.active, true))
    .orderBy(schema.goals.createdAt);
  return Promise.all(rows.map((g) => goalProgress(g, today)));
}
