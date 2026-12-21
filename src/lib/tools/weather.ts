import { z } from "zod";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { defineTool, ToolError } from "./registry";
import { TZ } from "@/lib/time";
import { DEFAULT_PLACE } from "@/lib/default-place";

// Weather from Open-Meteo (free, no key) for the saved Home, else DEFAULT_PLACE (central London
// unless TRKR_DEFAULT_LAT / TRKR_DEFAULT_LNG are set).
// Cached in memory for 30 minutes per location.

const cache = new Map<string, { at: number; data: unknown }>();

// WMO weather codes, condensed
function describe(code: number) {
  if (code === 0) return "Clear";
  if (code <= 2) return "Partly cloudy";
  if (code === 3) return "Overcast";
  if (code <= 48) return "Fog";
  if (code <= 57) return "Drizzle";
  if (code <= 67) return "Rain";
  if (code <= 77) return "Snow";
  if (code <= 82) return "Showers";
  if (code <= 86) return "Snow showers";
  return "Thunderstorm";
}

async function location() {
  const row = await db.query.integrations.findFirst({ where: eq(schema.integrations.provider, "places") });
  const home = (row?.config as { home?: { lat: number; lng: number } } | undefined)?.home;
  return home ? { ...home, label: "Home" } : DEFAULT_PLACE;
}

export async function getWeather(days = 2) {
  const loc = await location();
  const key = `${loc.lat.toFixed(2)},${loc.lng.toFixed(2)},${days}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 30 * 60_000) return hit.data;

  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.search = new URLSearchParams({
    latitude: String(loc.lat),
    longitude: String(loc.lng),
    timezone: TZ,
    forecast_days: String(days),
    current: "temperature_2m,apparent_temperature,weather_code,wind_speed_10m,precipitation",
    hourly: "temperature_2m,precipitation_probability,precipitation,weather_code,wind_speed_10m",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,sunrise,sunset,uv_index_max,wind_speed_10m_max",
    wind_speed_unit: "kmh",
  }).toString();
  const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new ToolError(`Weather service error ${res.status}`, 502);
  const w = await res.json();

  const data = {
    location: loc.label,
    current: {
      temperatureC: w.current.temperature_2m,
      feelsLikeC: w.current.apparent_temperature,
      condition: describe(w.current.weather_code),
      windKmh: w.current.wind_speed_10m,
      precipitationMm: w.current.precipitation,
    },
    days: w.daily.time.map((date: string, i: number) => ({
      date,
      condition: describe(w.daily.weather_code[i]),
      code: w.daily.weather_code[i],
      minC: w.daily.temperature_2m_min[i],
      maxC: w.daily.temperature_2m_max[i],
      rainMm: w.daily.precipitation_sum[i],
      rainChancePct: w.daily.precipitation_probability_max[i],
      windMaxKmh: w.daily.wind_speed_10m_max[i],
      uvMax: w.daily.uv_index_max[i],
      sunrise: w.daily.sunrise[i],
      sunset: w.daily.sunset[i],
    })),
    // Local "YYYY-MM-DDTHH:MM" hours
    hourly: w.hourly.time.map((time: string, i: number) => ({
      time,
      temperatureC: w.hourly.temperature_2m[i],
      rainChancePct: w.hourly.precipitation_probability[i],
      rainMm: w.hourly.precipitation[i],
      condition: describe(w.hourly.weather_code[i]),
      code: w.hourly.weather_code[i],
      windKmh: w.hourly.wind_speed_10m[i],
    })),
  };
  cache.set(key, { at: Date.now(), data });
  return data;
}

export const weather = defineTool({
  name: "get_weather",
  description:
    `Current weather and the forecast (today and tomorrow by default, hourly) for the user's Home location, else ${DEFAULT_PLACE.label}: temperature, rain chance and amount per hour, wind, UV, sunrise and sunset. Use for planning runs, rides, commutes and daylight.`,
  readOnly: true,
  input: z.object({ days: z.number().int().min(1).max(7).default(2) }),
  async run({ days }) {
    return getWeather(days);
  },
});

export default [weather];
