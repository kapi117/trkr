import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { FoodView, type WeekDozen } from "@/components/food/food-view";
import { serverTool } from "@/components/today/server";
import type { DozenDay, Meal } from "@/components/today/types";
import { PageHeader, Skeleton } from "@/components/ui";
import { localDate, TZ } from "@/lib/time";

export const metadata: Metadata = { title: "Food" };

async function FoodData() {
  await connection();
  const today = localDate();
  const [dozen, meals, week] = await Promise.all([
    serverTool<DozenDay>("daily_dozen", { date: today }),
    serverTool<Meal[]>("list_meals", { date: today, limit: 200 }),
    serverTool<WeekDozen>("get_week_summary", { weekStart: today }),
  ]);
  return <FoodView today={today} tz={TZ} initialDozen={dozen} initialMeals={meals} initialWeek={week} />;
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
