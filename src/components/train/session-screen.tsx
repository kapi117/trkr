"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Card, EmptyState, Skeleton } from "@/components/ui";
import { callTool } from "@/lib/api-client";
import { incrementFor, suggestNext } from "@/lib/strength/progression";
import { ExerciseCard } from "./exercise-card";
import { ExerciseSearchSheet } from "./exercise-search-sheet";
import { ExerciseSheet } from "./exercise-sheet";
import { FinishSheet } from "./finish-sheet";
import { fmtClockS, fmtTime } from "./format";
import { RestBar } from "./rest-bar";
import { SessionDetail } from "./session-detail";
import { SetEditSheet } from "./set-edit-sheet";
import { SwapSheet } from "./swap-sheet";
import { GeneralWarmupCard } from "./warmup-card";
import { WorkoutMuscles } from "./muscle-map";
import type {
  ActivityDetail,
  ExerciseCompact,
  ExerciseFull,
  SetEntry,
  StartWorkoutResult,
  WorkoutItem,
} from "./types";
import { useLoad, useNow } from "./use-load";
import { useRestTimer } from "./use-rest-timer";
import { isTimedItem } from "./format";

const RESUME_WINDOW_MS = 12 * 3600 * 1000;
const DEFAULT_REST_S = 90;
const WARMUP_REST_S = 45;

type Loaded =
  | { kind: "detail"; act: ActivityDetail }
  | { kind: "active"; res: StartWorkoutResult }
  | { kind: "stale"; act: ActivityDetail }
  | { kind: "other-active"; id: string }
  | { kind: "unsupported" };

/** Loads a session by id and shows the live workout or the finished summary. */
export function SessionScreen({ id }: { id: string }) {
  const { data, error, loading, reload } = useLoad<Loaded>(async () => {
    const act = await callTool<ActivityDetail>("get_activity", { id });
    if (act.type !== "strength") return { kind: "unsupported" };
    if (act.status !== "in_progress") return { kind: "detail", act };
    if (Date.now() - new Date(act.startedAt).getTime() > RESUME_WINDOW_MS) return { kind: "stale", act };
    // Resumes the in-progress session. Only reached when this one is in progress and recent.
    const res = await callTool<StartWorkoutResult>("start_workout", {});
    if (res.activity.id !== id) return { kind: "other-active", id: res.activity.id };
    return { kind: "active", res };
  }, id);

  if (error) {
    return (
      <div className="flex flex-col items-start gap-3 pt-6">
        <p role="alert" className="font-medium text-danger">
          {error}
        </p>
        <Button variant="secondary" onClick={reload}>
          Try again
        </Button>
      </div>
    );
  }
  if (loading || !data) return <SessionSkeleton />;

  switch (data.kind) {
    case "detail":
      return <SessionDetail data={data.act} />;
    case "active":
      return <ActiveWorkout initial={data.res} />;
    case "stale":
      return <StaleSession act={data.act} onChanged={reload} />;
    case "other-active":
      return (
        <div className="pt-6">
          <EmptyState
            kind="strength"
            title="Another workout is in progress"
            description="Only one live session can be resumed at a time. Open the current one, or finish it first."
            action={
              <Button href={`/train/session/${data.id}`}>
                Open current workout
              </Button>
            }
          />
        </div>
      );
    default:
      return (
        <div className="pt-6">
          <EmptyState title="Not a strength session" description="This page shows gym workouts only." action={<Button href="/train">Back to Train</Button>} />
        </div>
      );
  }
}

function SessionSkeleton() {
  return (
    <div className="flex flex-col gap-4 pt-6" aria-busy>
      <Skeleton className="h-10 w-2/3" />
      <Skeleton className="h-24" />
      <Skeleton className="h-24" />
      <Skeleton className="h-24" />
    </div>
  );
}

function StaleSession({ act, onChanged }: { act: ActivityDetail; onChanged: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState<"finish" | "discard" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sets = act.sets.length;

  async function run(kind: "finish" | "discard") {
    setBusy(kind);
    setError(null);
    try {
      if (kind === "finish") {
        await callTool("finish_workout", { activityId: act.id });
        onChanged();
      } else {
        await callTool("delete_activity", { id: act.id });
        router.replace("/train");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      setBusy(null);
    }
  }

  return (
    <div className="pt-6">
      <EmptyState
        kind="strength"
        title="This workout is more than 12 hours old"
        description={`It started at ${fmtTime(act.startedAt)} and can no longer be resumed. It has ${sets} logged ${sets === 1 ? "set" : "sets"}. Save it as it is, or discard it.`}
        action={
          <div className="flex w-full flex-col gap-3">
            {error ? (
              <p role="alert" className="text-sm font-medium text-danger">
                {error}
              </p>
            ) : null}
            <Button onClick={() => run("finish")} loading={busy === "finish"} disabled={busy != null}>
              Save workout
            </Button>
            <Button variant="ghost" onClick={() => run("discard")} loading={busy === "discard"} disabled={busy != null}>
              Discard
            </Button>
          </div>
        }
      />
    </div>
  );
}

function Elapsed({ startedAt }: { startedAt: string }) {
  const now = useNow(1000);
  const s = Math.max(0, Math.floor((now - new Date(startedAt).getTime()) / 1000));
  const h = Math.floor(s / 3600);
  const text = h ? `${h}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}` : fmtClockS(s);
  return <span className="tabular-nums">{text}</span>;
}

const workingCount = (i: WorkoutItem) => i.sets.filter((s) => !s.isWarmup).length;
const plannedSets = (i: WorkoutItem) => i.target?.sets ?? i.suggested?.sets ?? null;
const isDone = (i: WorkoutItem) => {
  const p = plannedSets(i);
  return p != null && workingCount(i) >= p;
};

function ActiveWorkout({ initial }: { initial: StartWorkoutResult }) {
  const { activity, template, warmup } = initial;
  const [items, setItems] = useState<WorkoutItem[]>(initial.items);
  const [openId, setOpenId] = useState<string | null>(() => (initial.items.find((i) => !isDone(i)) ?? initial.items[0])?.exerciseId ?? null);
  const [info, setInfo] = useState<WorkoutItem | null>(null);
  const [swapFor, setSwapFor] = useState<WorkoutItem | null>(null);
  const [editing, setEditing] = useState<{ item: WorkoutItem; set: SetEntry } | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [finishOpen, setFinishOpen] = useState(false);
  const [finished, setFinished] = useState<{ detail: ActivityDetail; prevBest: Record<string, number> } | null>(null);
  const router = useRouter();
  const timer = useRestTimer();
  const itemsRef = useRef(items);
  useEffect(() => {
    itemsRef.current = items;
  });

  // Keep the screen awake between sets. Best effort: not every browser has it.
  useEffect(() => {
    if (finished) return;
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;
    const acquire = async () => {
      try {
        const l = await navigator.wakeLock?.request("screen");
        if (cancelled) void l?.release();
        else lock = l ?? null;
      } catch {
        // denied or unsupported
      }
    };
    void acquire();
    const onVisible = () => document.visibilityState === "visible" && void acquire();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      void lock?.release();
    };
  }, [finished]);

  const onSets = useCallback((exerciseId: string, update: (sets: SetEntry[]) => SetEntry[]) => {
    setItems((prev) => prev.map((i) => (i.exerciseId === exerciseId ? { ...i, sets: update(i.sets) } : i)));
  }, []);

  const scrollTo = (exerciseId: string) => {
    setTimeout(() => {
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      document.getElementById(`ex-${exerciseId}`)?.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
    }, 90);
  };

  const onLogged = (item: WorkoutItem, isWarmup: boolean, count: number) => {
    timer.start(isWarmup ? WARMUP_REST_S : (item.target?.restS ?? DEFAULT_REST_S), item.name);
    const planned = plannedSets(item);
    if (!isWarmup && planned != null && count >= planned) {
      const list = itemsRef.current;
      const at = list.findIndex((i) => i.exerciseId === item.exerciseId);
      const next = list.slice(at + 1).find((i) => !isDone(i));
      if (next) {
        setOpenId(next.exerciseId);
        scrollTo(next.exerciseId);
      }
    }
  };

  async function saveSet(set: SetEntry, patch: Record<string, unknown>) {
    const row = await callTool<SetEntry>("update_set", { id: set.id, ...patch });
    onSets(set.exerciseId, (s) => s.map((x) => (x.id === row.id ? row : x)));
  }

  async function deleteSet(set: SetEntry) {
    await callTool("delete_set", { id: set.id });
    onSets(set.exerciseId, (s) => s.filter((x) => x.id !== set.id));
  }

  async function removeExercise(item: WorkoutItem) {
    await callTool("remove_session_exercise", {
      activityId: activity.id,
      exerciseId: item.exerciseId,
      deleteSets: item.sets.length > 0,
      exerciseOrder: itemsRef.current.map((i) => i.exerciseId),
    });
    const list = itemsRef.current;
    const at = list.findIndex((i) => i.exerciseId === item.exerciseId);
    const next = list.filter((i) => i.exerciseId !== item.exerciseId);
    setItems(next);
    if (openId === item.exerciseId) setOpenId((next.slice(at).find((i) => !isDone(i)) ?? next.find((i) => !isDone(i)))?.exerciseId ?? null);
  }

  async function addExercise(ex: ExerciseCompact) {
    setAddOpen(false);
    setAddError(null);
    if (itemsRef.current.some((i) => i.exerciseId === ex.id)) {
      setOpenId(ex.id);
      scrollTo(ex.id);
      return;
    }
    setAdding(true);
    try {
      const full = await callTool<ExerciseFull>("get_exercise", { exercise: ex.id });
      const ls = full.lastSession;
      const item: WorkoutItem = {
        exerciseId: full.id,
        slug: full.slug,
        name: full.name,
        equipment: full.equipment,
        primaryMuscles: full.primaryMuscles,
        secondaryMuscles: full.secondaryMuscles,
        purpose: full.purpose,
        cues: full.cues,
        setup: full.setup,
        feel: full.feel,
        image: full.images[0] ?? full.imageUrl ?? null,
        images: full.images,
        imageUrl: full.imageUrl,
        videoUrl: full.videoUrl,
        mediaCredit: full.mediaCredit,
        warmups: [],
        target: null,
        last: ls,
        suggested: ls
          ? suggestNext(ls.sets, { incrementKg: incrementFor(full.primaryMuscles, full.mechanic) })
          : full.force === "static" || full.tags.some((t) => t === "hang" || t === "carry")
            ? { weightKg: null, reps: null, durationS: 30, sets: 3, note: "Timed. Hold as long as form stays clean, starting near 30 s." }
            : null,
        sets: [],
      };
      setItems((prev) => [...prev, item]);
      setOpenId(item.exerciseId);
      scrollTo(item.exerciseId);
    } catch (e) {
      setAddError(e instanceof Error ? e.message : "Could not add that exercise.");
    } finally {
      setAdding(false);
    }
  }

  async function finish(input: { rpe?: number; notes?: string }) {
    await callTool("finish_workout", { activityId: activity.id, ...input });
    const detail = await callTool<ActivityDetail>("get_activity", { id: activity.id });
    const prevBest: Record<string, number> = {};
    for (const i of itemsRef.current) if (i.last?.bestSet) prevBest[i.exerciseId] = i.last.bestSet.e1rm;
    timer.stop();
    setFinishOpen(false);
    setFinished({ detail, prevBest });
    window.scrollTo({ top: 0 });
  }

  async function discard() {
    await callTool("delete_activity", { id: activity.id });
    router.replace("/train");
  }

  if (finished) return <SessionDetail data={finished.detail} prevBest={finished.prevBest} justFinished />;

  const totalWorking = items.reduce((a, i) => a + workingCount(i), 0);
  const title = template?.name ?? activity.title ?? "Strength";

  return (
    <div className={timer.active ? "pb-28" : undefined}>
      <header className="flex items-end justify-between gap-4 pb-6 pt-2 md:pt-6">
        <div className="min-w-0">
          <h1 className="text-3xl font-extrabold tracking-tight">{title}</h1>
          <p className="mt-1 text-ink-muted">
            Started {fmtTime(activity.startedAt)}, <Elapsed startedAt={activity.startedAt} />
          </p>
        </div>
        <Button variant="secondary" onClick={() => setFinishOpen(true)}>
          Finish
        </Button>
      </header>

      {items.length ? (
        <Card as="section" aria-label="Muscles this session" className="mb-4">
          <h2 className="label-caps pb-2 text-ink-muted">Muscles this session</h2>
          <WorkoutMuscles
            work={items.map((i) => ({
              primaryMuscles: i.primaryMuscles,
              secondaryMuscles: i.secondaryMuscles ?? [],
              // Logged sets once they pass the plan, so extra sets show up
              sets: Math.max(workingCount(i), plannedSets(i) ?? 0) || 1,
            }))}
          />
        </Card>
      ) : null}

      {warmup.steps.length ? (
        <div className="pb-4">
          <GeneralWarmupCard warmup={warmup} sessionId={activity.id} started={items.some((i) => i.sets.length > 0)} />
        </div>
      ) : null}

      {items.length === 0 ? (
        <EmptyState
          kind="strength"
          title="No exercises yet"
          description="Add the first exercise to start logging sets."
          action={<Button onClick={() => setAddOpen(true)}>Add exercise</Button>}
        />
      ) : (
        <div className="flex flex-col gap-4">
          {items.map((item) => (
            <div key={item.exerciseId} id={`ex-${item.exerciseId}`} className="scroll-mt-4">
              <ExerciseCard
                item={item}
                open={openId === item.exerciseId}
                onToggle={() => setOpenId((cur) => (cur === item.exerciseId ? null : item.exerciseId))}
                activityId={activity.id}
                onSets={onSets}
                onLogged={onLogged}
                onInfo={() => setInfo(item)}
                onSwap={() => setSwapFor(item)}
                onRemove={removeExercise}
                onEditSet={(it, set) => setEditing({ item: it, set })}
              />
            </div>
          ))}
        </div>
      )}

      {addError ? (
        <p role="alert" className="pt-4 text-sm font-medium text-danger">
          {addError}
        </p>
      ) : null}

      <div className="flex flex-col gap-3 pt-6">
        {items.length ? (
          <Button variant="secondary" size="lg" onClick={() => setAddOpen(true)} loading={adding}>
            Add exercise
          </Button>
        ) : null}
        <Button size="lg" onClick={() => setFinishOpen(true)}>
          Finish workout
        </Button>
        <p className="text-center text-sm text-ink-muted">
          <Link href="/train" className="underline underline-offset-4">
            Leave for now
          </Link>
          . The workout stays open and resumes from Train.
        </p>
      </div>

      <RestBar timer={timer} />

      <ExerciseSearchSheet open={addOpen} onClose={() => setAddOpen(false)} onPick={addExercise} />
      <SwapSheet
        item={swapFor}
        activityId={activity.id}
        templateId={template?.id ?? activity.templateId}
        order={items.map((i) => i.exerciseId)}
        onClose={() => setSwapFor(null)}
        onSwapped={(next, id) => {
          setItems(next);
          setOpenId(id);
          scrollTo(id);
        }}
      />
      <ExerciseSheet open={info != null} onClose={() => setInfo(null)} exercise={info?.slug ?? info?.exerciseId ?? null} name={info?.name ?? ""} />
      <SetEditSheet
        set={editing?.set ?? null}
        timed={editing ? isTimedItem(editing.item) : false}
        onClose={() => setEditing(null)}
        onSave={saveSet}
        onDelete={deleteSet}
      />
      <FinishSheet open={finishOpen} onClose={() => setFinishOpen(false)} totalSets={totalWorking} onFinish={finish} onDiscard={discard} />
    </div>
  );
}
