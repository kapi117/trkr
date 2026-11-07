"use client";

import { callTool, isNetworkError } from "@/lib/api-client";
import type { StartWorkoutResult } from "./types";

/** Start (or resume) a session and return its id. forceNew skips the 12 hour resume. */
export async function startWorkout(opts: { templateId?: string; forceNew?: boolean } = {}) {
  try {
    const res = await callTool<StartWorkoutResult>("start_workout", opts);
    return res.activity.id;
  } catch (e) {
    if (isNetworkError(e)) throw new Error("Starting a workout needs a connection. Once it has started, logging sets works offline.");
    throw e;
  }
}
