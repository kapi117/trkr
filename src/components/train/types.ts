// Shapes returned by the strength tools, as seen from the browser.

export type SetEntry = {
  id: string;
  exerciseId: string;
  setIndex: number;
  reps: number | null;
  weightKg: number | null;
  durationS: number | null;
  distanceM: number | null;
  rpe: number | null;
  isWarmup: boolean;
  completed: boolean;
  notes: string | null;
};

export type BestSet = { reps: number; weightKg: number; e1rm: number } | null;

export type LastTime = {
  date: string;
  sets: { setIndex: number; reps: number | null; weightKg: number | null; durationS?: number | null; rpe?: number | null; isWarmup?: boolean }[];
  bestSet: BestSet;
} | null;

export type Suggested = {
  weightKg: number | null;
  reps: number | null;
  durationS: number | null;
  sets: number;
  note: string;
} | null;

export type TemplateTarget = {
  exerciseId: string;
  sets: number;
  reps: number;
  repsMax?: number;
  weightKg?: number;
  restS?: number;
  notes?: string;
  /** Superset group id: consecutive items with the same id are done back to back. */
  superset?: string;
};

export type WarmupSet = { weightKg: number; reps: number };

/** Media shared by every shape that shows an exercise picture or clip. */
export type ExerciseMediaFields = {
  images: string[];
  imageUrl: string | null;
  videoUrl: string | null;
  mediaCredit: string | null;
};

export type WorkoutItem = ExerciseMediaFields & {
  exerciseId: string;
  slug: string;
  name: string;
  equipment: string | null;
  primaryMuscles: string[];
  secondaryMuscles: string[];
  purpose: string | null;
  cues: string[];
  setup: string[];
  feel: string | null;
  image: string | null;
  target: TemplateTarget | null;
  last: LastTime;
  suggested: Suggested;
  sets: SetEntry[];
  /** Ramp-up sets for a heavy compound lift, logged as isWarmup. */
  warmups: WarmupSet[];
};

export type GeneralWarmup = {
  focus: "lower" | "upper" | "full";
  minutes: number;
  steps: (
    | { type: "cardio"; name: string; minutes: number; note: string }
    | {
        type: "drill";
        exerciseId: string | null;
        slug: string;
        name: string;
        image: string | null;
        images: string[];
        prescription: string;
        cue: string;
      }
  )[];
};

export type ActivityRow = {
  id: string;
  type: string;
  title: string | null;
  startedAt: string;
  endedAt: string | null;
  durationS: number | null;
  rpe: number | null;
  notes: string | null;
  status: string;
  templateId: string | null;
};

export type StartWorkoutResult = {
  activity: ActivityRow;
  resumed: boolean;
  template: { id: string; name: string; goal: string | null; estMinutes: number | null } | null;
  items: WorkoutItem[];
  warmup: GeneralWarmup;
};

export type ActivityDetail = ActivityRow & {
  sets: { set: SetEntry; exercise: { id: string; name: string } }[];
};

export type TemplateSummary = {
  id: string;
  name: string;
  goal: string | null;
  description: string | null;
  estMinutes: number | null;
  itemCount: number;
  exercises: string[];
  updatedAt: string;
};

export type ExerciseCompact = {
  id: string;
  slug: string;
  name: string;
  equipment: string | null;
  mechanic: string | null;
  level: string | null;
  primaryMuscles: string[];
  tags: string[];
  purpose: string | null;
  image: string | null;
  isCustom: boolean;
  hidden: boolean;
};

export type ExerciseFull = {
  id: string;
  slug: string;
  name: string;
  isCustom: boolean;
  hidden: boolean;
  aliases: string[];
  mechanic: string | null;
  force: string | null;
  equipment: string | null;
  level: string | null;
  primaryMuscles: string[];
  secondaryMuscles: string[];
  instructions: string[];
  purpose: string | null;
  cues: string[];
  setup: string[];
  feel: string | null;
  tags: string[];
  images: string[];
  imageUrl: string | null;
  videoUrl: string | null;
  mediaCredit: string | null;
  lastSession: {
    date: string;
    sets: NonNullable<LastTime>["sets"];
    bestSet: BestSet;
  } | null;
};

export type ExerciseHistory = {
  exercise: { id: string; slug: string; name: string; purpose: string | null };
  totalSessions: number;
  allTime: { estimated1RM: number | null; maxWeightKg: number | null; maxDurationS: number | null };
  sessions: {
    activityId: string;
    date: string;
    title: string | null;
    sets: NonNullable<LastTime>["sets"];
    workingSets: number;
    volumeKg: number;
    bestSet: BestSet;
  }[];
  suggested: Suggested;
};

export type GeneratedWorkout = {
  template: {
    name: string;
    goal: string;
    description: string;
    estMinutes: number;
    items: TemplateTarget[];
  };
  exercises: { exerciseId: string; slug: string; name: string; slot: string; purpose: string | null; scheme: string }[];
  rationale: string;
  warmup: GeneralWarmup;
};

export type TemplateDetail = {
  id: string;
  name: string;
  goal: string | null;
  description: string | null;
  estMinutes: number | null;
  items: (TemplateTarget &
    ExerciseMediaFields & {
      name: string;
      slug: string | null;
      image: string | null;
      equipment: string | null;
      primaryMuscles: string[];
      secondaryMuscles: string[];
      purpose: string | null;
      cues: string[];
      setup: string[];
      feel: string | null;
      /** Holds, hangs and carries: logged by seconds, not reps. */
      timed: boolean;
    })[];
  warmup: GeneralWarmup;
};

export type Alternative = ExerciseCompact & {
  reason: string;
  pattern: string | null;
  sameEquipment: boolean;
};
