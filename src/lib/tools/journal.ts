import { z } from "zod";
import { and, desc, eq, gte, ilike, lt, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { defineTool, isoDate, isoDateTime, sourceInput, uuid, ToolError } from "./registry";
import { parseWhen, startOfLocalDay } from "@/lib/time";

const rating = z.number().int().min(1).max(5);

export const logNote = defineTool({
  name: "log_note",
  description:
    "Log a free-form journal note: how the user felt, context for the data (illness, travel, stress, a new routine). Optionally rate mood, energy and focus 1-5 and add short lowercase tags. `at` defaults to now. Use log_metric for a pure number like weight.",
  input: z.object({
    text: z.string().min(1),
    tags: z.array(z.string()).optional().describe("Short lowercase tags, e.g. ['sleep', 'travel']"),
    mood: rating.optional().describe("1 (low) to 5 (great)"),
    energy: rating.optional(),
    focus: rating.optional(),
    at: isoDateTime.optional(),
    source: sourceInput,
  }),
  async run(i, ctx) {
    const [row] = await db
      .insert(schema.journal)
      .values({
        at: parseWhen(i.at),
        text: i.text,
        tags: (i.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean),
        mood: i.mood,
        energy: i.energy,
        focus: i.focus,
        source: i.source ?? (ctx.channel === "app" ? "manual" : "agent"),
      })
      .returning();
    return row;
  },
});

export const updateNote = defineTool({
  name: "update_note",
  description:
    "Edit a journal note by id. Send only the fields to change: text, tags (replaces all tags), mood, energy, focus (1-5, or null to clear) and at (when it happened).",
  input: z.object({
    id: uuid,
    text: z.string().min(1).optional(),
    tags: z.array(z.string()).optional().describe("Replaces the existing tags"),
    mood: rating.nullable().optional().describe("1-5, or null to clear"),
    energy: rating.nullable().optional().describe("1-5, or null to clear"),
    focus: rating.nullable().optional().describe("1-5, or null to clear"),
    at: isoDateTime.optional(),
  }),
  async run({ id, at, tags, ...rest }) {
    const patch: Partial<typeof schema.journal.$inferInsert> = {};
    for (const [k, v] of Object.entries(rest)) if (v !== undefined) (patch as Record<string, unknown>)[k] = v;
    if (tags) patch.tags = tags.map((t) => t.trim().toLowerCase()).filter(Boolean);
    if (at) patch.at = parseWhen(at);
    if (!Object.keys(patch).length) throw new ToolError("Nothing to update", 422);
    const [row] = await db.update(schema.journal).set(patch).where(eq(schema.journal.id, id)).returning();
    if (!row) throw new ToolError("Note not found", 404);
    return row;
  },
});

export const listNotes = defineTool({
  name: "list_notes",
  description:
    "List journal notes, newest first. Filter by local date range [from, to), a single tag, and/or a case-insensitive text search.",
  readOnly: true,
  input: z.object({
    from: isoDate.optional(),
    to: isoDate.optional().describe("Exclusive end date"),
    tag: z.string().optional(),
    search: z.string().optional().describe("Substring to look for in the note text"),
    limit: z.number().int().min(1).max(200).default(50),
  }),
  async run(i) {
    const where = [];
    if (i.from) where.push(gte(schema.journal.at, startOfLocalDay(i.from)));
    if (i.to) where.push(lt(schema.journal.at, startOfLocalDay(i.to)));
    if (i.tag) where.push(sql`${i.tag.trim().toLowerCase()} = ANY(${schema.journal.tags})`);
    if (i.search) where.push(ilike(schema.journal.text, `%${i.search.replace(/[\\%_]/g, "\\$&")}%`));
    return db
      .select()
      .from(schema.journal)
      .where(and(...where))
      .orderBy(desc(schema.journal.at))
      .limit(i.limit);
  },
});

export const deleteNote = defineTool({
  name: "delete_note",
  description: "Delete a journal note by id.",
  input: z.object({ id: uuid }),
  async run({ id }) {
    const rows = await db.delete(schema.journal).where(eq(schema.journal.id, id)).returning({ id: schema.journal.id });
    if (!rows.length) throw new ToolError("Note not found", 404);
    return { deleted: id };
  },
});

export default [logNote, updateNote, listNotes, deleteNote];
