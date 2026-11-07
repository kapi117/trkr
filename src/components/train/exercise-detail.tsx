"use client";

import { Chip, Skeleton, Stat } from "@/components/ui";
import { callTool } from "@/lib/api-client";
import { E1rmChart } from "./e1rm-chart";
import { ExerciseMedia } from "./exercise-media";
import { ExerciseMuscles } from "./muscle-map";
import { fmtKg, fmtLocalDate, fmtNum, fmtSet } from "./format";
import type { ExerciseFull, ExerciseHistory } from "./types";
import { useLoad } from "./use-load";

/** Purpose, cues, instructions, muscles, images and an estimated 1RM trend. */
export function ExerciseDetail({ exercise, heading }: { exercise: string; heading?: boolean }) {
  const { data, error, loading, reload } = useLoad(async () => {
    const [full, history] = await Promise.all([
      callTool<ExerciseFull>("get_exercise", { exercise }),
      callTool<ExerciseHistory>("exercise_history", { exercise, limit: 20 }),
    ]);
    return { full, history };
  }, exercise);

  if (error) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p role="alert" className="font-medium text-danger">
          {error}
        </p>
        <button type="button" onClick={reload} className="font-bold underline underline-offset-4">
          Try again
        </button>
      </div>
    );
  }
  if (loading || !data) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-72" />
        <Skeleton className="h-6 w-2/3" />
        <Skeleton className="h-24" />
      </div>
    );
  }

  const { full, history } = data;
  const points = [...history.sessions]
    .reverse()
    .filter((s) => s.bestSet)
    .map((s) => ({ date: s.date, value: s.bestSet!.e1rm }));
  const lastSession = history.sessions[0];

  return (
    <div className="flex flex-col gap-6">
      {heading ? <h1 className="text-3xl font-extrabold tracking-tight">{full.name}</h1> : null}
      <ExerciseMedia
        name={full.name}
        images={full.images}
        imageUrl={full.imageUrl}
        videoUrl={full.videoUrl}
        mediaCredit={full.mediaCredit}
      />

      <ExerciseMuscles primary={full.primaryMuscles} secondary={full.secondaryMuscles} className="mx-auto w-full max-w-xs" />

      <div className="flex flex-wrap gap-2">
        {full.primaryMuscles.map((m) => (
          <Chip key={m} kind="strength">
            {m}
          </Chip>
        ))}
        {full.secondaryMuscles.map((m) => (
          <Chip key={m}>{m}</Chip>
        ))}
        {full.equipment ? <Chip>{full.equipment}</Chip> : null}
      </div>

      {full.purpose ? (
        <section className="flex flex-col gap-1">
          <h3 className="label-caps text-ink-muted">What it is for</h3>
          <p className="max-w-prose">{full.purpose}</p>
        </section>
      ) : null}

      {full.setup.length ? <List label="Setup" items={full.setup} /> : null}
      {full.cues.length ? <List label="Cues" items={full.cues} /> : null}
      {full.feel ? (
        <section className="flex flex-col gap-1 rounded-lg border-2 border-line bg-nutrition p-4 text-on-accent">
          <h3 className="label-caps">How to tell it is working</h3>
          <p className="max-w-prose">{full.feel}</p>
        </section>
      ) : null}

      <section className="flex flex-col gap-3">
        <h3 className="label-caps text-ink-muted">Estimated 1RM</h3>
        {points.length ? (
          <>
            <div className="flex flex-wrap gap-x-8 gap-y-3">
              <Stat
                label="Best"
                value={history.allTime.estimated1RM != null ? fmtNum(history.allTime.estimated1RM) : "-"}
                unit="kg"
              />
              <Stat label="Sessions" value={history.totalSessions} />
            </div>
            <E1rmChart points={points} />
          </>
        ) : (
          <p className="text-ink-muted">
            {history.sessions.length
              ? "Only timed or bodyweight sets so far, so there is no 1RM to chart."
              : "No completed sessions yet. The chart fills in after you finish a workout with this exercise."}
          </p>
        )}
        {lastSession ? (
          <p className="text-sm text-ink-muted">
            Last time, {fmtLocalDate(lastSession.date)}: {lastSession.sets.filter((s) => !s.isWarmup).map((s) => fmtSet({ reps: s.reps, weightKg: s.weightKg, durationS: s.durationS ?? null })).join(", ")}
          </p>
        ) : null}
        {history.suggested ? <p className="text-sm">{history.suggested.note}</p> : null}
        {history.allTime.maxWeightKg ? (
          <p className="text-sm text-ink-muted">Heaviest set: {fmtKg(history.allTime.maxWeightKg)}</p>
        ) : null}
      </section>

      {full.instructions.length ? (
        <details className="group border-t-2 border-hairline pt-3">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between font-bold">
            How to do it
            <span aria-hidden className="text-ink-muted group-open:hidden">Show</span>
            <span aria-hidden className="hidden text-ink-muted group-open:inline">Hide</span>
          </summary>
          <ol className="mt-2 flex max-w-prose list-decimal flex-col gap-3 pl-5">
            {full.instructions.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
        </details>
      ) : null}
    </div>
  );
}

function List({ label, items }: { label: string; items: string[] }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="label-caps text-ink-muted">{label}</h3>
      <ul className="flex flex-col gap-1.5">
        {items.map((c) => (
          <li key={c} className="flex gap-3">
            <span aria-hidden className="mt-2.5 size-1.5 shrink-0 rounded-full bg-ink" />
            <span>{c}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
