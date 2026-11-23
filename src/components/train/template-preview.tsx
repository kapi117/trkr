"use client";

import { ChevronLeft, ChevronRight, Pencil } from "lucide-react";
import { useState } from "react";
import { Button, Card, Chip, EmptyState, Skeleton } from "@/components/ui";
import { callTool } from "@/lib/api-client";
import { supersetBlocks } from "@/lib/strength/superset";
import { ExerciseImage } from "./exercise-image";
import { ExerciseSheet } from "./exercise-sheet";
import { fmtClockS, fmtTarget } from "./format";
import { templateEditHref } from "./links";
import { StartTemplateButton } from "./start-button";
import type { TemplateDetail } from "./types";
import { useLoad } from "./use-load";
import { GeneralWarmupList } from "./warmup-card";
import { WorkoutMuscles } from "./muscle-map";

const GOAL_LABEL: Record<string, string> = {
  strength: "Strength",
  hypertrophy: "Muscle",
  longevity: "Longevity",
  climbing_support: "Climbing",
};

const fmtRest = (s: number) => (s >= 120 && s % 30 === 0 ? `${fmtClockS(s)} min` : `${s} s`);

type Item = TemplateDetail["items"][number];

/** Read-only look at a template before starting: warm-up, every exercise, and a big Start. */
export function TemplatePreview({ id }: { id: string }) {
  const { data, error, loading, reload } = useLoad<TemplateDetail>(() => callTool<TemplateDetail>("get_workout_template", { id }), id);
  const [open, setOpen] = useState<Item | null>(null);

  const back = (
    <div className="flex pb-2 pt-2 md:pt-6">
      <Button href="/train" variant="ghost" className="-ml-3">
        <ChevronLeft className="size-5" aria-hidden />
        Train
      </Button>
    </div>
  );

  if (error) {
    return (
      <>
        {back}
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
        {back}
        <div className="flex flex-col gap-4" aria-busy>
          <Skeleton className="h-10 w-2/3" />
          <Skeleton className="h-6 w-1/2" />
          <Skeleton className="h-40" />
          <Skeleton className="h-64" />
        </div>
      </>
    );
  }

  const meta = [
    `${data.items.length} ${data.items.length === 1 ? "exercise" : "exercises"}`,
    data.estMinutes ? `about ${data.estMinutes + data.warmup.minutes} min with warm-up` : null,
  ].filter(Boolean);

  return (
    <>
      {back}
      <header className="flex items-start justify-between gap-4 pb-5">
        <div className="min-w-0">
          <h1 className="text-3xl font-extrabold tracking-tight">{data.name}</h1>
          <p className="mt-1 tabular-nums text-ink-muted">{meta.join(", ")}</p>
          {data.goal ? (
            <div className="mt-3">
              <Chip kind="strength">{GOAL_LABEL[data.goal] ?? data.goal}</Chip>
            </div>
          ) : null}
        </div>
        <Button href={templateEditHref(data.id)} variant="secondary" size="sm" className="shrink-0">
          <Pencil className="size-4" aria-hidden />
          Edit
        </Button>
      </header>

      <div className="flex flex-col gap-8">
        {data.items.length ? (
          <section aria-labelledby="muscles-h" className="flex flex-col gap-2">
            <h2 id="muscles-h" className="font-display text-xl font-bold tracking-tight">
              Muscles
            </h2>
            <Card>
              <WorkoutMuscles work={data.items.map((it) => ({ primaryMuscles: it.primaryMuscles, secondaryMuscles: it.secondaryMuscles ?? [], sets: it.sets }))} />
            </Card>
          </section>
        ) : null}

        <section aria-labelledby="warmup-h" className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="warmup-h" className="font-display text-xl font-bold tracking-tight">
              Warm-up
            </h2>
            <span className="text-sm tabular-nums text-ink-muted">About {data.warmup.minutes} min</span>
          </div>
          <Card padded={false} className="px-4">
            <GeneralWarmupList warmup={data.warmup} />
          </Card>
          <p className="text-sm text-ink-muted">Heavy lifts also get ramp-up sets in the session, based on your last working weight.</p>
        </section>

        <section aria-labelledby="ex-h" className="flex flex-col gap-3">
          <h2 id="ex-h" className="font-display text-xl font-bold tracking-tight">
            Exercises
          </h2>
          {data.items.length === 0 ? (
            <EmptyState
              kind="strength"
              title="No exercises in this template"
              description="Add some from the editor, then come back to start it."
              action={<Button href={templateEditHref(data.id)}>Edit template</Button>}
            />
          ) : (
            <Card padded={false}>
              <ol>
                {supersetBlocks(data.items).flatMap((b) => b.items.map((x) => ({ it: x.item, label: x.label, letter: b.letter, last: x === b.items[b.items.length - 1] }))).map(({ it, label, letter, last }) => {
                  const timed = it.timed;
                  return (
                    <li key={it.exerciseId} className="border-t border-hairline first:border-t-0">
                      <button
                        type="button"
                        onClick={() => setOpen(it)}
                        className="flex min-h-24 w-full items-start gap-3 p-4 text-left active:bg-sunken"
                        aria-label={`${it.name}, details`}
                      >
                        <ExerciseImage src={it.image} alt="" className="h-24 w-[4.5rem]" />
                        <span className="min-w-0 flex-1">
                          <span className="block font-display text-lg font-bold leading-tight">
                            {label ? (
                              <span className="mr-2 rounded-sm bg-strength px-1.5 py-0.5 align-middle text-sm leading-none text-on-accent">{label}</span>
                            ) : null}
                            {it.name}
                          </span>
                          <span className="mt-1 block font-bold tabular-nums">
                            {fmtTarget(it, timed)}
                            {it.weightKg ? <span className="font-normal text-ink-muted">, {it.weightKg} kg</span> : null}
                          </span>
                          <span className="block text-sm tabular-nums text-ink-muted">
                            {[
                              letter && !last
                                ? `Superset ${letter}: straight into the next one`
                                : it.restS != null
                                  ? `${letter ? `Superset ${letter}, then rest` : "Rest"} ${fmtRest(it.restS)}`
                                  : null,
                              it.equipment === "body only" ? "bodyweight" : it.equipment && it.equipment !== "other" ? it.equipment : null,
                            ]
                              .filter(Boolean)
                              .join(", ")}
                          </span>
                          {it.purpose ? <span className="mt-1 block text-sm text-ink-muted">{it.purpose}</span> : null}
                        </span>
                        <ChevronRight className="mt-1 size-5 shrink-0 text-ink-muted" aria-hidden />
                      </button>
                    </li>
                  );
                })}
              </ol>
            </Card>
          )}
        </section>
      </div>

      {/* Sits just above the tab bar so it is reachable with one thumb */}
      <div className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-20 -mx-4 mt-8 bg-canvas/95 px-4 py-3 md:bottom-0 md:mx-0 md:px-0">
        <StartTemplateButton templateId={data.id} />
      </div>

      <ExerciseSheet open={open != null} onClose={() => setOpen(null)} exercise={open?.slug ?? open?.exerciseId ?? null} name={open?.name ?? ""} />
    </>
  );
}
