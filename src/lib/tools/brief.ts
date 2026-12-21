import { z } from "zod";
import { and, desc, eq, gte, inArray, lt, ne, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { DOZEN } from "@/lib/dozen";
import { isZone2, nutritionByDay } from "@/lib/goals";
import { addDays, localDate, startOfLocalDay, startOfWeek } from "@/lib/time";
import { defineTool, isoDate, type ToolContext } from "./registry";
import { getWeekPlan } from "./goals";
import { INTERVAL_TITLE } from "@/lib/plan";
import { getWeekSummary } from "./summary";
import { climbingSummary } from "./climbing";
import { pickSleep } from "@/lib/sleep";
import { readinessFor } from "./readiness";
import { refreshGarmin } from "@/lib/garmin-refresh";

// Morning brief and weekly review. Both are read-only compositions over data
// that already exists. Every judgement below is a plain rule written out in the
// comments next to it, so the output can be explained and nothing pretends to
// be more precise than the inputs. Nothing here counts consecutive days.

const round1 = (n: number) => Math.round(n * 10) / 10;
const dayLabel = (d: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
const fmtMin = (m: number) => {
  const r = Math.round(m);
  if (r < 60) return `${r} min`;
  const h = Math.floor(r / 60);
  const rest = r % 60;
  return rest ? `${h} h ${rest} min` : `${h} h`;
};
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A session counts as hard when its logged effort (rpe, 1-10) is 7 or more. Unrated sessions are not guessed at. */
export const HARD_RPE = 7;
export { INTERVAL_TITLE };

// ---------- Shared pieces ----------

type ActRow = {
  id: string;
  type: string;
  title: string | null;
  startedAt: Date;
  durationS: number | null;
  distanceM: number | null;
  rpe: number | null;
  avgHr: number | null;
};

/** Finished activities in the local-date range [from, to). Live (in progress) sessions are left out. */
async function activitiesIn(from: string, to: string): Promise<ActRow[]> {
  return db
    .select({
      id: schema.activities.id,
      type: schema.activities.type,
      title: schema.activities.title,
      startedAt: schema.activities.startedAt,
      avgHr: schema.activities.avgHr,
      durationS: schema.activities.durationS,
      distanceM: schema.activities.distanceM,
      rpe: schema.activities.rpe,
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

const minutesOf = (a: ActRow) => (a.durationS ?? 0) / 60;
const isHard = (a: ActRow) => a.rpe != null && a.rpe >= HARD_RPE;
/** Hard cardio: a run or ride logged at rpe >= 7, or a run titled like an interval session. */
const isHardCardio = (a: ActRow) =>
  (["run", "ride"].includes(a.type) && isHard(a)) || (a.type === "run" && INTERVAL_TITLE.test(a.title ?? ""));

/** An unrated walk is everyday movement (often phone-detected), not a training session. */
const isEverydayWalk = (a: ActRow) => a.type === "walk" && a.rpe == null;

function loadWindow(all: ActRow[]) {
  const acts = all.filter((a) => !isEverydayWalk(a));
  const byType = new Map<string, { type: string; sessions: number; minutes: number }>();
  for (const a of acts) {
    const t = byType.get(a.type) ?? { type: a.type, sessions: 0, minutes: 0 };
    t.sessions += 1;
    t.minutes += minutesOf(a);
    byType.set(a.type, t);
  }
  return {
    sessions: acts.length,
    totalMinutes: Math.round(acts.reduce((s, a) => s + minutesOf(a), 0)),
    byType: [...byType.values()].map((t) => ({ ...t, minutes: Math.round(t.minutes) })).sort((a, b) => b.minutes - a.minutes),
    strengthSessions: acts.filter((a) => a.type === "strength").length,
    hardSessions: acts.filter(isHard).length,
    unratedSessions: acts.filter((a) => a.rpe == null && a.type !== "ride" && a.type !== "walk").length,
    everydayWalkMinutes: Math.round(all.filter(isEverydayWalk).reduce((s, a) => s + minutesOf(a), 0)),
  };
}

// ---------- Morning brief ----------

/** One value per local day for a recovery kind: metrics rows first, Garmin sleep rows fill the gaps. */
async function dailySeries(kind: "hrv" | "resting_hr", from: string, to: string) {
  const perDay = new Map<string, number[]>();
  const rows = await db
    .select({ at: schema.metrics.recordedAt, value: schema.metrics.value })
    .from(schema.metrics)
    .where(
      and(
        eq(schema.metrics.kind, kind),
        gte(schema.metrics.recordedAt, startOfLocalDay(from)),
        lt(schema.metrics.recordedAt, startOfLocalDay(to)),
      ),
    );
  for (const r of rows) {
    const d = localDate(r.at);
    perDay.set(d, [...(perDay.get(d) ?? []), r.value]);
  }
  const out = new Map<string, number>();
  for (const [d, v] of perDay) out.set(d, v.reduce((a, b) => a + b, 0) / v.length);
  const col = kind === "hrv" ? schema.sleep.avgHrv : schema.sleep.restingHr;
  const sleepRows = await db
    .select({ date: schema.sleep.date, v: col })
    .from(schema.sleep)
    .where(and(gte(schema.sleep.date, from), lt(schema.sleep.date, to), sql`${col} is not null`));
  for (const r of sleepRows) if (!out.has(r.date)) out.set(r.date, Number(r.v));
  return out;
}

/** The baseline needs at least this many days of readings in the 14 days before the latest one. */
const MIN_BASELINE_DAYS = 5;
/** HRV more than 10% under your own 14-day mean reads as low. A rough band, not Garmin's own. */
const HRV_LOW_PCT = -10;
/** Resting HR 5 bpm or more over your own 14-day mean reads as elevated. */
const RHR_HIGH_BPM = 5;

export async function recoverySignal(kind: "hrv" | "resting_hr", date: string) {
  const series = await dailySeries(kind, addDays(date, -18), addDays(date, 1));
  // "Latest" is the most recent reading from the last 3 days (today included).
  const latestDay = [...series.keys()].filter((d) => d >= addDays(date, -3) && d <= date).sort().pop();
  if (!latestDay) return null;
  const latest = series.get(latestDay)!;
  const base = [...series].filter(([d]) => d >= addDays(latestDay, -14) && d < latestDay).map(([, v]) => v);
  const unit = kind === "hrv" ? "ms" : "bpm";
  if (base.length < MIN_BASELINE_DAYS) {
    return { kind, unit, latest: { value: round1(latest), date: latestDay }, baseline: null, delta: null, deltaPct: null, status: "no_baseline" as const, lowDays: 0 };
  }
  const mean = base.reduce((a, b) => a + b, 0) / base.length;
  const delta = latest - mean;
  const deltaPct = (delta / mean) * 100;
  let status: "below" | "elevated" | "in_range" | "above" | "lower";
  if (kind === "hrv") status = deltaPct <= HRV_LOW_PCT ? "below" : deltaPct >= -HRV_LOW_PCT ? "above" : "in_range";
  else status = delta >= RHR_HIGH_BPM ? "elevated" : delta <= -RHR_HIGH_BPM ? "lower" : "in_range";
  // Days among the last 3 (today included) that sit under the HRV band. 2 or more means a pattern, not a blip.
  const lowDays =
    kind === "hrv"
      ? [0, 1, 2].filter((k) => {
          const v = series.get(addDays(date, -k));
          return v != null && ((v - mean) / mean) * 100 <= HRV_LOW_PCT;
        }).length
      : 0;
  return {
    kind,
    unit,
    latest: { value: round1(latest), date: latestDay },
    baseline: { mean: round1(mean), n: base.length },
    delta: round1(delta),
    deltaPct: Math.round(deltaPct),
    status,
    lowDays,
  };
}

async function sleepFor(date: string) {
  const rows = await db.select().from(schema.sleep).where(eq(schema.sleep.date, date)).orderBy(desc(schema.sleep.createdAt));
  // Watch first, then phone, then what the user told the assistant (see lib/sleep).
  const row = pickSleep(rows);
  if (!row) return null;
  const hours = row.durationS ? round1(row.durationS / 3600) : null;
  // poor: under 6 h or rested 1-2 of 5. short: 6 to under 7 h. ok: otherwise. unknown: nothing to judge by.
  const poor = (hours != null && hours < 6) || (row.quality != null && row.quality <= 2);
  const short = hours != null && hours < 7;
  const status = hours == null && row.quality == null ? ("unknown" as const) : poor ? ("poor" as const) : short ? ("short" as const) : ("ok" as const);
  return { date: row.date, hours, quality: row.quality, score: row.score, source: row.source, status };
}

type PlanItemLite = { id: string; type: string; title: string; minutes: number | null; done: boolean };

/** How demanding a planned item is: intervals 3, strength and climbing 2, everything else 1. */
function demand(it: PlanItemLite) {
  if (it.type === "run" && INTERVAL_TITLE.test(it.title)) return 3;
  if (it.type === "strength" || it.type === "climb") return 2;
  return 1;
}

type Level = "go" | "ease" | "recover" | "unknown";

function suggestion(level: Level, strain: number, open: PlanItemLite[], allItems: number): string {
  if (allItems > 0 && open.length === 0) return "Today's plan is already done. Anything more can be easy.";
  const top = [...open].sort((a, b) => demand(b) - demand(a))[0];
  const kind = !top ? "none" : demand(top) === 3 ? "interval" : top.type === "strength" ? "strength" : top.type === "climb" ? "climb" : "other";
  if (level === "recover") {
    return {
      interval: "Swap the intervals for an easy zone 2 spin or a walk.",
      strength: "Swap strength for mobility today.",
      climb: "Swap bouldering for mobility or an easy walk today.",
      other: "Keep it very easy, or rest.",
      none: "Nothing planned. Keep it that way, or take an easy walk.",
    }[kind];
  }
  if (level === "ease") {
    return {
      interval: "Keep the interval run easy today: steady zone 2 instead of the 4 x 4.",
      strength: "Keep strength lighter today: stay 3 or more reps from failure and skip the last set of each lift.",
      climb: "Keep bouldering to moderate grades today and stop while you are still fresh.",
      other: "Go as planned and keep it conversational.",
      none: "Nothing planned. Keep today light.",
    }[kind];
  }
  if (level === "unknown") {
    return kind === "none"
      ? "Nothing planned today."
      : "There is not enough recovery data to adjust anything, so follow the plan and let how you feel decide.";
  }
  if (kind === "none") return "Nothing planned today. A walk or an easy spin is plenty.";
  return strain >= 1 && demand(top) >= 2 ? "Go as planned. If the warm-up feels flat, trim a set or two." : "Go as planned.";
}

// Daily Dozen food ideas, one line each (plant-based, matches the protocol).
const FOOD_IDEAS: Record<string, string> = {
  beans: "chickpeas or lentils in a salad or soup",
  berries: "a handful of frozen berries in your oats",
  other_fruits: "an apple or banana with lunch",
  cruciferous: "steamed broccoli or shredded cabbage with dinner",
  greens: "a big handful of spinach stirred into whatever is hot",
  other_vegetables: "roasted peppers, carrots or courgette on the side",
  flaxseeds: "a tablespoon of ground flax in porridge or a smoothie",
  nuts_seeds: "a small handful of walnuts, or nut butter on toast",
  herbs_spices: "turmeric with black pepper in a curry or scramble",
  whole_grains: "oats, brown rice or wholemeal bread instead of the refined version",
  beverages: "a glass of water or green tea with each meal",
};

async function nutritionNudge(date: string) {
  const from = addDays(date, -7);
  const byDay = await nutritionByDay(from, date);
  const days = [...byDay.values()].filter((d) => d.mealCount > 0);
  if (days.length < 2) return { daysLogged: days.length, top: [] as { key: string; label: string; avgPct: number; daysMissed: number; idea: string }[] };
  const foods = DOZEN.filter((d) => d.key !== "exercise");
  const scored = foods.map((d) => {
    const fractions = days.map((n) => Math.min((n.servings[d.key] ?? 0) / d.target, 1));
    return {
      key: d.key as string,
      label: d.label as string,
      // Average share of the daily target reached, over days with food logged.
      avgPct: Math.round((fractions.reduce((a, b) => a + b, 0) / fractions.length) * 100),
      // Days that ended under the target.
      daysMissed: fractions.filter((f) => f < 1).length,
      idea: FOOD_IDEAS[d.key],
    };
  });
  // Lowest average first, then the one missed on more days.
  scored.sort((a, b) => a.avgPct - b.avgPct || b.daysMissed - a.daysMissed);
  return { daysLogged: days.length, top: scored.filter((s) => s.avgPct < 100).slice(0, 2) };
}

export const morningBrief = defineTool({
  name: "morning_brief",
  description:
    "A calm morning read for a date (default today): { sleep (last night, or null with a prompt to log it), recovery: { hrv, restingHr } latest vs the 14-day baseline, load: { last3Days, last7Days } (minutes by type, strength sessions, hard sessions = rpe >= 7; the days BEFORE the date), plan (today's planned items and done state), readiness: { level go|ease|recover|unknown, suggestion, reasons, missing }, nutrition: { top two Daily Dozen categories under target over the last 7 days, each with a food idea }, text }. `text` is a 3-5 line summary to show or read out. Missing data is reported, never guessed: with no recovery data the suggestion defaults to the plan. Sleep is often missing: log it with log_sleep when the user says how they slept.",
  readOnly: true,
  input: z.object({ date: isoDate.optional().describe("Local day, default today") }),
  async run(i, ctx: ToolContext) {
    const date = i.date ?? localDate();
    // Last night's Garmin data lands after the 05:00 cron; ask for a fresh pull for next time
    if (date === localDate()) await refreshGarmin();
    const [sleep, hrv, rhr, acts, plan, nudge, score] = await Promise.all([
      sleepFor(date),
      recoverySignal("hrv", date),
      recoverySignal("resting_hr", date),
      activitiesIn(addDays(date, -7), date),
      getWeekPlan.run({ weekStart: date }, ctx),
      nutritionNudge(date),
      readinessFor(date),
    ]);

    const last7 = loadWindow(acts);
    const last3 = loadWindow(acts.filter((a) => localDate(a.startedAt) >= addDays(date, -3)));
    const todayPlan = plan.days.find((d) => d.date === date);
    const items: PlanItemLite[] = (todayPlan?.items ?? []).map((it) => ({ id: it.id, type: it.type, title: it.title, minutes: it.minutes, done: it.done }));
    const open = items.filter((it) => !it.done);

    // Readiness. Strain points, each from one visible signal:
    //   sleep: poor +2, short +1
    //   HRV: under the band today +1, under it on 2 or more of the last 3 days +2
    //   resting HR: elevated +1
    //   load: 2 hard sessions in the last 3 days +1, 3 or more +2
    // 0-1 points: go (the text says how to trim at 1). 2: ease. 3 or more: recover.
    // The protocol's own rule (docs/research/protocol.md): 3+ days of poor HRV and sleep means swap intervals for zone 2.
    // With none of sleep, HRV or resting HR (against a baseline) available, the level is unknown and the plan stands.
    const reasons: string[] = [];
    const missing: string[] = [];
    let strain = 0;
    let signals = 0;
    if (!sleep || sleep.status === "unknown") missing.push("sleep");
    else {
      signals++;
      if (sleep.status === "poor") {
        strain += 2;
        reasons.push("Short or poor sleep");
      } else if (sleep.status === "short") {
        strain += 1;
        reasons.push("Sleep a little under 7 h");
      }
    }
    if (!hrv || hrv.status === "no_baseline") missing.push(hrv ? "hrv baseline (needs a few more days of readings)" : "hrv");
    else {
      signals++;
      if (hrv.status === "below") {
        strain += hrv.lowDays >= 2 ? 2 : 1;
        reasons.push(hrv.lowDays >= 2 ? "HRV under your range on several of the last 3 days" : "HRV under your range today");
      }
    }
    if (!rhr || rhr.status === "no_baseline") missing.push(rhr ? "resting hr baseline (needs a few more days of readings)" : "resting hr");
    else {
      signals++;
      if (rhr.status === "elevated") {
        strain += 1;
        reasons.push("Resting HR above your usual");
      }
    }
    if (last3.hardSessions >= 2) {
      strain += last3.hardSessions >= 3 ? 2 : 1;
      reasons.push(`${plural(last3.hardSessions, "hard session")} in the last 3 days`);
    }
    const level: Level = signals === 0 ? "unknown" : strain >= 3 ? "recover" : strain === 2 ? "ease" : "go";
    const suggest = suggestion(level, strain, open, items.length);

    // Text: 3-5 short lines.
    const lines: string[] = [];
    if (sleep && sleep.status !== "unknown") {
      const bits = [sleep.hours != null ? `${sleep.hours} h` : null, sleep.quality != null ? `rested ${sleep.quality}/5` : null, sleep.score != null ? `score ${sleep.score}` : null].filter(Boolean);
      lines.push(`Sleep: ${bits.join(", ")}.`);
    } else {
      lines.push("Sleep: not logged for last night. Tell the assistant how you slept and it will log it.");
    }
    lines.push(...score.text.split("\n"));
    const rec: string[] = [];
    const phrase = (s: NonNullable<typeof hrv>, label: string, word: Record<string, string>) =>
      s.baseline && s.deltaPct != null
        ? `${label} ${s.latest.value} ${s.unit} (${word[s.status] ?? "in line with"} your 14-day baseline of ${s.baseline.mean})`
        : `${label} ${s.latest.value} ${s.unit} (no baseline yet)`;
    if (hrv) rec.push(phrase(hrv, "HRV", { below: `${Math.abs(hrv.deltaPct ?? 0)}% under`, above: `${hrv.deltaPct}% over`, in_range: "in line with" }));
    if (rhr) rec.push(phrase(rhr, "Resting HR", { elevated: `${rhr.delta} bpm over`, lower: `${Math.abs(rhr.delta ?? 0)} bpm under`, in_range: "in line with" }));
    if (rec.length) lines.push(`${rec.join(". ")}.`);
    lines.push(
      `Before today: 3 days ${last3.sessions ? `${fmtMin(last3.totalMinutes)}, ${plural(last3.hardSessions, "hard session")}` : "nothing logged"}; last 7 days ${
        last7.sessions ? `${fmtMin(last7.totalMinutes)}, ${last7.strengthSessions} strength, ${last7.hardSessions} hard` : "nothing logged"
      }.`,
    );
    lines.push(`Today: ${open.length ? open.map((it) => it.title).join(", ") + ". " : ""}${suggest}`);
    if (plan.suggestions.length) lines.push(`This week: ${plan.suggestions.map((x) => x.text).join(" ")}`);
    if (nudge.top.length) {
      lines.push(`Food lately: ${nudge.top.map((t) => `${t.label.toLowerCase()} ran low, try ${t.idea}`).join(". ")}.`);
    }

    return {
      date,
      sleep,
      sleepPrompt: sleep && sleep.status !== "unknown" ? null : "No sleep logged for last night. You can log it by telling the assistant, or with the Log sleep button.",
      recovery: { hrv, restingHr: rhr },
      load: { last3Days: last3, last7Days: last7, window: { from: addDays(date, -7), to: date, note: "The days before the date, today excluded." } },
      plan: { items, open: open.length, suggestions: plan.suggestions },
      readiness: { level, strain, suggestion: suggest, reasons, missing },
      score,
      nutrition: nudge,
      text: lines.join("\n"),
    };
  },
});

export type MorningBrief = Awaited<ReturnType<typeof morningBrief.run>>;

// ---------- Weekly review ----------

const e1rmSql = sql<number>`max(case when ${schema.sets.reps} <= 1 then ${schema.sets.weightKg} else ${schema.sets.weightKg} * (1 + ${schema.sets.reps}::real / 30) end)`;
const loaded = and(
  eq(schema.sets.isWarmup, false),
  eq(schema.sets.completed, true),
  sql`${schema.sets.weightKg} > 0`,
  sql`${schema.sets.reps} > 0`,
);

async function bestMoments(start: string, end: string, acts: ActRow[], ctx: ToolContext) {
  const inWeek = and(gte(schema.activities.startedAt, startOfLocalDay(start)), lt(schema.activities.startedAt, startOfLocalDay(end)));
  const [heaviest] = await db
    .select({ name: schema.exercises.name, weightKg: schema.sets.weightKg, reps: schema.sets.reps, at: schema.activities.startedAt })
    .from(schema.sets)
    .innerJoin(schema.activities, eq(schema.sets.activityId, schema.activities.id))
    .innerJoin(schema.exercises, eq(schema.sets.exerciseId, schema.exercises.id))
    .where(and(inWeek, loaded))
    .orderBy(desc(schema.sets.weightKg), desc(schema.sets.reps))
    .limit(1);

  // Estimated 1RM (Epley) this week against the best before the week, same exercise.
  const week = await db
    .select({ id: schema.exercises.id, name: schema.exercises.name, e1rm: e1rmSql })
    .from(schema.sets)
    .innerJoin(schema.activities, eq(schema.sets.activityId, schema.activities.id))
    .innerJoin(schema.exercises, eq(schema.sets.exerciseId, schema.exercises.id))
    .where(and(inWeek, loaded))
    .groupBy(schema.exercises.id, schema.exercises.name);
  const prior = week.length
    ? await db
        .select({ id: schema.sets.exerciseId, e1rm: e1rmSql })
        .from(schema.sets)
        .innerJoin(schema.activities, eq(schema.sets.activityId, schema.activities.id))
        .where(and(lt(schema.activities.startedAt, startOfLocalDay(start)), loaded, inArray(schema.sets.exerciseId, week.map((w) => w.id))))
        .groupBy(schema.sets.exerciseId)
    : [];
  const priorBy = new Map(prior.map((p) => [p.id, Number(p.e1rm)]));
  const gains = week
    .map((w) => ({ name: w.name, now: Number(w.e1rm), before: priorBy.get(w.id) }))
    .filter((g) => g.before != null && g.now - g.before >= 1)
    .map((g) => ({ name: g.name, now: round1(g.now), before: round1(g.before!), gainKg: round1(g.now - g.before!) }))
    .sort((a, b) => b.gainKg - a.gainKg);

  const climb = await climbingSummary.run({ from: start, to: end }, ctx);
  const longestRun = acts
    .filter((a) => a.type === "run")
    .sort((a, b) => (b.distanceM ?? 0) - (a.distanceM ?? 0) || (b.durationS ?? 0) - (a.durationS ?? 0))[0];

  const moments: { kind: "heaviest_set" | "e1rm" | "climb" | "run"; label: string; detail: string }[] = [];
  if (heaviest?.weightKg) {
    moments.push({ kind: "heaviest_set", label: "Heaviest set", detail: `${heaviest.name}, ${round1(heaviest.weightKg)} kg x ${heaviest.reps}` });
  }
  if (gains[0]) {
    moments.push({ kind: "e1rm", label: "Estimated 1RM up", detail: `${gains[0].name}, ${gains[0].before} to ${gains[0].now} kg (+${gains[0].gainKg})` });
  }
  const b = climb.hardestSend.boulder;
  const r = climb.hardestSend.roped;
  if (b || r) {
    const parts = [b ? `${b.grade} boulder${b.flash ? " (flash)" : ""}` : null, r ? `${r.grade} roped${r.flash ? " (flash)" : ""}` : null].filter(Boolean);
    moments.push({ kind: "climb", label: "Hardest send", detail: parts.join(", ") });
  }
  if (longestRun && (longestRun.distanceM || longestRun.durationS)) {
    const km = longestRun.distanceM ? `${round1(longestRun.distanceM / 1000)} km` : null;
    const t = longestRun.durationS ? fmtMin(longestRun.durationS / 60) : null;
    moments.push({ kind: "run", label: "Longest run", detail: [km, t].filter(Boolean).join(", ") });
  }
  return moments;
}

export const weeklyReview = defineTool({
  name: "weekly_review",
  description:
    "Review of one Mon-Sun week (default: current week; weekStart may be any date in it): { days: planned vs done per weekday (items with status done|upcoming|not_done, plus unplanned extras), byType: planned vs done vs actual minutes per activity type, totals vs the previous week, goals: { met, notMet } (for a week still in progress notMet means still open), moments: best moments (heaviest set, biggest estimated 1RM gain, hardest climb sent, longest run), suggestions: one or two for the next stretch grounded in the protocol targets (zone 2 180-200 min, 1 interval session, 3 strength sessions, 7.5 h sleep, ~135 g protein, Daily Dozen ~80%), text }. `text` is a 3-5 line summary. Nothing is scored and no streaks are counted.",
  readOnly: true,
  input: z.object({ weekStart: isoDate.optional().describe("Any date in the target week, default today") }),
  async run(i, ctx: ToolContext) {
    const today = localDate();
    const start = startOfWeek(i.weekStart ?? today);
    const end = addDays(start, 7);
    const complete = addDays(start, 6) < today;
    const [summary, plan, acts] = await Promise.all([
      getWeekSummary.run({ weekStart: start }, ctx),
      getWeekPlan.run({ weekStart: start }, ctx),
      activitiesIn(start, end),
    ]);
    const moments = await bestMoments(start, end, acts, ctx);

    // Planned vs done per weekday. A planned item on a day that has not finished is "upcoming", never "not_done".
    const matched = new Set<string>();
    const days = plan.days.map((d) => {
      const items = d.items.map((it) => {
        if (it.activityId) matched.add(it.activityId);
        const status: "done" | "upcoming" | "not_done" = it.done ? "done" : d.date >= today ? "upcoming" : "not_done";
        return { id: it.id, title: it.title, type: it.type as string, minutes: it.minutes, status };
      });
      const extras = acts
        .filter((a) => localDate(a.startedAt) === d.date && !matched.has(a.id))
        .map((a) => ({ id: a.id, type: a.type as string, title: a.title, minutes: Math.round(minutesOf(a)) }));
      return { weekday: d.weekday, date: d.date, isToday: d.isToday, items, extras };
    });

    const typeMap = new Map<string, { type: string; planned: number; done: number; plannedMinutes: number; sessions: number; minutes: number }>();
    const slot = (type: string) => {
      const t = typeMap.get(type) ?? { type, planned: 0, done: 0, plannedMinutes: 0, sessions: 0, minutes: 0 };
      typeMap.set(type, t);
      return t;
    };
    for (const d of days) {
      for (const it of d.items) {
        const t = slot(it.type);
        t.planned += 1;
        t.plannedMinutes += it.minutes ?? 0;
        if (it.status === "done") t.done += 1;
      }
    }
    for (const a of acts) {
      const t = slot(a.type);
      t.sessions += 1;
      t.minutes += Math.round(minutesOf(a));
    }
    const byType = [...typeMap.values()].sort((a, b) => b.planned - a.planned || b.minutes - a.minutes);
    const allItems = days.flatMap((d) => d.items);
    const planned = { items: allItems.length, done: allItems.filter((x) => x.status === "done").length, upcoming: allItems.filter((x) => x.status === "upcoming").length };

    const totals = {
      minutes: summary.activity.totalMinutes,
      sessions: summary.activity.totalCount,
      strengthSessions: summary.activity.strengthSessions,
      commuteKm: summary.activity.commuteKm,
      sleepAvgHours: summary.sleep.avgHours,
      sleepNights: summary.sleep.nights,
      dozenAvgPct: summary.dozen.avgPct,
      proteinAvgG: summary.protein.avgG,
      previous: {
        minutes: summary.previous.activity.totalMinutes,
        sessions: summary.previous.activity.totalCount,
        strengthSessions: summary.previous.activity.strengthSessions,
        sleepAvgHours: summary.previous.sleep.avgHours,
        dozenAvgPct: summary.previous.dozen.avgPct,
        proteinAvgG: summary.previous.protein.avgG,
      },
      change: summary.change,
    };

    const goalRows = summary.goals.map((g) => ({
      id: g.goal.id,
      title: g.goal.title,
      current: g.current,
      target: g.target,
      unit: g.goal.unit,
      direction: g.goal.direction,
      pct: g.pct,
      met: g.met,
    }));
    const goals = { inProgress: !complete, met: goalRows.filter((g) => g.met), notMet: goalRows.filter((g) => !g.met) };

    // Suggestions: each rule below is checked against the week's numbers and the protocol targets in
    // docs/research/protocol.md. The two with the lowest priority number are kept (1 is the most important):
    //   1 strength under 2 sessions (the minimum; target 3)
    //   2 zone 2 under 150 min (floor; target 180-200), counting run/ride/walk/hike minutes minus hard sessions
    //   2 sleep average under 7 h over 3 or more logged nights (target 7.5 h average, 7 h minimum)
    //   3 no interval session (target 1 a week, 4 x 4 min)
    //   4 zone 2 150-179 min
    //   4 protein average under 120 g over 3 or more days (target ~135 g, range 120-165)
    //   5 Daily Dozen average under 70% (target ~80%)
    //   5 exactly 2 strength sessions (3 leaves room for volume)
    //   6 fewer than 3 sleep nights logged (Garmin rarely records it, so ask the assistant to log it)
    //   6 no bouldering (target 1-2 a week)
    //   7 under 15 min mobility (target 15 min a week)
    // The horizon is wording only: a week still in progress talks about the days left plus next week.
    const when = complete ? "next week" : "the rest of this week and next";
    const zone2 = Math.round(acts.filter((a) => isZone2({ type: a.type, avgHr: a.avgHr }) && !isHard(a) && !isHardCardio(a)).reduce((s, a) => s + minutesOf(a), 0));
    const hardCardio = acts.filter(isHardCardio).length;
    const climbSessions = acts.filter((a) => a.type === "climb").length;
    const mobilityMin = Math.round(acts.filter((a) => a.type === "mobility" || a.type === "yoga").reduce((s, a) => s + minutesOf(a), 0));
    const cand: { p: number; text: string }[] = [];
    if (totals.strengthSessions < 2) cand.push({ p: 1, text: `Strength was ${totals.strengthSessions} of 3 sessions. Aim for 2 to 3 ${when}, and put the first early in the week.` });
    else if (totals.strengthSessions === 2) cand.push({ p: 5, text: `A third strength session ${when} would add room for volume.` });
    if (zone2 < 150) cand.push({ p: 2, text: `Easy aerobic time was ${zone2} min against a 180 to 200 target (150 floor). The commute rides and an easy Sunday run cover most of it. Slow down on hills.` });
    else if (zone2 < 180) cand.push({ p: 4, text: `Easy aerobic time was ${zone2} min, close to the 180 to 200 target. One more easy run or longer ride closes it.` });
    if (totals.sleepAvgHours != null && totals.sleepNights >= 3 && totals.sleepAvgHours < 7) {
      cand.push({ p: 2, text: `Sleep averaged ${totals.sleepAvgHours} h over ${totals.sleepNights} logged nights. The target is 7.5 h on average, 7 h at least. An earlier wind-down helps most.` });
    }
    if (hardCardio === 0) cand.push({ p: 3, text: `No interval session ${complete ? "this week" : "yet"}. One 4 x 4 min run is enough, 24 to 72 h after leg day.` });
    if (totals.proteinAvgG != null && summary.protein.daysLogged >= 3 && totals.proteinAvgG < 120) {
      cand.push({ p: 4, text: `Protein averaged ${totals.proteinAvgG} g/day against about 135 g. Tofu, tempeh, lentils or a soy yoghurt at each meal closes the gap.` });
    }
    if (totals.dozenAvgPct != null && summary.dozen.daysLogged >= 3 && totals.dozenAvgPct < 70) {
      cand.push({ p: 5, text: `Daily Dozen averaged ${totals.dozenAvgPct}% against about 80%. The morning brief names the two categories that run lowest.` });
    }
    if (totals.sleepNights < 3) cand.push({ p: 6, text: `Only ${plural(totals.sleepNights, "night")} of sleep logged. Tell the assistant how you slept each morning and the trend fills in.` });
    if (climbSessions === 0) cand.push({ p: 6, text: `No bouldering this week. One or two sessions a week suits the plan.` });
    if (mobilityMin < 15) cand.push({ p: 7, text: `Mobility was ${mobilityMin} min. 15 min across the week is enough, hips and shoulders first.` });
    const suggestions = cand.sort((a, b) => a.p - b.p).slice(0, 2).map((c) => c.text);
    if (!suggestions.length) suggestions.push(`The week lines up with the targets. Repeat it ${when}.`);

    // Text, at most 5 lines.
    const lines: string[] = [];
    const diff = totals.change.totalMinutes;
    lines.push(
      `Week of ${dayLabel(start)}: ${fmtMin(totals.minutes)} across ${plural(totals.sessions, "session")}${
        totals.previous.minutes || totals.minutes ? ` (${diff === 0 ? "same as the week before" : `${diff > 0 ? "+" : "-"}${fmtMin(Math.abs(diff))} vs the week before`})` : ""
      }.`,
    );
    if (planned.items) {
      lines.push(`Plan: ${planned.done} of ${planned.items} planned sessions done${planned.upcoming ? `, ${planned.upcoming} still ahead` : ""}.`);
    }
    if (goals.met.length || goals.notMet.length) {
      const unitOf = (g: (typeof goalRows)[number]) => (g.unit ? ` ${g.target === 1 ? g.unit.replace(/s$/, "") : g.unit}` : "");
      const fmt = (g: (typeof goalRows)[number]) => `${g.title}${g.current != null ? ` (${round1(g.current)} of ${g.target}${unitOf(g)})` : ""}`;
      const shown = goals.notMet.slice(0, 2).map(fmt);
      if (goals.notMet.length > 2) shown.push(`${goals.notMet.length - 2} more`);
      const parts = [
        goals.met.length ? `met ${plural(goals.met.length, "goal")}` : null,
        goals.notMet.length ? `${complete ? "not met" : "still open"} ${shown.join(", ")}` : null,
      ].filter(Boolean);
      lines.push(`Goals: ${parts.join("; ")}.`);
    }
    if (moments.length) lines.push(`Highlights: ${moments.map((m) => `${m.label.toLowerCase()} ${m.detail}`).join("; ")}.`);
    lines.push(`Next: ${suggestions.join(" ")}`);

    return {
      weekStart: start,
      weekEnd: addDays(start, 6),
      complete,
      planned,
      days,
      byType,
      totals,
      goals,
      moments,
      snapshot: { zone2Minutes: zone2, hardCardioSessions: hardCardio, climbSessions, mobilityMinutes: mobilityMin },
      suggestions,
      text: lines.slice(0, 5).join("\n"),
    };
  },
});

export type WeeklyReview = Awaited<ReturnType<typeof weeklyReview.run>>;

export default [morningBrief, weeklyReview];
