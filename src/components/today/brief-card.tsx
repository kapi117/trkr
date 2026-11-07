"use client";

import { Moon, Sunrise } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button, Card, Chip, Input, Skeleton } from "@/components/ui";
import { callTool } from "@/lib/api-client";
import { FormError, FormSheet } from "@/components/log/fields";
import { num } from "@/components/log/format";
import { useAsync } from "@/components/log/use-async";
import type { MorningBrief } from "@/lib/tools/brief";
import { localKey, rainText, rainWindow, type WeatherState } from "./weather-strip";
import { ReadinessBlock } from "./readiness";

type Brief = MorningBrief;

const QUALITY = ["1", "2", "3", "4", "5"];

/**
 * Calm morning read: one suggestion, a few plain lines, and a quick way to log
 * sleep when it is missing. Loads on its own so the rest of Today never waits
 * for it, and reloads whenever Today refreshes (`version` changes).
 */
const OUTDOOR = new Set(["run", "ride", "walk", "hike"]);

/** One calm weather line, only when it bears on an outdoor session still to do today. */
function weatherLine(brief: Brief, weather: WeatherState, tz: string): string | null {
  if (!weather) return null;
  const item = brief.plan.items.find((i) => !i.done && OUTDOOR.has(i.type));
  if (!item) return null;
  const win = rainWindow(weather.data, localKey(weather.at, tz));
  if (!win) return null;
  const text = rainText(win);
  const startHour = Number(win.start.slice(0, 2));
  const endHour = Number(win.end.slice(0, 2));
  if (win.ongoing || startHour < 11) {
    return endHour <= 20 ? `${text}, the ${item.type} is drier after ${win.end}` : `${text}, expect a wet ${item.type} unless you move it`;
  }
  return `${text}, a morning ${item.type} stays dry`;
}

export function BriefCard({
  version,
  weather,
  tz,
  onSleepLogged,
}: {
  version: unknown;
  weather: WeatherState;
  tz: string;
  onSleepLogged: () => void;
}) {
  const [brief, setBrief] = useState<Brief | null>(null);
  const [failed, setFailed] = useState(false);
  const [sheet, setSheet] = useState(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    callTool<Brief>("morning_brief", {})
      .then((b) => {
        if (!alive.current) return;
        setBrief(b);
        setFailed(false);
      })
      .catch(() => {
        if (alive.current) setFailed(true);
      });
    return () => {
      alive.current = false;
    };
  }, [version]);

  if (!brief) {
    return failed ? (
      <p className="mt-6 text-sm text-ink-muted">The morning brief could not load. It will try again on the next refresh.</p>
    ) : (
      <Skeleton className="mt-6 h-40" />
    );
  }

  const sleepMissing = !brief.sleep || brief.sleep.status === "unknown";
  // The "Today:" line repeats the suggestion that is shown on top, so it is left out here.
  // Recovery and energy lines are drawn by ReadinessBlock instead.
  const lines = brief.text.split("\n").filter((l) => !/^(Today:|Recovery|Holding it back|Energy:|This week:|Garmin:)/.test(l));
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
  const nowMinutes = brief.date === localKey(Date.now(), tz).slice(0, 10) ? Number(parts.find((p) => p.type === "hour")?.value) * 60 + Number(parts.find((p) => p.type === "minute")?.value) : null;
  const wx = weatherLine(brief, weather, tz);
  if (wx) lines.push(wx);
  const planned = brief.plan.items.filter((i) => !i.done).map((i) => i.title);

  return (
    <Card as="section" aria-labelledby="brief-h" className="mt-6">
      <div className="flex items-center gap-3">
        <Sunrise className="size-6 shrink-0" aria-hidden />
        <h2 id="brief-h" className="font-display text-xl font-extrabold tracking-tight">
          Morning brief
        </h2>
      </div>
      <p className="mt-3 font-display text-lg font-bold leading-snug text-balance">{brief.readiness.suggestion}</p>
      {planned.length ? <p className="mt-1 text-sm text-ink-muted">Planned today: {planned.join(", ")}</p> : null}
      {brief.score ? <ReadinessBlock r={brief.score} nowMinutes={nowMinutes} /> : null}
      <ul className="mt-4 flex flex-col gap-2 border-t-2 border-hairline pt-4">
        {lines.map((l) => (
          <li key={l} className="max-w-prose text-base leading-6">
            {l}
          </li>
        ))}
      </ul>
      {brief.readiness.reasons.length ? (
        <p className="mt-3 text-sm text-ink-muted">Why: {brief.readiness.reasons.join(", ").toLowerCase()}.</p>
      ) : null}
      {sleepMissing ? (
        <Button variant="secondary" className="mt-4" onClick={() => setSheet(true)}>
          <Moon className="size-5" aria-hidden />
          Log sleep
        </Button>
      ) : null}
      <FormSheet open={sheet} onClose={() => setSheet(false)} title="Log sleep">
        <SleepQuick
          date={brief.date}
          onDone={() => {
            setSheet(false);
            onSleepLogged();
          }}
        />
      </FormSheet>
    </Card>
  );
}

/** Hours and a 1 to 5 rested rating for the wake-up date. Calls log_sleep. */
function SleepQuick({ date, onDone }: { date: string; onDone: () => void }) {
  const [hours, setHours] = useState("");
  const [quality, setQuality] = useState("");
  const { busy, error, run, setError } = useAsync();

  async function submit(e: FormEvent) {
    e.preventDefault();
    const h = num(hours);
    if (h == null && !quality) {
      setError("Add the hours you slept or how rested you feel.");
      return;
    }
    if (h != null && (h <= 0 || h > 24)) {
      setError("Hours should be between 0 and 24.");
      return;
    }
    const ok = await run(() => callTool("log_sleep", { date, durationHours: h, quality: quality ? Number(quality) : undefined }));
    if (ok) onDone();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Input label="Hours slept" inputMode="decimal" placeholder="7.5" value={hours} onChange={(e) => setHours(e.target.value)} autoFocus />
      <div className="flex flex-col gap-2">
        <p className="label-caps">How rested (1 to 5)</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="How rested">
          {QUALITY.map((q) => (
            <Chip key={q} selected={quality === q} onClick={() => setQuality(quality === q ? "" : q)} className="min-w-12 justify-center">
              {q}
            </Chip>
          ))}
        </div>
      </div>
      <FormError message={error} />
      <Button type="submit" size="lg" loading={busy} className="self-start">
        Save sleep
      </Button>
    </form>
  );
}
