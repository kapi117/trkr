import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { InsightsView } from "@/components/insights/insights-view";
import type { ClimbingData } from "@/components/insights/climbing-section";
import type { MuscleWeek } from "@/components/insights/muscles-section";
import { TREND_METRICS } from "@/components/insights/constants";
import type { TrendSeries } from "@/components/insights/trends-section";
import type { WeekSummaryData } from "@/components/insights/week-summary";
import { serverTool } from "@/components/today/server";
import type { GoalProgress, WeekPlan } from "@/components/today/types";
import { PageHeader, Skeleton } from "@/components/ui";
import { GOAL_METRICS, GOAL_METRIC_HELP } from "@/lib/goals";
import { localDate } from "@/lib/time";

export const metadata: Metadata = { title: "Insights" };

async function InsightsData() {
  await connection();
  const today = localDate();
  const [week, muscles, trends, goals, climbing, plan] = await Promise.all([
    serverTool<WeekSummaryData>("get_week_summary", {}),
    serverTool<MuscleWeek>("muscle_volume", {}),
    Promise.all(TREND_METRICS.map((metric) => serverTool<TrendSeries>("get_trends", { metric, weeks: 8 }))),
    serverTool<GoalProgress[]>("list_goals", {}),
    serverTool<ClimbingData>("climbing_summary", {}),
    serverTool<WeekPlan>("get_week_plan", {}),
  ]);
  const metrics = GOAL_METRICS.map((m) => ({ value: m, unit: GOAL_METRIC_HELP[m].unit, help: GOAL_METRIC_HELP[m].help }));
  return <InsightsView today={today} week={week} muscles={muscles} trends={trends} goals={goals} metrics={metrics} climbing={climbing} plan={plan} />;
}

export default function Page() {
  return (
    <>
      <PageHeader title="Insights" description="Weekly totals, trends and goals." />
      <Suspense
        fallback={
          <div className="flex flex-col gap-4">
            <Skeleton className="h-8 w-40" />
            <Skeleton className="h-64" />
            <Skeleton className="h-64" />
          </div>
        }
      >
        <InsightsData />
      </Suspense>
    </>
  );
}
