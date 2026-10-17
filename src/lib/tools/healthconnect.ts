import { z } from "zod";
import { and, count, eq, lt, max, ne, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { defineTool } from "./registry";
import { localDate, startOfLocalDay } from "@/lib/time";
import { removePhoneOverlaps } from "./movement";

// Health Connect ingest. The trkr Android app (android/) reads Health Connect and
// posts batches to POST /api/ingest/health-connect, which runs health_connect_ingest.
// Contract: docs/ANDROID.md. Everything is idempotent on hc:<type>:<id>.

const PROVIDER = "health_connect";
const GARMIN_PACKAGE = "com.garmin.android.apps.connectmobile";

const instant = z.string().refine((s) => !Number.isNaN(new Date(s).getTime()), "Invalid ISO instant");

const record = z.object({
  type: z.string(),
  id: z.string().min(1),
  origin: z.string().optional(),
  start: instant,
  end: instant.optional(),
  data: z.record(z.string(), z.unknown()).default({}),
});

const daily = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  steps: z.number().nullish(),
  distanceM: z.number().nullish(),
  activeKcal: z.number().nullish(),
  totalKcal: z.number().nullish(),
  floors: z.number().nullish(),
});

const ingestInput = z.object({
  deviceId: z.string().optional(),
  appVersion: z.string().optional(),
  records: z.array(record).max(1000).default([]),
  daily: z.array(daily).max(400).default([]),
  deleted: z.array(z.object({ type: z.string(), id: z.string() })).max(1000).default([]),
});

type Rec = z.infer<typeof record>;
type Tally = { inserted: number; updated: number; skipped: number };
const tally = (): Tally => ({ inserted: 0, updated: 0, skipped: 0 });

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const int = (v: unknown) => {
  const n = num(v);
  return n == null ? null : Math.round(n);
};
const extId = (r: { type: string; id: string }) => `hc:${r.type}:${r.id}`;

/** Readable app names for activity titles and notes. */
function appLabel(pkg?: string) {
  if (!pkg) return null;
  if (pkg === GARMIN_PACKAGE) return "Garmin";
  if (pkg.includes("caliber")) return "Caliber";
  if (pkg.includes("samsung") || pkg.includes("shealth")) return "Samsung Health";
  if (pkg.includes("fitbit")) return "Fitbit";
  if (pkg.includes("google.android.apps.fitness")) return "Google Fit";
  return pkg.split(".").slice(-1)[0];
}

type ActivityType = (typeof schema.activityTypeEnum.enumValues)[number];

/** Map Health Connect exercise types (name first, int fallback) to trkr activity types. */
function activityTypeFor(name: string | null, code: number | null): ActivityType {
  const n = (name ?? "").toLowerCase();
  if (/bik|cycl/.test(n)) return "ride";
  if (/run/.test(n)) return "run";
  if (/hik/.test(n)) return "hike";
  if (/walk/.test(n)) return "walk";
  if (/climb|boulder/.test(n)) return "climb";
  if (/strength|weight|calisthenic|lift/.test(n)) return "strength";
  if (/yoga/.test(n)) return "yoga";
  if (/swim/.test(n)) return "swim";
  if (/stretch|pilates|mobility/.test(n)) return "mobility";
  if (/ball|tennis|squash|badminton|sport|soccer|football|basket|golf|skat|ski/.test(n)) return "sport";
  const byCode: Record<number, ActivityType> = {
    8: "ride", 9: "ride", 56: "run", 57: "run", 79: "walk", 37: "hike", 51: "climb",
    70: "strength", 81: "strength", 13: "strength", 83: "yoga", 73: "swim", 74: "swim", 71: "mobility", 48: "mobility",
  };
  return (code != null && byCode[code]) || "other";
}

const pretty = (s: string) => s.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

/** "Bench press x 8, Squat x 5" from session segments (Caliber writes these). */
function segmentSummary(data: Record<string, unknown>) {
  const segs = Array.isArray(data.segments) ? (data.segments as Record<string, unknown>[]) : [];
  const parts = segs
    .map((s) => {
      const name = str(s.segmentTypeName);
      if (!name || /rest|unknown|pause/i.test(name)) return null;
      const reps = int(s.repetitions);
      return reps ? `${pretty(name)} x ${reps}` : pretty(name);
    })
    .filter(Boolean);
  return parts.length ? `Segments: ${parts.join(", ")}` : null;
}

async function garminConnected() {
  const row = await db.query.integrations.findFirst({ where: eq(schema.integrations.provider, "garmin") });
  return !!row?.secret;
}

async function ingestSession(r: Rec, skipGarmin: boolean, t: Tally) {
  if (skipGarmin && r.origin === GARMIN_PACKAGE) return void t.skipped++;
  const startedAt = new Date(r.start);
  let endedAt = r.end ? new Date(r.end) : null;
  let durationS = endedAt ? Math.max(0, Math.round((endedAt.getTime() - startedAt.getTime()) / 1000)) : null;
  // Some apps write all-day placeholder sessions; anything over 8 h is not a real session length.
  if (durationS != null && durationS > 8 * 3600) {
    durationS = null;
    endedAt = null;
  }
  const type = activityTypeFor(str(r.data.exerciseTypeName), int(r.data.exerciseType));
  const externalId = extId(r);

  // A session logged by hand or by the assistant the same day, with a guessed time and no
  // duration, is the same workout: give it the real times instead of adding a second row.
  const day = localDate(startedAt);
  const [guessed] = await db
    .select({ id: schema.activities.id, notes: schema.activities.notes, calories: schema.activities.calories, avgHr: schema.activities.avgHr })
    .from(schema.activities)
    .where(
      and(
        eq(schema.activities.type, type),
        ne(schema.activities.source, "health_connect"),
        sql`${schema.activities.durationS} is null`,
        sql`${schema.activities.startedAt} >= ${startOfLocalDay(day).toISOString()}::timestamptz`,
        sql`${schema.activities.startedAt} < ${new Date(startOfLocalDay(day).getTime() + 86400e3).toISOString()}::timestamptz`,
      ),
    )
    .limit(1);
  if (guessed && durationS) {
    await db
      .update(schema.activities)
      .set({
        startedAt,
        endedAt,
        durationS,
        calories: guessed.calories ?? int(r.data.activeKcal),
        avgHr: guessed.avgHr ?? int(r.data.avgHr),
        maxHr: int(r.data.maxHr),
        updatedAt: new Date(),
      })
      .where(eq(schema.activities.id, guessed.id));
    // Drop an earlier separate copy of this session, if one was inserted before the merge rule existed.
    await db
      .delete(schema.activities)
      .where(and(eq(schema.activities.source, "health_connect"), eq(schema.activities.externalId, externalId)));
    return void t.updated++;
  }

  // Same session already recorded by another source (trkr chat, Garmin direct sync)?
  if (endedAt) {
    const [overlap] = await db
      .select({ id: schema.activities.id })
      .from(schema.activities)
      .where(
        and(
          eq(schema.activities.type, type),
          ne(schema.activities.source, "health_connect"),
          ne(schema.activities.source, "phone"),
          lt(schema.activities.startedAt, endedAt),
          sql`coalesce(${schema.activities.endedAt}, ${schema.activities.startedAt} + interval '1 minute') > ${startedAt.toISOString()}::timestamptz`,
        ),
      )
      .limit(1);
    if (overlap) return void t.skipped++;
  }

  const label = appLabel(r.origin);
  const title = str(r.data.title) ?? `${pretty(str(r.data.exerciseTypeName) ?? type)}${label ? ` (${label})` : ""}`;
  const notes = [str(r.data.notes), segmentSummary(r.data)].filter(Boolean).join("\n") || null;
  const values = {
    type,
    startedAt,
    endedAt,
    durationS,
    distanceM: num(r.data.distanceM),
    avgHr: int(r.data.avgHr),
    maxHr: int(r.data.maxHr),
    calories: int(r.data.activeKcal),
    raw: r,
  };
  const [row] = await db
    .insert(schema.activities)
    .values({ ...values, title, notes, source: "health_connect", externalId })
    .onConflictDoUpdate({
      target: [schema.activities.source, schema.activities.externalId],
      // title, notes, rpe and isCommute stay as the user left them
      set: { ...values, updatedAt: new Date() },
    })
    .returning({ inserted: sql<boolean>`(xmax = 0)`, id: schema.activities.id });
  if (row.inserted) t.inserted++;
  else t.updated++;
  await removePhoneOverlaps(startedAt, endedAt, row.id);
}

const ASLEEP = new Set([2, 4, 5, 6]);

async function ingestSleep(r: Rec, t: Tally) {
  if (!r.end) return void t.skipped++;
  const bedtime = new Date(r.start);
  const wakeTime = new Date(r.end);
  const stages = Array.isArray(r.data.stages) ? (r.data.stages as Record<string, unknown>[]) : [];
  const sum = (codes: number[]) =>
    stages
      .filter((s) => codes.includes(int(s.stage) ?? -1))
      .reduce((acc, s) => acc + (new Date(String(s.end)).getTime() - new Date(String(s.start)).getTime()) / 1000, 0);
  const asleep = stages.length ? sum([...ASLEEP]) : (wakeTime.getTime() - bedtime.getTime()) / 1000;
  const durationS = Math.round(asleep);
  const date = localDate(wakeTime);

  // One row per night per source: keep the main sleep, not a later nap.
  const existing = await db.query.sleep.findFirst({
    where: and(eq(schema.sleep.date, date), eq(schema.sleep.source, "health_connect")),
  });
  const sameRecord = (existing?.raw as { id?: string } | null)?.id === r.id;
  if (existing && !sameRecord && (existing.durationS ?? 0) >= durationS) return void t.skipped++;

  const values = {
    date,
    bedtime,
    wakeTime,
    durationS,
    deepS: stages.length ? Math.round(sum([5])) : null,
    lightS: stages.length ? Math.round(sum([4, 2])) : null,
    remS: stages.length ? Math.round(sum([6])) : null,
    awakeS: stages.length ? Math.round(sum([1, 7])) : null,
    notes: str(r.data.notes),
    source: "health_connect" as const,
    raw: r,
  };
  if (existing) {
    await db.update(schema.sleep).set({ ...values, updatedAt: new Date() }).where(eq(schema.sleep.id, existing.id));
    t.updated++;
  } else {
    await db.insert(schema.sleep).values(values);
    t.inserted++;
  }
}

const METRIC: Record<string, { kind: string; unit: string; field: string }> = {
  RestingHeartRate: { kind: "resting_hr", unit: "bpm", field: "bpm" },
  HeartRateVariabilityRmssd: { kind: "hrv", unit: "ms", field: "rmssdMs" },
  Weight: { kind: "weight", unit: "kg", field: "kg" },
  BodyFat: { kind: "body_fat", unit: "%", field: "percent" },
  OxygenSaturation: { kind: "spo2", unit: "%", field: "percent" },
};

async function upsertMetric(kind: string, value: number, unit: string, recordedAt: Date, externalId: string, raw: unknown) {
  const [row] = await db
    .insert(schema.metrics)
    .values({ kind, value, unit, recordedAt, source: "health_connect", externalId, raw })
    .onConflictDoUpdate({
      target: [schema.metrics.source, schema.metrics.externalId],
      set: { value, unit, recordedAt, raw },
    })
    .returning({ inserted: sql<boolean>`(xmax = 0)` });
  return row.inserted;
}

async function ingestMeal(r: Rec, t: Tally) {
  const [existing] = await db
    .select({ id: schema.meals.id })
    .from(schema.meals)
    .where(and(eq(schema.meals.source, "health_connect"), sql`${schema.meals.raw}->>'id' = ${r.id}`))
    .limit(1);
  const mealNames: Record<number, string> = { 1: "breakfast", 2: "lunch", 3: "dinner", 4: "snack" };
  const values = {
    eatenAt: new Date(r.start),
    name: mealNames[int(r.data.mealType) ?? 0] ?? null,
    description: str(r.data.name) ?? `Food from ${appLabel(r.origin) ?? "Health Connect"}`,
    calories: int(r.data.energyKcal),
    proteinG: num(r.data.proteinG),
    carbsG: num(r.data.carbsG),
    fatG: num(r.data.fatG),
    fiberG: num(r.data.fiberG),
    source: "health_connect" as const,
    raw: r,
  };
  if (existing) {
    await db.update(schema.meals).set(values).where(eq(schema.meals.id, existing.id));
    t.updated++;
  } else {
    await db.insert(schema.meals).values(values);
    t.inserted++;
  }
}

async function applyDeletes(deleted: { type: string; id: string }[]) {
  let n = 0;
  for (const d of deleted) {
    const externalId = extId(d);
    if (d.type === "ExerciseSession") {
      n += (await db.delete(schema.activities).where(and(eq(schema.activities.source, "health_connect"), eq(schema.activities.externalId, externalId))).returning({ id: schema.activities.id })).length;
    } else if (d.type === "SleepSession") {
      n += (await db.delete(schema.sleep).where(and(eq(schema.sleep.source, "health_connect"), sql`${schema.sleep.raw}->>'id' = ${d.id}`)).returning({ id: schema.sleep.id })).length;
    } else if (d.type === "Nutrition") {
      n += (await db.delete(schema.meals).where(and(eq(schema.meals.source, "health_connect"), sql`${schema.meals.raw}->>'id' = ${d.id}`)).returning({ id: schema.meals.id })).length;
    } else {
      n += (await db.delete(schema.metrics).where(and(eq(schema.metrics.source, "health_connect"), eq(schema.metrics.externalId, externalId))).returning({ id: schema.metrics.id })).length;
    }
  }
  return n;
}

export async function ingestHealthConnect(input: z.infer<typeof ingestInput>) {
  const result = { activities: tally(), sleep: tally(), metrics: tally(), meals: tally(), deleted: 0, ignored: 0 };
  const skipGarmin = await garminConnected();

  for (const r of input.records) {
    if (r.type === "ExerciseSession") await ingestSession(r, skipGarmin, result.activities);
    else if (r.type === "SleepSession") await ingestSleep(r, result.sleep);
    else if (r.type === "Nutrition") await ingestMeal(r, result.meals);
    else if (METRIC[r.type]) {
      const m = METRIC[r.type];
      const value = num(r.data[m.field]);
      if (value == null) {
        result.metrics.skipped++;
        continue;
      }
      const inserted = await upsertMetric(m.kind, value, m.unit, new Date(r.start), extId(r), r);
      if (inserted) result.metrics.inserted++;
      else result.metrics.updated++;
    } else result.ignored++;
  }

  // Daily aggregates are already deduped across apps by Health Connect's priority list.
  for (const d of input.daily) {
    const noon = new Date(startOfLocalDay(d.date).getTime() + 12 * 3600e3);
    const kinds: [string, number | null | undefined, string][] = [
      ["steps", d.steps, "steps"],
      ["distance_km", d.distanceM != null ? d.distanceM / 1000 : null, "km"],
      ["active_kcal", d.activeKcal, "kcal"],
      ["total_kcal", d.totalKcal, "kcal"],
      ["floors", d.floors, "floors"],
    ];
    for (const [kind, value, unit] of kinds) {
      if (value == null) continue;
      const inserted = await upsertMetric(kind, value, unit, noon, `hc:daily:${kind}:${d.date}`, d);
      if (inserted) result.metrics.inserted++;
      else result.metrics.updated++;
    }
  }

  result.deleted = await applyDeletes(input.deleted);

  await db
    .insert(schema.integrations)
    .values({
      provider: PROVIDER,
      config: { deviceId: input.deviceId, appVersion: input.appVersion },
      lastSyncAt: new Date(),
      lastStatus: "ok",
      lastError: null,
    })
    .onConflictDoUpdate({
      target: schema.integrations.provider,
      set: {
        ...(input.deviceId ? { config: { deviceId: input.deviceId, appVersion: input.appVersion } } : {}),
        lastSyncAt: new Date(),
        lastStatus: "ok",
        lastError: null,
        updatedAt: new Date(),
      },
    });
  return result;
}

export const healthConnectIngest = defineTool({
  name: "health_connect_ingest",
  description: "Ingest a batch from the trkr Android app (Health Connect). Internal; see docs/ANDROID.md.",
  internal: true,
  input: ingestInput,
  async run(input) {
    return ingestHealthConnect(input);
  },
});

export const healthConnectStatus = defineTool({
  name: "health_connect_status",
  description:
    "Health Connect sync status from the trkr Android app: last sync, device, and how many rows came from Health Connect (phone steps, Samsung sleep, Caliber sessions...).",
  readOnly: true,
  input: z.object({}),
  async run() {
    const row = await db.query.integrations.findFirst({ where: eq(schema.integrations.provider, PROVIDER) });
    const counts = async (table: typeof schema.activities | typeof schema.sleep | typeof schema.metrics | typeof schema.meals) => {
      const [r] = await db.select({ n: count() }).from(table).where(eq(table.source, "health_connect"));
      return r.n;
    };
    const [latest] = await db
      .select({ at: max(schema.activities.startedAt) })
      .from(schema.activities)
      .where(eq(schema.activities.source, "health_connect"));
    if (!row && !latest.at) return { connected: false };
    return {
      connected: !!row,
      lastSyncAt: row?.lastSyncAt ?? null,
      device: row?.config ?? null,
      counts: {
        activities: await counts(schema.activities),
        sleep: await counts(schema.sleep),
        metrics: await counts(schema.metrics),
        meals: await counts(schema.meals),
      },
      latestActivity: latest.at,
    };
  },
});

export default [healthConnectIngest, healthConnectStatus];
