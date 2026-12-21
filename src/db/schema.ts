import {
  pgTable,
  pgEnum,
  uuid,
  text,
  integer,
  real,
  boolean,
  timestamp,
  date,
  jsonb,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";

// Single-user app: no user_id columns. Every table keeps `source` and `raw`
// so agent/Garmin payloads can be re-parsed later without loss.

export const sourceEnum = pgEnum("source", ["manual", "agent", "garmin", "import", "health_connect", "phone"]);

export const activityTypeEnum = pgEnum("activity_type", [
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
]);

const ts = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => ts("created_at").notNull().defaultNow();
const updatedAt = () => ts("updated_at").notNull().defaultNow();

// ---------- Activities (every session: gym, climb, run, ride, ...) ----------

export const activities = pgTable(
  "activities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    type: activityTypeEnum("type").notNull(),
    title: text("title"),
    startedAt: ts("started_at").notNull(),
    endedAt: ts("ended_at"),
    durationS: integer("duration_s"),
    distanceM: real("distance_m"),
    elevationGainM: real("elevation_gain_m"),
    avgHr: integer("avg_hr"),
    maxHr: integer("max_hr"),
    calories: integer("calories"),
    // 1-10 session RPE, used for training-load estimates
    rpe: real("rpe"),
    isCommute: boolean("is_commute").notNull().default(false),
    notes: text("notes"),
    // in_progress for a live gym session, completed otherwise
    status: text("status").notNull().default("completed"),
    templateId: uuid("template_id"),
    // The live session's exercise list when it diverges from the template (a swapped
    // exercise): [{ exerciseId, sets, reps, repsMax?, weightKg?, restS?, notes? }]. Null = use the template.
    sessionItems: jsonb("session_items"),
    source: sourceEnum("source").notNull().default("manual"),
    externalId: text("external_id"),
    raw: jsonb("raw"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("activities_source_external_idx").on(t.source, t.externalId),
    index("activities_started_idx").on(t.startedAt),
  ],
);

// ---------- Strength ----------

export const exercises = pgTable("exercises", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  category: text("category"), // strength, plyometric, stretching, cardio
  mechanic: text("mechanic"), // compound | isolation
  force: text("force"), // push | pull | static
  equipment: text("equipment"),
  level: text("level"),
  primaryMuscles: text("primary_muscles").array().notNull().default([]),
  secondaryMuscles: text("secondary_muscles").array().notNull().default([]),
  instructions: text("instructions").array().notNull().default([]),
  // Plain-language "what this is for" guidance shown while training
  purpose: text("purpose"),
  cues: text("cues").array().notNull().default([]),
  // Machine or station setup (seat height, pad, handles), and how to tell it is working:
  // where you should feel it and the usual sign it is going wrong
  setup: text("setup").array().notNull().default([]),
  feel: text("feel"),
  // Other names people use ("pec deck", "rdl"), lowercase words only, matched by search
  aliases: text("aliases").array().notNull().default([]),
  // Hidden exercises stay in history and templates but are never suggested or searched
  hidden: boolean("hidden").notNull().default(false),
  // Tags such as longevity, grip, climbing, posture, hinge, squat
  tags: text("tags").array().notNull().default([]),
  images: text("images").array().notNull().default([]),
  // Extra media filled by scripts/enrich-exercises.ts (wger.de, CC-BY-SA). Kept apart
  // from `images` so re-seeding the library never wipes it.
  videoUrl: text("video_url"),
  imageUrl: text("image_url"),
  mediaCredit: text("media_credit"),
  isCustom: boolean("is_custom").notNull().default(false),
  createdAt: createdAt(),
});

export const workoutTemplates = pgTable("workout_templates", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  goal: text("goal"),
  description: text("description"),
  estMinutes: integer("est_minutes"),
  // [{ exerciseId, sets, reps, repsMax?, weightKg?, restS?, notes? }]
  items: jsonb("items").notNull().default([]),
  source: sourceEnum("source").notNull().default("manual"),
  archived: boolean("archived").notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const sets = pgTable(
  "sets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    activityId: uuid("activity_id")
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    exerciseId: uuid("exercise_id")
      .notNull()
      .references(() => exercises.id),
    setIndex: integer("set_index").notNull(),
    reps: integer("reps"),
    weightKg: real("weight_kg"),
    durationS: integer("duration_s"),
    distanceM: real("distance_m"),
    rpe: real("rpe"),
    isWarmup: boolean("is_warmup").notNull().default(false),
    completed: boolean("completed").notNull().default(true),
    notes: text("notes"),
    createdAt: createdAt(),
  },
  (t) => [index("sets_activity_idx").on(t.activityId), index("sets_exercise_idx").on(t.exerciseId)],
);

// ---------- Climbing ----------

export const climbs = pgTable(
  "climbs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    activityId: uuid("activity_id")
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    grade: text("grade").notNull(), // e.g. V4, 6B+, 7a
    gradeSystem: text("grade_system").notNull().default("V"), // V | font | french | yds
    style: text("style").notNull().default("boulder"), // boulder | lead | top_rope | board
    attempts: integer("attempts"),
    sent: boolean("sent").notNull().default(false),
    flash: boolean("flash").notNull().default(false),
    notes: text("notes"),
    createdAt: createdAt(),
  },
  (t) => [index("climbs_activity_idx").on(t.activityId)],
);

// ---------- Nutrition ----------

export const meals = pgTable(
  "meals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eatenAt: ts("eaten_at").notNull(),
    name: text("name"), // breakfast, lunch, snack...
    description: text("description").notNull(),
    // [{ name, quantity, unit, calories?, proteinG?, dozen? }]
    items: jsonb("items").notNull().default([]),
    calories: integer("calories"),
    proteinG: real("protein_g"),
    carbsG: real("carbs_g"),
    fatG: real("fat_g"),
    fiberG: real("fiber_g"),
    // Daily Dozen servings this meal contributes: { beans: 1, greens: 2, ... }
    dozen: jsonb("dozen").notNull().default({}),
    source: sourceEnum("source").notNull().default("manual"),
    raw: jsonb("raw"),
    createdAt: createdAt(),
  },
  (t) => [index("meals_eaten_idx").on(t.eatenAt)],
);

// Foods the user has eaten or saved: whole foods seeded from data/foods, products copied from
// Open Food Facts the first time they are logged, and the user's own. Nutrition is per 100 g.
export const foods = pgTable(
  "foods",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // off = Open Food Facts product, generic = seeded whole food, custom = the user's own
    source: text("source").notNull().default("custom"),
    barcode: text("barcode").unique(),
    name: text("name").notNull(),
    brand: text("brand"),
    kcal: real("kcal"),
    proteinG: real("protein_g"),
    carbsG: real("carbs_g"),
    fatG: real("fat_g"),
    fiberG: real("fiber_g"),
    sugarG: real("sugar_g"),
    saltG: real("salt_g"),
    // One typical portion, e.g. 40 g "bowl" of oats
    servingG: real("serving_g"),
    servingLabel: text("serving_label"),
    // Daily Dozen servings per 100 g: { whole_grains: 2.5 }
    dozen: jsonb("dozen").notNull().default({}),
    useCount: integer("use_count").notNull().default(0),
    lastUsedAt: ts("last_used_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("foods_name_idx").on(t.name)],
);

// "Usuals": a meal or morning routine logged again with one tap. Logging one inserts a meal
// with these macros and servings, and logs each tracker entry (e.g. supplements taken).
export const mealPresets = pgTable("meal_presets", {
  id: uuid("id").primaryKey().defaultRandom(),
  label: text("label").notNull(), // button text: "Porridge"
  mealName: text("meal_name"), // breakfast, lunch...
  description: text("description"), // what the logged meal says; none = no meal, entries only
  items: jsonb("items").notNull().default([]),
  calories: integer("calories"),
  proteinG: real("protein_g"),
  carbsG: real("carbs_g"),
  fatG: real("fat_g"),
  fiberG: real("fiber_g"),
  dozen: jsonb("dozen").notNull().default({}),
  // [{ tracker: "supplements", value?: 1, note?: "D3, omega-3" }]
  entries: jsonb("entries").notNull().default([]),
  sortOrder: integer("sort_order").notNull().default(0),
  useCount: integer("use_count").notNull().default(0),
  lastUsedAt: ts("last_used_at"),
  archived: boolean("archived").notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// ---------- Sleep & recovery ----------

export const sleep = pgTable(
  "sleep",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // The calendar date you woke up on
    date: date("date").notNull(),
    bedtime: ts("bedtime"),
    wakeTime: ts("wake_time"),
    durationS: integer("duration_s"),
    deepS: integer("deep_s"),
    lightS: integer("light_s"),
    remS: integer("rem_s"),
    awakeS: integer("awake_s"),
    score: integer("score"),
    avgHrv: real("avg_hrv"),
    restingHr: integer("resting_hr"),
    respiration: real("respiration"),
    // Subjective 1-5, from "slept great" etc.
    quality: integer("quality"),
    notes: text("notes"),
    source: sourceEnum("source").notNull().default("manual"),
    raw: jsonb("raw"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("sleep_date_source_idx").on(t.date, t.source)],
);

// Generic time series: weight, hrv, resting_hr, steps, body_battery, vo2max,
// stress, blood markers (b12, vitamin_d, omega3_index, ferritin, apob...), mood.
export const metrics = pgTable(
  "metrics",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: text("kind").notNull(),
    value: real("value").notNull(),
    unit: text("unit"),
    recordedAt: ts("recorded_at").notNull(),
    notes: text("notes"),
    source: sourceEnum("source").notNull().default("manual"),
    externalId: text("external_id"),
    raw: jsonb("raw"),
    createdAt: createdAt(),
  },
  (t) => [
    index("metrics_kind_time_idx").on(t.kind, t.recordedAt),
    uniqueIndex("metrics_source_external_idx").on(t.source, t.externalId),
  ],
);

// ---------- Supplements ----------

export const supplements = pgTable("supplements", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  dose: real("dose"),
  unit: text("unit"), // mcg, IU, mg, g
  timing: text("timing"), // morning with fat, evening...
  reason: text("reason"),
  evidence: text("evidence"),
  active: boolean("active").notNull().default(true),
  startedOn: date("started_on"),
  stoppedOn: date("stopped_on"),
  notes: text("notes"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// ---------- Goals & plan ----------

// A goal is a target over a period, computed from data. No streaks.
export const goals = pgTable("goals", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title").notNull(),
  // What to measure, see src/lib/goals.ts for supported metrics
  metric: text("metric").notNull(),
  target: real("target").notNull(),
  unit: text("unit"),
  period: text("period").notNull().default("week"), // day | week | month
  direction: text("direction").notNull().default("at_least"), // at_least | at_most
  // Optional filter, e.g. { type: "run" } or { kind: "weight" }
  filter: jsonb("filter").notNull().default({}),
  why: text("why"),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// The weekly plan: planned sessions per weekday
export const planItems = pgTable("plan_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  weekday: integer("weekday").notNull(), // 0 = Monday
  type: activityTypeEnum("type").notNull(),
  title: text("title").notNull(),
  minutes: integer("minutes"),
  templateId: uuid("template_id").references(() => workoutTemplates.id, { onDelete: "set null" }),
  notes: text("notes"),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: createdAt(),
});

// ---------- Journal & ingest ----------

// Free-form notes: how you felt, energy, focus, context for the data
export const journal = pgTable(
  "journal",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    at: ts("at").notNull(),
    text: text("text").notNull(),
    tags: text("tags").array().notNull().default([]),
    mood: integer("mood"), // 1-5
    energy: integer("energy"), // 1-5
    focus: integer("focus"), // 1-5
    source: sourceEnum("source").notNull().default("manual"),
    createdAt: createdAt(),
  },
  (t) => [index("journal_at_idx").on(t.at)],
);

// Every natural-language message and what it turned into
export const ingestLog = pgTable("ingest_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  input: text("input").notNull(),
  channel: text("channel").notNull(), // app_chat, mcp, api
  result: jsonb("result"),
  createdAt: createdAt(),
});

// ---------- Integrations ----------

export const integrations = pgTable("integrations", {
  provider: text("provider").primaryKey(), // garmin
  // Encrypted token blob (see src/lib/crypto.ts)
  secret: text("secret"),
  config: jsonb("config").notNull().default({}),
  lastSyncAt: ts("last_sync_at"),
  lastStatus: text("last_status"),
  lastError: text("last_error"),
  updatedAt: updatedAt(),
});

// ---------- Custom trackers & reminders ----------

// User-defined things to log: reading, water, poop, headaches, meditation...
export const trackers = pgTable("trackers", {
  id: uuid("id").primaryKey().defaultRandom(),
  key: text("key").notNull().unique(), // slug, e.g. "reading", "poop"
  name: text("name").notNull(),
  description: text("description"),
  // count: tally per entry (default 1); duration: minutes; scale: 1..scaleMax;
  // boolean: did it or not; number: free value with unit; text: note only
  kind: text("kind").notNull().default("count"),
  unit: text("unit"),
  scaleMax: integer("scale_max"),
  // Extra structured fields: [{ key, label, type: number|scale|text|choice, options?, min?, max? }]
  fields: jsonb("fields").notNull().default([]),
  // Optional soft target per period, shown as a weekly total, never as a streak
  target: real("target"),
  targetPeriod: text("target_period"), // day | week | month
  icon: text("icon"),
  archived: boolean("archived").notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const trackerEntries = pgTable(
  "tracker_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    trackerId: uuid("tracker_id")
      .notNull()
      .references(() => trackers.id, { onDelete: "cascade" }),
    at: ts("at").notNull(),
    value: real("value"), // count, minutes, scale score, 0/1, or number
    data: jsonb("data").notNull().default({}), // values for the tracker's extra fields
    note: text("note"),
    source: sourceEnum("source").notNull().default("manual"),
    createdAt: createdAt(),
  },
  (t) => [index("tracker_entries_tracker_at_idx").on(t.trackerId, t.at)],
);

// Notifications the phone schedules locally (AlarmManager), synced from here.
export const reminders = pgTable("reminders", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title").notNull(),
  body: text("body"),
  // daily: time on given weekdays (1 = Monday ... 7 = Sunday); once: a single instant
  repeat: text("repeat").notNull().default("daily"), // daily | once
  time: text("time"), // "21:30" local, for daily
  weekdays: integer("weekdays").array().notNull().default([1, 2, 3, 4, 5, 6, 7]),
  at: ts("at"), // for once
  // "Done" on the notification logs an entry to this tracker; also used by skipIfLogged
  trackerKey: text("tracker_key"),
  skipIfLogged: boolean("skip_if_logged").notNull().default(false),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// ---------- Day planner ----------

// A freeform, ordered list for one day ("office, pick up kit, run to gym, sauna...").
export const dayTasks = pgTable(
  "day_tasks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    date: date("date").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    title: text("title").notNull(),
    notes: text("notes"),
    time: text("time"), // optional "19:00"
    // What it is: an activity type (run, strength, ride, walk...) ticks itself off when that
    // activity is logged; a tracker ("tracker:sauna") logs an entry when checked; else a plain task
    kind: text("kind"),
    templateId: uuid("template_id"),
    done: boolean("done").notNull().default(false),
    doneAt: ts("done_at"),
    source: sourceEnum("source").notNull().default("manual"),
    // Todoist mirror (see src/lib/tools/todoist.ts): the linked task id and when we last agreed
    todoistId: text("todoist_id"),
    todoistSyncedAt: ts("todoist_synced_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("day_tasks_date_idx").on(t.date, t.sortOrder), uniqueIndex("day_tasks_todoist_id_idx").on(t.todoistId)],
);

// ---------- Location history ----------

// GPS fixes from the phone (sampled during movement and about once a minute otherwise),
// for daily maps and "where was I" questions. Kept on the user's own server only.
export const locationPoints = pgTable(
  "location_points",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    at: ts("at").notNull(),
    lat: real("lat").notNull(),
    lng: real("lng").notNull(),
    accuracyM: real("accuracy_m"),
    speedKmh: real("speed_kmh"),
    // "moving" while a walk/ride/run segment is open, else "idle"
    mode: text("mode"),
    deviceId: text("device_id"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("location_points_at_device_idx").on(t.at, t.deviceId), index("location_points_at_idx").on(t.at)],
);
