import { and, eq, gte, inArray, lt, ne } from "drizzle-orm";
import { db, schema } from "@/db";
import { addDays, localDate, startOfLocalDay } from "@/lib/time";

// The weekly plan against what actually happened.
//
// Plan items are recurring (one row per weekday). Two things live on top of that:
// - Matching: which activity satisfied which item this week. One session satisfies one item,
//   it has to look like the planned session (type, a fair share of the planned minutes, the
//   linked template or the "Strength A/B" letter, an interval for an interval item), and
//   phone-detected fragments never count except for commute rides. A session done on another
//   day of the week still satisfies its item, so doing A on B's day ticks A, not B.
// - Moves: one-week overrides of an item's weekday ("B moves to Saturday this week"), stored
//   in integrations under PLAN_MOVES so the recurring plan never changes for a one-off.
// Suggestions point at missed items and at sessions that repeat one done in the last two days,
// each with a one-tap move. No streaks and no guilt: a missed item is just something to place.

export const INTERVAL_TITLE = /interval|4\s*x\s*4|hiit|tempo|fartlek/i;

const PLAN_MOVES = "plan_moves";
const HARD_RPE = 7;
/** Share of the planned minutes a session needs to count, and the floor when nothing is planned. */
const MIN_SHARE = 0.4;
const MIN_MINUTES: Record<string, number> = { ride: 5, walk: 10 };
/** A commute item is about getting there by bike: one leg is enough. */
const MOVE_SHARE = 0.25;
/** Optional, low-stakes items: never nagged about when missed. */
const LIGHT_TYPES = new Set(["mobility", "yoga", "walk", "ride", "other"]);
const DEFAULT_MIN_MINUTES = 15;
/** Session types where one hard day should not sit next to another of the same kind. */
const HARD_TYPES = new Set(["strength", "climb"]);

export type PlanRow = typeof schema.planItems.$inferSelect;
export type ActRow = {
  id: string;
  type: string;
  title: string | null;
  startedAt: Date;
  endedAt: Date | null;
  durationS: number | null;
  rpe: number | null;
  source: string;
  templateId: string | null;
};

type Moves = Record<string, Record<string, number>>; // weekStart -> itemId -> weekday
type MovesConfig = { moves?: Moves; dismissed?: Record<string, string[]> };

export async function readMoves(): Promise<MovesConfig> {
  const row = await db.query.integrations.findFirst({ where: eq(schema.integrations.provider, PLAN_MOVES) });
  return (row?.config ?? {}) as MovesConfig;
}

async function writeMoves(next: MovesConfig) {
  await db
    .insert(schema.integrations)
    .values({ provider: PLAN_MOVES, config: next })
    .onConflictDoUpdate({ target: schema.integrations.provider, set: { config: next, updatedAt: new Date() } });
}

/** Keep the last few weeks only, so the config stays small. */
function prune<T>(byWeek: Record<string, T> | undefined, keepFrom: string) {
  return Object.fromEntries(Object.entries(byWeek ?? {}).filter(([w]) => w >= keepFrom));
}

/** Set (or with null, undo) this week's weekday for each item. */
export async function applyMoves(weekStart: string, moves: { itemId: string; toWeekday: number | null }[]) {
  const cfg = await readMoves();
  const week = { ...(cfg.moves?.[weekStart] ?? {}) };
  for (const m of moves) {
    if (m.toWeekday == null) delete week[m.itemId];
    else week[m.itemId] = m.toWeekday;
  }
  const keepFrom = addDays(weekStart, -28);
  await writeMoves({ ...cfg, moves: { ...prune(cfg.moves, keepFrom), [weekStart]: week } });
  return week;
}

export async function dismissSuggestion(weekStart: string, key: string) {
  const cfg = await readMoves();
  const list = new Set(cfg.dismissed?.[weekStart] ?? []);
  list.add(key);
  const keepFrom = addDays(weekStart, -28);
  await writeMoves({ ...cfg, dismissed: { ...prune(cfg.dismissed, keepFrom), [weekStart]: [...list] } });
}

/** "Strength A: lower" -> "a"; "Full body B" -> "b"; "Workout 1: Back" -> "1". The letter or number that names a rotation. */
export function sessionKey(title: string | null | undefined) {
  const m = /\b(?:strength|workout|session|day|body)\s+([a-z]|\d)\b/i.exec(title ?? "");
  return m ? m[1].toLowerCase() : null;
}

const minutes = (a: ActRow) => (a.durationS ?? 0) / 60;
const overlapS = (a: ActRow, b: ActRow) => {
  const end = (x: ActRow) => (x.endedAt ?? new Date(x.startedAt.getTime() + (x.durationS ?? 60) * 1000)).getTime();
  return Math.max(0, Math.min(end(a), end(b)) - Math.max(a.startedAt.getTime(), b.startedAt.getTime())) / 1000;
};

/** One session per real workout: a watch recording and an app log of the same hour count once (the more specific row wins). */
export function collapseOverlaps(acts: ActRow[]) {
  const specific = (a: ActRow) => (a.templateId ? 4 : 0) + (sessionKey(a.title) ? 2 : 0) + (a.rpe != null ? 1 : 0) + (a.source === "phone" ? -4 : 0);
  const sorted = [...acts].sort((a, b) => specific(b) - specific(a) || minutes(b) - minutes(a));
  const kept: ActRow[] = [];
  for (const a of sorted) {
    // overlapS > 0 so a session logged without a duration is not taken for a copy of another day's
    const dup = kept.find((k) => { const o = overlapS(k, a); return k.type === a.type && o > 0 && o >= 0.5 * Math.min(minutes(k), minutes(a)) * 60; });
    if (!dup) kept.push(a);
  }
  return kept;
}

/** Could this session be the planned item at all? */
function plausible(it: PlanRow, a: ActRow) {
  if (it.type !== a.type) return false;
  // Phone detection only knows that you moved: good enough for a commute, never for a workout
  if (a.source === "phone" && it.type !== "ride" && it.type !== "walk") return false;
  const floor = MIN_MINUTES[it.type] ?? DEFAULT_MIN_MINUTES;
  const need = it.minutes ? Math.max(floor, it.minutes * MIN_SHARE) : floor;
  if (minutes(a) < need) return false;
  if (it.type === "run" && INTERVAL_TITLE.test(it.title) && !(INTERVAL_TITLE.test(a.title ?? "") || (a.rpe ?? 0) >= HARD_RPE)) return false;
  return true;
}

/** Higher is a better match; null means it cannot be this item. */
function score(it: PlanRow, itemDate: string, a: ActRow, templateOwners: Set<string>) {
  if (!plausible(it, a)) return null;
  let s = 0;
  if (it.templateId && a.templateId) {
    if (it.templateId === a.templateId) s += 100;
    // Started from another planned item's template: it is that item's session
    else if (templateOwners.has(a.templateId)) return null;
  }
  const ik = sessionKey(it.title);
  const ak = sessionKey(a.title);
  if (ik && ak) {
    if (ik !== ak) return null;
    s += 80;
  }
  const dayDiff = Math.abs((Date.parse(localDate(a.startedAt)) - Date.parse(itemDate)) / 86_400_000);
  if (dayDiff === 0) s += 30;
  else if (it.type === "ride" || it.type === "walk") return null; // commutes belong to their day
  else if (s === 0) s += 5; // a generic session can stand in on another day only when its own day has no better use for it
  return s - dayDiff * 2;
}

export type MatchedItem = PlanRow & {
  /** This week's weekday, after any move. */
  weekday: number;
  movedFrom: number | null;
  done: boolean;
  activityId: string | null;
  /** Local date of the matching session when it was not the planned day. */
  doneOn: string | null;
};

/** Place items on this week's days (moves applied) and match each to at most one session. */
export function matchWeek(items: PlanRow[], acts: ActRow[], monday: string, moves: Record<string, number>): MatchedItem[] {
  const placed = items.map((it) => {
    const wd = moves[it.id];
    return { it, weekday: wd ?? it.weekday, movedFrom: wd != null && wd !== it.weekday ? it.weekday : null };
  });
  const sessions = collapseOverlaps(acts.filter((a) => a.type !== "ride" && a.type !== "walk"));
  const templateOwners = new Set(items.map((i) => i.templateId).filter((t): t is string => !!t));

  const pairs: { p: number; a: ActRow; s: number }[] = [];
  placed.forEach((p, idx) => {
    if (p.it.type === "ride" || p.it.type === "walk") return;
    const date = addDays(monday, p.weekday);
    for (const a of sessions) {
      const s = score(p.it, date, a, templateOwners);
      if (s != null) pairs.push({ p: idx, a, s });
    }
  });
  pairs.sort((x, y) => y.s - x.s);
  const byItem = new Map<number, ActRow>();
  const used = new Set<string>();
  for (const { p, a } of pairs) {
    if (byItem.has(p) || used.has(a.id)) continue;
    byItem.set(p, a);
    used.add(a.id);
  }

  // Rides and walks: all of that day's movement together (two commute legs make the day)
  const dayTotals = new Map<string, { minutes: number; ids: string[] }>();
  for (const a of acts) {
    if (a.type !== "ride" && a.type !== "walk") continue;
    const k = `${localDate(a.startedAt)}|${a.type}`;
    const t = dayTotals.get(k) ?? { minutes: 0, ids: [] };
    t.minutes += minutes(a);
    t.ids.push(a.id);
    dayTotals.set(k, t);
  }

  return placed.map((p, idx) => {
    const date = addDays(monday, p.weekday);
    let a: ActRow | undefined = byItem.get(idx);
    let activityId = a?.id ?? null;
    if (p.it.type === "ride" || p.it.type === "walk") {
      const t = dayTotals.get(`${date}|${p.it.type}`);
      const floor = MIN_MINUTES[p.it.type] ?? DEFAULT_MIN_MINUTES;
      const need = p.it.minutes ? Math.max(floor, p.it.minutes * MOVE_SHARE) : floor;
      activityId = t && t.minutes >= need ? t.ids[0] : null;
      a = undefined;
    }
    const on = a ? localDate(a.startedAt) : null;
    return { ...p.it, weekday: p.weekday, movedFrom: p.movedFrom, done: activityId != null, activityId, doneOn: on && on !== date ? on : null };
  });
}

/** Activities in [from, to) that count for the plan (finished ones). */
export async function planActivities(from: string, to: string): Promise<ActRow[]> {
  return db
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
    .where(
      and(
        gte(schema.activities.startedAt, startOfLocalDay(from)),
        lt(schema.activities.startedAt, startOfLocalDay(to)),
        ne(schema.activities.status, "in_progress"),
      ),
    );
}

// ---------- Suggestions ----------

export type PlanSuggestion = {
  /** Stable for the week, so a dismissal sticks. */
  key: string;
  kind: "missed" | "repeat";
  itemId: string;
  title: string;
  text: string;
  /** One tap: these moves, for this week only. Empty when there is nowhere sensible to put it. */
  moves: { itemId: string; toWeekday: number }[];
};

const DAY = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const isHardItem = (it: { type: string; title: string }) => HARD_TYPES.has(it.type) || (it.type === "run" && INTERVAL_TITLE.test(it.title));

/** Exercise ids a template plans, and the exercise ids logged per session. */
async function exerciseSets(templateIds: string[], activityIds: string[]) {
  const [templates, sets] = await Promise.all([
    templateIds.length
      ? db.select({ id: schema.workoutTemplates.id, items: schema.workoutTemplates.items }).from(schema.workoutTemplates).where(inArray(schema.workoutTemplates.id, templateIds))
      : Promise.resolve([]),
    activityIds.length
      ? db.select({ activityId: schema.sets.activityId, exerciseId: schema.sets.exerciseId }).from(schema.sets).where(inArray(schema.sets.activityId, activityIds))
      : Promise.resolve([]),
  ]);
  const byTemplate = new Map(templates.map((t) => [t.id, new Set(((t.items ?? []) as { exerciseId: string }[]).map((x) => x.exerciseId))]));
  const bySession = new Map<string, Set<string>>();
  for (const s of sets) bySession.set(s.activityId, (bySession.get(s.activityId) ?? new Set()).add(s.exerciseId));
  return { byTemplate, bySession };
}

/** First day from `fromWeekday` to Sunday where the item fits: no open item of its type, and no hard day next to a hard day. */
function freeDay(item: MatchedItem, week: MatchedItem[], fromWeekday: number, doneHardDays: Map<string, Set<number>>, skip = new Set<string>()) {
  const doneSameKind = doneHardDays.get(item.type) ?? new Set<number>();
  for (let wd = fromWeekday; wd <= 6; wd++) {
    const there = week.filter((w) => w.weekday === wd && w.id !== item.id && !skip.has(w.id));
    if (there.some((w) => w.type === item.type && !w.done)) continue;
    if (isHardItem(item)) {
      // One hard session a day, and not the same kind on back-to-back days
      if (there.some((w) => !w.done && isHardItem(w))) continue;
      const hardNear = (d: number) => doneSameKind.has(d) || week.some((w) => w.weekday === d && w.id !== item.id && !skip.has(w.id) && !w.done && isHardItem(w) && w.type === item.type);
      if (hardNear(wd - 1) || hardNear(wd + 1) || hardNear(wd)) continue;
    }
    return wd;
  }
  return null;
}

/**
 * Ways to adjust the rest of this week. Only for the current week, only from today on.
 * - missed: an item on a past day with no session. Suggest the next day it fits.
 * - repeat: today's open strength item covers what a session in the last two days already did
 *   (same template, same A/B letter, or half its exercises). Suggest swapping with a later
 *   strength item, or moving it.
 */
export async function planSuggestions(week: MatchedItem[], monday: string, today: string, recent: ActRow[], dismissed: string[] = []): Promise<PlanSuggestion[]> {
  const todayWd = Math.round((Date.parse(today) - Date.parse(monday)) / 86_400_000);
  if (todayWd < 0 || todayWd > 6) return [];
  const out: PlanSuggestion[] = [];
  // Days this week that already had a hard session, per type (a climb does not block a gym day)
  const doneHardDays = new Map<string, Set<number>>();
  for (const a of recent) {
    if (!HARD_TYPES.has(a.type) || a.source === "phone") continue;
    const wd = Math.round((Date.parse(localDate(a.startedAt)) - Date.parse(monday)) / 86_400_000);
    doneHardDays.set(a.type, (doneHardDays.get(a.type) ?? new Set<number>()).add(wd));
  }

  // Each suggestion sees the ones before it, so two missed items are not both sent to the same day
  const tentative = week.map((w) => ({ ...w }));
  const noRoom: MatchedItem[] = [];
  for (const it of [...week].sort((a, b) => a.weekday - b.weekday)) {
    if (it.done || it.weekday >= todayWd || LIGHT_TYPES.has(it.type)) continue;
    const to = freeDay(it, tentative, todayWd, doneHardDays);
    if (to == null) {
      noRoom.push(it);
      continue;
    }
    const t = tentative.find((w) => w.id === it.id);
    if (t) t.weekday = to;
    out.push({
      key: `missed:${it.id}`,
      kind: "missed",
      itemId: it.id,
      title: it.title,
      text: `${it.title} from ${DAY[it.weekday]} has not happened yet. Move it to ${to === todayWd ? "today" : DAY[to]}?`,
      moves: [{ itemId: it.id, toWeekday: to }],
    });
  }
  // What does not fit goes in one line, so the card stays short
  if (noRoom.length) {
    const names = noRoom.map((it) => it.title);
    out.push({
      key: `noroom:${noRoom.map((it) => it.id).join(",")}`,
      kind: "missed",
      itemId: noRoom[0].id,
      title: names.join(", "),
      text: `No good day left this week for ${names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]}, so ${names.length > 1 ? "they come" : "it comes"} back next week as usual.`,
      moves: [],
    });
  }

  // Repeats: today's open strength items against strength done in the last two days
  const todays = week.filter((w) => w.weekday === todayWd && !w.done && w.type === "strength");
  const lastTwo = collapseOverlaps(
    recent.filter((a) => a.type === "strength" && a.source !== "phone" && localDate(a.startedAt) >= addDays(today, -2) && localDate(a.startedAt) < today),
  );
  if (todays.length && lastTwo.length) {
    const { byTemplate, bySession } = await exerciseSets(
      todays.map((t) => t.templateId).filter((t): t is string => !!t),
      lastTwo.map((a) => a.id),
    );
    for (const it of todays) {
      const planned = it.templateId ? byTemplate.get(it.templateId) : undefined;
      const repeat = lastTwo.find((a) => {
        if (it.templateId && a.templateId === it.templateId) return true;
        const ik = sessionKey(it.title);
        if (ik && ik === sessionKey(a.title)) return true;
        const done = bySession.get(a.id);
        if (!planned?.size || !done?.size) return false;
        let shared = 0;
        for (const e of planned) if (done.has(e)) shared++;
        return shared / planned.size >= 0.5;
      });
      if (!repeat) continue;
      const when = localDate(repeat.startedAt) === addDays(today, -1) ? "yesterday" : DAY[(todayWd + 5) % 7];
      const other = week.find((w) => w.type === "strength" && !w.done && w.weekday > todayWd && w.templateId !== it.templateId);
      const later = freeDay(it, week, todayWd + 1, doneHardDays, new Set([it.id]));
      const moves = other
        ? [
            { itemId: other.id, toWeekday: todayWd },
            { itemId: it.id, toWeekday: other.weekday },
          ]
        : later != null
          ? [{ itemId: it.id, toWeekday: later }]
          : [];
      out.push({
        key: `repeat:${it.id}:${repeat.id}`,
        kind: "repeat",
        itemId: it.id,
        title: it.title,
        text: other
          ? `${it.title} covers what you did ${when} (${repeat.title ?? "strength"}). Swap it with ${other.title} from ${DAY[other.weekday]}?`
          : later != null
            ? `${it.title} covers what you did ${when} (${repeat.title ?? "strength"}). Move it to ${DAY[later]}?`
            : `${it.title} covers what you did ${when} (${repeat.title ?? "strength"}). Train something else today, or rest.`,
        moves,
      });
    }
  }
  const skip = new Set(dismissed);
  return out.filter((s) => !skip.has(s.key));
}
