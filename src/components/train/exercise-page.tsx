"use client";

import { ChevronLeft } from "lucide-react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";
import { ExerciseDetail } from "./exercise-detail";

/** Full-page exercise detail, reached from a finished session. */
export function ExercisePage({ exercise }: { exercise: string }) {
  const router = useRouter();
  return (
    <>
      <div className="flex pb-2 pt-2 md:pt-6">
        <Button variant="ghost" onClick={() => router.back()} className="-ml-3">
          <ChevronLeft className="size-5" aria-hidden />
          Back
        </Button>
      </div>
      <ExerciseDetail exercise={exercise} heading />
    </>
  );
}
