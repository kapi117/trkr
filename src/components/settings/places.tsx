"use client";

import { Building2, Home, LocateFixed } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { callTool } from "@/lib/api-client";
import { Button, Card, Skeleton } from "@/components/ui";

type Point = { lat: number; lng: number; label?: string };
type PlacesData = { home: Point | null; office: Point | null; radiusM: number };
type Key = "home" | "office";

const NAME: Record<Key, string> = { home: "Home", office: "Office" };
const ICON = { home: Home, office: Building2 } as const;

const fmt = (p: Point) => `${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}`;

function position(): Promise<{ lat: number; lng: number }> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("This browser cannot read your location."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      (err) =>
        reject(
          new Error(
            err.code === err.PERMISSION_DENIED
              ? "Location is blocked. Allow it for this site, then try again."
              : "Could not get a location fix. Try again outside or near a window.",
          ),
        ),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  });
}

/** Home and Office, used to tag commutes from phone activity detection. Works in any browser. */
export function Places() {
  const [places, setPlaces] = useState<PlacesData | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setPlaces(await callTool<PlacesData>("get_places", {}));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load places.");
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch on mount
    void load();
  }, [load]);

  async function setHere(key: Key) {
    setBusy(`set-${key}`);
    setError(null);
    setNote(null);
    try {
      const here = await position();
      const next = await callTool<PlacesData>("save_places", { [key]: here });
      setPlaces(next);
      setNote(`${NAME[key]} saved.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the place.");
    } finally {
      setBusy(null);
    }
  }

  async function clear(key: Key) {
    setBusy(`clear-${key}`);
    setError(null);
    setNote(null);
    try {
      const next = await callTool<PlacesData>("save_places", { [key]: null });
      setPlaces(next);
      setNote(`${NAME[key]} cleared.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not clear the place.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby="places-h">
      <h2 id="places-h" className="font-display text-2xl font-extrabold tracking-tight">
        Places
      </h2>
      <p className="mt-1 max-w-prose text-ink-muted">
        Save Home and Office so a walk or ride between them is tagged as a commute. Stand at the place and tap its
        button.
      </p>
      <Card className="mt-4 flex flex-col gap-5">
        {places ? (
          <>
            {(["home", "office"] as const).map((key) => {
              const Icon = ICON[key];
              const point = places[key];
              return (
                <div key={key} className="flex flex-col gap-3 border-b-2 border-hairline pb-5 last:border-b-0 last:pb-0">
                  <div className="flex items-center gap-3">
                    <Icon className="size-5 shrink-0" aria-hidden />
                    <div className="min-w-0">
                      <p className="font-display text-lg font-bold">{NAME[key]}</p>
                      <p className="text-sm text-ink-muted tabular-nums">
                        {point ? `${point.label ? `${point.label}, ` : ""}${fmt(point)}` : "Not set"}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-3">
                    <Button
                      variant={point ? "secondary" : "primary"}
                      loading={busy === `set-${key}`}
                      disabled={busy !== null}
                      onClick={() => setHere(key)}
                    >
                      <LocateFixed className="size-5" aria-hidden />
                      Set {NAME[key]} to where I am
                    </Button>
                    {point ? (
                      <Button
                        variant="ghost"
                        loading={busy === `clear-${key}`}
                        disabled={busy !== null}
                        onClick={() => clear(key)}
                      >
                        Clear {NAME[key]}
                      </Button>
                    ) : null}
                  </div>
                </div>
              );
            })}
            <p className="text-sm text-ink-muted">A start or end within {places.radiusM} m counts as that place.</p>
          </>
        ) : error ? null : (
          <div className="flex flex-col gap-3" aria-hidden>
            <Skeleton className="h-16" />
            <Skeleton className="h-16" />
          </div>
        )}
        {error ? (
          <p role="alert" className="font-medium text-danger">
            {error}
          </p>
        ) : null}
        <p className="min-h-5 text-sm text-ink-muted" aria-live="polite">
          {note}
        </p>
      </Card>
    </section>
  );
}
