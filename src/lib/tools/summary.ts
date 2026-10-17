import { z } from "zod";
import { and, asc, count, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { defineTool, isoDate } from "./registry";
import { addDays, localDate, startOfLocalDay, startOfWeek } from "@/lib/time";
import {
  activeGoalProgress,
  activitiesBetween,
  dozenForDay,
  dozenScoresByDay,
  mean,
  proteinByDay,
  sleepHoursByDay,
} from "@/lib/goals";

const stripRaw = <T extends { raw?: unknown }>(row: T) => ({ ...row, raw: undefined });
const round1 = (n: number) => Math.round(n * 10) / 10;

export const getDay = defineTool({
  name: "get_day",
  description:
    "Everything for one local day (default today): activities (each with setCount and climbCount), meals, the Daily Dozen result (same shape as daily_dozen), sleep rows for that wake-up date, metrics recorded that day, journal notes, and custom tracker entries (reading, water, poop...). Use this for 'what did I do/eat on X' and for the Today screen.",
  readOnly: true,
  input: z.object({ date: isoDate.optional().describe("Local day, default today") }),
  async run({ date: d }) {
    const date = d ?? localDate();
    const start = startOfLocalDay(date);
    const end = startOfLocalDay(addDays(date, 1));
    const [activities, meals, dozen, sleep, metrics, notes, entries] = await Promise.all([
      db
        .select()
        .from(schema.activities)
        .where(and(gte(schema.activities.startedAt, start), lt(schema.activities.startedAt, end)))
        .orderBy(asc(schema.activities.startedAt)),
      db
        .select()
        .from(schema.meals)
        .where(and(gte(schema.meals.eatenAt, start), lt(schema.meals.eatenAt, end)))
        .orderBy(asc(schema.meals.eatenAt)),
      dozenForDay(date),
      db.select().from(schema.sleep).where(eq(schema.sleep.date, date)).orderBy(desc(schema.sleep.createdAt)),
      db
        .select()
        .from(schema.metrics)
        .where(and(gte(schema.metrics.recordedAt, start), lt(schema.metrics.recordedAt, end)))
        .orderBy(asc(schema.metrics.recordedAt)),
      db
        .select()
        .from(schema.journal)
        .where(and(gte(schema.journal.at, start), lt(schema.journal.at, end)))
        .orderBy(asc(schema.journal.at)),
      db
        .select({
          entry: schema.trackerEntries,
          tracker: { key: schema.trackers.key, name: schema.trackers.name, kind: schema.trackers.kind, unit: schema.trackers.unit, icon: schema.trackers.icon },
        })
        .from(schema.trackerEntries)
        .innerJoin(schema.trackers, eq(schema.trackerEntries.trackerId, schema.trackers.id))
        .where(and(gte(schema.trackerEntries.at, start), lt(schema.trackerEntries.at, end)))
        .orderBy(asc(schema.trackerEntries.at)),
    ]);
    const ids = activities.map((a) => a.id);
    const setCounts = new Map<string, number>();
    const climbCounts = new Map<string, number>();
    if (ids.length) {
      const [s, c] = await Promise.all([
        db
          .select({ id: schema.sets.activityId, n: count() })
          .from(schema.sets)
          .where(inArray(schema.sets.activityId, ids))
          .groupBy(schema.sets.activityId),
        db
          .select({ id: schema.climbs.activityId, n: count() })
          .from(schema.climbs)
          .where(inArray(schema.climbs.activityId, ids))
          .groupBy(schema.climbs.activityId),
      ]);
      for (const r of s) setCounts.set(r.id, r.n);
      for (const r of c) climbCounts.set(r.id, r.n);
    }
    return {
      date,
      activities: activities.map((a) => ({
        ...stripRaw(a),
        setCount: setCounts.get(a.id) ?? 0,
        climbCount: climbCounts.get(a.id) ?? 0,
      })),
      meals: meals.map(stripRaw),
      dozen,
      sleep: sleep.map(stripRaw),
      metrics: metrics.map(stripRaw),
      notes,
      entries: entries.map((e) => ({ ...e.entry, tracker: e.tracker })),
    };
  },
});

// ---------- Weekly ----------

async function weekStats(weekStart: string) {
  const end = addDays(weekStart, 7);
  const [acts, sleepByDay, dozenByDay, proteinDays] = await Promise.all([
    activitiesBetween(weekStart, end),
    sleepHoursByDay(weekStart, end),
    dozenScoresByDay(weekStart, end),
    proteinByDay(weekStart, end),
  ]);
  const byType = new Map<string, { type: string; count: number; minutes: number; distanceKm: number }>();
  let commuteM = 0;
  for (const a of acts) {
    const t = byType.get(a.type) ?? { type: a.type, count: 0, minutes: 0, distanceKm: 0 };
    t.count += 1;
    t.minutes += (a.durationS ?? 0) / 60;
    t.distanceKm += (a.distanceM ?? 0) / 1000;
    byType.set(a.type, t);
    if (a.isCommute) commuteM += a.distanceM ?? 0;
  }
  const types = [...byType.values()]
    .map((t) => ({ ...t, minutes: Math.round(t.minutes), distanceKm: round1(t.distanceKm) }))
    .sort((a, b) => b.minutes - a.minutes);
  const sleepAvg = mean(sleepByDay.values());
  const dozenAvg = mean(dozenByDay.values());
  const proteinAvg = mean(proteinDays.values());
  return {
    weekStart,
    weekEnd: addDays(weekStart, 6),
    activity: {
      totalMinutes: types.reduce((s, t) => s + t.minutes, 0),
      totalCount: acts.length,
      byType: types,
      commuteKm: round1(commuteM / 1000),
      strengthSessions: byType.get("strength")?.count ?? 0,
    },
    sleep: { avgHours: sleepAvg == null ? null : round1(sleepAvg), nights: sleepByDay.size },
    dozen: { avgPct: dozenAvg == null ? null : Math.round(dozenAvg), daysLogged: dozenByDay.size },
    protein: { avgG: proteinAvg == null ? null : Math.round(proteinAvg), daysLogged: proteinDays.size },
  };
}

type WeekStats = Awaited<ReturnType<typeof weekStats>>;
const diff = (a: number | null, b: number | null) => (a == null || b == null ? null : round1(a - b));

export const getWeekSummary = defineTool({
  name: "get_week_summary",
  description:
    "Summary of one Mon-Sun week (default: current week; weekStart may be any date in the target week): { activity: { totalMinutes, totalCount, byType: [{type, count, minutes, distanceKm}], commuteKm, strengthSessions }, sleep: { avgHours, nights }, dozen: { avgPct, daysLogged }, protein: { avgG, daysLogged }, goals: progress for active goals as of that week (same shape as list_goals), previous: the same stats for the prior week, change: this week minus previous week }. Averages cover only days with data; null means no data.",
  readOnly: true,
  input: z.object({ weekStart: isoDate.optional() }),
  async run({ weekStart }) {
    const today = localDate();
    const start = startOfWeek(weekStart ?? today);
    const prevStart = addDays(start, -7);
    const asOf = start === startOfWeek(today) ? today : addDays(start, 6);
    const [cur, prev, goals] = await Promise.all([weekStats(start), weekStats(prevStart), activeGoalProgress(asOf)]);
    const change = {
      totalMinutes: cur.activity.totalMinutes - prev.activity.totalMinutes,
      totalCount: cur.activity.totalCount - prev.activity.totalCount,
      commuteKm: round1(cur.activity.commuteKm - prev.activity.commuteKm),
      strengthSessions: cur.activity.strengthSessions - prev.activity.strengthSessions,
      sleepAvgHours: diff(cur.sleep.avgHours, prev.sleep.avgHours),
      dozenAvgPct: diff(cur.dozen.avgPct, prev.dozen.avgPct),
      proteinAvgG: diff(cur.protein.avgG, prev.protein.avgG),
    };
    return { ...cur, goals, previous: prev as WeekStats, change };
  },
});

// ---------- Trends ----------

const BUILTIN = ["sleep_hours", "resting_hr", "hrv", "weight", "activity_minutes", "dozen_pct", "protein_g"] as const;

export const getTrends = defineTool({
  name: "get_trends",
  description:
    "Weekly (Mon-Sun) trend of one metric over the last N weeks, oldest first: { metric, unit, agg, weeks: [{ weekStart, value, n }] } where n is the number of data points and value is null for weeks without data. Built-in metrics: sleep_hours (avg per night), resting_hr (bpm), hrv (ms), weight (kg), activity_minutes (weekly total), dozen_pct (avg Daily Dozen score 0-100), protein_g (avg per day). Any other string is treated as a metrics.kind (e.g. vo2max, steps, b12). agg is 'avg' or 'sum'; defaults to sum for activity_minutes and avg otherwise.",
  readOnly: true,
  input: z.object({
    metric: z.string().min(1).describe(`One of ${BUILTIN.join(", ")}, or any metrics.kind`),
    weeks: z.number().int().min(1).max(52).default(8),
    agg: z.enum(["avg", "sum"]).optional(),
  }),
  async run(i) {
    const metric = i.metric.trim().toLowerCase().replace(/[\s-]+/g, "_");
    const thisWeek = startOfWeek(localDate());
    const first = addDays(thisWeek, -7 * (i.weeks - 1));
    const end = addDays(thisWeek, 7);
    const agg = i.agg ?? (metric === "activity_minutes" ? "sum" : "avg");
    let unit: string | null = null;
    const points: { day: string; value: number }[] = [];

    const metricPoints = async (kind: string) => {
      const rows = await db
        .select()
        .from(schema.metrics)
        .where(
          and(
            eq(schema.metrics.kind, kind),
            gte(schema.metrics.recordedAt, startOfLocalDay(first)),
            lt(schema.metrics.recordedAt, startOfLocalDay(end)),
          ),
        );
      for (const r of rows) {
        points.push({ day: localDate(r.recordedAt), value: r.value });
        unit = unit ?? r.unit;
      }
    };

    if (metric === "sleep_hours") {
      unit = "h";
      for (const [day, v] of await sleepHoursByDay(first, end)) points.push({ day, value: v });
    } else if (metric === "activity_minutes") {
      unit = "min";
      for (const a of await activitiesBetween(first, end)) {
        points.push({ day: localDate(a.startedAt), value: (a.durationS ?? 0) / 60 });
      }
    } else if (metric === "dozen_pct") {
      unit = "%";
      for (const [day, v] of await dozenScoresByDay(first, end)) points.push({ day, value: v });
    } else if (metric === "protein_g") {
      unit = "g";
      for (const [day, v] of await proteinByDay(first, end)) points.push({ day, value: v });
    } else {
      await metricPoints(metric);
      // Garmin sleep rows carry resting HR and HRV; use them when no metric points exist.
      if (!points.length && (metric === "resting_hr" || metric === "hrv")) {
        const col = metric === "hrv" ? schema.sleep.avgHrv : schema.sleep.restingHr;
        const rows = await db
          .select({ date: schema.sleep.date, v: col })
          .from(schema.sleep)
          .where(and(gte(schema.sleep.date, first), lt(schema.sleep.date, end), sql`${col} is not null`));
        for (const r of rows) points.push({ day: r.date, value: Number(r.v) });
        unit = metric === "hrv" ? "ms" : "bpm";
      }
    }

    const buckets = new Map<string, number[]>();
    for (const p of points) {
      const w = startOfWeek(p.day);
      buckets.set(w, [...(buckets.get(w) ?? []), p.value]);
    }
    const weeks = Array.from({ length: i.weeks }, (_, k) => {
      const weekStart = addDays(first, 7 * k);
      const vals = buckets.get(weekStart) ?? [];
      const value = vals.length ? (agg === "sum" ? vals.reduce((a, b) => a + b, 0) : vals.reduce((a, b) => a + b, 0) / vals.length) : null;
      return { weekStart, value: value == null ? null : Math.round(value * 10) / 10, n: vals.length };
    });
    return { metric, unit, agg, weeks };
  },
});

export default [getDay, getWeekSummary, getTrends];
