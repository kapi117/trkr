import type { TrackerEntry } from "@/components/track/types";

export type Source = "manual" | "agent" | "garmin" | "import";

export const ACTIVITY_TYPES = [
  "strength",
  "climb",
  "run",
  "ride",
  "walk",
  "hike",
  "swim",
  "mobility",
  "yoga",
  "sport",
  "other",
] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];

export type Activity = {
  id: string;
  type: ActivityType;
  title: string | null;
  startedAt: string;
  endedAt: string | null;
  durationS: number | null;
  distanceM: number | null;
  elevationGainM: number | null;
  avgHr: number | null;
  maxHr: number | null;
  calories: number | null;
  rpe: number | null;
  isCommute: boolean;
  notes: string | null;
  status: string;
  source: Source;
  setCount?: number;
  climbCount?: number;
};

export type Meal = {
  id: string;
  eatenAt: string;
  name: string | null;
  description: string;
  calories: number | null;
  proteinG: number | null;
  carbsG?: number | null;
  fatG?: number | null;
  fiberG?: number | null;
  items?: MealItem[];
  dozen: Record<string, number>;
  source: Source;
};

export type MealItem = {
  name: string;
  quantity?: number;
  unit?: string;
  foodId?: string;
  calories?: number;
  proteinG?: number;
  carbsG?: number;
  fatG?: number;
  fiberG?: number;
  dozen?: Record<string, number>;
};

export type SleepRow = {
  id: string;
  date: string;
  bedtime: string | null;
  wakeTime: string | null;
  durationS: number | null;
  score: number | null;
  avgHrv: number | null;
  restingHr: number | null;
  quality: number | null;
  notes: string | null;
  source: Source;
};

export type Metric = {
  id: string;
  kind: string;
  value: number;
  unit: string | null;
  recordedAt: string;
  notes: string | null;
  source: Source;
};

export type Note = {
  id: string;
  at: string;
  text: string;
  tags: string[];
  mood: number | null;
  energy: number | null;
  focus: number | null;
  source: Source;
};

export type DozenCategory = {
  key: string;
  label: string;
  target: number;
  servings: number;
  pct: number;
  auto: boolean;
};

export type DozenDay = {
  date: string;
  categories: DozenCategory[];
  pct: number;
  totalServings: number;
  mealCount: number;
  proteinG: number;
  calories?: number;
  carbsG?: number;
  fatG?: number;
  fiberG?: number;
  activityMinutes: number;
};

export type DayData = {
  date: string;
  activities: Activity[];
  meals: Meal[];
  dozen: DozenDay;
  sleep: SleepRow[];
  metrics: Metric[];
  notes: Note[];
  /** Custom tracker entries, each with a short tracker ref. */
  entries?: TrackerEntry[];
};

export type Goal = {
  id: string;
  title: string;
  metric: string;
  target: number;
  unit: string | null;
  period: "day" | "week" | "month";
  direction: "at_least" | "at_most";
  filter: { type?: string; isCommute?: boolean; kind?: string };
  why: string | null;
  active: boolean;
};

export type GoalProgress = {
  goal: Goal;
  current: number | null;
  target: number;
  pct: number | null;
  met: boolean;
  period: { name: string; from: string; to: string };
};

export type PlanItem = {
  id: string;
  weekday: number;
  type: ActivityType;
  title: string;
  minutes: number | null;
  templateId: string | null;
  notes: string | null;
  sortOrder: number;
  done: boolean;
  activityId: string | null;
  /** The usual weekday when this item was moved for this week only. */
  movedFrom: number | null;
  /** Local date of the session that ticked it, when that was not the planned day. */
  doneOn: string | null;
};

/** A way to adjust the rest of the week, with the one-week moves that apply it. */
export type PlanSuggestion = {
  key: string;
  kind: "missed" | "repeat";
  itemId: string;
  title: string;
  text: string;
  moves: { itemId: string; toWeekday: number }[];
};

export type PlanDay = { weekday: number; date: string; isToday: boolean; items: PlanItem[] };
export type WeekPlan = { weekStart: string; weekEnd: string; days: PlanDay[]; suggestions: PlanSuggestion[] };

export type CallTool = <T = unknown>(name: string, input?: unknown) => Promise<T>;

export type DayTask = {
  id: string;
  date: string;
  sortOrder: number;
  title: string;
  notes: string | null;
  time: string | null;
  kind: string | null;
  templateId: string | null;
  done: boolean;
  autoDone: boolean;
};

export type WeatherHour = {
  /** Local "YYYY-MM-DDTHH:MM". */
  time: string;
  temperatureC: number;
  rainChancePct: number | null;
  rainMm: number | null;
  condition: string;
  windKmh: number;
};

export type WeatherDay = {
  date: string;
  condition: string;
  minC: number;
  maxC: number;
  rainMm: number | null;
  rainChancePct: number | null;
  windMaxKmh: number;
  uvMax: number | null;
  sunrise: string;
  sunset: string;
};

export type Weather = {
  location: string;
  current: { temperatureC: number; feelsLikeC: number; condition: string; windKmh: number };
  days: WeatherDay[];
  hourly: WeatherHour[];
};
