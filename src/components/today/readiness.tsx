import { cn } from "@/components/ui";
import type { Readiness } from "@/lib/tools/readiness";

/**
 * Recovery score and the day's modelled energy curve, inside the morning brief.
 * The score shows how much of the picture it stands on; with too little data it says
 * what it is still waiting for instead of showing a number.
 */

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

// Energy reads as how full the segment is: solid when high, a tint when steady, empty when low.
const FILL: Record<string, string> = {
  high: "bg-ride",
  medium: "bg-ride/35",
  low: "bg-transparent",
  "very low": "bg-transparent",
};

const BAND_LABEL: Record<string, string> = { primed: "Primed", good: "Good", moderate: "Moderate", low: "Low" };

export function ReadinessBlock({ r, nowMinutes }: { r: Readiness; nowMinutes: number | null }) {
  const scored = r.components.filter((c) => c.score != null);
  const weakest = [...scored].sort((a, b) => a.score! - b.score!)[0];
  const e = r.energy;

  return (
    <div className="mt-4 flex flex-col gap-4 border-t-2 border-hairline pt-4">
      <div className="flex items-center gap-4">
        <div
          className={cn(
            "grid size-16 shrink-0 place-items-center rounded-pill border-2 border-line font-display text-2xl font-extrabold tabular-nums",
            r.score == null ? "bg-sunken text-ink-muted" : r.score >= 70 ? "bg-nutrition text-on-accent" : r.score >= 50 ? "bg-surface" : "bg-danger-fill",
          )}
          aria-hidden
        >
          {r.score ?? "?"}
        </div>
        <div className="min-w-0">
          <p className="font-bold">
            {r.score == null ? "Recovery score is building" : `Recovery ${r.score}, ${BAND_LABEL[r.band ?? ""]?.toLowerCase()}`}
          </p>
          <p className="text-sm text-ink-muted">
            {r.score == null
              ? `${scored.length} of ${r.components.length} inputs so far. It needs a few more nights with the watch on.`
              : weakest && weakest.score! < 70
                ? `Held back by ${weakest.label.toLowerCase()}: ${weakest.value}${weakest.baseline ? ` vs ${weakest.baseline}` : ""}.`
                : r.confidence === "high"
                  ? "All inputs in range."
                  : `Based on ${scored.length} of ${r.components.length} inputs.`}
          </p>
          {r.garmin?.trainingReadiness != null ? (
            <p className="mt-1 text-sm">
              <span className="label-caps text-ink-muted">Garmin</span>{" "}
              <span className="font-bold tabular-nums">Training Readiness {r.garmin.trainingReadiness}</span>
              {r.garmin.hrvStatus ? <span className="text-ink-muted">, HRV {r.garmin.hrvStatus}</span> : null}
              {r.garmin.recoveryHours ? <span className="text-ink-muted">, recovery {r.garmin.recoveryHours} h</span> : null}
            </p>
          ) : null}
        </div>
      </div>

      {e ? <EnergyCurve energy={e} nowMinutes={nowMinutes} /> : null}
    </div>
  );
}

function EnergyCurve({ energy, nowMinutes }: { energy: NonNullable<Readiness["energy"]>; nowMinutes: number | null }) {
  const wake = toMin(energy.wake);
  const span = (toMin(energy.bedtime) - wake + 1440) % 1440 || 960;
  const pos = (t: string) => ((toMin(t) - wake + 1440) % 1440) / span;
  const nowPos = nowMinutes == null ? null : ((nowMinutes - wake + 1440) % 1440) / span;
  const current = energy.bands.find((b) => b.key === energy.now);
  const peak = energy.bands.find((b) => b.key === "morning_peak");
  const second = energy.bands.find((b) => b.key === "evening_peak");

  return (
    <div className="flex flex-col gap-3">
      <div>
        <p className="label-caps text-ink-muted">Your energy today</p>
        <div className="relative mt-2 h-6 overflow-hidden rounded-pill border-2 border-line bg-surface" aria-hidden>
          {energy.bands.map((b) => (
            <span
              key={b.key}
              className={cn("absolute inset-y-0 border-r-2 border-line last:border-r-0", FILL[b.energy])}
              style={{ left: `${pos(b.start) * 100}%`, width: `${Math.max(0, pos(b.end) - pos(b.start)) * 100}%` }}
            />
          ))}
          {nowPos != null && nowPos <= 1 ? <span className="absolute inset-y-0 w-1 bg-ink" style={{ left: `${nowPos * 100}%` }} /> : null}
        </div>
        <div className="mt-1 flex justify-between text-xs tabular-nums text-ink-muted" aria-hidden>
          <span>{energy.wake}</span>
          <span>{energy.bedtime}</span>
        </div>
      </div>

      {current ? (
        <p className="text-base">
          <span className="font-bold">
            Now: {current.label.toLowerCase()} until {current.end}.
          </span>{" "}
          {current.tip}
        </p>
      ) : null}

      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        {peak ? <Row label="Deep work" value={`${peak.start}-${peak.end}`} /> : null}
        {second ? <Row label="Train" value={`${second.start}-${second.end}`} /> : null}
        <Row label="Last coffee" value={`by ${energy.caffeineCutoff}`} />
        {energy.bedtimeTarget ? <Row label="Bed" value={`by ${energy.bedtimeTarget}`} /> : null}
      </dl>
      <p className="text-xs text-ink-muted">Modelled from your wake time and sleep debt, not measured.</p>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col">
      <dt className="label-caps text-ink-muted">{label}</dt>
      <dd className="font-bold tabular-nums">{value}</dd>
    </div>
  );
}
