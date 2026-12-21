import { after } from "next/server";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";

// The daily Vercel cron runs at 05:00 UTC, before the user is up, so last night's Garmin sleep,
// HRV status and Training Readiness would otherwise wait a day (Health Connect fills in
// meanwhile). Opening the brief, or finishing a workout, asks the Python sync function for a
// short run after the response is sent. Throttled through the integration row so a burst of
// page loads starts one run.

const STALE_MS = 90 * 60 * 1000;
const KICK_GAP_MS = 15 * 60 * 1000;

export async function refreshGarmin({ force = false }: { force?: boolean } = {}) {
  const token = process.env.TRKR_API_TOKEN;
  const base = process.env.TRKR_URL ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : null);
  if (!process.env.VERCEL || !token || !base) return false;
  try {
    const row = await db.query.integrations.findFirst({ where: eq(schema.integrations.provider, "garmin") });
    if (!row?.secret) return false;
    const config = (row.config ?? {}) as { lastKickAt?: string };
    const now = Date.now();
    if (config.lastKickAt && now - new Date(config.lastKickAt).getTime() < (force ? 2 * 60 * 1000 : KICK_GAP_MS)) return false;
    if (!force && row.lastSyncAt && now - row.lastSyncAt.getTime() < STALE_MS) return false;
    await db
      .update(schema.integrations)
      .set({ config: { ...config, lastKickAt: new Date(now).toISOString() } })
      .where(eq(schema.integrations.provider, "garmin"));
    after(async () => {
      await fetch(`${base.replace(/\/$/, "")}/api/garmin/sync?days=2`, {
        headers: { authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(115_000),
      }).catch(() => {});
    });
    return true;
  } catch {
    // Outside a request (scripts) after() throws; a missed refresh only means the next cron fills it in
    return false;
  }
}
