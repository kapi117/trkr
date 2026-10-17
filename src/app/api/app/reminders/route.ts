import { eq } from "drizzle-orm";
import { checkBearer } from "@/lib/auth";
import { db, schema } from "@/db";
import { TZ } from "@/lib/time";

// Active reminders for the Android app to schedule as local alarms. Contract: docs/ANDROID.md.
export async function GET(req: Request) {
  if (!checkBearer(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const reminders = await db.select().from(schema.reminders).where(eq(schema.reminders.active, true));
  return Response.json(
    {
      tz: TZ,
      now: new Date().toISOString(),
      reminders: reminders.map((r) => ({
        id: r.id,
        title: r.title,
        body: r.body || null,
        repeat: r.repeat,
        time: r.time,
        weekdays: r.weekdays,
        at: r.at?.toISOString() ?? null,
        trackerKey: r.trackerKey || null,
        skipIfLogged: r.skipIfLogged,
        updatedAt: r.updatedAt.toISOString(),
      })),
    },
    { headers: { "cache-control": "no-store" } },
  );
}
