// Pure warm-up maths: barbell and dumbbell ramp sets, and the short general warm-up.

export type WarmupSet = { weightKg: number; reps: number };

export const BAR_KG = 20;
const HEAVY_DUMBBELL_KG = 12;
const LIGHT_BARBELL_KG = 50;

const round25 = (n: number) => Math.round(n / 2.5) * 2.5;

type RampInput = {
  equipment: string | null;
  name: string;
  mechanic: string | null;
  tags: string[];
};

/** Which ramp an exercise gets, or null (machines, cables, bodyweight, isolation, timed work). */
export function rampKind(e: RampInput): "barbell" | "dumbbell" | null {
  if (e.mechanic !== "compound") return null;
  if (e.tags.some((t) => t === "mobility" || t === "hang" || t === "carry")) return null;
  const eq = (e.equipment ?? "").toLowerCase();
  if (eq === "barbell" || /trap bar|hex bar|rickshaw/i.test(e.name)) return "barbell";
  if (eq === "dumbbell" || eq === "kettlebells") return "dumbbell";
  return null;
}

/**
 * Ramp sets towards a working weight.
 * Barbell: empty bar x 10, then 50% x 8, 70% x 5, 85% x 3, rounded to 2.5 kg. Steps at or
 * below the bar are skipped, and light working weights (under 50 kg) get two steps.
 * Dumbbell (per hand, heavy work only): 50% x 8, 75% x 4.
 */
export function rampSets(kind: "barbell" | "dumbbell", workingKg: number): WarmupSet[] {
  if (!Number.isFinite(workingKg) || workingKg <= 0) return [];
  let raw: WarmupSet[];
  if (kind === "barbell") {
    if (workingKg <= BAR_KG) return [];
    raw =
      workingKg < LIGHT_BARBELL_KG
        ? [
            { weightKg: BAR_KG, reps: 10 },
            { weightKg: round25(workingKg * 0.7), reps: 5 },
          ]
        : [
            { weightKg: BAR_KG, reps: 10 },
            { weightKg: round25(workingKg * 0.5), reps: 8 },
            { weightKg: round25(workingKg * 0.7), reps: 5 },
            { weightKg: round25(workingKg * 0.85), reps: 3 },
          ];
  } else {
    if (workingKg < HEAVY_DUMBBELL_KG) return [];
    raw = [
      { weightKg: round25(workingKg * 0.5), reps: 8 },
      { weightKg: round25(workingKg * 0.75), reps: 4 },
    ];
  }
  const out: WarmupSet[] = [];
  for (const s of raw) {
    if (s.weightKg <= 0 || s.weightKg >= workingKg) continue;
    if (kind === "barbell" && s.weightKg < BAR_KG) continue;
    if (kind === "barbell" && s.weightKg === BAR_KG && out.length) continue;
    if (out.length && out[out.length - 1].weightKg >= s.weightKg) continue;
    out.push(s);
  }
  return out;
}

// ---------- General warm-up ----------

export type WarmupFocus = "lower" | "upper" | "full";

export type WarmupDrill = { slug: string; prescription: string; cue: string };

export const WARMUP_CARDIO = { name: "Easy bike or rower", minutes: 2, note: "Conversational pace. Just get warm and breathing." };

// Drills come from the library. Hip airplanes are not in it, so hip circles stand in.
const HIPS: WarmupDrill = { slug: "standing-hip-circles", prescription: "8 each way", cue: "Slow and big, keep the hips level" };
const BRIDGE: WarmupDrill = { slug: "butt-lift-bridge", prescription: "10 reps", cue: "Squeeze the glutes at the top for a second" };
const WGS: WarmupDrill = { slug: "worlds-greatest-stretch", prescription: "4 per side", cue: "Rotate the chest open, breathe out" };
const DEAD_BUG: WarmupDrill = { slug: "dead-bug", prescription: "6 per side", cue: "Low back stays flat on the floor" };
const PULL_APART: WarmupDrill = { slug: "band-pull-apart", prescription: "15 reps", cue: "Pull the band to your chest, shoulder blades back" };
const SCAP: WarmupDrill = { slug: "scapular-pull-up", prescription: "8 reps", cue: "Arms straight, shrug your shoulders down and up" };

export const GENERAL_WARMUP_DRILLS: Record<WarmupFocus, WarmupDrill[]> = {
  lower: [HIPS, BRIDGE, WGS, DEAD_BUG],
  upper: [PULL_APART, SCAP, { ...WGS, prescription: "3 per side" }, DEAD_BUG],
  full: [HIPS, BRIDGE, PULL_APART, { ...WGS, prescription: "3 per side" }],
};

const LOWER_MUSCLES = new Set(["quadriceps", "hamstrings", "glutes", "calves", "adductors", "abductors", "lower back"]);

/** Template focus from its exercises: mostly lower, mostly upper (push, pull), or a mix. */
export function warmupFocusOf(items: { tags: string[]; primaryMuscles: string[] }[]): WarmupFocus {
  let lower = 0;
  let upper = 0;
  for (const e of items) {
    const isLower = e.tags.includes("lower") || (!e.tags.includes("upper") && e.primaryMuscles.some((m) => LOWER_MUSCLES.has(m)));
    const isUpper = e.tags.includes("upper") || (!e.tags.includes("lower") && e.primaryMuscles.length > 0 && !e.primaryMuscles.some((m) => LOWER_MUSCLES.has(m)));
    if (isLower && !e.tags.includes("upper")) lower++;
    else if (isUpper) upper++;
  }
  if (lower === 0 && upper === 0) return "full";
  const lo = Math.min(lower, upper);
  const hi = Math.max(lower, upper);
  if (lo / hi >= 0.4) return "full";
  return lower > upper ? "lower" : "upper";
}

/** Focus for a generate_workout request. */
export const warmupFocusForGenerator = (focus: "full" | "upper" | "lower" | "pull"): WarmupFocus =>
  focus === "lower" ? "lower" : focus === "full" ? "full" : "upper";

export type GeneralWarmup = {
  focus: WarmupFocus;
  minutes: number;
  steps: (
    | { type: "cardio"; name: string; minutes: number; note: string }
    | {
        type: "drill";
        exerciseId: string | null;
        slug: string;
        name: string;
        image: string | null;
        images: string[];
        prescription: string;
        cue: string;
      }
  )[];
};

type DrillExercise = { id: string; slug: string; name: string; images: string[]; imageUrl: string | null };

export function buildGeneralWarmup(focus: WarmupFocus, bySlug: Map<string, DrillExercise>): GeneralWarmup {
  const drills = GENERAL_WARMUP_DRILLS[focus];
  const steps: GeneralWarmup["steps"] = [{ type: "cardio", ...WARMUP_CARDIO }];
  for (const d of drills) {
    const e = bySlug.get(d.slug);
    steps.push({
      type: "drill",
      exerciseId: e?.id ?? null,
      slug: d.slug,
      name: e?.name ?? d.slug.replace(/-/g, " "),
      image: e?.images[0] ?? e?.imageUrl ?? null,
      images: e?.images ?? [],
      prescription: d.prescription,
      cue: d.cue,
    });
  }
  return { focus, minutes: WARMUP_CARDIO.minutes + Math.round(drills.length * 0.8), steps };
}
