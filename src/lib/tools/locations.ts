import { z } from "zod";
import { and, asc, eq, gte, lt, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { defineTool, isoDate } from "./registry";
import { addDays, localDate, startOfLocalDay } from "@/lib/time";
import { getAppSettings } from "./app-settings";

// Location history from the Android app. Batches arrive at POST /api/ingest/locations.

const point = z.object({
  at: z.string(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracyM: z.number().nullish(),
  speedKmh: z.number().nullish(),
  mode: z.enum(["moving", "idle"]).nullish(),
});

export const locationsIngest = defineTool({
  name: "locations_ingest",
  description: "Store a batch of GPS fixes from the trkr Android app. Internal.",
  internal: true,
  input: z.object({ deviceId: z.string().optional(), points: z.array(point).max(2000) }),
  async run({ deviceId, points }) {
    const rows = points
      .map((p) => ({ ...p, at: new Date(p.at) }))
      .filter((p) => !Number.isNaN(p.at.getTime()) && (p.accuracyM ?? 0) <= 200)
      .map((p) => ({
        at: p.at,
        lat: p.lat,
        lng: p.lng,
        accuracyM: p.accuracyM ?? null,
        speedKmh: p.speedKmh ?? null,
        mode: p.mode ?? null,
        deviceId: deviceId ?? null,
      }));
    let inserted = 0;
    for (let i = 0; i < rows.length; i += 500) {
      const res = await db
        .insert(schema.locationPoints)
        .values(rows.slice(i, i + 500))
        .onConflictDoNothing()
        .returning({ id: schema.locationPoints.id });
      inserted += res.length;
    }
    // Retention, from the remote app settings
    const { keepLocationDays } = await getAppSettings();
    if (keepLocationDays > 0) {
      await db.delete(schema.locationPoints).where(lt(schema.locationPoints.at, new Date(Date.now() - keepLocationDays * 864e5)));
    }
    return { received: points.length, inserted };
  },
});

export const locationHistory = defineTool({
  name: "location_history",
  description:
    "Where the user was on a day (default today): GPS fixes in time order (thinned to about one per minute when idle), the day's walks and rides, time spent at Home and the Office, and the total distance covered. For 'where was I', 'how long was I at the gym', 'how far did I travel'.",
  readOnly: true,
  input: z.object({ date: isoDate.optional(), maxPoints: z.number().int().min(50).max(5000).default(1500) }),
  async run({ date, maxPoints }) {
    const day = date ?? localDate();
    const from = startOfLocalDay(day);
    const to = startOfLocalDay(addDays(day, 1));
    const all = await db
      .select({
        at: schema.locationPoints.at,
        lat: schema.locationPoints.lat,
        lng: schema.locationPoints.lng,
        accuracyM: schema.locationPoints.accuracyM,
        speedKmh: schema.locationPoints.speedKmh,
        mode: schema.locationPoints.mode,
      })
      .from(schema.locationPoints)
      .where(and(gte(schema.locationPoints.at, from), lt(schema.locationPoints.at, to)))
      .orderBy(asc(schema.locationPoints.at));
    const step = Math.max(1, Math.ceil(all.length / maxPoints));
    const points = all.filter((p, i) => p.mode === "moving" || i % step === 0 || i === all.length - 1);

    const rad = Math.PI / 180;
    const dist = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
      const dLat = (b.lat - a.lat) * rad;
      const dLng = (b.lng - a.lng) * rad;
      const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
      return 2 * 6371000 * Math.asin(Math.sqrt(h));
    };
    let meters = 0;
    for (let i = 1; i < all.length; i++) {
      const d = dist(all[i - 1], all[i]);
      if (d > 15 && d < 5000) meters += d; // ignore jitter and jumps
    }

    const placesRow = await db.query.integrations.findFirst({ where: eq(schema.integrations.provider, "places") });
    const places = (placesRow?.config ?? {}) as { home?: { lat: number; lng: number }; office?: { lat: number; lng: number }; radiusM?: number };
    const radius = places.radiusM ?? 300;
    const minutesAt = (p?: { lat: number; lng: number }) => {
      if (!p) return null;
      let ms = 0;
      for (let i = 1; i < all.length; i++) {
        const gap = all[i].at.getTime() - all[i - 1].at.getTime();
        if (gap < 30 * 60_000 && dist(all[i - 1], p) <= radius) ms += gap;
      }
      return Math.round(ms / 60_000);
    };

    const movement = await db
      .select({
        id: schema.activities.id,
        type: schema.activities.type,
        title: schema.activities.title,
        startedAt: schema.activities.startedAt,
        endedAt: schema.activities.endedAt,
        distanceM: schema.activities.distanceM,
      })
      .from(schema.activities)
      .where(
        and(
          gte(schema.activities.startedAt, from),
          lt(schema.activities.startedAt, to),
          sql`${schema.activities.type} in ('walk','run','ride','hike')`,
        ),
      )
      .orderBy(asc(schema.activities.startedAt));

    return {
      date: day,
      points,
      pointCount: all.length,
      distanceKm: Math.round(meters / 100) / 10,
      minutesAtHome: minutesAt(places.home),
      minutesAtOffice: minutesAt(places.office),
      home: places.home ?? null,
      office: places.office ?? null,
      movement,
    };
  },
});

export default [locationsIngest, locationHistory];
