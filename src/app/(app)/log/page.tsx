import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { LogView } from "@/components/log/log-view";
import type { RawLog } from "@/components/log/entries";
import { shiftDay } from "@/components/log/format";
import { serverTool } from "@/components/today/server";
import { PageHeader, Skeleton } from "@/components/ui";
import { localDate, TZ } from "@/lib/time";

export const metadata: Metadata = { title: "Log" };

async function LogData() {
  await connection();
  const today = localDate();
  const from = shiftDay(today, -6);
  const to = shiftDay(today, 1);
  const [activities, meals, sleep, metrics, notes] = await Promise.all([
    serverTool<RawLog["activities"]>("list_activities", { from, to, limit: 200 }),
    serverTool<RawLog["meals"]>("list_meals", { from, to, limit: 500 }),
    serverTool<RawLog["sleep"]>("list_sleep", { from, to, limit: 365 }),
    serverTool<RawLog["metrics"]>("list_metrics", { from, to, limit: 1000 }),
    serverTool<RawLog["notes"]>("list_notes", { from, to, limit: 200 }),
  ]);
  return <LogView initial={{ activities, meals, sleep, metrics, notes }} today={today} tz={TZ} />;
}

export default function Page() {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Log" />
          <div className="flex flex-col gap-3">
            <Skeleton className="h-12" />
            <Skeleton className="h-16" />
            <Skeleton className="h-16" />
            <Skeleton className="h-16" />
          </div>
        </>
      }
    >
      <LogData />
    </Suspense>
  );
}
