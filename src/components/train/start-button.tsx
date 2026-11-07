"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Sheet } from "@/components/ui";
import { callTool, isNetworkError } from "@/lib/api-client";
import { fmtTime } from "./format";
import { startWorkout } from "./start";
import type { ActivityDetail, ActivityRow } from "./types";

const RESUME_WINDOW_MS = 12 * 3600 * 1000;

const startError = (e: unknown) =>
  isNetworkError(e)
    ? "Starting a workout needs a connection. Once it has started, logging sets works offline."
    : e instanceof Error
      ? e.message
      : "Could not start the workout.";

/**
 * Big Start button for a template. If another workout is already running it asks first:
 * resume it, or save it and start this one.
 */
export function StartTemplateButton({ templateId, className }: { templateId: string; className?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState<ActivityRow | null>(null);

  async function begin(forceNew = false) {
    const id = await startWorkout({ templateId, forceNew });
    router.push(`/train/session/${id}`);
  }

  async function start() {
    setBusy(true);
    setError(null);
    try {
      const recent = await callTool<ActivityRow[]>("list_activities", { type: "strength", limit: 5 });
      const live = recent.find((a) => a.status === "in_progress" && Date.now() - new Date(a.startedAt).getTime() < RESUME_WINDOW_MS);
      if (live) {
        setRunning(live);
        setBusy(false);
        return;
      }
      await begin();
    } catch (e) {
      setError(startError(e));
      setBusy(false);
    }
  }

  async function replace() {
    if (!running) return;
    setBusy(true);
    setError(null);
    try {
      const old = await callTool<ActivityDetail>("get_activity", { id: running.id });
      if (old.sets.length === 0) await callTool("delete_activity", { id: running.id });
      else await callTool("finish_workout", { activityId: running.id });
      await begin(true);
    } catch (e) {
      setError(startError(e));
      setBusy(false);
    }
  }

  return (
    <>
      <div className={className}>
        {error && !running ? (
          <p role="alert" className="pb-2 text-sm font-medium text-danger">
            {error}
          </p>
        ) : null}
        <Button size="lg" className="w-full" onClick={start} loading={busy && !running}>
          Start workout
        </Button>
      </div>
      <Sheet open={running != null} onClose={() => (busy ? undefined : setRunning(null))} title="Workout in progress">
        <div className="flex flex-col gap-4">
          <p className="text-ink-muted">
            {running ? `You have a workout started at ${fmtTime(running.startedAt)}. ` : ""}
            Resume it, or save it and start this one.
          </p>
          {error ? (
            <p role="alert" className="text-sm font-medium text-danger">
              {error}
            </p>
          ) : null}
          {running ? (
            <Button href={`/train/session/${running.id}`} size="lg">
              Resume workout
            </Button>
          ) : null}
          <Button variant="secondary" onClick={replace} loading={busy}>
            Save it and start new
          </Button>
        </div>
      </Sheet>
    </>
  );
}
