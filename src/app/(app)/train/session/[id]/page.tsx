import type { Metadata } from "next";
import { Suspense } from "react";
import { SessionScreen } from "@/components/train/session-screen";
import { Skeleton } from "@/components/ui";

export const metadata: Metadata = { title: "Workout" };

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<Skeleton className="mt-6 h-40" />}>
      {params.then(({ id }) => (
        <SessionScreen id={id} />
      ))}
    </Suspense>
  );
}
