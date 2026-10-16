"use client";

import { callTool } from "@/lib/api-client";
import type { StartWorkoutResult } from "./types";

/** Start (or resume) a session and return its id. forceNew skips the 12 hour resume. */
export async function startWorkout(opts: { templateId?: string; forceNew?: boolean } = {}) {
  const res = await callTool<StartWorkoutResult>("start_workout", opts);
  return res.activity.id;
}
