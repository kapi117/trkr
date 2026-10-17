import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { loadDetail } from "@/components/track/load";
import { TrackerDetail } from "@/components/track/tracker-detail";
import { serverTool } from "@/components/today/server";
import { Skeleton } from "@/components/ui";
import { ToolError } from "@/lib/tools/registry";
import { localDate, TZ } from "@/lib/time";

export const metadata: Metadata = { title: "Tracker" };

async function DetailData({ trackerKey }: { trackerKey: string }) {
  let initial;
  try {
    initial = await loadDetail(serverTool, trackerKey);
  } catch (e) {
    if (e instanceof ToolError && e.status === 404) notFound();
    throw e;
  }
  return <TrackerDetail initial={initial} tz={TZ} today={localDate()} />;
}

export default function Page({ params }: { params: Promise<{ key: string }> }) {
  return (
    <Suspense
      fallback={
        <div className="mt-6 flex flex-col gap-4">
          <Skeleton className="h-12 w-40" />
          <Skeleton className="h-32" />
          <Skeleton className="h-32" />
        </div>
      }
    >
      {params.then(({ key }) => (
        <DetailData trackerKey={decodeURIComponent(key)} />
      ))}
    </Suspense>
  );
}
