import { z } from "zod";
import { and, eq, gte, lt } from "drizzle-orm";
import { db, schema } from "@/db";
import { defineTool, isoDateTime, uuid, ToolError } from "./registry";
import { addDays, localDate, parseWhen, startOfLocalDay, TZ } from "@/lib/time";
import { findTracker } from "./trackers";

// Reminders are stored here and scheduled on the phone (the Android app pulls
// GET /api/app/reminders on every sync and sets exact alarms), so they fire offline.

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).describe("Local time HH:MM, 24h");

const reminderFields = {
  title: z.string().min(1).describe("Notification title, short and calm, e.g. 'Reading time'"),
  body: z.string().nullable().optional().describe("Optional second line; null clears it"),
  repeat: z.enum(["daily", "once"]).optional().describe("daily (on weekdays) or once (at)"),
  time: time.optional(),
  weekdays: z.array(z.number().int().min(1).max(7)).optional().describe("1 = Monday ... 7 = Sunday; default every day"),
  at: isoDateTime.optional().describe("For one-off reminders"),
  trackerKey: z
    .string()
    .nullable()
    .optional()
    .describe("Tracker the notification's Done button logs to (e.g. reading). Created if missing when used."),
  skipIfLogged: z.boolean().optional().describe("Don't fire if the tracker already has an entry today"),
  active: z.boolean().optional(),
};

export const listReminders = defineTool({
  name: "list_reminders",
  description: `List reminders (phone notifications). Times are ${TZ}.`,
  readOnly: true,
  input: z.object({ includeInactive: z.boolean().default(false) }),
  async run({ includeInactive }) {
    return db
      .select()
      .from(schema.reminders)
      .where(includeInactive ? undefined : eq(schema.reminders.active, true))
      .orderBy(schema.reminders.time);
  },
});

export const saveReminder = defineTool({
  name: "save_reminder",
  description:
    "Create or update a reminder that arrives as a notification on the user's phone. Examples: 'remind me to read every evening at 21:30' -> {title:'Reading time', repeat:'daily', time:'21:30', trackerKey:'reading', skipIfLogged:true}; 'go to sleep at 22:45 on weeknights' -> {title:'Wind down for bed', time:'22:45', weekdays:[1,2,3,4,5]}; 'remind me tomorrow at 9 to book bloodwork' -> {repeat:'once', at:'<ISO>'}. Pass id to update. The phone picks changes up on its next sync.",
  input: z.object({ id: uuid.optional(), ...reminderFields }),
  async run({ id, at, ...i }) {
    const repeat = i.repeat ?? (at ? "once" : "daily");
    if (repeat === "daily" && !i.time && !id) throw new ToolError("A daily reminder needs a time (HH:MM)", 422);
    if (repeat === "once" && !at && !id) throw new ToolError("A one-off reminder needs 'at'", 422);
    // Empty strings from forms mean "clear"
    if (i.body === "") i.body = null;
    if (i.trackerKey === "") i.trackerKey = null;
    const values = {
      ...Object.fromEntries(Object.entries(i).filter(([, v]) => v !== undefined)),
      repeat,
      ...(at ? { at: parseWhen(at) } : {}),
      updatedAt: new Date(),
    } as Partial<typeof schema.reminders.$inferInsert>;
    if (id) {
      const [row] = await db.update(schema.reminders).set(values).where(eq(schema.reminders.id, id)).returning();
      if (!row) throw new ToolError("Reminder not found", 404);
      return row;
    }
    const [row] = await db
      .insert(schema.reminders)
      .values({ title: i.title!, ...values })
      .returning();
    return row;
  },
});

export const deleteReminder = defineTool({
  name: "delete_reminder",
  description: "Delete a reminder. To pause one instead, save_reminder with active: false.",
  input: z.object({ id: uuid }),
  async run({ id }) {
    const rows = await db.delete(schema.reminders).where(eq(schema.reminders.id, id)).returning({ id: schema.reminders.id });
    if (!rows.length) throw new ToolError("Reminder not found", 404);
    return { deleted: id };
  },
});

/** Should this reminder fire right now? Used by the phone at alarm time. */
export async function checkReminder(id: string) {
  const r = await db.query.reminders.findFirst({ where: eq(schema.reminders.id, id) });
  if (!r || !r.active) return { fire: false, reason: "inactive" as const };
  if (r.skipIfLogged && r.trackerKey) {
    const t = await findTracker(r.trackerKey);
    if (t) {
      const today = localDate();
      const [entry] = await db
        .select({ id: schema.trackerEntries.id })
        .from(schema.trackerEntries)
        .where(
          and(
            eq(schema.trackerEntries.trackerId, t.id),
            gte(schema.trackerEntries.at, startOfLocalDay(today)),
            lt(schema.trackerEntries.at, startOfLocalDay(addDays(today, 1))),
          ),
        )
        .limit(1);
      if (entry) return { fire: false, reason: "already_logged" as const };
    }
  }
  return { fire: true, title: r.title, body: r.body, trackerKey: r.trackerKey };
}

export default [listReminders, saveReminder, deleteReminder];
