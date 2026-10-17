"use client";

import {
  ChevronDown,
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudMoon,
  CloudRain,
  CloudSnow,
  CloudSun,
  Moon,
  Snowflake,
  Sun,
  type LucideProps,
} from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Skeleton, cn } from "@/components/ui";
import { callTool } from "@/lib/api-client";
import type { Weather, WeatherHour } from "./types";

export type WeatherState = { data: Weather; at: number } | null;

const STALE_MS = 10 * 60_000;

/** Weather for Today. Loads on its own so the rest of the screen never waits for it. */
export function useWeather(): { state: WeatherState; loading: boolean } {
  const [state, setState] = useState<WeatherState>(null);
  const [loading, setLoading] = useState(true);
  const last = useRef(0);

  const load = useCallback(async () => {
    try {
      const data = await callTool<Weather>("get_weather", { days: 2 });
      if (!data?.days?.length) return;
      last.current = Date.now();
      setState({ data, at: last.current });
    } catch {
      /* keep what is on screen; weather is optional */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - last.current > STALE_MS) void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [load]);

  return { state, loading };
}

/** "YYYY-MM-DDTHH:MM" for a moment in a time zone, comparable with Open-Meteo hourly times. */
export function localKey(at: number, tz: string) {
  return new Date(at).toLocaleString("sv-SE", { timeZone: tz, hour12: false }).replace(" ", "T").slice(0, 16);
}

const hhmm = (t: string) => t.slice(11, 16);

export type RainWindow = { start: string; end: string; ongoing: boolean } | null;

/** First stretch of hours with rainChancePct >= 50 for the rest of today, as "HH:MM" bounds. */
export function rainWindow(weather: Weather, nowKey: string): RainWindow {
  const day = nowKey.slice(0, 10);
  const hour = nowKey.slice(0, 13);
  const rest = weather.hourly.filter((h) => h.time.slice(0, 10) === day && h.time.slice(0, 13) >= hour);
  const first = rest.findIndex((h) => (h.rainChancePct ?? 0) >= 50);
  if (first < 0) return null;
  let last = first;
  while (last + 1 < rest.length && (rest[last + 1].rainChancePct ?? 0) >= 50) last++;
  const endHour = Number(hhmm(rest[last].time).slice(0, 2)) + 1;
  return {
    start: hhmm(rest[first].time),
    end: endHour >= 24 ? "24:00" : `${String(endHour).padStart(2, "0")}:00`,
    ongoing: rest[first].time.slice(0, 13) === hour,
  };
}

/** "Rain likely 17:00 to 19:00", or the calm opposite. */
export function rainText(w: RainWindow) {
  if (!w) return "Dry for the rest of the day";
  if (w.end === "24:00") return w.ongoing ? "Rain likely for the rest of the day" : `Rain likely from ${w.start}`;
  return w.ongoing ? `Rain likely until ${w.end}` : `Rain likely ${w.start} to ${w.end}`;
}

function ConditionIcon({ condition, night, ...props }: { condition: string; night: boolean } & LucideProps) {
  switch (condition) {
    case "Clear":
      return night ? <Moon {...props} /> : <Sun {...props} />;
    case "Partly cloudy":
      return night ? <CloudMoon {...props} /> : <CloudSun {...props} />;
    case "Fog":
      return <CloudFog {...props} />;
    case "Drizzle":
      return <CloudDrizzle {...props} />;
    case "Rain":
    case "Showers":
      return <CloudRain {...props} />;
    case "Snow":
      return <Snowflake {...props} />;
    case "Snow showers":
      return <CloudSnow {...props} />;
    case "Thunderstorm":
      return <CloudLightning {...props} />;
    default:
      return <Cloud {...props} />;
  }
}

const deg = (n: number) => `${Math.round(n)}°`;

function isNight(time: string, weather: Weather) {
  const day = weather.days.find((d) => d.date === time.slice(0, 10));
  if (!day) return false;
  return time < day.sunrise || time >= day.sunset;
}

export function WeatherStrip({ state, loading, tz }: { state: WeatherState; loading: boolean; tz: string }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();

  const view = useMemo(() => {
    if (!state) return null;
    const { data, at } = state;
    const nowKey = localKey(at, tz);
    const today = data.days.find((d) => d.date === nowKey.slice(0, 10)) ?? data.days[0];
    const hour = nowKey.slice(0, 13);
    const hours = data.hourly.filter((h) => h.time.slice(0, 13) >= hour).slice(0, 12);
    const afterSunset = nowKey >= today.sunset;
    const tomorrow = data.days.find((d) => d.date > today.date);
    return { data, nowKey, today, hours, afterSunset, tomorrow, rain: rainWindow(data, nowKey) };
  }, [state, tz]);

  if (!view) {
    return loading ? <Skeleton className="mb-6 h-[4.5rem]" /> : null;
  }

  const { data, nowKey, today, hours, afterSunset, tomorrow, rain } = view;
  const night = isNight(nowKey, data);
  const sun = afterSunset && tomorrow ? `Sunrise ${hhmm(tomorrow.sunrise)}` : `Sunset ${hhmm(today.sunset)}`;

  return (
    <section aria-label="Weather" className="mb-6 rounded-card border-2 border-line bg-surface">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-[4.5rem] w-full items-center gap-3 rounded-card px-4 py-1.5 text-left transition-colors duration-150 hover:bg-sunken active:bg-sunken"
      >
        <ConditionIcon condition={data.current.condition} night={night} className="size-7 shrink-0" aria-hidden />
        <span className="shrink-0">
          <span className="block font-display text-3xl font-extrabold leading-9 tabular-nums">{deg(data.current.temperatureC)}</span>
          <span className="block text-xs leading-4 text-ink-muted">Feels {deg(data.current.feelsLikeC)}</span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-bold leading-5">{rainText(rain)}</span>
          <span className="block text-sm leading-5 text-ink-muted tabular-nums">
            {data.current.condition}, {deg(today.minC)} to {deg(today.maxC)}
          </span>
          <span className="block text-sm leading-5 text-ink-muted tabular-nums">{sun}</span>
        </span>
        <ChevronDown className={cn("size-5 shrink-0 transition-transform duration-150", open && "rotate-180")} aria-hidden />
      </button>
      {open ? (
        <div id={panelId} className="border-t-2 border-hairline">
          <ul
            tabIndex={0}
            aria-label="Next 12 hours"
            className="flex gap-1 overflow-x-auto overscroll-x-contain px-2 py-3 focus-visible:outline-2"
          >
            {hours.map((h, i) => (
              <HourCell key={h.time} hour={h} first={i === 0} night={isNight(h.time, data)} />
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function HourCell({ hour, first, night }: { hour: WeatherHour; first: boolean; night: boolean }) {
  const pct = Math.max(0, Math.min(100, hour.rainChancePct ?? 0));
  return (
    <li className="flex w-14 shrink-0 flex-col items-center gap-1.5 text-center">
      <span className="text-sm font-bold tabular-nums">{first ? "Now" : hhmm(hour.time)}</span>
      <ConditionIcon condition={hour.condition} night={night} className="size-5" aria-label={hour.condition} role="img" />
      <span className="font-display text-base font-bold tabular-nums">{deg(hour.temperatureC)}</span>
      <span
        className="h-2 w-9 overflow-hidden rounded-pill border border-line bg-sunken"
        role="img"
        aria-label={`${pct}% chance of rain`}
      >
        <span className="block h-full bg-ride" style={{ width: `${pct}%` }} />
      </span>
      <span className="text-xs leading-none text-ink-muted tabular-nums">{pct}%</span>
    </li>
  );
}
