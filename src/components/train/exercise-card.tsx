"use client";

import { ArrowLeftRight, ChevronDown, Info, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button, Card, Chip, cn } from "@/components/ui";
import { callTool } from "@/lib/api-client";
import { ExerciseImage } from "./exercise-image";
import { fmtLocalDate, fmtNum, fmtSet, fmtTarget, isTimedItem } from "./format";
import { Stepper } from "./stepper";
import { WatchHowButton } from "./watch-how";
import type { SetEntry, WorkoutItem } from "./types";

type Props = {
  item: WorkoutItem;
  open: boolean;
  onToggle: () => void;
  activityId: string;
  onSets: (exerciseId: string, update: (sets: SetEntry[]) => SetEntry[]) => void;
  /** Called right after a set is logged so the screen can start rest and advance. */
  onLogged: (item: WorkoutItem, isWarmup: boolean, workingCount: number) => void;
  onInfo: () => void;
  onSwap: () => void;
  /** Drop the exercise from this session. Resolves when saved; throws with a reason. */
  onRemove: (item: WorkoutItem) => Promise<void>;
  onEditSet: (item: WorkoutItem, set: SetEntry) => void;
};

function prefill(item: WorkoutItem, timed: boolean) {
  const prev = [...item.sets].reverse().find((s) => !s.isWarmup);
  if (prev) return { w: prev.weightKg, a: timed ? prev.durationS : prev.reps };
  const s = item.suggested;
  const l = item.last?.bestSet;
  const t = item.target;
  // With no history, a barbell lift starts at the empty bar rather than bodyweight.
  const bar = item.equipment?.toLowerCase().includes("barbell") ? 20 : null;
  const w = s?.weightKg ?? l?.weightKg ?? t?.weightKg ?? bar;
  const a = timed ? (s?.durationS ?? 30) : (s?.reps ?? t?.reps ?? l?.reps ?? 8);
  return { w, a };
}

let tmpCounter = 0;

export function ExerciseCard({ item, open, onToggle, activityId, onSets, onLogged, onInfo, onSwap, onRemove, onEditSet }: Props) {
  const timed = isTimedItem(item);
  const init = prefill(item, timed);
  const [weight, setWeight] = useState(init.w ? fmtNum(init.w) : "");
  const [amount, setAmount] = useState(init.a != null ? String(init.a) : "");
  const [warm, setWarm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Removing an exercise with logged sets deletes them, so that takes a second tap
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removing, setRemoving] = useState(false);

  async function remove() {
    if (item.sets.length && !confirmRemove) {
      setConfirmRemove(true);
      return;
    }
    setRemoving(true);
    setError(null);
    try {
      await onRemove(item);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not remove it. Try again.");
      setRemoving(false);
      setConfirmRemove(false);
    }
  }

  const working = item.sets.filter((s) => !s.isWarmup).length;
  const planned = item.target?.sets ?? item.suggested?.sets ?? null;
  const showWeight = !timed || Boolean(init.w);
  const Chevron = ChevronDown;

  /** Log one set right away (optimistic), then save it. */
  async function submit(weightKg: number | undefined, a: number, isWarmup: boolean) {
    const tmp: SetEntry = {
      id: `tmp-${++tmpCounter}`,
      exerciseId: item.exerciseId,
      setIndex: item.sets.length + 1,
      reps: timed ? 1 : a,
      weightKg: weightKg ?? null,
      durationS: timed ? a : null,
      distanceM: null,
      rpe: null,
      isWarmup,
      completed: true,
      notes: null,
    };
    onSets(item.exerciseId, (s) => [...s, tmp]);
    onLogged(item, isWarmup, isWarmup ? working : working + 1);

    try {
      const res = await callTool<{ set: SetEntry }>("log_set", {
        activityId,
        exerciseId: item.exerciseId,
        ...(timed ? { reps: 1, durationS: a } : { reps: a }),
        ...(weightKg ? { weightKg } : {}),
        isWarmup,
      });
      onSets(item.exerciseId, (s) => s.map((x) => (x.id === tmp.id ? res.set : x)));
    } catch (e) {
      onSets(item.exerciseId, (s) => s.filter((x) => x.id !== tmp.id));
      setError(e instanceof Error ? `${e.message} The set was not saved.` : "The set was not saved. Try again.");
    }
  }

  function log() {
    const a = Number.parseInt(amount, 10);
    if (!Number.isFinite(a) || a < 1) {
      setError(timed ? "Enter the hold time in seconds." : "Enter the reps.");
      return;
    }
    const w = Number.parseFloat(weight.replace(",", "."));
    setError(null);
    void submit(Number.isFinite(w) && w > 0 ? w : undefined, a, warm);
    if (warm) setWarm(false);
  }

  // Ramp-up rows: one tap each, until the first working set is logged
  const warmupsLogged = item.sets.filter((s) => s.isWarmup).length;
  const pendingWarmups = working === 0 ? item.warmups.slice(warmupsLogged) : [];

  const status =
    item.sets.length === 0
      ? planned
        ? `${planned} sets planned`
        : "No sets yet"
      : planned
        ? `${working} of ${planned} sets`
        : `${working} ${working === 1 ? "set" : "sets"}`;
  const complete = planned != null && working >= planned;

  return (
    <Card as="section" padded={false} aria-label={item.name}>
      <div className="flex items-center gap-2 p-3">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className="flex min-h-16 min-w-0 flex-1 items-center gap-3 rounded-md text-left"
        >
          <ExerciseImage src={item.image} alt="" className="size-14" />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-display text-lg font-bold leading-tight">{item.name}</span>
            <span className="mt-0.5 flex items-center gap-2 text-sm text-ink-muted">
              {complete ? <Chip className="min-h-6 px-2 text-xs">Done</Chip> : null}
              <span className="tabular-nums">{status}</span>
            </span>
          </span>
          <Chevron className={cn("size-5 shrink-0 transition-transform duration-200", open && "rotate-180")} aria-hidden />
        </button>
        <Button variant="ghost" size="icon" aria-label={`About ${item.name}`} onClick={onInfo}>
          <Info className="size-5" aria-hidden />
        </Button>
      </div>

      {open ? (
        <div className="flex flex-col gap-4 border-t-2 border-hairline p-4">
          {item.primaryMuscles.length ? (
            <p className="text-sm">
              <span className="label-caps text-ink-muted">Works</span> <span className="font-bold">{item.primaryMuscles.join(", ")}</span>
            </p>
          ) : null}
          {item.purpose ? <p className="-mt-2 max-w-prose text-sm text-ink-muted">{item.purpose}</p> : null}

          {item.setup.length || item.cues.length || item.feel ? (
            // Open until the first set is logged, then out of the way between sets
            <details className="group -my-1" open={item.sets.length === 0}>
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between text-sm font-bold">
                How to do it right
                <ChevronDown className="size-4 transition-transform duration-200 group-open:rotate-180" aria-hidden />
              </summary>
              <div className="flex flex-col gap-3 pb-2 text-sm">
                {item.setup.length ? <Steps label="Setup" items={item.setup} /> : null}
                {item.cues.length ? <Steps label="Cues" items={item.cues} /> : null}
                {item.feel ? (
                  <p className="rounded-md border-2 border-line bg-nutrition p-3 text-on-accent">
                    <span className="label-caps">Check</span> {item.feel}
                  </p>
                ) : null}
              </div>
            </details>
          ) : null}

          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            {item.last ? (
              <>
                <dt className="label-caps self-center text-ink-muted">Last time</dt>
                <dd className="tabular-nums">
                  <span className="text-ink-muted">{fmtLocalDate(item.last.date)}</span>{" "}
                  {item.last.sets
                    .filter((s) => !s.isWarmup)
                    .map((s) => fmtSet({ reps: s.reps, weightKg: s.weightKg, durationS: s.durationS ?? null }))
                    .join(", ")}
                </dd>
              </>
            ) : null}
            {item.target || item.suggested ? (
              <>
                <dt className="label-caps self-center text-ink-muted">Target</dt>
                <dd>
                  {item.target ? <span className="font-bold tabular-nums">{fmtTarget(item.target, timed)}</span> : null}
                  {item.suggested?.note ? (
                    <span className="block text-ink-muted">{item.suggested.note}</span>
                  ) : item.target?.notes ? (
                    <span className="block text-ink-muted">{item.target.notes}</span>
                  ) : null}
                </dd>
              </>
            ) : null}
          </dl>

          <div className="flex flex-wrap gap-3">
            <WatchHowButton name={item.name} />
            <Button variant="secondary" size="sm" onClick={onSwap}>
              <ArrowLeftRight className="size-4" aria-hidden />
              Swap
              <span className="sr-only"> {item.name} for another exercise</span>
            </Button>
            <Button variant={confirmRemove ? "danger" : "ghost"} size="sm" onClick={remove} loading={removing}>
              <Trash2 className="size-4" aria-hidden />
              {confirmRemove ? `Remove with ${item.sets.length} ${item.sets.length === 1 ? "set" : "sets"}` : "Remove"}
              <span className="sr-only"> {item.name} from this workout</span>
            </Button>
          </div>
          {confirmRemove ? (
            <p className="-mt-2 text-sm text-ink-muted">
              This also deletes the sets you logged for it today.{" "}
              <button type="button" className="font-bold underline underline-offset-4" onClick={() => setConfirmRemove(false)}>
                Keep it
              </button>
            </p>
          ) : null}

          {item.sets.length ? (
            <ol aria-label="Logged sets" className="flex flex-col">
              {item.sets.map((s, i) => {
                const pending = s.id.startsWith("tmp-");
                return (
                  <li key={s.id} className="border-t border-hairline first:border-t-0">
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => onEditSet(item, s)}
                      aria-label={`Edit set ${i + 1}: ${fmtSet(s)}`}
                      className="flex min-h-12 w-full items-center gap-3 text-left active:bg-sunken disabled:opacity-60"
                    >
                      <span className="grid size-7 shrink-0 place-items-center rounded-pill border-2 border-line bg-strength text-sm font-bold tabular-nums text-on-accent">
                        {i + 1}
                      </span>
                      <span className="flex-1 font-display text-lg font-bold tabular-nums">{fmtSet(s)}</span>
                      {s.isWarmup ? <span className="text-sm text-ink-muted">Warm-up</span> : null}
                      {s.rpe ? <span className="text-sm text-ink-muted">RPE {fmtNum(s.rpe)}</span> : null}
                      <Pencil className="size-4 shrink-0 text-ink-muted" aria-hidden />
                    </button>
                  </li>
                );
              })}
            </ol>
          ) : null}

          {pendingWarmups.length ? (
            <div className="flex flex-col gap-1 border-t-2 border-hairline pt-3">
              <p className="label-caps text-ink-muted">Warm-up sets, tap to log</p>
              <ul>
                {pendingWarmups.map((w, i) => (
                  <li key={`${w.weightKg}-${w.reps}`} className="border-t border-hairline first:border-t-0">
                    <button
                      type="button"
                      onClick={() => void submit(w.weightKg, w.reps, true)}
                      aria-label={`Log warm-up set: ${fmtSet({ reps: w.reps, weightKg: w.weightKg, durationS: null })}`}
                      className="flex min-h-14 w-full items-center gap-3 text-left active:bg-sunken"
                    >
                      <span className="grid size-7 shrink-0 place-items-center rounded-pill border-2 border-line bg-surface text-sm font-bold tabular-nums">
                        {warmupsLogged + i + 1}
                      </span>
                      <span className="flex-1 font-display text-lg font-bold tabular-nums">
                        {fmtSet({ reps: w.reps, weightKg: w.weightKg, durationS: null })}
                      </span>
                      <span className="rounded-pill border-2 border-line bg-surface px-3 py-1.5 text-sm font-bold">Log</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="flex flex-col gap-4 border-t-2 border-hairline pt-4">
            <p className="label-caps">
              {warm ? "Warm-up set" : `Set ${working + 1}`}
              {planned && !warm ? <span className="text-ink-muted"> of {planned}</span> : null}
            </p>
            {showWeight ? (
              <Stepper label="Weight" unit="kg" value={weight} onChange={setWeight} step={2.5} decimal placeholder="BW" />
            ) : null}
            <Stepper
              label={timed ? "Seconds" : "Reps"}
              value={amount}
              onChange={setAmount}
              step={timed ? 5 : 1}
              min={1}
            />
            {error ? (
              <p role="alert" className="text-sm font-medium text-danger">
                {error}
              </p>
            ) : null}
            <div className="flex items-center gap-3">
              <Chip selected={warm} onClick={() => setWarm((w) => !w)}>
                Warm-up
              </Chip>
              <Button size="lg" className="flex-1" onClick={log}>
                Log set
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </Card>
  );
}

function Steps({ label, items }: { label: string; items: string[] }) {
  return (
    <div className="flex flex-col gap-1.5">
      <p className="label-caps text-ink-muted">{label}</p>
      <ul className="flex flex-col gap-1.5">
        {items.map((c) => (
          <li key={c} className="flex gap-3">
            <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-ink" />
            <span>{c}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
