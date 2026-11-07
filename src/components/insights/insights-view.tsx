import { ClimbingSection, type ClimbingData } from "./climbing-section";
import { GoalsSection, type MetricOption } from "./goals-section";
import { MusclesSection, type MuscleWeek } from "./muscles-section";
import { PlanEditor } from "./plan-editor";
import { TrendsSection, type TrendSeries } from "./trends-section";
import { WeeklyReviewSection } from "./weekly-review";
import { WeekSummary, type WeekSummaryData } from "./week-summary";
import type { GoalProgress, WeekPlan } from "@/components/today/types";

export function InsightsView({
  today,
  week,
  muscles,
  trends,
  goals,
  metrics,
  climbing,
  plan,
}: {
  today: string;
  week: WeekSummaryData;
  muscles: MuscleWeek;
  trends: TrendSeries[];
  goals: GoalProgress[];
  metrics: MetricOption[];
  climbing: ClimbingData;
  plan: WeekPlan;
}) {
  return (
    <div className="flex flex-col gap-12">
      <WeeklyReviewSection currentWeek={week.weekStart} />
      <WeekSummary initial={week} currentWeek={week.weekStart} />
      <MusclesSection initial={muscles} currentWeek={muscles.weekStart} />
      <TrendsSection initial={trends} />
      <GoalsSection initial={goals} metrics={metrics} />
      <ClimbingSection data={climbing} />
      <PlanEditor initial={plan} />
    </div>
  );
}
