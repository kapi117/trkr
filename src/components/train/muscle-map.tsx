import { cn } from "@/components/ui";
import { MUSCLES, muscleVolume, type Muscle, type MuscleVolume, type MuscleWork } from "@/lib/strength/muscles";
import { BACK, FRONT, type BodyPart, type Region } from "./body-polygons";

/**
 * Front and back body with the trained muscles filled in, the way Caliber shows a workout.
 * Fill strength follows sets: a light tint for a little (or assisting) work, the strength
 * accent for real work, and a deeper amber for a lot. Always shown with a labelled list,
 * so colour is never the only cue.
 */

export type Level = 0 | 1 | 2 | 3;

// Which drawn regions each library muscle lights up. The drawing has no separate lats,
// so lats take the outer upper back and middle back the strip between the shoulder blades.
const REGIONS: Record<Muscle, Region[]> = {
  neck: ["neck"],
  traps: ["trapezius", "neck"],
  shoulders: ["front-deltoids", "back-deltoids"],
  chest: ["chest"],
  biceps: ["biceps"],
  triceps: ["triceps"],
  forearms: ["forearm"],
  lats: ["upper-back"],
  "middle back": ["trapezius"],
  "lower back": ["lower-back"],
  abdominals: ["abs", "obliques"],
  glutes: ["gluteal"],
  abductors: ["gluteal"],
  adductors: ["abductors", "adductor"],
  quadriceps: ["quadriceps"],
  hamstrings: ["hamstring"],
  calves: ["calves", "left-soleus", "right-soleus"],
};

export const LEVEL_FILL: Record<Level, string> = {
  0: "var(--sunken)",
  1: "color-mix(in oklab, var(--strength) 40%, var(--surface))",
  2: "var(--strength)",
  3: "color-mix(in oklab, var(--strength) 65%, #c2410c)",
};

/** Sets at which a muscle reaches level 2 and level 3 (anything above 0 is level 1). */
export const SESSION_STEPS: [number, number] = [2, 3];
export const WEEK_STEPS: [number, number] = [4, 8];

export function levelsFrom(volume: MuscleVolume[], [mid, high]: [number, number]): Partial<Record<Muscle, Level>> {
  const out: Partial<Record<Muscle, Level>> = {};
  for (const v of volume) out[v.muscle] = v.sets <= 0 ? 0 : v.sets >= high ? 3 : v.sets >= mid ? 2 : 1;
  return out;
}

function regionLevels(levels: Partial<Record<Muscle, Level>>) {
  const out = new Map<Region, Level>();
  for (const m of MUSCLES) {
    const l = levels[m] ?? 0;
    for (const r of REGIONS[m]) if (l > (out.get(r) ?? 0)) out.set(r, l);
  }
  return out;
}

function Body({ parts, regions, label }: { parts: BodyPart[]; regions: Map<Region, Level>; label: string }) {
  return (
    <figure className="flex min-w-0 flex-1 flex-col items-center gap-1">
      <svg viewBox="-2 -2 104 224" className="h-full max-h-56 w-full" aria-hidden>
        {parts.map((p) =>
          p.points.map((pts, i) => (
            <polygon
              key={`${p.region}-${i}`}
              points={pts}
              style={{ fill: LEVEL_FILL[regions.get(p.region) ?? 0] }}
              stroke="var(--ink)"
              strokeWidth={0.7}
              strokeLinejoin="round"
            />
          )),
        )}
      </svg>
      <figcaption className="label-caps text-ink-muted">{label}</figcaption>
    </figure>
  );
}

export function MuscleMap({ levels, className, label }: { levels: Partial<Record<Muscle, Level>>; className?: string; label: string }) {
  const regions = regionLevels(levels);
  return (
    <div role="img" aria-label={label} className={cn("flex gap-2", className)}>
      <Body parts={FRONT} regions={regions} label="Front" />
      <Body parts={BACK} regions={regions} label="Back" />
    </div>
  );
}

const fmtSets = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Map plus the muscles a workout hits, most sets first (assisting sets count half), and the
 * lightly worked ones on one line, so the list always matches the fills.
 */
export function WorkoutMuscles({ work, className }: { work: MuscleWork[]; className?: string }) {
  const volume = muscleVolume(work);
  const direct = volume.filter((v) => v.sets >= SESSION_STEPS[0]).sort((a, b) => b.sets - a.sets);
  const assist = volume.filter((v) => v.sets > 0 && v.sets < SESSION_STEPS[0]).map((v) => v.muscle);
  if (!direct.length && !assist.length) return null;
  return (
    <div className={cn("grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-4", className)}>
      <MuscleMap
        levels={levelsFrom(volume, SESSION_STEPS)}
        className="h-48"
        label={`Muscles worked: ${direct.map((v) => v.muscle).join(", ")}${assist.length ? `; assisting: ${assist.join(", ")}` : ""}`}
      />
      <div className="flex min-w-0 flex-col gap-2 text-sm">
        <ul className="flex flex-col gap-1">
          {direct.map((v) => (
            <li key={v.muscle} className="flex items-baseline justify-between gap-2">
              <span className="font-bold">{cap(v.muscle)}</span>
              <span className="tabular-nums text-ink-muted">
                {fmtSets(v.sets)} sets
              </span>
            </li>
          ))}
        </ul>
        {assist.length ? <p className="text-ink-muted">Also: {assist.join(", ")}</p> : null}
      </div>
    </div>
  );
}

/** One exercise: primary muscles solid, secondary tinted. */
export function ExerciseMuscles({ primary, secondary, className }: { primary: string[]; secondary: string[]; className?: string }) {
  const levels: Partial<Record<Muscle, Level>> = {};
  for (const m of secondary) levels[m as Muscle] = 1;
  for (const m of primary) levels[m as Muscle] = 2;
  if (!primary.length && !secondary.length) return null;
  return <MuscleMap levels={levels} className={cn("h-52", className)} label={`Works ${primary.join(", ")}${secondary.length ? `, helped by ${secondary.join(", ")}` : ""}`} />;
}

export { fmtSets };
