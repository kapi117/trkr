import type { Metadata } from "next";
import { Suspense } from "react";
import { loadTrack } from "@/components/track/load";
import { TrackView } from "@/components/track/track-view";
import { serverTool } from "@/components/today/server";
import { PageHeader, Skeleton } from "@/components/ui";
import { localDate, TZ } from "@/lib/time";

export const metadata: Metadata = { title: "Track" };

async function TrackData() {
  const initial = await loadTrack(serverTool);
  return <TrackView initial={initial} tz={TZ} today={localDate()} />;
}

export default function Page() {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Track" />
          <div className="flex flex-col gap-3">
            <Skeleton className="h-20" />
            <Skeleton className="h-20" />
            <Skeleton className="h-20" />
          </div>
        </>
      }
    >
      <TrackData />
    </Suspense>
  );
}
