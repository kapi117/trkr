import { z } from "zod";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { defineTool } from "./registry";

// Settings for the trkr Android app, changeable by agents, the web UI or the API.
// The app pulls them on every sync (GET /api/app/settings).

const PROVIDER = "android_app";

export const APP_SETTINGS_DEFAULTS = {
  detectionEnabled: true,
  notifyDetected: true,
  minWalkMinutes: 10,
  minRideMinutes: 5,
  syncIntervalMinutes: 60,
  autoUpdate: true,
  // Location history: upload GPS fixes for daily maps; 0 keeps them forever
  locationHistory: true,
  keepLocationDays: 365,
};
export type AppSettings = typeof APP_SETTINGS_DEFAULTS;

export async function getAppSettings(): Promise<AppSettings> {
  const row = await db.query.integrations.findFirst({ where: eq(schema.integrations.provider, PROVIDER) });
  return { ...APP_SETTINGS_DEFAULTS, ...((row?.config ?? {}) as Partial<AppSettings>) };
}

export const getAppSettingsTool = defineTool({
  name: "get_app_settings",
  description:
    "Settings of the trkr Android app: automatic walk/ride detection on or off, notifications for detected activity, minimum walk and ride length, background sync interval, automatic app updates, location history on/off and how many days to keep it.",
  readOnly: true,
  input: z.object({}),
  run: getAppSettings,
});

export const saveAppSettings = defineTool({
  name: "save_app_settings",
  description:
    "Change trkr Android app settings; omitted fields keep their value. The phone applies them on its next sync (within syncIntervalMinutes).",
  input: z.object({
    detectionEnabled: z.boolean().optional(),
    notifyDetected: z.boolean().optional(),
    minWalkMinutes: z.number().int().min(2).max(120).optional(),
    minRideMinutes: z.number().int().min(2).max(120).optional(),
    syncIntervalMinutes: z.number().int().min(15).max(360).optional(),
    autoUpdate: z.boolean().optional(),
    locationHistory: z.boolean().optional(),
    keepLocationDays: z.number().int().min(0).max(3650).optional(),
  }),
  async run(patch) {
    const next = { ...(await getAppSettings()), ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) };
    await db
      .insert(schema.integrations)
      .values({ provider: PROVIDER, config: next })
      .onConflictDoUpdate({ target: schema.integrations.provider, set: { config: next, updatedAt: new Date() } });
    return next;
  },
});

export default [getAppSettingsTool, saveAppSettings];
