import { z } from "zod";
import { and, asc, count, eq, gt, inArray, isNull, max, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { defineTool, isoDate, isoDateTime, ToolError } from "./registry";
import { encrypt, decrypt } from "@/lib/crypto";
import { mergeGarminStrength, mergeGarminStrengthSince } from "@/lib/garmin-merge";
import { removePhoneOverlaps } from "./movement";

// Garmin Connect sync plumbing. The sync itself runs in Python (scripts/garmin,
// api/garmin/sync.py) and talks to these tools over REST. Only garmin_status is
// visible to agents; everything else is internal (REST only).

const PROVIDER = "garmin";
const activityType = z.enum(schema.activityTypeEnum.enumValues);

/** Commute detection heuristic, editable via garmin_set_config. */
const DEFAULT_CONFIG = {
  commute: {
    enabled: true,
    weekdays: [1, 2, 3, 4, 5], // 1 = Monday ... 7 = Sunday
    windows: [
      { from: "06:00", to: "10:00" },
      { from: "16:00", to: "20:00" },
    ],
    maxMinutes: 60,
    types: ["ride"],
  },
};

const configInput = z.object({
  commute: z
    .object({
      enabled: z.boolean().optional(),
      weekdays: z.array(z.number().int().min(1).max(7)).optional(),
      windows: z.array(z.object({ from: z.string().regex(/^\d{2}:\d{2}$/), to: z.string().regex(/^\d{2}:\d{2}$/) })).optional(),
      maxMinutes: z.number().positive().optional(),
      types: z.array(activityType).optional(),
    })
    .optional(),
});

async function getRow() {
  return db.query.integrations.findFirst({ where: eq(schema.integrations.provider, PROVIDER) });
}

async function touch(patch: Partial<typeof schema.integrations.$inferInsert>) {
  await db
    .insert(schema.integrations)
    .values({ provider: PROVIDER, ...patch })
    .onConflictDoUpdate({ target: schema.integrations.provider, set: { ...patch, updatedAt: new Date() } });
}

/** xmax = 0 is true for a freshly inserted row in an ON CONFLICT upsert. */
const wasInserted = sql<boolean>`(xmax = 0)`.as("inserted");

function tally(rows: { inserted: boolean }[]) {
  const inserted = rows.filter((r) => r.inserted).length;
  return { received: rows.length, inserted, updated: rows.length - inserted };
}

// ---------- Public status ----------

export const garminStatus = defineTool({
  name: "garmin_status",
  description:
    "Garmin sync status: whether an account is connected, last sync time/status/error, and how many Garmin-sourced rows exist.",
  readOnly: true,
  input: z.object({}),
  async run() {
    const row = await getRow();
    const [a] = await db
      .select({ n: count(), latest: max(schema.activities.startedAt) })
      .from(schema.activities)
      .where(eq(schema.activities.source, "garmin"));
    const [s] = await db
      .select({ n: count(), latest: max(schema.sleep.date) })
      .from(schema.sleep)
      .where(eq(schema.sleep.source, "garmin"));
    const [m] = await db
      .select({ n: count(), latest: max(schema.metrics.recordedAt) })
      .from(schema.metrics)
      .where(eq(schema.metrics.source, "garmin"));
    return {
      connected: !!row?.secret,
      lastSyncAt: row?.lastSyncAt ?? null,
      lastStatus: row?.lastStatus ?? null,
      lastError: row?.lastError ?? null,
      counts: {
        activities: a.n,
        sleep: s.n,
        metrics: m.n,
      },
      latest: { activity: a.latest, sleep: s.latest, metric: m.latest },
    };
  },
});

// ---------- Internal: tokens, config, sync status ----------

export const garminSaveTokens = defineTool({
  name: "garmin_save_tokens",
  description: "Store the Garmin session token blob (encrypted at rest). Used by scripts/garmin/login.py and sync.py.",
  internal: true,
  input: z.object({
    tokens: z.union([z.string(), z.record(z.string(), z.unknown())]).describe("Token JSON from garminconnect client.dumps()"),
  }),
  async run({ tokens }) {
    const json = typeof tokens === "string" ? tokens : JSON.stringify(tokens);
    let parsed: unknown;
    try {
      parsed = JSON.parse(json);
    } catch {
      throw new ToolError("tokens must be valid JSON", 422);
    }
    if (!parsed || typeof parsed !== "object" || !("di_refresh_token" in parsed)) {
      throw new ToolError("tokens must contain di_refresh_token", 422);
    }
    // Token refreshes happen on every run; only a fresh login (or recovering from a lost
    // session) should reset the status, so the last sync result stays visible
    const row = await getRow();
    const fresh = !row?.secret || row.lastStatus === "reauth_required";
    await touch({ secret: await encrypt(json), ...(fresh ? { lastStatus: "connected", lastError: null } : {}) });
    return { saved: true };
  },
});

export const garminGetTokens = defineTool({
  name: "garmin_get_tokens",
  description: "Return the decrypted Garmin token blob and sync config. Internal.",
  internal: true,
  input: z.object({}),
  async run() {
    const row = await getRow();
    const config = { ...DEFAULT_CONFIG, ...((row?.config as object) ?? {}) };
    if (!row?.secret) return { tokens: null, config };
    try {
      return { tokens: await decrypt(row.secret), config };
    } catch {
      throw new ToolError("Stored Garmin tokens could not be decrypted (is TRKR_ENCRYPTION_KEY correct?). Run login.py again.", 500);
    }
  },
});

export const garminSetConfig = defineTool({
  name: "garmin_set_config",
  description: "Merge settings into the Garmin integration config (commute detection windows etc.). Internal.",
  internal: true,
  input: configInput,
  async run(i) {
    const row = await getRow();
    const current = (row?.config ?? {}) as { commute?: object };
    const commute = { ...DEFAULT_CONFIG.commute, ...(current.commute ?? {}), ...(i.commute ?? {}) };
    const config = { ...current, commute };
    await touch({ config });
    return config;
  },
});

export const garminRecordSync = defineTool({
  name: "garmin_record_sync",
  description: "Record the outcome of a Garmin sync run. Internal.",
  internal: true,
  input: z.object({
    status: z.enum(["ok", "partial", "error", "reauth_required"]),
    error: z.string().max(2000).optional(),
  }),
  async run({ status, error }) {
    const patch: Partial<typeof schema.integrations.$inferInsert> = {
      lastStatus: status,
      lastError: error ?? null,
    };
    if (status === "ok" || status === "partial") patch.lastSyncAt = new Date();
    await touch(patch);
    return { recorded: status };
  },
});

// ---------- Internal: upserts ----------

const garminActivity = z.object({
  externalId: z.string().min(1),
  type: activityType,
  title: z.string().nullish(),
  startedAt: isoDateTime,
  durationS: z.number().nonnegative().nullish(),
  distanceM: z.number().nonnegative().nullish(),
  elevationGainM: z.number().nullish(),
  avgHr: z.number().nullish(),
  maxHr: z.number().nullish(),
  calories: z.number().nullish(),
  isCommute: z.boolean().optional(),
  raw: z.unknown().optional(),
});

const int = (n: number | null | undefined) => (n == null ? null : Math.round(n));

export const garminUpsertActivities = defineTool({
  name: "garmin_upsert_activities",
  description:
    "Idempotent upsert of Garmin activities on (source='garmin', external_id). Does not overwrite notes, rpe or isCommute on existing rows. A strength recording that overlaps a session logged in trkr is merged into it (see src/lib/garmin-merge.ts). Internal.",
  internal: true,
  input: z.object({ activities: z.array(garminActivity).max(500) }),
  async run({ activities }) {
    const out: { inserted: boolean }[] = [];
    const merged: { externalId: string; into: string }[] = [];
    for (const a of activities) {
      const startedAt = new Date(a.startedAt);
      if (Number.isNaN(startedAt.getTime())) throw new ToolError(`Invalid startedAt: ${a.startedAt}`, 422);
      const durationS = int(a.durationS);
      const values = {
        type: a.type,
        title: a.title ?? null,
        startedAt,
        endedAt: durationS ? new Date(startedAt.getTime() + durationS * 1000) : null,
        durationS,
        distanceM: a.distanceM ?? null,
        elevationGainM: a.elevationGainM ?? null,
        avgHr: int(a.avgHr),
        maxHr: int(a.maxHr),
        calories: int(a.calories),
        raw: a.raw ?? null,
      };
      const [row] = await db
        .insert(schema.activities)
        .values({ ...values, isCommute: a.isCommute ?? false, source: "garmin", externalId: a.externalId })
        .onConflictDoUpdate({
          target: [schema.activities.source, schema.activities.externalId],
          // title, notes, rpe and isCommute stay as the user left them; a merge record survives
          set: {
            ...values,
            title: sql`coalesce(${schema.activities.title}, excluded.title)`,
            raw: sql`case when ${schema.activities.raw} ? '_merge' then coalesce(excluded.raw, '{}'::jsonb) || jsonb_build_object('_merge', ${schema.activities.raw}->'_merge') else excluded.raw end`,
            updatedAt: new Date(),
          },
        })
        .returning({ inserted: wasInserted, id: schema.activities.id });
      out.push(row);
      // The watch has better data than phone activity detection for the same window
      await removePhoneOverlaps(startedAt, values.endedAt, row.id);
      // A watch "Strength" recording of a session the user logged in trkr becomes part of that session
      if (a.type === "strength") {
        const into = await mergeGarminStrength(row.id);
        if (into) merged.push({ externalId: a.externalId, into });
      }
    }
    return { ...tally(out), merged };
  },
});

const garminSleep = z.object({
  date: isoDate.describe("Calendar date you woke up on"),
  bedtime: isoDateTime.nullish(),
  wakeTime: isoDateTime.nullish(),
  durationS: z.number().nullish(),
  deepS: z.number().nullish(),
  lightS: z.number().nullish(),
  remS: z.number().nullish(),
  awakeS: z.number().nullish(),
  score: z.number().nullish(),
  avgHrv: z.number().nullish(),
  restingHr: z.number().nullish(),
  respiration: z.number().nullish(),
  raw: z.unknown().optional(),
});

export const garminUpsertSleep = defineTool({
  name: "garmin_upsert_sleep",
  description: "Idempotent upsert of Garmin sleep nights on (date, source='garmin'). Internal.",
  internal: true,
  input: z.object({ nights: z.array(garminSleep).max(400) }),
  async run({ nights }) {
    const out: { inserted: boolean }[] = [];
    for (const n of nights) {
      const values = {
        bedtime: n.bedtime ? new Date(n.bedtime) : null,
        wakeTime: n.wakeTime ? new Date(n.wakeTime) : null,
        durationS: int(n.durationS),
        deepS: int(n.deepS),
        lightS: int(n.lightS),
        remS: int(n.remS),
        awakeS: int(n.awakeS),
        score: int(n.score),
        avgHrv: n.avgHrv ?? null,
        restingHr: int(n.restingHr),
        respiration: n.respiration ?? null,
        raw: n.raw ?? null,
      };
      const [row] = await db
        .insert(schema.sleep)
        .values({ ...values, date: n.date, source: "garmin" })
        .onConflictDoUpdate({
          target: [schema.sleep.date, schema.sleep.source],
          set: { ...values, updatedAt: new Date() },
        })
        .returning({ inserted: wasInserted });
      out.push(row);
    }
    return tally(out);
  },
});

const garminMetric = z.object({
  externalId: z.string().min(1).describe("Stable per kind+day, e.g. garmin:resting_hr:2026-10-16"),
  kind: z.string().min(1).describe("resting_hr, hrv, body_battery, steps, vo2max, stress, weight..."),
  value: z.number(),
  unit: z.string().nullish(),
  recordedAt: isoDateTime,
  raw: z.unknown().optional(),
});

export const garminUpsertMetrics = defineTool({
  name: "garmin_upsert_metrics",
  description: "Idempotent upsert of Garmin daily metrics on (source='garmin', external_id). Internal.",
  internal: true,
  input: z.object({ metrics: z.array(garminMetric).max(2000) }),
  async run({ metrics }) {
    const out: { inserted: boolean }[] = [];
    for (const m of metrics) {
      const recordedAt = new Date(m.recordedAt);
      if (Number.isNaN(recordedAt.getTime())) throw new ToolError(`Invalid recordedAt: ${m.recordedAt}`, 422);
      const values = { kind: m.kind, value: m.value, unit: m.unit ?? null, recordedAt, raw: m.raw ?? null };
      const [row] = await db
        .insert(schema.metrics)
        .values({ ...values, source: "garmin", externalId: m.externalId })
        .onConflictDoUpdate({
          target: [schema.metrics.source, schema.metrics.externalId],
          set: values,
        })
        .returning({ inserted: wasInserted });
      out.push(row);
    }
    return tally(out);
  },
});

// ---------- Internal: strength sessions -> Garmin ----------

type Pushed = Record<string, { externalId: string; hash: string; at: string }>;

export const garminStrengthToPush = defineTool({
  name: "garmin_strength_to_push",
  description:
    "Completed strength sessions from the last N days that have sets, with their sets (exercise name, reps, kg, seconds, logged time) and what was last pushed to Garmin. Used by the Garmin sync to write sets to Garmin. Internal.",
  internal: true,
  input: z.object({ days: z.number().int().min(1).max(60).default(14), activityId: z.string().uuid().optional() }),
  async run({ days, activityId }) {
    const since = new Date(Date.now() - days * 86400_000);
    const acts = await db
      .select()
      .from(schema.activities)
      .where(
        and(
          eq(schema.activities.type, "strength"),
          eq(schema.activities.status, "completed"),
          gt(schema.activities.startedAt, since),
          ...(activityId ? [eq(schema.activities.id, activityId)] : []),
        ),
      );
    if (!acts.length) return { sessions: [] };
    const sets = await db
      .select({
        activityId: schema.sets.activityId,
        reps: schema.sets.reps,
        weightKg: schema.sets.weightKg,
        durationS: schema.sets.durationS,
        isWarmup: schema.sets.isWarmup,
        createdAt: schema.sets.createdAt,
        exerciseName: schema.exercises.name,
      })
      .from(schema.sets)
      .innerJoin(schema.exercises, eq(schema.sets.exerciseId, schema.exercises.id))
      .where(inArray(schema.sets.activityId, acts.map((a) => a.id)))
      .orderBy(asc(schema.sets.createdAt));
    const pushed = (((await getRow())?.config as { pushed?: Pushed } | undefined)?.pushed ?? {}) as Pushed;
    return {
      sessions: acts
        .map((a) => ({
          id: a.id,
          title: a.title,
          source: a.source,
          externalId: a.externalId,
          startedAt: a.startedAt,
          endedAt: a.endedAt,
          durationS: a.durationS,
          sets: sets.filter((s) => s.activityId === a.id),
          pushed: pushed[a.id] ?? null,
        }))
        .filter((s) => s.sets.length),
    };
  },
});

// ---------- Internal: climbs logged in trkr -> Garmin ----------

const CLIMB_SLACK_MS = 20 * 60 * 1000;
const climbEnd = (a: { startedAt: Date; endedAt: Date | null; durationS: number | null }) =>
  a.endedAt ?? new Date(a.startedAt.getTime() + (a.durationS ?? 3600) * 1000);

export const garminClimbsToPush = defineTool({
  name: "garmin_climbs_to_push",
  description:
    "Completed climbing sessions from the last N days that the watch did not record (or that an earlier push created on Garmin), with RPE, route styles and what was last pushed. A climb overlapping a watch-recorded climb is left out. Used by the Garmin sync to create manual Garmin activities. Internal.",
  internal: true,
  input: z.object({ days: z.number().int().min(1).max(60).default(14), activityId: z.string().uuid().optional() }),
  async run({ days, activityId }) {
    const since = new Date(Date.now() - days * 86400_000);
    const acts = await db
      .select()
      .from(schema.activities)
      .where(
        and(
          eq(schema.activities.type, "climb"),
          eq(schema.activities.status, "completed"),
          gt(schema.activities.startedAt, since),
          ...(activityId ? [eq(schema.activities.id, activityId)] : []),
        ),
      );
    if (!acts.length) return { sessions: [] };
    const pushed = (((await getRow())?.config as { pushed?: Pushed } | undefined)?.pushed ?? {}) as Pushed;
    // Watch recordings: a climb we created on Garmin is linked in place, so these are real recordings
    const watch = acts.filter((a) => a.source === "garmin" && !pushed[a.id]);
    const recordedOnWatch = (a: (typeof acts)[number]) =>
      watch.some(
        (w) =>
          w.startedAt.getTime() < climbEnd(a).getTime() + CLIMB_SLACK_MS &&
          climbEnd(w).getTime() + CLIMB_SLACK_MS > a.startedAt.getTime(),
      );
    const candidates = acts.filter((a) => (a.source === "garmin" ? !!pushed[a.id] : !recordedOnWatch(a)));
    if (!candidates.length) return { sessions: [] };
    const styles = await db
      .selectDistinct({ activityId: schema.climbs.activityId, style: schema.climbs.style })
      .from(schema.climbs)
      .where(inArray(schema.climbs.activityId, candidates.map((a) => a.id)));
    return {
      sessions: candidates.map((a) => ({
        id: a.id,
        title: a.title,
        notes: a.notes,
        source: a.source,
        externalId: a.externalId,
        startedAt: a.startedAt,
        endedAt: a.endedAt,
        durationS: a.durationS,
        rpe: a.rpe,
        styles: styles.filter((s) => s.activityId === a.id).map((s) => s.style),
        pushed: pushed[a.id] ?? null,
      })),
    };
  },
});

export const garminMarkPushed = defineTool({
  name: "garmin_mark_pushed",
  description:
    "Record that a strength session's sets, or a climb, were written to a Garmin activity. link=true also ties the trkr session to that Garmin activity (source garmin, external id), so the sync updates it instead of importing a copy. Internal.",
  internal: true,
  input: z.object({ activityId: z.string().uuid(), externalId: z.string().min(1), hash: z.string(), link: z.boolean().optional() }),
  async run({ activityId, externalId, hash, link }) {
    if (link) {
      const [row] = await db
        .update(schema.activities)
        .set({ source: "garmin", externalId, updatedAt: new Date() })
        .where(and(eq(schema.activities.id, activityId), isNull(schema.activities.externalId)))
        .returning({ id: schema.activities.id });
      if (!row) throw new ToolError("Session not found, or already linked to a Garmin activity", 409);
    }
    const current = ((await getRow())?.config ?? {}) as { pushed?: Pushed };
    const cutoff = Date.now() - 60 * 86400_000;
    const pushed: Pushed = Object.fromEntries(Object.entries(current.pushed ?? {}).filter(([, v]) => new Date(v.at).getTime() > cutoff));
    pushed[activityId] = { externalId, hash, at: new Date().toISOString() };
    await touch({ config: { ...current, pushed } });
    return { recorded: true };
  },
});

export const garminMergeDuplicates = defineTool({
  name: "garmin_merge_duplicates",
  description:
    "Merge watch strength recordings into the overlapping sessions logged in trkr, over the last N days. Each merged row keeps the originals in raw._merge. Internal.",
  internal: true,
  input: z.object({ days: z.number().int().min(1).max(400).default(30) }),
  async run({ days }) {
    return { merged: await mergeGarminStrengthSince(new Date(Date.now() - days * 86400_000)) };
  },
});

export default [
  garminStatus,
  garminSaveTokens,
  garminGetTokens,
  garminSetConfig,
  garminRecordSync,
  garminUpsertActivities,
  garminUpsertSleep,
  garminUpsertMetrics,
  garminStrengthToPush,
  garminClimbsToPush,
  garminMarkPushed,
  garminMergeDuplicates,
];
