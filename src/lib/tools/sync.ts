import { z } from "zod";
import { defineTool, ToolError } from "./registry";

// Lets agents pull fresh data on demand instead of waiting for the schedules.

function baseUrl() {
  if (process.env.TRKR_BASE_URL) return process.env.TRKR_BASE_URL;
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return null;
}

export const syncGarminNow = defineTool({
  name: "sync_garmin_now",
  description:
    "Pull the latest data from the user's Garmin account right now (activities, sleep, resting HR, HRV, steps for the last few days). Use when the user asks about something the watch recorded and it isn't in trkr yet. The watch itself must have synced to the Garmin Connect app first.",
  input: z.object({ days: z.number().int().min(1).max(14).default(3) }),
  async run({ days }) {
    const base = baseUrl();
    if (!base) throw new ToolError("Garmin sync only runs on the deployed app", 503);
    const res = await fetch(`${base}/api/garmin/sync?days=${days}`, {
      headers: { authorization: `Bearer ${process.env.TRKR_API_TOKEN}` },
      signal: AbortSignal.timeout(50_000),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new ToolError(`Garmin sync failed (${res.status})`, 502);
    return out;
  },
});

export default [syncGarminNow];
