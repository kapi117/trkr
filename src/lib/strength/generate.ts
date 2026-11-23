import type { Exercise } from "./exercises";
import { linksFromSupersets } from "./superset";

/** Walking to the partner machine inside a superset. */
const SUPERSET_SWITCH_S = 20;

// Rule-based workout generator. Deterministic: the same inputs and library give
// the same workout. Picks one exercise per movement pattern ("slot"), compound
// lifts first, and fits the result into the time budget.

export type Goal = "strength" | "hypertrophy" | "longevity" | "climbing_support";
export type Focus = "full" | "upper" | "lower" | "pull";

export type TemplateItem = {
  exerciseId: string;
  sets: number;
  reps: number;
  repsMax?: number;
  weightKg?: number;
  restS?: number;
  notes?: string;
  /** Superset group id: consecutive items with the same id are done back to back. */
  superset?: string;
};

type Slot =
  | "squat"
  | "hinge"
  | "lunge"
  | "hpush"
  | "vpush"
  | "vpull"
  | "hpull"
  | "shoulder"
  | "carry"
  | "core"
  | "calves"
  | "grip"
  | "hang";

const COMPOUND_SLOTS = new Set<Slot>(["squat", "hinge", "lunge", "hpush", "vpush", "vpull", "hpull"]);

const SLOT_LABEL: Record<Slot, string> = {
  squat: "squat",
  hinge: "hinge",
  lunge: "single-leg",
  hpush: "horizontal push",
  vpush: "vertical push",
  vpull: "vertical pull",
  hpull: "horizontal pull",
  shoulder: "shoulder health",
  carry: "carry",
  core: "core",
  calves: "calves",
  grip: "grip",
  hang: "hang",
};

const has = (e: Exercise, tag: string) => e.tags.includes(tag);

const SLOT_FILTER: Record<Slot, (e: Exercise) => boolean> = {
  squat: (e) => has(e, "squat") && !has(e, "unilateral") && e.mechanic === "compound",
  hinge: (e) => has(e, "hinge") && has(e, "lower") && !has(e, "mobility") && !has(e, "unilateral") && e.mechanic === "compound",
  lunge: (e) => has(e, "lunge"),
  hpush: (e) => has(e, "horizontal-push"),
  vpush: (e) => has(e, "vertical-push"),
  vpull: (e) => has(e, "vertical-pull") && !has(e, "shoulder-health"),
  hpull: (e) => has(e, "horizontal-pull") && !has(e, "shoulder-health"),
  shoulder: (e) => has(e, "shoulder-health") && !has(e, "mobility"),
  carry: (e) => has(e, "carry") && e.mechanic === "compound",
  core: (e) => has(e, "core") && !has(e, "push") && !has(e, "pull") && !has(e, "carry") && !has(e, "mobility") && !has(e, "hinge"),
  calves: (e) => has(e, "calves"),
  grip: (e) => has(e, "grip") && !has(e, "hang") && !has(e, "carry") && !has(e, "pull"),
  hang: (e) => has(e, "hang"),
};

const SLOTS: Record<Goal, Record<Focus, Slot[]>> = {
  strength: {
    full: ["squat", "hpush", "hinge", "vpull", "hpull", "core"],
    upper: ["hpush", "vpull", "vpush", "hpull", "core"],
    lower: ["squat", "hinge", "lunge", "calves", "core"],
    pull: ["vpull", "hpull", "hinge", "grip", "core"],
  },
  hypertrophy: {
    full: ["squat", "hpush", "hpull", "hinge", "vpush", "vpull", "lunge", "shoulder", "core", "calves"],
    upper: ["hpush", "vpull", "vpush", "hpull", "shoulder", "grip", "core"],
    lower: ["squat", "hinge", "lunge", "calves", "core"],
    pull: ["vpull", "hpull", "shoulder", "grip", "hinge", "core"],
  },
  longevity: {
    full: ["squat", "hinge", "hpull", "hpush", "carry", "core", "vpull", "lunge", "calves", "shoulder"],
    upper: ["hpull", "hpush", "vpull", "vpush", "shoulder", "carry", "core"],
    lower: ["squat", "hinge", "lunge", "calves", "core", "carry"],
    pull: ["vpull", "hpull", "hinge", "carry", "shoulder", "core"],
  },
  climbing_support: {
    full: ["vpull", "hpull", "hpush", "hinge", "shoulder", "core", "lunge", "grip", "squat"],
    upper: ["vpull", "hpush", "hpull", "shoulder", "grip", "core", "hang"],
    lower: ["lunge", "hinge", "core", "calves", "squat"],
    pull: ["vpull", "hpull", "shoulder", "hang", "grip", "core"],
  },
};

type Scheme = { sets: number; reps: number; repsMax: number; restS: number };

const SCHEMES: Record<Goal, { compound: Scheme; accessory: Scheme }> = {
  strength: {
    compound: { sets: 4, reps: 3, repsMax: 5, restS: 150 },
    accessory: { sets: 3, reps: 6, repsMax: 8, restS: 90 },
  },
  hypertrophy: {
    compound: { sets: 3, reps: 6, repsMax: 10, restS: 90 },
    accessory: { sets: 3, reps: 10, repsMax: 15, restS: 60 },
  },
  longevity: {
    compound: { sets: 3, reps: 6, repsMax: 10, restS: 90 },
    accessory: { sets: 2, reps: 10, repsMax: 12, restS: 60 },
  },
  climbing_support: {
    compound: { sets: 3, reps: 5, repsMax: 8, restS: 120 },
    accessory: { sets: 3, reps: 8, repsMax: 12, restS: 75 },
  },
};

const GOAL_TAG: Partial<Record<Goal, string>> = { longevity: "longevity", climbing_support: "climbing" };

const TRANSITION_S = 45;
const WARMUP_MIN = 5;

// ---------- Equipment ----------

const eqNorm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "").replace(/s$/, "");

const EQ_ALIASES: Record<string, string> = {
  bodyweight: "bodyonly",
  none: "bodyonly",
  bar: "pullupbar",
  chinupbar: "pullupbar",
  ezbar: "ezcurlbar",
  ring: "other",
};

/** Normalised set of available equipment, or null meaning "anything". */
export function parseEquipment(list?: string[]) {
  if (!list || !list.length) return null;
  const out = new Set<string>(["bodyonly"]);
  for (const raw of list) {
    const k = eqNorm(raw);
    if (["gym", "fullgym", "all", "any"].includes(k)) return null;
    out.add(EQ_ALIASES[k] ?? k);
  }
  return out;
}

function available(e: Exercise, eq: Set<string> | null) {
  if (!eq) return true;
  const need = e.equipment ? eqNorm(e.equipment) : "bodyonly";
  if (need === "other") return eq.has("other");
  return eq.has(need);
}

// ---------- Timing ----------

/** Timed exercises (holds, hangs, carries) are logged by duration, not reps. */
export const isTimed = (e: Exercise) => e.force === "static" || has(e, "hang") || has(e, "carry");

function secondsPerSet(e: Exercise, reps: number) {
  return isTimed(e) ? 40 : reps * 4 + 10;
}

/** Estimated session minutes for template items, excluding warm-up. */
export function estimateMinutes(items: TemplateItem[], byId: Map<string, Exercise>) {
  let s = 0;
  // In a superset only the last exercise of each round is followed by a full rest
  const linked = linksFromSupersets(items);
  items.forEach((it, i) => {
    const e = byId.get(it.exerciseId);
    const reps = it.repsMax ? Math.round((it.reps + it.repsMax) / 2) : it.reps;
    const rest = linked[i] ? SUPERSET_SWITCH_S : (it.restS ?? 90);
    s += it.sets * (e ? secondsPerSet(e, reps) : reps * 4 + 10) + it.sets * rest + TRANSITION_S;
  });
  return Math.max(1, Math.round(s / 60));
}

// ---------- Generator ----------

export type Generated = {
  template: { name: string; goal: Goal; description: string; estMinutes: number; items: TemplateItem[] };
  exercises: { exerciseId: string; slug: string; name: string; slot: string; purpose: string | null; scheme: string }[];
  rationale: string;
};

const GOAL_NAME: Record<Goal, string> = {
  strength: "Strength",
  hypertrophy: "Hypertrophy",
  longevity: "Longevity",
  climbing_support: "Climbing support",
};
const FOCUS_NAME: Record<Focus, string> = { full: "full body", upper: "upper body", lower: "lower body", pull: "pull" };

const GOAL_WHY: Record<Goal, string> = {
  strength: "Heavy compound lifts at low reps with long rests build maximal strength.",
  hypertrophy: "Moderate loads and higher reps across more movements build muscle.",
  longevity: "Balanced push, pull, hinge, squat and carry patterns at moderate loads protect muscle, bone and grip.",
  climbing_support:
    "Pulling strength, antagonist pressing, shoulder health and trunk work support climbing and reduce injury risk.",
};

export function generateWorkout(
  library: Exercise[],
  opts: { goal: Goal; minutes: number; focus: Focus; equipment?: string[] },
): Generated {
  const { goal, focus } = opts;
  const eq = parseEquipment(opts.equipment);
  const pool = library
    .filter((e) => e.purpose && e.level !== "expert" && available(e, eq))
    .sort((a, b) => (a.slug < b.slug ? -1 : 1));

  const budgetS = Math.max(5, opts.minutes - WARMUP_MIN) * 60;
  const used = new Set<string>();
  const items: TemplateItem[] = [];
  const picked: Generated["exercises"] = [];
  const missing: Slot[] = [];
  let totalS = 0;

  const score = (e: Exercise) => {
    let s = 0;
    if (has(e, "staple")) s += 3;
    const gt = GOAL_TAG[goal];
    if (gt && has(e, gt)) s += 2;
    if (goal === "strength" && e.mechanic === "compound") s += 1;
    return s;
  };

  const costOf = (e: Exercise, sc: Scheme, sets: number) => {
    const reps = Math.round((sc.reps + sc.repsMax) / 2);
    return sets * (secondsPerSet(e, reps) + sc.restS) + TRANSITION_S;
  };

  const slots = SLOTS[goal][focus];
  for (let pass = 0; pass < 2 && items.length < 10; pass++) {
    for (const slot of slots) {
      if (items.length >= 10) break;
      const candidates = pool.filter((e) => !used.has(e.id) && SLOT_FILTER[slot](e));
      if (!candidates.length) {
        if (pass === 0) missing.push(slot);
        continue;
      }
      // Highest score wins, ties broken by slug so output is stable
      const e = [...candidates].sort((a, b) => score(b) - score(a) || (a.slug < b.slug ? -1 : 1))[0];
      const kind = COMPOUND_SLOTS.has(slot) ? "compound" : "accessory";
      const base = SCHEMES[goal][kind];
      let sets = base.sets;
      while (sets >= 2 && totalS + costOf(e, base, sets) > budgetS) sets--;
      if (sets < 2) continue;
      totalS += costOf(e, base, sets);
      used.add(e.id);

      const timed = isTimed(e);
      const item: TemplateItem = timed
        ? {
            exerciseId: e.id,
            sets,
            reps: 1,
            restS: base.restS,
            notes: has(e, "carry")
              ? "One carry per set, about 30 to 40 m or 30 to 45 s"
              : "One hold per set, 20 to 45 s",
          }
        : { exerciseId: e.id, sets, reps: base.reps, repsMax: base.repsMax, restS: base.restS };
      items.push(item);
      picked.push({
        exerciseId: e.id,
        slug: e.slug,
        name: e.name,
        slot: SLOT_LABEL[slot],
        purpose: e.purpose,
        scheme: timed ? `${sets} x timed` : `${sets} x ${base.reps}-${base.repsMax}`,
      });
    }
  }

  const estMinutes = Math.round(totalS / 60) + WARMUP_MIN;
  const patterns = [...new Set(picked.map((p) => p.slot))];
  const rationale = [
    `${GOAL_NAME[goal]} session, ${FOCUS_NAME[focus]}, built to fit ${opts.minutes} min (about ${estMinutes} min including a ${WARMUP_MIN} min warm-up).`,
    GOAL_WHY[goal],
    items.length
      ? `Covers: ${patterns.join(", ")}. Compound lifts come first while you are fresh.`
      : "No exercises matched the equipment given.",
    missing.length && eq
      ? `No exercise available for: ${[...new Set(missing)].map((m) => SLOT_LABEL[m]).join(", ")} with the equipment listed.`
      : "",
    "Weights are not set. Start from last-time values in start_workout and progress with double progression.",
  ]
    .filter(Boolean)
    .join(" ");

  return {
    template: {
      name: `${GOAL_NAME[goal]}: ${FOCUS_NAME[focus]} (${opts.minutes} min)`,
      goal,
      description: rationale,
      estMinutes,
      items,
    },
    exercises: picked,
    rationale,
  };
}
