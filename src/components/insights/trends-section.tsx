"use client";

import { Heart, HeartPulse, Moon, Sprout, Timer, Apple } from "lucide-react";
import { useState } from "react";
import { Card, SegmentedControl } from "@/components/ui";
import { callTool } from "@/lib/api-client";
import { TREND_METRICS } from "./constants";
import { TrendChart, type TrendPoint } from "./trend-chart";

export type TrendSeries = { metric: string; unit: string | null; weeks: TrendPoint[] };

type WeeksOption = "8" | "12" | "26";

export function TrendsSection({ initial }: { initial: TrendSeries[] }) {
  const [series, setSeries] = useState(initial);
  const [weeks, setWeeks] = useState<WeeksOption>("8");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function change(w: WeeksOption) {
    setWeeks(w);
    setLoading(true);
    setError(null);
    try {
      setSeries(await Promise.all(TREND_METRICS.map((metric) => callTool<TrendSeries>("get_trends", { metric, weeks: Number(w) }))));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load trends.");
    } finally {
      setLoading(false);
    }
  }

  const by = (m: string) => series.find((s) => s.metric === m)?.weeks ?? [];

  return (
    <section aria-labelledby="trends-h">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="trends-h" className="font-display text-2xl font-extrabold tracking-tight">
          Trends
        </h2>
        <SegmentedControl
          aria-label="Weeks shown"
          className="w-auto"
          value={weeks}
          onChange={(v) => void change(v)}
          options={[
            { value: "8", label: "8 weeks" },
            { value: "12", label: "12 weeks" },
            { value: "26", label: "26 weeks" },
          ]}
        />
      </div>
      <p className="mt-1 text-ink-muted">Weekly averages, or totals for activity. Gaps are weeks without data.</p>
      {error ? (
        <p role="alert" className="mt-2 font-medium text-danger">
          {error}
        </p>
      ) : null}
      <Card className={`mt-4 grid gap-x-8 gap-y-8 md:grid-cols-2 ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
        <TrendChart
          label="Sleep"
          icon={Moon}
          token="var(--sleep)"
          mode="line"
          unit="h"
          decimals={1}
          points={by("sleep_hours")}
          reference={{ value: 7.5, label: "7.5 h" }}
        />
        <TrendChart label="Activity" icon={Timer} token="var(--strength)" mode="bars" unit="min" points={by("activity_minutes")} />
        <TrendChart label="Resting HR" icon={Heart} token="var(--climb)" mode="line" unit="bpm" points={by("resting_hr")} />
        <TrendChart label="HRV" icon={HeartPulse} token="var(--ride)" mode="line" unit="ms" points={by("hrv")} />
        <TrendChart
          label="Daily Dozen"
          icon={Apple}
          token="var(--nutrition)"
          mode="bars"
          unit="%"
          points={by("dozen_pct")}
          reference={{ value: 80, label: "80%" }}
        />
        <TrendChart
          label="Protein"
          icon={Sprout}
          token="var(--run)"
          mode="bars"
          unit="g/day"
          points={by("protein_g")}
          reference={{ value: 135, label: "135 g" }}
        />
      </Card>
    </section>
  );
}
