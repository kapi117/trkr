"use client";

import { Sheet } from "@/components/ui";
import { ExerciseDetail } from "./exercise-detail";

/** Exercise detail in a sheet. Mounts content only while open so it loads on demand. */
export function ExerciseSheet({
  open,
  onClose,
  exercise,
  name,
}: {
  open: boolean;
  onClose: () => void;
  exercise: string | null;
  name: string;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={name}>
      {open && exercise ? <ExerciseDetail exercise={exercise} /> : null}
    </Sheet>
  );
}
