// Pure strength maths: estimated 1RM, session summaries and double progression.

export type SetLike = {
  setIndex?: number;
  reps: number | null;
  weightKg: number | null;
  durationS?: number | null;
  rpe?: number | null;
  isWarmup?: boolean;
};

/** Epley estimated one-rep max. */
export function epley1RM(weightKg: number, reps: number) {
  if (reps <= 1) return weightKg;
  return weightKg * (1 + reps / 30);
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export function bestSetOf(sets: SetLike[]) {
  let best: { reps: number; weightKg: number; e1rm: number } | null = null;
  for (const s of sets) {
    if (s.isWarmup || !s.reps || !s.weightKg) continue;
    const e1rm = epley1RM(s.weightKg, s.reps);
    if (!best || e1rm > best.e1rm) best = { reps: s.reps, weightKg: s.weightKg, e1rm: r1(e1rm) };
  }
  return best;
}

export function volumeOf(sets: SetLike[]) {
  return Math.round(sets.reduce((a, s) => (s.isWarmup ? a : a + (s.reps ?? 0) * (s.weightKg ?? 0)), 0));
}

export type Suggestion = {
  weightKg: number | null;
  reps: number | null;
  durationS: number | null;
  sets: number;
  note: string;
};

/**
 * Double progression: stay at a weight until every working set hits the top of the
 * rep range, then add load and drop back to the bottom of the range.
 * `last` is the most recent session's sets for one exercise.
 */
export function suggestNext(
  last: SetLike[],
  opts: { repsMin?: number; repsMax?: number; incrementKg?: number } = {},
): Suggestion | null {
  const working = last.filter((s) => !s.isWarmup);
  if (!working.length) return null;
  const sets = working.length;

  // Timed work (hangs, holds, carries): add a few seconds
  if (working.every((s) => !s.reps && s.durationS)) {
    const top = Math.max(...working.map((s) => s.durationS ?? 0));
    const weightKg = Math.max(0, ...working.map((s) => s.weightKg ?? 0)) || null;
    return {
      weightKg,
      reps: null,
      durationS: top + 5,
      sets,
      note: `Last time the longest hold was ${top}s. Aim for ${top + 5}s.`,
    };
  }

  const withReps = working.filter((s) => s.reps);
  if (!withReps.length) return null;
  const topWeight = Math.max(...withReps.map((s) => s.weightKg ?? 0));
  const atTop = withReps.filter((s) => (s.weightKg ?? 0) === topWeight);
  const repsList = atTop.map((s) => s.reps as number).sort((a, b) => a - b);
  const median = repsList[Math.floor(repsList.length / 2)];
  // With no explicit range, infer one: 8-12 for moderate reps, else the last median up to one more
  const lo = opts.repsMin ?? (median >= 7 ? 8 : Math.max(1, median));
  const hi = Math.max(lo, opts.repsMax ?? (median >= 7 ? 12 : median + 1));
  const inc = opts.incrementKg ?? 2.5;
  const minReps = repsList[0];
  const rpes = atTop.map((s) => s.rpe).filter((x): x is number => x != null);
  const avgRpe = rpes.length ? rpes.reduce((a, b) => a + b, 0) / rpes.length : null;
  const unit = topWeight > 0 ? `${topWeight}kg` : "bodyweight";

  if (minReps >= hi) {
    const next = r1(topWeight + inc);
    return {
      weightKg: next,
      reps: lo,
      durationS: null,
      sets,
      note: `Every set reached ${hi} reps at ${unit}. Add load: ${next}kg for ${lo}+ reps.`,
    };
  }
  if (avgRpe != null && avgRpe >= 9.5) {
    return {
      weightKg: topWeight || null,
      reps: minReps,
      durationS: null,
      sets,
      note: `Last session was near failure (RPE ${r1(avgRpe)}). Repeat ${unit} for ${minReps} reps per set.`,
    };
  }
  const target = Math.min(hi, minReps + 1);
  return {
    weightKg: topWeight || null,
    reps: target,
    durationS: null,
    sets,
    note: `Stay at ${unit} and aim for ${target} reps on every set (range ${lo}-${hi}).`,
  };
}

/** Default load increment: 5 kg for big lower-body lifts, 2.5 kg otherwise. */
export function incrementFor(primaryMuscles: string[], mechanic: string | null) {
  const lower = ["quadriceps", "hamstrings", "glutes", "lower back"];
  return mechanic === "compound" && primaryMuscles.some((m) => lower.includes(m)) ? 5 : 2.5;
}
