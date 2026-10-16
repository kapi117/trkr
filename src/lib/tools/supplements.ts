import { z } from "zod";
import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { defineTool, isoDate, uuid, ToolError } from "./registry";
import { localDate } from "@/lib/time";

const fields = {
  name: z.string().min(1).describe("e.g. Vitamin B12, Vitamin D3, Algae omega-3"),
  dose: z.number().positive().optional().describe("Amount per intake, in `unit`"),
  unit: z.string().optional().describe("mcg, IU, mg, g"),
  timing: z.string().optional().describe("e.g. 'morning with breakfast', 'evening'"),
  reason: z.string().optional().describe("Why take it"),
  evidence: z.string().optional().describe("Short evidence note or source"),
  active: z.boolean().optional().describe("False once you stop taking it"),
  startedOn: isoDate.optional(),
  stoppedOn: isoDate.optional(),
  notes: z.string().optional(),
};

export const listSupplements = defineTool({
  name: "list_supplements",
  description: "List the supplement stack. By default only active supplements (activeOnly=true); pass false to include stopped ones.",
  readOnly: true,
  input: z.object({ activeOnly: z.boolean().default(true) }),
  async run({ activeOnly }) {
    return db
      .select()
      .from(schema.supplements)
      .where(activeOnly ? eq(schema.supplements.active, true) : undefined)
      .orderBy(desc(schema.supplements.active), schema.supplements.name);
  },
});

export const saveSupplement = defineTool({
  name: "save_supplement",
  description:
    "Create a supplement (omit id; name is required) or update one (send id plus the fields to change). To stop taking one, update it with active=false (stoppedOn defaults to today) rather than deleting, so history is kept.",
  input: z.object({ id: uuid.optional(), ...z.object(fields).partial({ name: true }).shape }),
  async run({ id, ...rest }) {
    if (!id) {
      if (!rest.name) throw new ToolError("name is required when creating a supplement", 422);
      const [row] = await db
        .insert(schema.supplements)
        .values({ ...rest, name: rest.name, startedOn: rest.startedOn ?? localDate() })
        .returning();
      return row;
    }
    const patch: Partial<typeof schema.supplements.$inferInsert> = { ...rest, updatedAt: new Date() };
    if (rest.active === false && !rest.stoppedOn) patch.stoppedOn = localDate();
    const [row] = await db.update(schema.supplements).set(patch).where(eq(schema.supplements.id, id)).returning();
    if (!row) throw new ToolError("Supplement not found", 404);
    return row;
  },
});

export const deleteSupplement = defineTool({
  name: "delete_supplement",
  description: "Permanently delete a supplement. To stop taking one but keep history, use save_supplement with active=false.",
  input: z.object({ id: uuid }),
  async run({ id }) {
    const rows = await db.delete(schema.supplements).where(eq(schema.supplements.id, id)).returning({ id: schema.supplements.id });
    if (!rows.length) throw new ToolError("Supplement not found", 404);
    return { deleted: id };
  },
});

export default [listSupplements, saveSupplement, deleteSupplement];
