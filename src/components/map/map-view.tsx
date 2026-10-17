"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Card, Input, Skeleton, Stat } from "@/components/ui";
import { ACTIVITY } from "@/components/ui/activity";
import { KindMark } from "@/components/log/fields";
import { formatDuration, formatLongDate, formatTime, shiftDay } from "@/components/log/format";
import { callTool } from "@/lib/api-client";
import { MOVE_COLOR, moveKind, moveLabel, type LocationDay } from "./types";

const DayMap = dynamic(() => import("./day-map").then((m) => m.DayMap), {
  ssr: false,
  loading: () => <Skeleton className="h-[60dvh] min-h-80 rounded-card" />,
});

const MAP_HEIGHT = "h-[60dvh] min-h-80 md:h-[32rem]";

function minutes(n: number | null) {
  return n == null ? "n/a" : n === 0 ? "0 min" : formatDuration(n * 60);
}

export function MapView({ initial, today, tz }: { initial: LocationDay; today: string; tz: string }) {
  const [date, setDate] = useState(initial.date);
  const [data, setData] = useState(initial);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  const load = useCallback(async (day: string) => {
    const mine = ++seq.current;
    setLoading(true);
    setError(null);
    try {
      const res = await callTool<LocationDay>("location_history", { date: day, maxPoints: 3000 });
      if (mine === seq.current) setData(res);
    } catch (e) {
      if (mine === seq.current) setError(e instanceof Error ? e.message : "Could not load location history.");
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, []);

  function go(day: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > today) return;
    setDate(day);
    window.history.replaceState(null, "", day === today ? "/log/map" : `/log/map?date=${day}`);
    void load(day);
  }

  // Keep the map in step with browser back and forward.
  useEffect(() => {
    const onPop = () => {
      const d = new URLSearchParams(window.location.search).get("date") ?? today;
      setDate(d);
      void load(d);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [load, today]);

  const kinds = [...new Set(data.movement.map((m) => moveKind(m.type)))];
  const hasPoints = data.points.length > 0;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-end gap-2">
        <Button variant="secondary" size="icon" aria-label="Previous day" onClick={() => go(shiftDay(date, -1))}>
          <ChevronLeft className="size-6" aria-hidden />
        </Button>
        <div className="min-w-0 flex-1">
          <Input label="Date" type="date" value={date} max={today} onChange={(e) => go(e.target.value)} />
        </div>
        <Button variant="secondary" size="icon" aria-label="Next day" disabled={date >= today} onClick={() => go(shiftDay(date, 1))}>
          <ChevronRight className="size-6" aria-hidden />
        </Button>
      </div>

      <p className="-mb-2 font-display text-xl font-extrabold tracking-tight">{formatLongDate(data.date)}</p>

      {error ? (
        <p role="alert" className="font-medium text-danger">
          {error}
        </p>
      ) : null}

      <div aria-busy={loading} className={loading ? "opacity-60 transition-opacity" : "transition-opacity"}>
        <DayMap data={data} className={hasPoints ? MAP_HEIGHT : undefined} />
      </div>

      {hasPoints ? (
        <ul className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm font-medium text-ink-muted" aria-label="Map key">
          {kinds.map((k) => {
            const Icon = ACTIVITY[k].icon;
            return (
              <li key={k} className="flex items-center gap-1.5">
                <span className="h-2 w-6 rounded-pill border-2 border-line" style={{ background: MOVE_COLOR[k] }} />
                <Icon className="size-4" aria-hidden />
                {k === "ride" ? "Ride" : "Walk or run"}
              </li>
            );
          })}
          <li className="flex items-center gap-1.5">
            <span className="h-0.5 w-6 bg-ink-muted" />
            Between stops
          </li>
          <li className="flex items-center gap-1.5">
            <span className="size-3.5 rounded-pill border-[3px] border-line bg-surface" />
            Start
          </li>
          <li className="flex items-center gap-1.5">
            <span className="size-3.5 rounded-pill border-[3px] border-line bg-line" />
            Latest
          </li>
        </ul>
      ) : null}

      <Card>
        <div className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-4">
          <Stat label="Distance" value={data.distanceKm} unit="km" />
          <Stat label="At Home" value={minutes(data.minutesAtHome)} />
          <Stat label="At Office" value={minutes(data.minutesAtOffice)} />
          <Stat label="Walks and rides" value={data.movement.length} />
        </div>
      </Card>

      <section aria-labelledby="movement-title">
        <h2 id="movement-title" className="mb-1 font-display text-xl font-extrabold tracking-tight">
          Movement
        </h2>
        {data.movement.length === 0 ? (
          <p className="border-t-2 border-line py-3 text-ink-muted">No walks or rides logged for this day.</p>
        ) : (
          <ul className="divide-y divide-hairline border-t-2 border-line">
            {data.movement.map((m) => {
              const k = moveKind(m.type);
              const dur = m.endedAt ? Math.round((new Date(m.endedAt).getTime() - new Date(m.startedAt).getTime()) / 1000) : 0;
              return (
                <li key={m.id}>
                  <Link
                    href="/log"
                    className="flex min-h-16 items-center gap-3 py-3 transition-colors duration-150 hover:bg-sunken active:bg-sunken"
                  >
                    <KindMark kind={k} icon={ACTIVITY[k].icon} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-bold text-ink-muted">
                        {moveLabel(m.type)} · {formatTime(m.startedAt, tz)}
                        {m.endedAt ? ` to ${formatTime(m.endedAt, tz)}` : ""}
                      </span>
                      <span className="block truncate font-medium">{m.title ?? moveLabel(m.type)}</span>
                    </span>
                    <span className="shrink-0 text-right text-sm font-medium tabular-nums text-ink-muted">
                      {m.distanceM ? <span className="block">{(m.distanceM / 1000).toFixed(1)} km</span> : null}
                      {dur ? <span className="block">{formatDuration(dur)}</span> : null}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
