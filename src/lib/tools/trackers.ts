import { z } from "zod";
import { and, desc, eq, gte, ilike, lt, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { defineTool, isoDate, isoDateTime, sourceInput, uuid, ToolError } from "./registry";
import { addDays, localDate, parseWhen, periodRange, startOfLocalDay } from "@/lib/time";

// Custom trackers: anything worth logging that has no dedicated table (reading,
// water, poop, headaches, meditation, habits). Weekly totals, never streaks.

const kind = z.enum(["count", "duration", "scale", "boolean", "number", "text"]);
const field = z.object({
  key: z.string().regex(/^[a-z0-9_]+$/),
  label: z.string(),
  type: z.enum(["number", "scale", "text", "choice"]),
  options: z.array(z.string()).optional(),
  min: z.number().optional(),
  max: z.number().optional(),
});

type Tracker = typeof schema.trackers.$inferSelect;

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40) || "tracker";

/** Find a tracker by key, exact name, or a loose name match ("Reading" / "read"). */
export async function findTracker(ref: string): Promise<Tracker | undefined> {
  const r = ref.trim();
  const [exact] = await db
    .select()
    .from(schema.trackers)
    .where(or(eq(schema.trackers.key, slug(r)), ilike(schema.trackers.name, r)))
    .limit(1);
  if (exact) return exact;
  const [loose] = await db
    .select()
    .from(schema.trackers)
    .where(and(eq(schema.trackers.archived, false), or(ilike(schema.trackers.name, `%${r}%`), ilike(schema.trackers.key, `%${slug(r)}%`))))
    .limit(1);
  return loose;
}

/** Sum for count/duration/number, entry count otherwise, over [from, to). */
async function periodTotal(t: Tracker, from: Date, to: Date) {
  const [row] = await db
    .select({
      n: sql<number>`count(*)::int`,
      sum: sql<number | null>`sum(${schema.trackerEntries.value})`,
      avg: sql<number | null>`avg(${schema.trackerEntries.value})`,
    })
    .from(schema.trackerEntries)
    .where(and(eq(schema.trackerEntries.trackerId, t.id), gte(schema.trackerEntries.at, from), lt(schema.trackerEntries.at, to)));
  const summed = ["count", "duration", "number"].includes(t.kind);
  return {
    entries: row.n,
    total: summed ? Math.round((row.sum ?? 0) * 10) / 10 : row.n,
    average: row.avg == null ? null : Math.round(row.avg * 10) / 10,
  };
}

export const listTrackers = defineTool({
  name: "list_trackers",
  description:
    "List custom trackers (reading, water, poop, headaches, habits...) with this week's total, the target if any, and the last entry.",
  readOnly: true,
  input: z.object({ includeArchived: z.boolean().default(false) }),
  async run({ includeArchived }) {
    const rows = await db
      .select()
      .from(schema.trackers)
      .where(includeArchived ? undefined : eq(schema.trackers.archived, false))
      .orderBy(schema.trackers.name);
    const week = periodRange("week");
    return Promise.all(
      rows.map(async (t) => {
        const [last] = await db
          .select()
          .from(schema.trackerEntries)
          .where(eq(schema.trackerEntries.trackerId, t.id))
          .orderBy(desc(schema.trackerEntries.at))
          .limit(1);
        return { ...t, thisWeek: await periodTotal(t, startOfLocalDay(week.from), startOfLocalDay(week.to)), lastEntry: last ?? null };
      }),
    );
  },
});

const trackerFields = {
  name: z.string().min(1),
  description: z.string().optional(),
  kind: kind
    .optional()
    .describe("count (tally, default), duration (minutes), scale (1..scaleMax), boolean (did it), number (with unit), text (note only)"),
  unit: z.string().optional(),
  scaleMax: z.number().int().min(2).max(10).optional(),
  fields: z.array(field).optional().describe("Extra structured fields, e.g. poop: [{key:'bristol',label:'Bristol type',type:'scale',min:1,max:7}]"),
  target: z.number().positive().optional().describe("Optional soft target per targetPeriod, e.g. reading 150 (minutes) per week"),
  targetPeriod: z.enum(["day", "week", "month"]).optional(),
  icon: z.string().optional().describe("A lucide icon name, e.g. book-open, droplet, brain"),
};

export const saveTracker = defineTool({
  name: "save_tracker",
  description:
    "Create or update a custom tracker. Use when the user wants to start tracking something new ('track my reading', 'log my poops with Bristol type'). Pass key to update an existing one.",
  input: z.object({ key: z.string().optional(), ...trackerFields }),
  async run(i) {
    const key = i.key ?? slug(i.name);
    const values = {
      name: i.name,
      description: i.description ?? null,
      kind: i.kind ?? "count",
      unit: i.unit ?? (i.kind === "duration" ? "min" : null),
      scaleMax: i.scaleMax ?? (i.kind === "scale" ? 10 : null),
      fields: i.fields ?? [],
      target: i.target ?? null,
      targetPeriod: i.target ? (i.targetPeriod ?? "week") : null,
      icon: i.icon ?? null,
      archived: false,
    };
    const [row] = await db
      .insert(schema.trackers)
      .values({ key, ...values })
      .onConflictDoUpdate({ target: schema.trackers.key, set: { ...values, updatedAt: new Date() } })
      .returning();
    return row;
  },
});

export const archiveTracker = defineTool({
  name: "archive_tracker",
  description: "Stop showing a tracker (entries are kept). Pass restore: true to bring it back.",
  input: z.object({ tracker: z.string().describe("Key or name"), restore: z.boolean().default(false) }),
  async run({ tracker, restore }) {
    const t = await findTracker(tracker);
    if (!t) throw new ToolError(`No tracker '${tracker}'`, 404);
    const [row] = await db
      .update(schema.trackers)
      .set({ archived: !restore, updatedAt: new Date() })
      .where(eq(schema.trackers.id, t.id))
      .returning();
    return row;
  },
});

export const logEntry = defineTool({
  name: "log_entry",
  description:
    "Log an entry to a custom tracker by key or name ('read 30 min', 'poop, Bristol 4', 'headache 6/10', 'drank 2 glasses'). If the tracker doesn't exist it is created (pass kind/unit/fields to shape it). value meaning: count = how many (omit for one; never put a field score here), minutes for duration, the score for scale, 1/0 for boolean, the number for number. Extra field values go in data. Use dedicated tools instead for meals, workouts, activities, sleep and body metrics.",
  input: z.object({
    tracker: z.string().min(1).describe("Tracker key or name"),
    value: z.number().optional(),
    data: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])).optional(),
    note: z.string().optional(),
    at: isoDateTime.optional(),
    create: z.object(trackerFields).partial().optional().describe("Shape for a new tracker if it doesn't exist yet"),
    source: sourceInput,
  }),
  async run(i, ctx) {
    let t = await findTracker(i.tracker);
    if (!t) {
      t = (await saveTracker.run({ name: i.create?.name ?? i.tracker, ...i.create }, ctx)) as Tracker;
    }
    let value = i.value ?? (t.kind === "count" || t.kind === "boolean" ? 1 : null);
    // A count tracker's value is how many; a score that matches an extra field (Bristol 4) is not a tally
    if (t.kind === "count" && i.value != null && i.data && Object.values(i.data).includes(i.value)) value = 1;
    const [row] = await db
      .insert(schema.trackerEntries)
      .values({
        trackerId: t.id,
        at: parseWhen(i.at),
        value,
        data: i.data ?? {},
        note: i.note ?? null,
        source: i.source ?? (ctx.channel === "app" ? "manual" : "agent"),
      })
      .returning();
    return { ...row, tracker: { key: t.key, name: t.name, kind: t.kind, unit: t.unit } };
  },
});

export const listEntries = defineTool({
  name: "list_entries",
  description: "List tracker entries, newest first, optionally for one tracker and a local date range [from, to).",
  readOnly: true,
  input: z.object({
    tracker: z.string().optional().describe("Key or name"),
    from: isoDate.optional(),
    to: isoDate.optional(),
    limit: z.number().int().min(1).max(500).default(50),
  }),
  async run(i) {
    const where = [];
    if (i.tracker) {
      const t = await findTracker(i.tracker);
      if (!t) throw new ToolError(`No tracker '${i.tracker}'`, 404);
      where.push(eq(schema.trackerEntries.trackerId, t.id));
    }
    if (i.from) where.push(gte(schema.trackerEntries.at, startOfLocalDay(i.from)));
    if (i.to) where.push(lt(schema.trackerEntries.at, startOfLocalDay(i.to)));
    return db
      .select({
        entry: schema.trackerEntries,
        tracker: { key: schema.trackers.key, name: schema.trackers.name, kind: schema.trackers.kind, unit: schema.trackers.unit, icon: schema.trackers.icon },
      })
      .from(schema.trackerEntries)
      .innerJoin(schema.trackers, eq(schema.trackerEntries.trackerId, schema.trackers.id))
      .where(and(...where))
      .orderBy(desc(schema.trackerEntries.at))
      .limit(i.limit);
  },
});

export const updateEntry = defineTool({
  name: "update_entry",
  description: "Change a tracker entry's value, data, note or time.",
  input: z.object({
    id: uuid,
    value: z.number().nullable().optional(),
    data: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])).optional(),
    note: z.string().nullable().optional(),
    at: isoDateTime.optional(),
  }),
  async run({ id, at, ...rest }) {
    const patch: Partial<typeof schema.trackerEntries.$inferInsert> = { ...rest };
    if (at) patch.at = parseWhen(at);
    const [row] = await db.update(schema.trackerEntries).set(patch).where(eq(schema.trackerEntries.id, id)).returning();
    if (!row) throw new ToolError("Entry not found", 404);
    return row;
  },
});

export const deleteEntry = defineTool({
  name: "delete_entry",
  description: "Delete a tracker entry.",
  input: z.object({ id: uuid }),
  async run({ id }) {
    const rows = await db.delete(schema.trackerEntries).where(eq(schema.trackerEntries.id, id)).returning({ id: schema.trackerEntries.id });
    if (!rows.length) throw new ToolError("Entry not found", 404);
    return { deleted: id };
  },
});

export const trackerSummary = defineTool({
  name: "tracker_summary",
  description:
    "Totals for one tracker per day (last `days`, default 14) and per week (last `weeks`, default 8), plus averages of numeric extra fields (e.g. average Bristol type). For questions like 'how much did I read this month' or 'how are my poops'.",
  readOnly: true,
  input: z.object({
    tracker: z.string().describe("Key or name"),
    days: z.number().int().min(1).max(90).default(14),
    weeks: z.number().int().min(1).max(52).default(8),
  }),
  async run({ tracker, days, weeks }) {
    const t = await findTracker(tracker);
    if (!t) throw new ToolError(`No tracker '${tracker}'`, 404);
    const today = localDate();
    const daily = [];
    for (let k = days - 1; k >= 0; k--) {
      const d = addDays(today, -k);
      daily.push({ date: d, ...(await periodTotal(t, startOfLocalDay(d), startOfLocalDay(addDays(d, 1)))) });
    }
    const weekly = [];
    const thisWeek = periodRange("week").from;
    for (let k = weeks - 1; k >= 0; k--) {
      const from = addDays(thisWeek, -7 * k);
      weekly.push({ weekStart: from, ...(await periodTotal(t, startOfLocalDay(from), startOfLocalDay(addDays(from, 7)))) });
    }
    const numericFields = (t.fields as { key: string; type: string }[]).filter((f) => f.type === "number" || f.type === "scale");
    const fieldAverages: Record<string, number | null> = {};
    for (const f of numericFields) {
      const [r] = await db
        .select({ avg: sql<number | null>`avg((${schema.trackerEntries.data}->>${f.key})::float)` })
        .from(schema.trackerEntries)
        .where(and(eq(schema.trackerEntries.trackerId, t.id), gte(schema.trackerEntries.at, startOfLocalDay(addDays(today, -days + 1)))));
      fieldAverages[f.key] = r.avg == null ? null : Math.round(r.avg * 10) / 10;
    }
    return { tracker: t, daily, weekly, fieldAverages };
  },
});

export default [listTrackers, saveTracker, archiveTracker, logEntry, listEntries, updateEntry, deleteEntry, trackerSummary];
