import { z } from "zod";
import { and, eq, inArray, lt, ne, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { defineTool } from "./registry";
import { getAppSettings } from "./app-settings";

// Phone activity detection. The trkr Android app turns Activity Recognition
// transitions into movement segments and posts them to POST /api/ingest/movement.
// Contract and rules: docs/ANDROID.md, "Activity detection".

const PLACES = "places";
const DEFAULT_RADIUS_M = 300;
const MIN_MINUTES: Record<string, number> = { walk: 10, run: 5, ride: 5 };
// Activity Recognition can stay in WALKING for hours while the phone is carried around an
// office or a flat: 60 to 180 minute "walks" with a few hundred steps. Real walking is 80 to
// 120 steps a minute, so a walk under this cadence is pottering, not a walk.
export const MIN_WALK_CADENCE = 40;
// Without steps, GPS decides: a "walk" that covers less than this is standing about.
const MIN_WALK_KMH = 1.5;

const point = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), label: z.string().optional() });
type Point = z.infer<typeof point>;
type Places = { home: Point | null; office: Point | null; radiusM: number };

async function getPlaces(): Promise<Places> {
  const row = await db.query.integrations.findFirst({ where: eq(schema.integrations.provider, PLACES) });
  const c = (row?.config ?? {}) as Partial<Places>;
  return { home: c.home ?? null, office: c.office ?? null, radiusM: c.radiusM ?? DEFAULT_RADIUS_M };
}

/** Great-circle distance in metres. */
function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

function placeAt(loc: { lat: number; lng: number } | undefined, places: Places) {
  if (!loc) return null;
  for (const key of ["home", "office"] as const) {
    const p = places[key];
    if (p && distanceM(loc, p) <= places.radiusM) return key;
  }
  return null;
}

/**
 * Remove phone-detected activities that overlap [start, end). Called when a better
 * source (watch, Caliber, manual) records the same time window. Pass the new row's
 * id so a commute tag carries over.
 */
export async function removePhoneOverlaps(start: Date, end: Date | null, replacementId?: string) {
  const until = end ?? new Date(start.getTime() + 60_000);
  const removed = await db
    .delete(schema.activities)
    .where(
      and(
        eq(schema.activities.source, "phone"),
        lt(schema.activities.startedAt, until),
        sql`coalesce(${schema.activities.endedAt}, ${schema.activities.startedAt} + interval '1 minute') > ${start.toISOString()}::timestamptz`,
      ),
    )
    .returning({ isCommute: schema.activities.isCommute });
  // A phone-detected commute keeps its commute tag on the row that replaces it
  if (replacementId && removed.some((r) => r.isCommute)) {
    await db.update(schema.activities).set({ isCommute: true }).where(eq(schema.activities.id, replacementId));
  }
}

export const getPlacesTool = defineTool({
  name: "get_places",
  description: "Saved Home and Office locations used to recognise commutes from phone activity detection.",
  readOnly: true,
  input: z.object({}),
  run: getPlaces,
});

export const savePlaces = defineTool({
  name: "save_places",
  description:
    "Set or clear Home and Office (lat/lng). Pass null to clear one; omit to keep it. radiusM (default 300) is how close a start or end must be to count as that place.",
  input: z.object({
    home: point.nullable().optional(),
    office: point.nullable().optional(),
    radiusM: z.number().min(50).max(2000).optional(),
  }),
  async run(i) {
    const current = await getPlaces();
    const next: Places = {
      home: i.home === undefined ? current.home : i.home,
      office: i.office === undefined ? current.office : i.office,
      radiusM: i.radiusM ?? current.radiusM,
    };
    await db
      .insert(schema.integrations)
      .values({ provider: PLACES, config: next })
      .onConflictDoUpdate({ target: schema.integrations.provider, set: { config: next, updatedAt: new Date() } });
    return next;
  },
});

const loc = z.object({ lat: z.number(), lng: z.number(), accuracyM: z.number().optional() });
const segment = z.object({
  id: z.string().min(1),
  type: z.enum(["walk", "run", "ride", "vehicle"]),
  start: z.string(),
  end: z.string(),
  startLoc: loc.nullish(),
  endLoc: loc.nullish(),
  steps: z.number().nullish(),
  confidence: z.number().nullish(),
  // From GPS samples taken during the movement (app 0.6.0+)
  distanceM: z.number().nullish(),
  maxSpeedKmh: z.number().nullish(),
});

export const movementIngest = defineTool({
  name: "movement_ingest",
  description: "Ingest phone-detected movement segments from the trkr Android app. Internal; see docs/ANDROID.md.",
  internal: true,
  input: z.object({ deviceId: z.string().optional(), segments: z.array(segment).max(500) }),
  async run({ segments }) {
    const [places, settings] = await Promise.all([getPlaces(), getAppSettings()]);
    const minMinutes: Record<string, number> = { ...MIN_MINUTES, walk: settings.minWalkMinutes, ride: settings.minRideMinutes };
    const out = {
      inserted: 0,
      updated: 0,
      skipped: 0,
      reasons: {} as Record<string, number>,
      // Newly logged activities, for the phone's "Commute ride, 22 min, logged" notification
      items: [] as { segmentId: string; activityId: string; title: string; type: string; minutes: number; isCommute: boolean }[],
    };
    const skip = (why: string) => {
      out.skipped++;
      out.reasons[why] = (out.reasons[why] ?? 0) + 1;
    };

    for (const s of segments) {
      const startedAt = new Date(s.start);
      const endedAt = new Date(s.end);
      if (Number.isNaN(startedAt.getTime()) || Number.isNaN(endedAt.getTime()) || endedAt <= startedAt) {
        skip("invalid");
        continue;
      }
      if (s.type === "vehicle") {
        skip("vehicle");
        continue;
      }
      const durationS = Math.round((endedAt.getTime() - startedAt.getTime()) / 1000);
      // Android often reads cycling as walking (phone in a pocket). Speed and cadence decide:
      // a "walk" at cycling speed with few steps is a ride.
      const avgKmh = s.distanceM ? s.distanceM / 1000 / (durationS / 3600) : null;
      const stepsPerMin = s.steps != null ? s.steps / (durationS / 60) : null;
      let reclassified: string | null = null;
      if ((s.type === "walk" || s.type === "run") && avgKmh != null && avgKmh >= 11 && (stepsPerMin == null || stepsPerMin < 60)) {
        reclassified = `${s.type} at ${avgKmh.toFixed(1)} km/h`;
        s.type = "ride";
      }
      if (durationS < minMinutes[s.type] * 60) {
        skip("too_short");
        continue;
      }
      if (s.type === "walk") {
        if (stepsPerMin != null ? stepsPerMin < MIN_WALK_CADENCE : avgKmh != null && avgKmh < MIN_WALK_KMH) {
          skip(stepsPerMin != null ? "low_cadence" : "stationary");
          continue;
        }
      }

      // Anything another source already recorded wins (watch, Caliber, manual, assistant).
      const [overlap] = await db
        .select({ id: schema.activities.id })
        .from(schema.activities)
        .where(
          and(
            ne(schema.activities.source, "phone"),
            lt(schema.activities.startedAt, endedAt),
            sql`coalesce(${schema.activities.endedAt}, ${schema.activities.startedAt} + interval '1 minute') > ${startedAt.toISOString()}::timestamptz`,
          ),
        )
        .limit(1);
      if (overlap) {
        skip("overlaps_existing");
        continue;
      }
      // The phone can report the same stretch twice under different ids (an open movement and
      // its closed copy). Keep the one with more steps; replace the stored one if the new one is better.
      const phoneOverlaps = await db
        .select({ id: schema.activities.id, raw: schema.activities.raw, durationS: schema.activities.durationS })
        .from(schema.activities)
        .where(
          and(
            eq(schema.activities.source, "phone"),
            eq(schema.activities.type, s.type),
            ne(schema.activities.externalId, `phone:${s.id}`),
            lt(schema.activities.startedAt, endedAt),
            sql`coalesce(${schema.activities.endedAt}, ${schema.activities.startedAt} + interval '1 minute') > ${startedAt.toISOString()}::timestamptz`,
          ),
        );
      if (phoneOverlaps.length) {
        const stepsOf = (raw: unknown) => Number((raw as { steps?: number } | null)?.steps ?? 0);
        // A stored row from before the cadence rule never blocks a real walk
        const real = (o: (typeof phoneOverlaps)[number]) => s.type !== "walk" || !o.durationS || stepsOf(o.raw) / (o.durationS / 60) >= MIN_WALK_CADENCE;
        if (phoneOverlaps.some((o) => real(o) && stepsOf(o.raw) >= (s.steps ?? 0))) {
          skip("duplicate_phone");
          continue;
        }
        await db.delete(schema.activities).where(inArray(schema.activities.id, phoneOverlaps.map((o) => o.id)));
      }

      const from = placeAt(s.startLoc ?? undefined, places);
      const to = placeAt(s.endLoc ?? undefined, places);
      const isCommute = (s.type === "ride" || s.type === "walk") && !!from && !!to && from !== to;
      const label = { walk: "Walk", run: "Run", ride: "Ride" }[s.type];
      const straightKm =
        s.startLoc && s.endLoc ? Math.round((distanceM(s.startLoc, s.endLoc) / 1000) * 10) / 10 : null;
      const notes = [
        reclassified ? `Detected by phone (read as ${reclassified}, so logged as a ride).` : "Detected by phone.",
        from || to ? `${from ?? "elsewhere"} to ${to ?? "elsewhere"}.` : null,
        s.steps ? `${Math.round(s.steps)} steps.` : null,
        s.distanceM ? null : straightKm ? `${straightKm} km straight line.` : null,
        stepsPerMin != null && s.type === "walk" && stepsPerMin < 20 ? "Very few steps for a walk: this may have been a ride or a bus." : null,
      ]
        .filter(Boolean)
        .join(" ");

      const values = {
        type: s.type,
        title: isCommute ? `Commute ${label.toLowerCase()}` : label,
        startedAt,
        endedAt,
        durationS,
        distanceM: s.distanceM ?? null,
        isCommute,
        notes,
        raw: s,
      };
      const [row] = await db
        .insert(schema.activities)
        .values({ ...values, source: "phone", externalId: `phone:${s.id}` })
        .onConflictDoUpdate({
          target: [schema.activities.source, schema.activities.externalId],
          // title, notes, rpe and isCommute stay as the user left them
          set: { startedAt, endedAt, durationS, raw: s, updatedAt: new Date() },
        })
        .returning({ inserted: sql<boolean>`(xmax = 0)`, id: schema.activities.id });
      if (row.inserted) {
        out.inserted++;
        out.items.push({ segmentId: s.id, activityId: row.id, title: values.title, type: s.type, minutes: Math.round(durationS / 60), isCommute });
      } else out.updated++;
    }
    return out;
  },
});

export default [getPlacesTool, savePlaces, movementIngest];
