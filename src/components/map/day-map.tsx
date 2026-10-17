"use client";

import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "./day-map.css";
import { useEffect, useRef } from "react";
import { EmptyState } from "@/components/ui";
import { MOVE_COLOR, moveKind, type LocationDay, type MapPoint } from "./types";

const MAX_POINTS = 4000;
const SLACK_MS = 90_000;
const GAP_MS = 20 * 60_000;

type Run = { key: string; color?: string; dashed: boolean; coords: L.LatLngTuple[] };

/** Split the day into runs of consecutive points that share a style (an activity, idle travel, or a data gap). */
function buildRuns(points: MapPoint[], movement: LocationDay["movement"]): Run[] {
  const windows = movement
    .filter((m) => m.endedAt)
    .map((m) => ({
      id: m.id,
      color: MOVE_COLOR[moveKind(m.type)],
      from: new Date(m.startedAt).getTime() - SLACK_MS,
      to: new Date(m.endedAt as string).getTime() + SLACK_MS,
    }));
  const runs: Run[] = [];
  let cur: Run | null = null;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const t0 = new Date(a.at).getTime();
    const t1 = new Date(b.at).getTime();
    const mid = (t0 + t1) / 2;
    const win = windows.find((w) => mid >= w.from && mid <= w.to);
    const gap = t1 - t0 > GAP_MS;
    const key = win ? win.id : gap ? "gap" : "idle";
    if (!cur || cur.key !== key) {
      cur = { key, color: win?.color, dashed: !win && gap, coords: [[a.lat, a.lng]] };
      runs.push(cur);
    }
    cur.coords.push([b.lat, b.lng]);
  }
  return runs;
}

/** Keep the first and last fix and an even sample in between. */
function cap(points: MapPoint[]) {
  if (points.length <= MAX_POINTS) return points;
  const step = points.length / MAX_POINTS;
  const out: MapPoint[] = [];
  for (let i = 0; i < MAX_POINTS; i++) out.push(points[Math.floor(i * step)]);
  out.push(points[points.length - 1]);
  return out;
}

function placePin(label: string, at: { lat: number; lng: number }) {
  return L.marker([at.lat, at.lng], {
    keyboard: false,
    interactive: false,
    icon: L.divIcon({
      className: "",
      iconSize: [0, 0],
      html: `<div class="trkr-pin"><span class="trkr-pin__label">${label}</span><span class="trkr-pin__dot"></span></div>`,
    }),
  });
}

function endDot(at: { lat: number; lng: number }, end: boolean, title: string) {
  return L.marker([at.lat, at.lng], {
    title,
    keyboard: false,
    icon: L.divIcon({ className: "", iconSize: [0, 0], html: `<div class="trkr-dot${end ? " trkr-dot--end" : ""}"></div>` }),
  });
}

export const EMPTY_COPY =
  "No location history for this day yet. It fills in once the Android app 0.7.0 is installed and location history is on.";

export function DayMap({ data, className }: { data: LocationDay; className?: string }) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const has = data.points.length > 0;

  useEffect(() => {
    if (!has || !el.current) return;
    const map = L.map(el.current, { zoomControl: true, scrollWheelZoom: false, attributionControl: true }).setView([51.5, -0.1], 12);
    map.attributionControl.setPrefix(false);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
    }).addTo(map);
    mapRef.current = map;
    layerRef.current = L.layerGroup().addTo(map);
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, [has]);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!has || !map || !layer) return;
    layer.clearLayers();
    const points = cap(data.points);
    const runs = buildRuns(points, data.movement);
    const base = { interactive: false, lineJoin: "round", lineCap: "round", smoothFactor: 1.5 } as const;

    // Idle travel first, then activity casings, then activity colours on top.
    for (const r of runs.filter((r) => !r.color)) {
      L.polyline(r.coords, { ...base, className: "trkr-idle", weight: 3, opacity: 0.75, dashArray: r.dashed ? "2 8" : undefined }).addTo(layer);
    }
    const active = runs.filter((r) => r.color);
    for (const r of active) L.polyline(r.coords, { ...base, className: "trkr-case", weight: 9, opacity: 1 }).addTo(layer);
    for (const r of active) L.polyline(r.coords, { ...base, color: r.color, weight: 5, opacity: 1 }).addTo(layer);

    if (data.home) placePin("Home", data.home).addTo(layer);
    if (data.office) placePin("Office", data.office).addTo(layer);
    const first = points[0];
    const last = points[points.length - 1];
    endDot(first, false, "Start of day").addTo(layer);
    if (points.length > 1) endDot(last, true, "Latest fix").addTo(layer);

    map.fitBounds(L.latLngBounds(points.map((p) => [p.lat, p.lng] as L.LatLngTuple)), { padding: [40, 40], maxZoom: 16 });
  }, [data, has]);

  if (!has) return <EmptyState title="Nothing mapped" description={EMPTY_COPY} className={className} />;
  return (
    <div
      ref={el}
      role="region"
      aria-label={`Map of movement on ${data.date}`}
      className={`trkr-map relative z-0 overflow-hidden rounded-card border-2 border-line shadow-nb ${className ?? ""}`}
    />
  );
}
