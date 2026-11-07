"use client";

import { Check } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button, Chip, Sheet, Skeleton, cn } from "@/components/ui";
import { callTool } from "@/lib/api-client";
import { getOutbox, syncNow } from "@/lib/offline/sync";
import { ExerciseImage } from "./exercise-image";
import type { Alternative, TemplateDetail, WorkoutItem } from "./types";

type Props = {
  item: WorkoutItem | null;
  activityId: string;
  templateId: string | null;
  /** Current exercise ids in display order, so ad hoc exercises survive the swap. */
  order: string[];
  onClose: () => void;
  onSwapped: (items: WorkoutItem[], newExerciseId: string) => void;
};

const label = (eq: string | null) => (!eq || eq === "body only" ? "Bodyweight" : eq.charAt(0).toUpperCase() + eq.slice(1));

/** Pick a substitute for one exercise: same movement, grouped by equipment. */
export function SwapSheet({ item, activityId, templateId, order, onClose, onSwapped }: Props) {
  const [alts, setAlts] = useState<Alternative[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pick, setPick] = useState<Alternative | null>(null);
  const [alsoTemplate, setAlsoTemplate] = useState(false);
  const [busy, setBusy] = useState(false);
  const exerciseId = item?.exerciseId ?? null;

  useEffect(() => {
    if (!exerciseId) return;
    let live = true;
    callTool<{ alternatives: Alternative[] }>("exercise_alternatives", { exercise: exerciseId, limit: 24 })
      .then((r) => live && setAlts(r.alternatives))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : "Could not load alternatives."));
    return () => {
      live = false;
      setAlts(null);
      setError(null);
      setPick(null);
      setAlsoTemplate(false);
      setBusy(false);
    };
  }, [exerciseId]);

  const groups = useMemo(() => {
    const map = new Map<string, Alternative[]>();
    for (const a of alts ?? []) {
      const k = label(a.equipment);
      map.set(k, [...(map.get(k) ?? []), a]);
    }
    return [...map.entries()];
  }, [alts]);

  async function swap() {
    if (!item || !pick) return;
    setBusy(true);
    setError(null);
    // The swap reloads the list from the server, so sets logged offline must be there first
    await syncNow();
    if (getOutbox().pending(activityId).length) {
      setError("Swapping needs a connection, and your logged sets are still syncing. Try again when you're back online.");
      setBusy(false);
      return;
    }
    let items: WorkoutItem[];
    try {
      const res = await callTool<{ items: WorkoutItem[] }>("swap_session_exercise", {
        activityId,
        fromExerciseId: item.exerciseId,
        toExerciseId: pick.id,
        exerciseOrder: order,
      });
      items = res.items;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not swap the exercise.");
      setBusy(false);
      return;
    }
    onSwapped(items, pick.id);
    if (alsoTemplate && templateId) {
      try {
        const t = await callTool<TemplateDetail>("get_workout_template", { id: templateId });
        if (t.items.some((i) => i.exerciseId === item.exerciseId)) {
          await callTool("save_workout_template", {
            id: templateId,
            items: t.items.map((i) => {
              const swapped = i.exerciseId === item.exerciseId;
              return {
                exerciseId: swapped ? pick.id : i.exerciseId,
                sets: i.sets,
                reps: i.reps,
                ...(i.repsMax ? { repsMax: i.repsMax } : {}),
                ...(!swapped && i.weightKg ? { weightKg: i.weightKg } : {}),
                ...(i.restS != null ? { restS: i.restS } : {}),
                ...(!swapped && i.notes ? { notes: i.notes } : {}),
              };
            }),
          });
        }
      } catch {
        setError("Swapped for this workout, but the template was not changed. Edit it from Train.");
        setBusy(false);
        return;
      }
    }
    onClose();
  }

  return (
    <Sheet
      open={item != null}
      onClose={busy ? () => undefined : onClose}
      title="Swap exercise"
      footer={
        <div className="flex w-full flex-col gap-3">
          {error ? (
            <p role="alert" className="text-sm font-medium text-danger">
              {error}
            </p>
          ) : null}
          {templateId ? (
            <div>
              <Chip selected={alsoTemplate} onClick={() => setAlsoTemplate((v) => !v)}>
                Also change it in the template
              </Chip>
            </div>
          ) : null}
          <Button size="lg" onClick={swap} disabled={!pick} loading={busy}>
            {pick ? `Use ${pick.name}` : "Pick an exercise"}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {item ? (
          <p className="text-ink-muted">
            Same movement as {item.name}, with different gear first. Sets you already logged stay as they are.
          </p>
        ) : null}
        {alts == null && !error ? (
          <div className="flex flex-col gap-3" aria-busy>
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-16" />
            ))}
          </div>
        ) : null}
        {alts && alts.length === 0 ? <p className="py-4 text-ink-muted">No close matches in the library. Try Add exercise instead.</p> : null}
        {groups.map(([eq, rows]) => (
          <section key={eq} aria-label={eq}>
            <h3 className="label-caps pb-1 text-ink-muted">{eq}</h3>
            <ul>
              {rows.map((r) => {
                const on = pick?.id === r.id;
                return (
                  <li key={r.id} className="border-t border-hairline first:border-t-0">
                    <button
                      type="button"
                      aria-pressed={on}
                      onClick={() => setPick(r)}
                      className={cn("flex min-h-16 w-full items-center gap-3 py-2 text-left active:bg-sunken", on && "bg-sunken")}
                    >
                      <ExerciseImage src={r.image} alt="" className="size-12" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-bold">{r.name}</span>
                        <span className="block truncate text-sm text-ink-muted">{r.reason}</span>
                      </span>
                      <span
                        aria-hidden
                        className={cn(
                          "mr-1 grid size-7 shrink-0 place-items-center rounded-pill border-2 border-line",
                          on ? "bg-strength text-on-accent" : "bg-surface",
                        )}
                      >
                        {on ? <Check className="size-4" /> : null}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </Sheet>
  );
}
