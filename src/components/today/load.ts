import type { TrackerRow } from "@/components/track/types";
import type { CallTool, DayData, DayTask, GoalProgress, PlanDay, PlanSuggestion, SleepRow, WeekPlan } from "./types";

export type TodayData = {
  day: DayData;
  plan: PlanDay | null;
  /** Ways to adjust the rest of this week (missed or repeated sessions). */
  planSuggestions: PlanSuggestion[];
  goals: GoalProgress[];
  /** Last night's sleep, or the most recent night when today's is not in yet. */
  sleep: SleepRow | null;
  /** Active custom trackers, for the quick-log card. */
  trackers: TrackerRow[];
  /** The user's freeform plan for today, in order. */
  dayTasks: DayTask[];
};

/** The best sleep row for a wake date: Garmin (has a score) first, else the longest. */
export function pickSleep(rows: SleepRow[]): SleepRow | null {
  if (!rows.length) return null;
  return [...rows].sort((a, b) => (b.score != null ? 1 : 0) - (a.score != null ? 1 : 0) || (b.durationS ?? 0) - (a.durationS ?? 0))[0];
}

/** Everything the Today screen shows. Works with serverTool (first render) and callTool (refresh). */
export async function loadToday(call: CallTool): Promise<TodayData> {
  const [day, plan, goals, trackers, dayPlan] = await Promise.all([
    call<DayData>("get_day", {}),
    call<WeekPlan>("get_week_plan", {}),
    call<GoalProgress[]>("list_goals", {}),
    call<TrackerRow[]>("list_trackers", {}),
    call<{ date: string; tasks: DayTask[] }>("get_day_plan", {}),
  ]);
  let sleep = pickSleep(day.sleep);
  if (!sleep) {
    const recent = await call<SleepRow[]>("list_sleep", { limit: 3 });
    sleep = pickSleep(recent.filter((r) => r.date === recent[0]?.date));
  }
  return { day, plan: plan.days.find((d) => d.isToday) ?? null, planSuggestions: plan.suggestions ?? [], goals, sleep, trackers, dayTasks: dayPlan.tasks };
}
