// Muscle volume: hard sets per muscle, for the muscle map and the weekly muscle summary.
// A set counts 1 for each primary muscle and 0.5 for each secondary muscle (fractional
// counting, as in most set-volume research), so a row adds half a set to the biceps.

/** The library's muscle names (free-exercise-db), in head-to-toe order. */
export const MUSCLES = [
  "neck",
  "traps",
  "shoulders",
  "chest",
  "biceps",
  "triceps",
  "forearms",
  "lats",
  "middle back",
  "lower back",
  "abdominals",
  "glutes",
  "abductors",
  "adductors",
  "quadriceps",
  "hamstrings",
  "calves",
] as const;

export type Muscle = (typeof MUSCLES)[number];

export const SECONDARY_WEIGHT = 0.5;

export type MuscleWork = { primaryMuscles: string[]; secondaryMuscles: string[]; sets: number };

export type MuscleVolume = { muscle: Muscle; direct: number; assist: number; sets: number };

const isMuscle = (m: string): m is Muscle => (MUSCLES as readonly string[]).includes(m);

/** Direct and assisting sets per muscle, every muscle listed (zeros included). */
export function muscleVolume(work: MuscleWork[]): MuscleVolume[] {
  const direct = new Map<Muscle, number>();
  const assist = new Map<Muscle, number>();
  for (const w of work) {
    if (w.sets <= 0) continue;
    for (const m of new Set(w.primaryMuscles)) if (isMuscle(m)) direct.set(m, (direct.get(m) ?? 0) + w.sets);
    for (const m of new Set(w.secondaryMuscles)) {
      if (isMuscle(m) && !w.primaryMuscles.includes(m)) assist.set(m, (assist.get(m) ?? 0) + w.sets);
    }
  }
  return MUSCLES.map((muscle) => {
    const d = direct.get(muscle) ?? 0;
    const a = assist.get(muscle) ?? 0;
    return { muscle, direct: d, assist: a, sets: d + a * SECONDARY_WEIGHT };
  });
}
