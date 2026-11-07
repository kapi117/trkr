import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { FoodView, type WeekDozen } from "@/components/food/food-view";
import type { NutritionTargets } from "@/components/food/macros";
import type { Usual } from "@/components/food/usuals";
import { serverTool } from "@/components/today/server";
import type { DozenDay, Meal } from "@/components/today/types";
import { PageHeader, Skeleton } from "@/components/ui";
import { localDate, TZ } from "@/lib/time";

export const metadata: Metadata = { title: "Food" };

async function FoodData() {
  await connection();
  const today = localDate();
  const [dozen, meals, week, targets, usuals] = await Promise.all([
    serverTool<DozenDay>("daily_dozen", { date: today }),
    serverTool<Meal[]>("list_meals", { date: today, limit: 200 }),
    serverTool<WeekDozen>("get_week_summary", { weekStart: today }),
    serverTool<NutritionTargets>("get_nutrition_targets", {}),
    serverTool<Usual[]>("list_usuals", {}),
  ]);
  return (
    <FoodView
      today={today}
      tz={TZ}
      initialDozen={dozen}
      initialMeals={meals}
      initialWeek={week}
      targets={targets}
      initialUsuals={usuals}
    />
  );
}

export default function Page() {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Food" />
          <div className="flex flex-col gap-3">
            <Skeleton className="h-12" />
            <Skeleton className="h-24" />
            <Skeleton className="h-20" />
            <Skeleton className="h-20" />
          </div>
        </>
      }
    >
      <FoodData />
    </Suspense>
  );
}
