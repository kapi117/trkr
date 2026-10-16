import { z } from "zod";
import { and, desc, eq, gte, lt } from "drizzle-orm";
import { db, schema } from "@/db";
import { defineTool, isoDate, isoDateTime, sourceInput, uuid, ToolError } from "./registry";
import { localDate, parseWhen, startOfLocalDay } from "@/lib/time";

const stripRaw = <T extends { raw?: unknown }>(row: T) => ({ ...row, raw: undefined });

export const logSleep = defineTool({
  name: "log_sleep",
  description:
    "Log or update one night of sleep. `date` is the wake-up date (the morning you woke), default: the local date of wakeTime, else today. Give durationHours (e.g. 6.5) or bedtime and wakeTime; durationHours wins if both are given. quality is subjective 1-5. Upserts per (date, source): calling again for the same date replaces only the fields you send. Garmin-synced nights are stored under source 'garmin' separately from manual or agent entries.",
  input: z.object({
    date: isoDate.optional().describe("Wake-up date YYYY-MM-DD"),
    durationHours: z.number().positive().max(24).optional().describe("Total sleep in hours, e.g. 6.5"),
    bedtime: isoDateTime.optional(),
    wakeTime: isoDateTime.optional(),
    quality: z.number().int().min(1).max(5).optional().describe("Subjective quality 1 (awful) to 5 (great)"),
    notes: z.string().optional(),
    source: sourceInput,
  }),
  async run(i, ctx) {
    const bedtime = i.bedtime ? parseWhen(i.bedtime) : undefined;
    const wakeTime = i.wakeTime ? parseWhen(i.wakeTime) : undefined;
    let durationS: number | undefined;
    if (i.durationHours != null) durationS = Math.round(i.durationHours * 3600);
    else if (bedtime && wakeTime) {
      durationS = Math.round((wakeTime.getTime() - bedtime.getTime()) / 1000);
      if (durationS <= 0) throw new ToolError("wakeTime must be after bedtime", 422);
    }
    if (durationS == null && i.quality == null && i.notes == null && !bedtime && !wakeTime) {
      throw new ToolError("Provide durationHours, bedtime and wakeTime, quality or notes", 422);
    }
    const date = i.date ?? (wakeTime ? localDate(wakeTime) : localDate());
    const source = i.source ?? (ctx.channel === "app" ? "manual" : "agent");
    const fields = { bedtime, wakeTime, durationS, quality: i.quality, notes: i.notes };
    const set = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
    const [row] = await db
      .insert(schema.sleep)
      .values({ date, source, ...fields })
      .onConflictDoUpdate({ target: [schema.sleep.date, schema.sleep.source], set: { ...set, updatedAt: new Date() } })
      .returning();
    return stripRaw(row);
  },
});

export const listSleep = defineTool({
  name: "list_sleep",
  description:
    "List sleep nights, newest first, by wake-up date in [from, to). A date can have several rows (manual, agent, garmin sources). Durations are in seconds (durationS); divide by 3600 for hours.",
  readOnly: true,
  input: z.object({
    from: isoDate.optional(),
    to: isoDate.optional().describe("Exclusive end date"),
    limit: z.number().int().min(1).max(365).default(30),
  }),
  async run(i) {
    const where = [];
    if (i.from) where.push(gte(schema.sleep.date, i.from));
    if (i.to) where.push(lt(schema.sleep.date, i.to));
    const rows = await db
      .select()
      .from(schema.sleep)
      .where(and(...where))
      .orderBy(desc(schema.sleep.date), desc(schema.sleep.createdAt))
      .limit(i.limit);
    return rows.map(stripRaw);
  },
});

export const deleteSleep = defineTool({
  name: "delete_sleep",
  description: "Delete a sleep row by id.",
  input: z.object({ id: uuid }),
  async run({ id }) {
    const rows = await db.delete(schema.sleep).where(eq(schema.sleep.id, id)).returning({ id: schema.sleep.id });
    if (!rows.length) throw new ToolError("Sleep entry not found", 404);
    return { deleted: id };
  },
});

// Default units for common kinds, applied when `unit` is omitted.
const DEFAULT_UNITS: Record<string, string> = {
  weight: "kg",
  resting_hr: "bpm",
  hrv: "ms",
  vo2max: "ml/kg/min",
  body_battery: "score",
  steps: "steps",
  grip_kg: "kg",
  b12: "pmol/L",
  vitamin_d: "nmol/L",
  omega3_index: "%",
  ferritin: "ug/L",
  apob: "mg/dL",
  mood: "1-5",
  energy: "1-5",
  focus: "1-5",
};

export const logMetric = defineTool({
  name: "log_metric",
  description:
    "Log one measurement as a time series point. kind is a lowercase snake_case name; use these when they apply so trends line up: weight (kg), resting_hr (bpm), hrv (ms), vo2max (ml/kg/min), body_battery (0-100), steps (count), grip_kg (kg), blood markers b12 (pmol/L), vitamin_d (nmol/L), omega3_index (%), ferritin (ug/L), apob (mg/dL), and subjective mood, energy, focus (1-5). Any other kind is allowed. unit defaults from the kind when known. recordedAt defaults to now (use the lab or measurement date for blood tests).",
  input: z.object({
    kind: z.string().min(1).describe("e.g. weight, resting_hr, hrv, vo2max, b12, mood"),
    value: z.number(),
    unit: z.string().optional(),
    recordedAt: isoDateTime.optional(),
    notes: z.string().optional(),
    source: sourceInput,
  }),
  async run(i, ctx) {
    const kind = i.kind.trim().toLowerCase().replace(/[\s-]+/g, "_");
    const [row] = await db
      .insert(schema.metrics)
      .values({
        kind,
        value: i.value,
        unit: i.unit ?? DEFAULT_UNITS[kind],
        recordedAt: parseWhen(i.recordedAt),
        notes: i.notes,
        source: i.source ?? (ctx.channel === "app" ? "manual" : "agent"),
      })
      .returning();
    return stripRaw(row);
  },
});

export const updateMetric = defineTool({
  name: "update_metric",
  description:
    "Edit one metric point by id. Send only the fields to change: kind, value, unit, recordedAt, notes (null clears notes). Changing kind without a unit applies that kind's default unit only if the point has none.",
  input: z.object({
    id: uuid,
    kind: z.string().min(1).optional(),
    value: z.number().optional(),
    unit: z.string().nullable().optional(),
    recordedAt: isoDateTime.optional(),
    notes: z.string().nullable().optional(),
  }),
  async run({ id, ...i }) {
    const patch: Partial<typeof schema.metrics.$inferInsert> = {};
    if (i.kind) patch.kind = i.kind.trim().toLowerCase().replace(/[\s-]+/g, "_");
    if (i.value !== undefined) patch.value = i.value;
    if (i.unit !== undefined) patch.unit = i.unit?.trim() || null;
    if (i.recordedAt) patch.recordedAt = parseWhen(i.recordedAt);
    if (i.notes !== undefined) patch.notes = i.notes?.trim() || null;
    if (!Object.keys(patch).length) throw new ToolError("Nothing to update", 422);
    if (patch.kind && patch.unit === undefined) {
      const [cur] = await db.select({ unit: schema.metrics.unit }).from(schema.metrics).where(eq(schema.metrics.id, id));
      if (cur && !cur.unit && DEFAULT_UNITS[patch.kind]) patch.unit = DEFAULT_UNITS[patch.kind];
    }
    const [row] = await db.update(schema.metrics).set(patch).where(eq(schema.metrics.id, id)).returning();
    if (!row) throw new ToolError("Metric not found", 404);
    return stripRaw(row);
  },
});

export const listMetrics = defineTool({
  name: "list_metrics",
  description:
    "List metric points, newest first. Filter by kind (e.g. weight, hrv) and local date range [from, to). Omit kind to list every kind.",
  readOnly: true,
  input: z.object({
    kind: z.string().optional(),
    from: isoDate.optional(),
    to: isoDate.optional().describe("Exclusive end date"),
    limit: z.number().int().min(1).max(1000).default(100),
  }),
  async run(i) {
    const where = [];
    if (i.kind) where.push(eq(schema.metrics.kind, i.kind.trim().toLowerCase().replace(/[\s-]+/g, "_")));
    if (i.from) where.push(gte(schema.metrics.recordedAt, startOfLocalDay(i.from)));
    if (i.to) where.push(lt(schema.metrics.recordedAt, startOfLocalDay(i.to)));
    const rows = await db
      .select()
      .from(schema.metrics)
      .where(and(...where))
      .orderBy(desc(schema.metrics.recordedAt))
      .limit(i.limit);
    return rows.map(stripRaw);
  },
});

export const deleteMetric = defineTool({
  name: "delete_metric",
  description: "Delete a metric point by id.",
  input: z.object({ id: uuid }),
  async run({ id }) {
    const rows = await db.delete(schema.metrics).where(eq(schema.metrics.id, id)).returning({ id: schema.metrics.id });
    if (!rows.length) throw new ToolError("Metric not found", 404);
    return { deleted: id };
  },
});

export default [logSleep, listSleep, deleteSleep, logMetric, updateMetric, listMetrics, deleteMetric];
