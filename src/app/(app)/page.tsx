import type { Metadata } from "next";
import { Suspense } from "react";
import { loadToday } from "@/components/today/load";
import { serverTool } from "@/components/today/server";
import { TodayView } from "@/components/today/today-view";
import { PageHeader, Skeleton } from "@/components/ui";
import { TZ } from "@/lib/time";

export const metadata: Metadata = { title: "Today" };

async function TodayData() {
  const initial = await loadToday(serverTool);
  return <TodayView initial={initial} tz={TZ} />;
}

export default function Page() {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Today" />
          <div className="flex flex-col gap-4">
            <Skeleton className="h-16" />
            <Skeleton className="h-24" />
            <Skeleton className="h-40" />
            <Skeleton className="h-56" />
          </div>
        </>
      }
    >
      <TodayData />
    </Suspense>
  );
}
