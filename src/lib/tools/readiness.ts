import { z } from "zod";
import { and, desc, eq, gte, inArray, lt, ne } from "drizzle-orm";
import { db, schema } from "@/db";
import { sleepByDay, type SleepRow } from "@/lib/sleep";
import { addDays, localDate, startOfLocalDay, TZ } from "@/lib/time";
import { collapseOverlaps } from "@/lib/plan";
import { defineTool, isoDate } from "./registry";
import { INTERVAL_TITLE, recoverySignal } from "./brief";

// Readiness: one 0-100 recovery score for the day, plus a modelled energy curve.
//
// The score is a weighted mean of whichever inputs exist, each scored 0-100 against the user's own
// recent baseline. Missing inputs are left out and the weights renormalised, and `coverage`
// says how much of the full picture the score stands on, so a thin score looks thin.
// Every mapping is a straight line between two anchor points written next to it.
//
// Grounding (docs/research for detail):
//  - HRV vs own baseline is the best single daily recovery marker (Plews 2013, Kiviniemi 2007).
//  - Resting HR a few bpm over baseline tracks fatigue and illness (Buchheit 2014).
//  - Sleep regularity predicts mortality more strongly than duration (Windred 2024, UK Biobank).
//  - Accumulated sleep debt degrades cognition even when one night looks fine (Van Dongen 2003).
//  - Training load as session-RPE x minutes (Foster 2001).
//
// The energy curve is a schedule derived from wake time and sleep debt, after the two-process
// model of sleep regulation (Borbely 1982): sleep inertia after waking, a morning peak, the
// post-lunch circadian dip, a late-afternoon high when core temperature (and physical
// performance) peaks, then the wind-down before habitual bedtime. It is a model, not a measurement.

/** Nightly sleep need: the target of the active sleep-average goal, else 8 h (middle of the 7-9 h adult range). */
async function sleepNeedHours() {
  const [g] = await db
    .select({ target: schema.goals.target })
    .from(schema.goals)
    .where(and(eq(schema.goals.metric, "sleep_avg_hours"), eq(schema.goals.active, true)))
    .limit(1);
  return g?.target && g.target >= 6 && g.target <= 10 ? g.target : 8;
}

const WEIGHTS = { hrv: 0.25, sleep: 0.25, restingHr: 0.15, sleepDebt: 0.15, regularity: 0.1, load: 0.1 } as const;
type Key = keyof typeof WEIGHTS;

/**
 * RPE-equivalent (0-10) assumed for a session with no rating. Interval-titled runs count as hard, like the brief does.
 * An unrated walk is everyday movement, not training, so it adds no load (a rated walk still counts).
 */
const DEFAULT_RPE: Record<string, number> = {
  walk: 0, yoga: 2, mobility: 2, hike: 3, ride: 3, run: 5, swim: 5, sport: 5, strength: 6, climb: 6, other: 4,
};

const ASSUMED_SESSION_MIN = 60;

const clamp = (n: number) => Math.max(0, Math.min(100, n));
/** Straight line: `at0` scores 0, `at100` scores 100, clamped outside. */
const line = (x: number, at0: number, at100: number) => clamp(((x - at0) / (at100 - at0)) * 100);
const round1 = (n: number) => Math.round(n * 10) / 10;
const median = (xs: number[]) => {
  const a = [...xs].sort((x, y) => x - y);
  return a.length ? (a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2) : null;
};
const sd = (xs: number[]) => {
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length);
};

/** Minutes since local midnight for an instant. */
function localMinutes(d: Date) {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d);
  return Number(p.find((x) => x.type === "hour")?.value) * 60 + Number(p.find((x) => x.type === "minute")?.value);
}
const hhmm = (min: number) => {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};
/** Bedtimes straddle midnight, so they are measured from 18:00 to keep 23:30 and 00:30 an hour apart. */
const fromSix = (min: number) => (min - 1080 + 1440) % 1440;

type Component = {
  key: Key;
  label: string;
  score: number | null;
  weight: number;
  value: string | null;
  baseline: string | null;
  note: string;
};

function sleepComponents(date: string, nights: Map<string, SleepRow>, SLEEP_NEED_H: number) {
  const last = nights.get(date) ?? null;
  const hours = last?.durationS ? last.durationS / 3600 : null;

  // Last night: 4.5 h scores 0, the full need scores 100.
  const sleep: Component = {
    key: "sleep",
    label: "Last night",
    weight: WEIGHTS.sleep,
    score: hours == null ? null : Math.round(line(hours, 4.5, SLEEP_NEED_H)),
    value: hours == null ? null : `${round1(hours)} h`,
    baseline: `${SLEEP_NEED_H} h need`,
    note: hours == null ? "No sleep logged for last night" : last?.source === "garmin" || last?.source === "health_connect" ? "Measured" : "From what you told the assistant",
  };

  // Debt over the 14 nights before and including last night, recent nights weighted more
  // (weight 0.85^age), counting only nights with data. No debt scores 100, 5 h or more scores 0.
  let debt = 0;
  let wsum = 0;
  let counted = 0;
  for (let k = 0; k < 14; k++) {
    const r = nights.get(addDays(date, -k));
    if (!r?.durationS) continue;
    const w = 0.85 ** k;
    debt += w * Math.max(0, SLEEP_NEED_H - r.durationS / 3600);
    wsum += w;
    counted++;
  }
  // Scale the weighted average shortfall back to "hours owed over the last week".
  const debtH = counted >= 3 ? (debt / wsum) * 7 : null;
  const sleepDebt: Component = {
    key: "sleepDebt",
    label: "Sleep debt",
    weight: WEIGHTS.sleepDebt,
    score: debtH == null ? null : Math.round(line(debtH, 5, 0)),
    value: debtH == null ? null : `${round1(debtH)} h owed`,
    baseline: null,
    note: debtH == null ? "Needs 3 or more nights in the last 2 weeks" : `From ${counted} nights in the last 2 weeks`,
  };

  // Regularity: spread (SD) of the sleep midpoint over the last 14 nights with times.
  // 30 min or less scores 100, 90 min or more scores 0.
  const mids: number[] = [];
  const beds: number[] = [];
  const wakes: number[] = [];
  for (let k = 0; k < 14; k++) {
    const r = nights.get(addDays(date, -k));
    if (!r?.bedtime || !r.wakeTime) continue;
    const b = fromSix(localMinutes(r.bedtime));
    const w = fromSix(localMinutes(r.wakeTime));
    beds.push(b);
    wakes.push(localMinutes(r.wakeTime));
    mids.push(b + (((w - b + 1440) % 1440) / 2));
  }
  const spread = mids.length >= 4 ? sd(mids) : null;
  const regularity: Component = {
    key: "regularity",
    label: "Regular sleep times",
    weight: WEIGHTS.regularity,
    score: spread == null ? null : Math.round(line(spread, 90, 30)),
    value: spread == null ? null : `±${Math.round(spread)} min`,
    baseline: "±30 min target",
    note: spread == null ? "Needs 4 or more nights with bed and wake times" : `Midpoint spread over ${mids.length} nights`,
  };

  const habitualBed = beds.length >= 3 ? (median(beds)! + 1080) % 1440 : null;
  const habitualWake = wakes.length >= 3 ? median(wakes) : null;
  return { last, hours, debtH, sleep, sleepDebt, regularity, habitualBed, habitualWake };
}

async function loadComponent(date: string) {
  const from = addDays(date, -29);
  const acts = await db
    .select({
      id: schema.activities.id,
      type: schema.activities.type,
      title: schema.activities.title,
      startedAt: schema.activities.startedAt,
      endedAt: schema.activities.endedAt,
      durationS: schema.activities.durationS,
      rpe: schema.activities.rpe,
      source: schema.activities.source,
      templateId: schema.activities.templateId,
    })
    .from(schema.activities)
    .where(and(gte(schema.activities.startedAt, startOfLocalDay(from)), lt(schema.activities.startedAt, startOfLocalDay(addDays(date, 1))), ne(schema.activities.status, "in_progress")));

  const perDay = new Map<string, number>();
  let estimated = 0;
  // A watch recording and an app log of the same workout count once
  for (const a of collapseOverlaps(acts)) {
    // A climbing or gym session logged without a duration (e.g. climbing without the watch, and
    // may only tell the assistant the grades) still counts, as a typical hour
    const min = (a.durationS ?? 0) / 60 || (a.type === "climb" || a.type === "strength" ? ASSUMED_SESSION_MIN : 0);
    if (!min) continue;
    let rpe = a.rpe;
    if (rpe == null) {
      rpe = a.type === "run" && INTERVAL_TITLE.test(a.title ?? "") ? 8 : (DEFAULT_RPE[a.type] ?? 4);
      if (!rpe) continue;
      if (localDate(a.startedAt) >= addDays(date, -2)) estimated++;
    }
    const d = localDate(a.startedAt);
    perDay.set(d, (perDay.get(d) ?? 0) + min * rpe);
  }
  const day = (k: number) => perDay.get(addDays(date, -k)) ?? 0;
  // Acute: yesterday plus half the day before. Chronic: average day over the 27 days before that.
  const acute = day(1) + 0.5 * day(2);
  let chronic = 0;
  for (let k = 3; k <= 29; k++) chronic += day(k);
  chronic /= 27;
  const ratio = chronic > 20 ? acute / chronic : null;
  // A ratio of 1.5 (a normal-to-busy couple of days) or less scores 100, 4 or more scores 0.
  const load: Component = {
    key: "load",
    label: "Recent training load",
    weight: WEIGHTS.load,
    score: ratio == null ? null : Math.round(line(ratio, 4, 1.5)),
    value: ratio == null ? null : `${Math.round(acute)} AU`,
    baseline: ratio == null ? null : `${Math.round(chronic)} AU/day usual`,
    note:
      ratio == null
        ? "Not enough training history in the last 4 weeks"
        : `Yesterday plus half the day before, against your usual day${estimated ? `. ${estimated} recent session${estimated === 1 ? " has" : "s have"} no effort rating, so effort was assumed from the type` : ""}`,
  };
  return { load, todayAU: Math.round(day(0)), ratio };
}

async function heartComponents(date: string) {
  const [hrv, rhr] = await Promise.all([recoverySignal("hrv", date), recoverySignal("resting_hr", date)]);
  // HRV: at or above baseline scores 100, 25% under scores 0.
  const hrvC: Component = {
    key: "hrv",
    label: "HRV",
    weight: WEIGHTS.hrv,
    score: hrv?.deltaPct != null ? Math.round(line(hrv.deltaPct, -25, 0)) : null,
    value: hrv ? `${hrv.latest.value} ms` : null,
    baseline: hrv?.baseline ? `${hrv.baseline.mean} ms usual` : null,
    note: !hrv ? "Your watch does not record overnight HRV" : !hrv.baseline ? "Building your baseline" : `Against your 14-day average`,
  };
  // Resting HR: 1 bpm or less over baseline scores 100, 8 bpm over scores 0.
  const rhrC: Component = {
    key: "restingHr",
    label: "Resting heart rate",
    weight: WEIGHTS.restingHr,
    score: rhr?.delta != null ? Math.round(line(rhr.delta, 8, 1)) : null,
    value: rhr ? `${rhr.latest.value} bpm` : null,
    baseline: rhr?.baseline ? `${rhr.baseline.mean} bpm usual` : null,
    note: !rhr ? "No resting heart rate in the last 3 days" : !rhr.baseline ? "Building your baseline" : rhr.latest.date === date ? "Against your 14-day average" : `Latest from ${rhr.latest.date}`,
  };
  return { hrvC, rhrC };
}

/**
 * What the watch itself says about the day (Venu 4): Training Readiness, HRV status, recovery
 * time and skin temperature. Shown next to our score, not mixed into it: Garmin's number already
 * weighs sleep, HRV and load, so averaging it in would count them twice.
 */
async function garminView(date: string) {
  const rows = await db
    .select({ kind: schema.metrics.kind, value: schema.metrics.value, raw: schema.metrics.raw })
    .from(schema.metrics)
    .where(
      and(
        eq(schema.metrics.source, "garmin"),
        inArray(schema.metrics.kind, ["training_readiness", "hrv", "skin_temp_dev", "acwr"]),
        gte(schema.metrics.recordedAt, startOfLocalDay(date)),
        lt(schema.metrics.recordedAt, startOfLocalDay(addDays(date, 1))),
      ),
    )
    .orderBy(desc(schema.metrics.recordedAt));
  const get = (k: string) => rows.find((r) => r.kind === k);
  const tr = get("training_readiness");
  const trRaw = (tr?.raw ?? {}) as { level?: string; feedbackShort?: string; recoveryTime?: number };
  const hrvStatus = ((get("hrv")?.raw ?? {}) as { status?: string }).status ?? null;
  const skin = get("skin_temp_dev")?.value ?? null;
  const acwr = get("acwr");
  if (!tr && !hrvStatus && skin == null) return null;
  return {
    trainingReadiness: tr ? Math.round(tr.value) : null,
    level: trRaw.level?.toLowerCase() ?? null,
    feedback: trRaw.feedbackShort?.toLowerCase().replace(/_/g, " ") ?? null,
    // Garmin reports recovery time in minutes
    recoveryHours: trRaw.recoveryTime != null ? Math.round(trRaw.recoveryTime / 60) : null,
    hrvStatus: hrvStatus?.toLowerCase() ?? null,
    skinTempDevC: skin,
    trainingStatus: ((acwr?.raw ?? {}) as { trainingStatus?: string }).trainingStatus ?? null,
  };
}

/** Day bands in local minutes, from wake time and sleep debt. */
function energyCurve(wakeMin: number, bedMin: number, debtH: number | null, nowMin: number | null) {
  const debt = debtH ?? 0;
  // Inertia lasts longer, and the dip is deeper, when sleep is owed.
  const inertia = debt > 2 ? 90 : 60;
  const bands = [
    { key: "inertia", label: "Waking up", start: wakeMin, end: wakeMin + inertia, energy: "low", tip: "Get outside light in the first hour; hold the hard thinking." },
    { key: "morning_peak", label: "Morning peak", start: wakeMin + 90, end: wakeMin + 270, energy: "high", tip: "Best focus of the day: deep work, hard problems, writing." },
    { key: "midday", label: "Steady", start: wakeMin + 270, end: wakeMin + 420, energy: "medium", tip: "Meetings, calls and lighter tasks." },
    { key: "dip", label: "Afternoon dip", start: wakeMin + 420, end: wakeMin + 540, energy: debt > 2 ? "very low" : "low", tip: debt > 2 ? "Expect a real slump. A 10-20 min nap or a walk outside beats more coffee." : "Admin and easy tasks, or a walk outside." },
    { key: "evening_peak", label: "Second wind", start: wakeMin + 570, end: Math.min(wakeMin + 720, bedMin - 150), energy: "high", tip: "Strength and speed peak now: the best window for a hard session." },
    { key: "wind_down", label: "Wind down", start: bedMin - 90, end: bedMin, energy: "low", tip: "Dim lights, screens away, cool room." },
  ].filter((b) => b.end > b.start);
  const at = (m: number) => {
    const rel = (x: number) => (x - wakeMin + 1440) % 1440;
    return bands.find((b) => rel(m) >= rel(b.start) && rel(m) < rel(b.end))?.key ?? null;
  };
  return {
    bands: bands.map((b) => ({ ...b, start: hhmm(b.start), end: hhmm(b.end) })),
    now: nowMin == null ? null : at(nowMin),
    // Caffeine has a 5-6 h half-life; 400 mg even 6 h before bed costs sleep (Drake 2013). 8 h keeps a margin.
    caffeineCutoff: hhmm(bedMin - 480),
    lastBigMeal: hhmm(bedMin - 180),
  };
}

export async function readinessFor(date: string) {
  const [nights, SLEEP_NEED_H] = await Promise.all([sleepByDay(addDays(date, -14), addDays(date, 1)), sleepNeedHours()]);
  const s = sleepComponents(date, nights, SLEEP_NEED_H);
  const [{ hrvC, rhrC }, l, garmin] = await Promise.all([heartComponents(date), loadComponent(date), garminView(date)]);
  const components: Component[] = [hrvC, s.sleep, rhrC, s.sleepDebt, s.regularity, l.load];

  const used = components.filter((c) => c.score != null);
  const coverage = used.reduce((a, c) => a + c.weight, 0);
  // Below a third of the picture the number would mostly be noise, so none is given.
  const score = coverage >= 0.33 ? Math.round(used.reduce((a, c) => a + c.score! * c.weight, 0) / coverage) : null;
  const band = score == null ? null : score >= 85 ? "primed" : score >= 70 ? "good" : score >= 50 ? "moderate" : "low";
  const confidence = coverage >= 0.8 ? "high" : coverage >= 0.5 ? "medium" : "low";

  // Tonight's bedtime: enough for the need plus a little of the debt back (15-30 min), counted
  // back from the usual wake time. The curve runs from today's wake time (else the usual one) to that
  // bedtime, so the wind-down and caffeine cutoff line up with it. Without a usual wake time it
  // falls back to the usual bedtime, then to wake + 16 h.
  const isToday = date === localDate();
  const wakeMin = s.last?.wakeTime ? localMinutes(s.last.wakeTime) : s.habitualWake;
  const usualWake = s.habitualWake ?? wakeMin;
  const extra = s.debtH == null ? 0 : s.debtH > 3 ? 30 : s.debtH > 1 ? 15 : 0;
  const targetMin = usualWake != null ? (((usualWake - SLEEP_NEED_H * 60 - extra) % 1440) + 1440) % 1440 : null;
  const bedtimeTarget = targetMin != null ? hhmm(targetMin) : null;
  const bedMin = targetMin ?? s.habitualBed ?? (wakeMin != null ? (wakeMin + 960) % 1440 : null);
  const curve = wakeMin != null && bedMin != null ? energyCurve(wakeMin, bedMin < wakeMin ? bedMin + 1440 : bedMin, s.debtH, isToday ? localMinutes(new Date()) : null) : null;

  const top = [...used].sort((a, b) => a.score! - b.score!)[0];
  const lines: string[] = [];
  if (score != null) {
    lines.push(`Recovery ${score}/100 (${band}${confidence !== "high" ? `, ${confidence} confidence: ${used.length} of ${components.length} inputs` : ""}).`);
    if (top && top.score! < 70) lines.push(`Holding it back: ${top.label.toLowerCase()} (${top.value}${top.baseline ? ` vs ${top.baseline}` : ""}).`);
  } else {
    lines.push(`Recovery: score still building (${used.length} of ${components.length} inputs). It needs a few more nights of watch data: ${components.filter((c) => c.score == null).map((c) => c.label.toLowerCase()).join(", ")}.`);
  }
  if (garmin?.trainingReadiness != null) {
    lines.push(
      `Garmin: Training Readiness ${garmin.trainingReadiness}${garmin.level ? ` (${garmin.level})` : ""}${garmin.recoveryHours ? `, recovery time ${garmin.recoveryHours} h` : ""}${garmin.hrvStatus ? `, HRV ${garmin.hrvStatus}` : ""}.`,
    );
  }
  // A clear rise in skin temperature can come before feeling ill
  if (garmin?.skinTempDevC != null && garmin.skinTempDevC >= 0.8) lines.push(`Skin temperature is ${garmin.skinTempDevC} C above your usual: take it easier if you feel off.`);
  if (curve) {
    const peak = curve.bands.find((b) => b.key === "morning_peak");
    const second = curve.bands.find((b) => b.key === "evening_peak");
    const dip = curve.bands.find((b) => b.key === "dip");
    lines.push(
      `Energy: focus ${peak?.start}-${peak?.end}, dip ${dip?.start}-${dip?.end}${second ? `, training window ${second.start}-${second.end}` : ""}. Caffeine before ${curve.caffeineCutoff}${bedtimeTarget ? `, aim for bed by ${bedtimeTarget}` : ""}.`,
    );
  }

  return {
    date,
    score,
    band,
    coverage: round1(coverage),
    confidence,
    components,
    missing: components.filter((c) => c.score == null).map((c) => ({ key: c.key, label: c.label, why: c.note })),
    sleep: { hours: s.hours == null ? null : round1(s.hours), source: s.last?.source ?? null, debtHours: s.debtH == null ? null : round1(s.debtH), needHours: SLEEP_NEED_H },
    load: { todayAU: l.todayAU, ratio: l.ratio == null ? null : round1(l.ratio) },
    garmin,
    energy: curve ? { ...curve, wake: hhmm(wakeMin!), bedtime: hhmm(bedMin!), usualBedtime: s.habitualBed != null ? hhmm(s.habitualBed) : null, bedtimeTarget, model: "Modelled from wake time and sleep debt, not measured" } : null,
    text: lines.join("\n"),
  };
}

export type Readiness = Awaited<ReturnType<typeof readinessFor>>;

export const getReadiness = defineTool({
  name: "get_readiness",
  description:
    "The user's recovery score for a day (default today) and a modelled energy curve. Returns { score 0-100 or null, band primed|good|moderate|low, coverage 0-1 and confidence (how much of the full picture the score stands on), components [{ key, label, score, weight, value, baseline, note }] for HRV, last night's sleep, resting HR, sleep debt, sleep regularity and recent training load (missing ones have score null and say why), sleep { hours, debtHours, needHours }, garmin { trainingReadiness 0-100, level, feedback, recoveryHours, hrvStatus, skinTempDevC, trainingStatus } (what the Garmin watch says, or null), energy { bands [{label, start, end, energy, tip}] for waking up, morning peak, steady, afternoon dip, second wind, wind down; now (current band); caffeineCutoff; lastBigMeal; bedtimeTarget }, text }. Use it for 'how recovered am I', 'when should I do deep work / train today', 'when should I go to bed'. The energy curve is a model from wake time and sleep debt; say so if asked how it knows.",
  readOnly: true,
  input: z.object({ date: isoDate.optional().describe("Local day, default today") }),
  async run({ date }) {
    return readinessFor(date ?? localDate());
  },
});

export default [getReadiness];
