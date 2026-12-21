import { z } from "zod";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { defineTool, ToolError, type ToolContext } from "./registry";
import { DEFAULT_PLACE, GEOCODE_BIAS } from "@/lib/default-place";

// Places and routes. Geocoding: OpenStreetMap Nominatim (1 req/s, identify ourselves).
// Routing: FOSSGIS OSRM (bike, foot, car profiles). Both free; used lightly.

const UA = "trkr/1.0 (personal health app)";
type Point = { lat: number; lng: number; label: string };

async function savedPlaces() {
  const row = await db.query.integrations.findFirst({ where: eq(schema.integrations.provider, "places") });
  return (row?.config ?? {}) as { home?: { lat: number; lng: number }; office?: { lat: number; lng: number } };
}

/** "home", "office", "here", "51.5,-0.1", or any address / place name (biased to the default area, see lib/default-place). */
async function resolve(ref: string, ctx: ToolContext): Promise<Point> {
  const r = ref.trim();
  const key = r.toLowerCase();
  if (["home", "office", "work"].includes(key)) {
    const places = await savedPlaces();
    const p = key === "home" ? places.home : places.office;
    if (!p) throw new ToolError(`No ${key === "home" ? "Home" : "Office"} saved yet (Settings > Places)`, 422);
    return { ...p, label: key === "home" ? "Home" : "Office" };
  }
  if (["here", "current location", "my location", "me"].includes(key)) {
    if (!ctx.location) throw new ToolError("Current location isn't available in this conversation", 422);
    return { ...ctx.location, label: "Current location" };
  }
  const m = r.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  if (m) return { lat: Number(m[1]), lng: Number(m[2]), label: r };
  const url = new URL("https://nominatim.openstreetmap.org/search");
  const bias = Object.fromEntries(Object.entries(GEOCODE_BIAS).filter(([, v]) => v));
  url.search = new URLSearchParams({ q: r, format: "jsonv2", limit: "1", ...bias }).toString();
  const res = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(6000) });
  const hits = (await res.json()) as { lat: string; lon: string; display_name: string }[];
  if (!hits.length) throw new ToolError(`Couldn't find "${r}"`, 404);
  return { lat: Number(hits[0].lat), lng: Number(hits[0].lon), label: hits[0].display_name.split(",").slice(0, 3).join(",") };
}

const PROFILE = { bike: "routed-bike", walk: "routed-foot", run: "routed-foot", car: "routed-car" } as const;
// Typical moving speeds, km/h, for a realistic time (routers assume slow cycling)
const SPEED = { bike: 16, walk: 5, run: 10, car: 0 };

export const routeEstimate = defineTool({
  name: "route_estimate",
  description:
    `Real route distance and typical time between two places by bike, on foot, running or by car. Places: 'home', 'office', 'here' (the user's current location, when shared), coordinates 'lat,lng', or an address/place name (${DEFAULT_PLACE.label}-biased). Use this instead of guessing distances, e.g. for the user's commute.`,
  readOnly: true,
  input: z.object({
    from: z.string(),
    to: z.string(),
    mode: z.enum(["bike", "walk", "run", "car"]).default("bike"),
  }),
  async run({ from, to, mode }, ctx) {
    const [a, b] = await Promise.all([resolve(from, ctx), resolve(to, ctx)]);
    const url = `https://routing.openstreetmap.de/${PROFILE[mode]}/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=false&alternatives=true`;
    const res = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(8000) });
    const d = (await res.json()) as { code: string; routes?: { distance: number; duration: number }[] };
    if (d.code !== "Ok" || !d.routes?.length) throw new ToolError("No route found", 404);
    const routes = d.routes.map((r) => {
      const km = Math.round(r.distance / 10) / 100;
      const minutes = SPEED[mode] ? Math.round((km / SPEED[mode]) * 60) : Math.round(r.duration / 60);
      return { distanceKm: km, typicalMinutes: minutes };
    });
    return { from: a.label, to: b.label, mode, ...routes[0], alternatives: routes.slice(1) };
  },
});

export const findPlace = defineTool({
  name: "find_place",
  description: `Look up an address or place (shop, gym, park, station) and get its coordinates and full address. ${DEFAULT_PLACE.label}-biased.`,
  readOnly: true,
  input: z.object({ query: z.string() }),
  async run({ query }, ctx) {
    const p = await resolve(query, ctx);
    return p;
  },
});

export const whereAmI = defineTool({
  name: "where_am_i",
  description:
    "The user's current location when the phone shared it with this message: coordinates, accuracy, and whether they are at Home or the Office (within 300 m).",
  readOnly: true,
  input: z.object({}),
  async run(_, ctx) {
    if (!ctx.location) return { available: false, note: "The phone didn't share a location with this message." };
    const places = await savedPlaces();
    const near = (p?: { lat: number; lng: number }) => {
      if (!p) return null;
      const rad = Math.PI / 180;
      const dLat = (p.lat - ctx.location!.lat) * rad;
      const dLng = (p.lng - ctx.location!.lng) * rad;
      const h = Math.sin(dLat / 2) ** 2 + Math.cos(p.lat * rad) * Math.cos(ctx.location!.lat * rad) * Math.sin(dLng / 2) ** 2;
      return Math.round(2 * 6371000 * Math.asin(Math.sqrt(h)));
    };
    const toHome = near(places.home);
    const toOffice = near(places.office);
    return {
      available: true,
      ...ctx.location,
      atHome: toHome != null && toHome <= 300,
      atOffice: toOffice != null && toOffice <= 300,
      metresFromHome: toHome,
      metresFromOffice: toOffice,
    };
  },
});

export default [routeEstimate, findPlace, whereAmI];
