"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Card, EmptyState, Skeleton } from "@/components/ui";
import { callTool, isNetworkError } from "@/lib/api-client";
import { forgetActiveSession, keepPageOffline } from "@/lib/offline/shell";
import { getOutbox, isOnline, queueWrite, syncNow } from "@/lib/offline/sync";
import { incrementFor, suggestNext } from "@/lib/strength/progression";
import { afterSet, supersetBlocks } from "@/lib/strength/superset";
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
import { pruneSessions, readSession, writeSession, type CachedSession } from "./session-cache";
import { SyncStatus } from "./sync-status";
import { useLoad, useNow } from "./use-load";
import { useRestTimer } from "./use-rest-timer";
import { isTimedItem } from "./format";

const RESUME_WINDOW_MS = 12 * 3600 * 1000;
const DEFAULT_REST_S = 90;
const WARMUP_REST_S = 45;
/** With a copy on the phone, a slow network falls back to it after this. */
const LOAD_TIMEOUT_MS = 6000;
/** Finishing waits this long for the sync before showing the summary from the phone. */
const FINISH_WAIT_MS = 3000;

type Loaded =
  | { kind: "detail"; act: ActivityDetail }
  | { kind: "active"; res: StartWorkoutResult }
  | { kind: "finished"; finished: NonNullable<CachedSession["finished"]> }
  | { kind: "stale"; act: ActivityDetail }
  | { kind: "other-active"; id: string }
  | { kind: "offline" }
  | { kind: "unsupported" };

/** The phone's copy of the session, as the screen shows it. */
const fromCache = (c: CachedSession): Loaded => (c.finished ? { kind: "finished", finished: c.finished } : { kind: "active", res: c.res });

/** Exercises added on this phone with no sets yet exist only here; keep them after a reload. */
function withLocalAdds(res: StartWorkoutResult, cached: CachedSession | null): StartWorkoutResult {
  const extra = (cached?.res.items ?? []).filter((c) => c.sets.length === 0 && !res.items.some((i) => i.exerciseId === c.exerciseId));
  return extra.length ? { ...res, items: [...res.items, ...extra] } : res;
}

/** Loads a session by id and shows the live workout or the finished summary. */
export function SessionScreen({ id }: { id: string }) {
  const { data, error, loading, reload } = useLoad<Loaded>(async () => {
    const cached = readSession(id);
    // Changes still queued on this phone: its copy is the newest, so show it and sync behind
    if (cached && (getOutbox().pending(id).length || !isOnline())) {
      void syncNow();
      return fromCache(cached);
    }
    const opts = cached ? { timeoutMs: LOAD_TIMEOUT_MS } : {};
    try {
      const act = await callTool<ActivityDetail>("get_activity", { id }, opts);
      if (act.type !== "strength") return { kind: "unsupported" };
      if (act.status !== "in_progress") {
        void forgetActiveSession();
        return { kind: "detail", act };
      }
      if (Date.now() - new Date(act.startedAt).getTime() > RESUME_WINDOW_MS) return { kind: "stale", act };
      // Resumes the in-progress session. Only reached when this one is in progress and recent.
      const res = await callTool<StartWorkoutResult>("start_workout", {}, opts);
      if (res.activity.id !== id) return { kind: "other-active", id: res.activity.id };
      return { kind: "active", res: withLocalAdds(res, cached) };
    } catch (e) {
      if (isNetworkError(e)) return cached ? fromCache(cached) : { kind: "offline" };
      throw e;
    }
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
    case "finished":
      return (
        <div className="flex flex-col gap-4 pt-2">
          <SyncStatus />
          <SessionDetail data={data.finished.detail} prevBest={data.finished.prevBest} justFinished />
        </div>
      );
    case "offline":
      return (
        <div className="pt-6">
          <EmptyState
            kind="strength"
            title="This workout isn't on this phone yet"
            description="It loads once you're back online. A workout opened online keeps working offline after that."
            action={
              <Button variant="secondary" onClick={reload}>
                Try again
              </Button>
            }
          />
        </div>
      );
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

  // The phone's copy of the session, so a reload or a killed app reopens it offline
  useEffect(() => {
    writeSession(activity.id, { res: { ...initial, items }, ...(finished ? { finished } : {}) });
  }, [activity.id, initial, items, finished]);

  useEffect(() => {
    pruneSessions(activity.id);
    void keepPageOffline(window.location.pathname);
  }, [activity.id]);

  // A set the server refused for good (rare: bad input, session deleted elsewhere) leaves the screen
  useEffect(() => {
    const seen = new Set<string>();
    const box = getOutbox();
    return box.subscribe(() => {
      const gone = box
        .getState()
        .rejected.filter((r) => r.tool === "log_set" && r.activityId === activity.id && !seen.has(r.key));
      if (!gone.length) return;
      gone.forEach((r) => seen.add(r.key));
      const ids = new Set(gone.map((r) => r.input.id));
      setItems((prev) => prev.map((i) => ({ ...i, sets: i.sets.filter((x) => !ids.has(x.id)) })));
    });
  }, [activity.id]);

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
    if (isWarmup) {
      timer.start(WARMUP_REST_S, item.name);
      return;
    }
    // Supersets go straight to the partner exercise and rest only after the round
    const state = itemsRef.current.map((i) => ({
      id: i.exerciseId,
      superset: i.target?.superset,
      working: i.exerciseId === item.exerciseId ? count : workingCount(i),
      planned: plannedSets(i),
    }));
    const { rest, nextId } = afterSet(state, item.exerciseId);
    if (rest) timer.start(item.target?.restS ?? DEFAULT_REST_S, item.name);
    else timer.stop();
    if (nextId) {
      setOpenId(nextId);
      scrollTo(nextId);
    }
  };

  // Edits apply on screen at once and sync in order behind, also offline
  async function saveSet(set: SetEntry, patch: Partial<SetEntry>) {
    onSets(set.exerciseId, (s) => s.map((x) => (x.id === set.id ? { ...x, ...patch } : x)));
    queueWrite("update_set", activity.id, { id: set.id, ...patch });
  }

  async function deleteSet(set: SetEntry) {
    onSets(set.exerciseId, (s) => s.filter((x) => x.id !== set.id));
    queueWrite("delete_set", activity.id, { id: set.id });
  }

  async function removeExercise(item: WorkoutItem) {
    // deleteSets always: the card already asked, and a replay must not stop on a 409
    queueWrite("remove_session_exercise", activity.id, {
      activityId: activity.id,
      exerciseId: item.exerciseId,
      deleteSets: true,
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
      let full: ExerciseFull;
      try {
        full = await callTool<ExerciseFull>("get_exercise", { exercise: ex.id }, { timeoutMs: LOAD_TIMEOUT_MS });
      } catch (e) {
        if (!isNetworkError(e)) throw e;
        // Offline: add it from the search row. Cues and last time fill in on the next online load.
        full = offlineExercise(ex);
      }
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
    // endedAt from the tap, so a finish that syncs later keeps the real duration
    const endedAt = new Date().toISOString();
    queueWrite("finish_workout", activity.id, { activityId: activity.id, ...input, endedAt });
    const prevBest: Record<string, number> = {};
    for (const i of itemsRef.current) if (i.last?.bestSet) prevBest[i.exerciseId] = i.last.bestSet.e1rm;

    let detail: ActivityDetail = {
      ...activity,
      status: "completed",
      endedAt,
      durationS: Math.max(0, Math.round((Date.parse(endedAt) - Date.parse(activity.startedAt)) / 1000)),
      rpe: input.rpe ?? activity.rpe,
      notes: input.notes ?? activity.notes,
      sets: itemsRef.current.flatMap((i) => i.sets.map((set) => ({ set, exercise: { id: i.exerciseId, name: i.name } }))),
    };
    if (isOnline()) {
      await Promise.race([syncNow(), new Promise((r) => setTimeout(r, FINISH_WAIT_MS))]);
      if (!getOutbox().pending(activity.id).length) {
        detail = await callTool<ActivityDetail>("get_activity", { id: activity.id }, { timeoutMs: LOAD_TIMEOUT_MS }).catch(() => detail);
      }
    }
    timer.stop();
    setFinishOpen(false);
    setFinished({ detail, prevBest });
    void forgetActiveSession();
    window.scrollTo({ top: 0 });
  }

  async function discard() {
    try {
      await callTool("delete_activity", { id: activity.id }, { timeoutMs: LOAD_TIMEOUT_MS });
    } catch (e) {
      if (isNetworkError(e)) throw new Error("Discarding needs a connection. Save it instead, or try again when you're back online.");
      throw e;
    }
    getOutbox().drop(activity.id);
    void forgetActiveSession();
    router.replace("/train");
  }

  if (finished) {
    return (
      <div className="flex flex-col gap-4 pt-2">
        <SyncStatus />
        <SessionDetail data={finished.detail} prevBest={finished.prevBest} justFinished />
      </div>
    );
  }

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
          <div className="mt-2">
            <SyncStatus />
          </div>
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
          {supersetBlocks(items.map((i) => ({ item: i, superset: i.target?.superset }))).map((block) => {
            const cards = block.items.map(({ item: { item }, label }) => (
              <div key={item.exerciseId} id={`ex-${item.exerciseId}`} className="scroll-mt-4">
                <ExerciseCard
                  item={item}
                  label={label}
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
            ));
            if (!block.letter) return cards;
            const last = block.items[block.items.length - 1].item.item;
            return (
              <section
                key={`superset-${block.letter}-${block.items[0].item.item.exerciseId}`}
                aria-label={`Superset ${block.letter}`}
                className="flex flex-col gap-3 border-l-4 border-strength pl-3"
              >
                <SupersetHeader letter={block.letter} count={block.items.length} restS={last.target?.restS ?? DEFAULT_REST_S} />
                {cards}
              </section>
            );
          })}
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

function SupersetHeader({ letter, count, restS }: { letter: string; count: number; restS: number }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <p className="font-display text-lg font-bold leading-tight">Superset {letter}</p>
      <p className="text-right text-sm text-ink-muted">
        {count === 2 ? "Both" : `All ${count}`} back to back, then rest {fmtClockS(restS)}
      </p>
    </div>
  );
}

/** A full exercise built from a search row, for adding one offline. */
function offlineExercise(ex: ExerciseCompact): ExerciseFull {
  return {
    id: ex.id,
    slug: ex.slug,
    name: ex.name,
    isCustom: ex.isCustom,
    hidden: ex.hidden,
    aliases: [],
    mechanic: ex.mechanic,
    force: null,
    equipment: ex.equipment,
    level: ex.level,
    primaryMuscles: ex.primaryMuscles,
    secondaryMuscles: [],
    instructions: [],
    purpose: ex.purpose,
    cues: [],
    setup: [],
    feel: null,
    tags: ex.tags,
    images: ex.image ? [ex.image] : [],
    imageUrl: null,
    videoUrl: null,
    mediaCredit: null,
    lastSession: null,
  };
}
