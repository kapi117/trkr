import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { MapView } from "@/components/map/map-view";
import type { LocationDay } from "@/components/map/types";
import { serverTool } from "@/components/today/server";
import { Button, PageHeader, Skeleton } from "@/components/ui";
import { localDate, TZ } from "@/lib/time";

export const metadata: Metadata = { title: "Map" };

const header = (
  <PageHeader
    title="Map"
    description="Where you moved, day by day."
    actions={
      <Button href="/log" variant="secondary" size="sm">
        <ArrowLeft className="size-4" aria-hidden />
        Log
      </Button>
    }
  />
);

async function MapData({ searchParams }: { searchParams: Promise<{ date?: string | string[] }> }) {
  await connection();
  const today = localDate();
  const q = (await searchParams).date;
  const asked = Array.isArray(q) ? q[0] : q;
  const date = asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked <= today ? asked : today;
  const initial = await serverTool<LocationDay>("location_history", { date, maxPoints: 3000 });
  return <MapView initial={initial} today={today} tz={TZ} />;
}

export default function Page({ searchParams }: PageProps<"/log/map">) {
  return (
    <>
      {header}
      <Suspense
        fallback={
          <div className="flex flex-col gap-4">
            <Skeleton className="h-16" />
            <Skeleton className="h-[60dvh]" />
          </div>
        }
      >
        <MapData searchParams={searchParams} />
      </Suspense>
    </>
  );
}
