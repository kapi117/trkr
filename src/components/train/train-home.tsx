"use client";

import { ChevronRight, Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Card, EmptyState, PageHeader, Sheet, Skeleton } from "@/components/ui";
import { callTool } from "@/lib/api-client";
import { fmtDay, fmtTime } from "./format";
import { GenerateWorkout } from "./generate-workout";
import { templatePreviewHref } from "./links";
import { startWorkout } from "./start";
import type { ActivityDetail, ActivityRow, TemplateSummary } from "./types";
import { useLoad } from "./use-load";

const RESUME_WINDOW_MS = 12 * 3600 * 1000;
const GOAL_LABEL: Record<string, string> = {
  strength: "Strength",
  hypertrophy: "Muscle",
  longevity: "Longevity",
  climbing_support: "Climbing",
};

type Home = { templates: TemplateSummary[]; activities: ActivityRow[]; inProgress: ActivityRow | null };

export function TrainHome() {
  const router = useRouter();
  const { data, error, loading, reload } = useLoad<Home>(async () => {
    const [templates, activities] = await Promise.all([
      callTool<TemplateSummary[]>("list_workout_templates", {}),
      callTool<ActivityRow[]>("list_activities", { type: "strength", limit: 15 }),
    ]);
    const inProgress =
      activities.find((a) => a.status === "in_progress" && Date.now() - new Date(a.startedAt).getTime() < RESUME_WINDOW_MS) ?? null;
    return { templates, activities, inProgress };
  }, "train-home");

  const [pending, setPending] = useState<{ templateId?: string } | null>(null);
  const [startingId, setStartingId] = useState<string | null>(null);
  const [error2, setError2] = useState<string | null>(null);
  const [swapping, setSwapping] = useState(false);

  const inProgress = data?.inProgress ?? null;
  const recent = (data?.activities ?? []).filter((a) => a.id !== inProgress?.id).slice(0, 8);

  /** Start a workout, asking first if one is already running. */
  async function requestStart(opts: { templateId?: string }) {
    if (inProgress) {
      setPending(opts);
      return;
    }
    await go(opts);
  }

  async function go(opts: { templateId?: string; forceNew?: boolean }) {
    const id = await startWorkout(opts);
    router.push(`/train/session/${id}`);
  }

  async function startFromList(templateId?: string) {
    setStartingId(templateId ?? "empty");
    setError2(null);
    try {
      await requestStart({ templateId });
    } catch (e) {
      setError2(e instanceof Error ? e.message : "Could not start the workout.");
    } finally {
      setStartingId(null);
    }
  }

  /** Save the running workout (or drop it if empty), then start the new one. */
  async function replaceAndStart() {
    if (!inProgress || !pending) return;
    setSwapping(true);
    setError2(null);
    try {
      const old = await callTool<ActivityDetail>("get_activity", { id: inProgress.id });
      if (old.sets.length === 0) await callTool("delete_activity", { id: inProgress.id });
      else await callTool("finish_workout", { activityId: inProgress.id });
      await go({ templateId: pending.templateId, forceNew: true });
    } catch (e) {
      setError2(e instanceof Error ? e.message : "Could not start the workout.");
      setSwapping(false);
    }
  }

  if (error) {
    return (
      <>
        <PageHeader title="Train" />
        <div className="flex flex-col items-start gap-3">
          <p role="alert" className="font-medium text-danger">
            {error}
          </p>
          <Button variant="secondary" onClick={reload}>
            Try again
          </Button>
        </div>
      </>
    );
  }

  if (loading || !data) {
    return (
      <>
        <PageHeader title="Train" />
        <div className="flex flex-col gap-6" aria-busy>
          <Skeleton className="h-40" />
          <Skeleton className="h-48" />
          <Skeleton className="h-32" />
        </div>
      </>
    );
  }

  const { templates } = data;

  return (
    <>
      <PageHeader title="Train" />

      <div className="flex flex-col gap-8">
        {inProgress ? (
          <Card accent="strength" className="flex flex-col gap-4">
            <div>
              <h2 className="font-display text-xl font-bold tracking-tight">Workout in progress</h2>
              <p className="mt-1">
                {inProgress.title ?? "Strength"}, started {fmtTime(inProgress.startedAt)}
              </p>
            </div>
            <Button href={`/train/session/${inProgress.id}`} variant="secondary" size="lg">
              Resume workout
            </Button>
          </Card>
        ) : null}

        {error2 && !pending ? (
          <p role="alert" className="text-sm font-medium text-danger">
            {error2}
          </p>
        ) : null}

        <section aria-labelledby="templates-h" className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3">
            <h2 id="templates-h" className="font-display text-xl font-bold tracking-tight">
              Templates
            </h2>
            <Button href="/train/templates/new" variant="secondary" size="sm">
              <Plus className="size-4" aria-hidden />
              New
            </Button>
          </div>
          {templates.length === 0 ? (
            <EmptyState
              kind="strength"
              title="No templates yet"
              description="Generate a workout below and save it, or build your own from the exercise library."
              action={
                <Button variant="secondary" href="/train/templates/new">
                  New template
                </Button>
              }
            />
          ) : (
            <Card padded={false}>
              <ul>
                {templates.map((t) => (
                  <li key={t.id} className="flex flex-col gap-3 border-t border-hairline p-5 first:border-t-0">
                    <Link href={templatePreviewHref(t.id)} className="-m-2 flex items-center gap-3 rounded-md p-2 active:bg-sunken">
                    <div className="min-w-0 flex-1">
                      <p className="font-display text-lg font-bold leading-tight">{t.name}</p>
                      <p className="mt-0.5 text-sm tabular-nums text-ink-muted">
                        {[
                          `${t.itemCount} ${t.itemCount === 1 ? "exercise" : "exercises"}`,
                          t.estMinutes ? `about ${t.estMinutes} min` : null,
                          t.goal ? (GOAL_LABEL[t.goal] ?? t.goal) : null,
                        ]
                          .filter(Boolean)
                          .join(", ")}
                      </p>
                      <p className="mt-1 line-clamp-1 text-sm text-ink-muted">{t.exercises.join(", ")}</p>
                    </div>
                    <ChevronRight className="size-5 shrink-0 text-ink-muted" aria-hidden />
                    </Link>
                    <div className="flex gap-3">
                      <Button
                        className="flex-1"
                        onClick={() => startFromList(t.id)}
                        loading={startingId === t.id}
                        disabled={startingId != null}
                      >
                        Start workout
                      </Button>
                      <Button href={`/train/templates/${t.id}`} variant="secondary" size="icon" className="shrink-0" aria-label={`Edit ${t.name}`}>
                        <Pencil className="size-5" aria-hidden />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <Button
            variant="ghost"
            onClick={() => startFromList(undefined)}
            loading={startingId === "empty"}
            disabled={startingId != null}
          >
            Start an empty workout
          </Button>
        </section>

        <section aria-label="Generate a workout" className="flex flex-col gap-4">
          <GenerateWorkout
            defaultOpen={templates.length === 0}
            onSaved={reload}
            onStart={async (templateId) => {
              await requestStart({ templateId });
            }}
          />
        </section>

        <section aria-labelledby="recent-h" className="flex flex-col gap-4">
          <h2 id="recent-h" className="font-display text-xl font-bold tracking-tight">
            Recent sessions
          </h2>
          {recent.length === 0 ? (
            <EmptyState
              title="No sessions yet"
              description="Finished workouts show up here, with sets, volume and effort."
            />
          ) : (
            <Card padded={false}>
              <ul>
                {recent.map((a) => (
                  <li key={a.id} className="border-t border-hairline first:border-t-0">
                    <Link
                      href={`/train/session/${a.id}`}
                      className="flex min-h-16 items-center gap-3 px-5 py-3 active:bg-sunken"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-bold">{a.title ?? "Strength"}</span>
                        <span className="block text-sm tabular-nums text-ink-muted">
                          {fmtDay(a.startedAt)}, {fmtTime(a.startedAt)}
                          {a.durationS ? `, ${Math.max(1, Math.round(a.durationS / 60))} min` : ""}
                        </span>
                      </span>
                      <ChevronRight className="size-5 shrink-0 text-ink-muted" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </section>
      </div>

      <Sheet open={pending != null} onClose={() => (swapping ? undefined : setPending(null))} title="Workout in progress">
        <div className="flex flex-col gap-4">
          <p className="text-ink-muted">
            {inProgress ? `You have a workout started at ${fmtTime(inProgress.startedAt)}. ` : ""}
            Resume it, or save it and start the new one.
          </p>
          {error2 ? (
            <p role="alert" className="text-sm font-medium text-danger">
              {error2}
            </p>
          ) : null}
          {inProgress ? (
            <Button href={`/train/session/${inProgress.id}`} size="lg">
              Resume workout
            </Button>
          ) : null}
          <Button variant="secondary" onClick={replaceAndStart} loading={swapping}>
            Save it and start new
          </Button>
        </div>
      </Sheet>
    </>
  );
}
