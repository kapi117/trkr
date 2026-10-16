import type { Metadata } from "next";
import { Suspense } from "react";
import { ExercisePage } from "@/components/train/exercise-page";
import { Skeleton } from "@/components/ui";

export const metadata: Metadata = { title: "Exercise" };

export default function Page({ params }: { params: Promise<{ ref: string }> }) {
  return (
    <Suspense fallback={<Skeleton className="mt-6 h-40" />}>
      {params.then(({ ref }) => (
        <ExercisePage exercise={decodeURIComponent(ref)} />
      ))}
    </Suspense>
  );
}
