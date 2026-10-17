import type { Exercise } from "./exercises";

// Exercise alternatives: same movement pattern and overlapping primary muscles, with
// different equipment first. Only curated exercises carry pattern tags, so the pattern
// of the other library rows is inferred from name, muscles and force.

export type Pattern = "squat" | "hinge" | "lunge" | "push" | "pull" | "carry" | "core" | "calves" | "hang" | "grip";

const PATTERN_TAGS: Pattern[] = ["squat", "hinge", "lunge", "push", "pull", "carry", "core", "calves", "hang", "grip"];
const QUALIFIERS = ["horizontal-push", "vertical-push", "horizontal-pull", "vertical-pull"];

const PUSH_MUSCLES = new Set(["chest", "shoulders", "triceps"]);
const PULL_MUSCLES = new Set(["lats", "middle back", "biceps", "traps"]);

const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().trim();
export const equipmentKey = (e: Pick<Exercise, "equipment">) => norm(e.equipment) || "body only";

/** Movement patterns of an exercise. Curated tags win, then name and muscle rules. */
export function patternsOf(e: Pick<Exercise, "name" | "tags" | "primaryMuscles" | "force" | "mechanic">): Set<Pattern> {
  const fromTags = PATTERN_TAGS.filter((p) => e.tags.includes(p));
  if (fromTags.length) {
    const s = new Set<Pattern>(fromTags);
    // A hinge-pattern row or pull-through still pulls: keep one main pattern for the muscles it trains
    return s;
  }
  const n = norm(e.name);
  const m = e.primaryMuscles;
  if (/deadlift|good morning|hip thrust|glute bridge|bridge|swing|hyperextension|back extension|pull.?through|glute.?ham|leg curl|hamstring curl|nordic/.test(n)) return new Set(["hinge"]);
  if (/lunge|split squat|step.?up|pistol/.test(n)) return new Set(["lunge"]);
  if (/squat|leg press|hack|leg extension|sissy/.test(n)) return new Set(["squat"]);
  if (/carry|farmer|suitcase|sled|yoke/.test(n)) return new Set(["carry"]);
  if (/calf|tibialis/.test(n) || m.includes("calves")) return new Set(["calves"]);
  if (m.includes("abdominals") || /plank|crunch|sit.?up|leg raise|twist|woodchop|rollout|pallof/.test(n)) return new Set(["core"]);
  if (/hang\b|dead hang/.test(n)) return new Set(["hang"]);
  if (e.force === "push" && m.some((x) => PUSH_MUSCLES.has(x))) return new Set(["push"]);
  if (e.force === "pull" && m.some((x) => PULL_MUSCLES.has(x) || x === "shoulders")) return new Set(["pull"]);
  if (m.includes("forearms")) return new Set(["grip"]);
  if (m.includes("lower back") && e.force === "pull") return new Set(["hinge"]);
  return new Set();
}

const qualifierOf = (e: Pick<Exercise, "name" | "tags" | "primaryMuscles" | "force">, p: Pattern) => {
  const tagged = QUALIFIERS.find((q) => e.tags.includes(q) && q.endsWith(p));
  if (tagged) return tagged;
  if (e.tags.some((t) => QUALIFIERS.includes(t))) return null;
  const n = norm(e.name);
  const m = e.primaryMuscles;
  if (p === "push") {
    if (m.includes("chest") || /bench|push.?up|fly/.test(n)) return "horizontal-push";
    if (m.includes("shoulders") || /overhead|military|shoulder press/.test(n)) return "vertical-push";
  }
  if (p === "pull") {
    if (m.includes("lats") || /pull.?up|chin.?up|pulldown|pull-down/.test(n)) return "vertical-pull";
    if (m.includes("middle back") || /row/.test(n)) return "horizontal-pull";
  }
  return null;
};

const EQUIPMENT_LABEL: Record<string, string> = {
  "body only": "bodyweight",
  kettlebells: "kettlebell",
  dumbbell: "dumbbells",
  barbell: "barbell",
  cable: "cable",
  machine: "machine",
  bands: "bands",
  "e-z curl bar": "EZ bar",
  "exercise ball": "exercise ball",
  "medicine ball": "medicine ball",
  "foam roll": "foam roller",
  "pull-up bar": "pull-up bar",
  other: "other gear",
};
export const equipmentLabel = (key: string) => EQUIPMENT_LABEL[key] ?? key;

export type Alternative = {
  exercise: Exercise;
  score: number;
  pattern: Pattern | null;
  sameEquipment: boolean;
  reason: string;
};

const EXCLUDED_CATEGORIES = new Set(["cardio", "stretching", "plyometrics", "olympic weightlifting", "strongman"]);

const GEAR_WORDS = new Set(["barbell", "dumbbell", "dumbbells", "kettlebell", "kettlebells", "cable", "machine", "band", "bands", "with", "bodyweight", "one", "single", "arm", "leg", "trap", "bar", "ez", "the", "on", "of", "and", "smith", "standing", "seated", "lying"]);
/** Words that name the movement itself ("deadlift", "row"), not the gear. */
const moveWords = (name: string) =>
  new Set(
    norm(name)
      .replace(/[^a-z0-9]+/g, " ")
      .split(" ")
      .map((w) => (w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w))
      .filter((w) => w.length > 2 && !GEAR_WORDS.has(w)),
  );

export function rankAlternatives(target: Exercise, library: Exercise[], limit = 8): Alternative[] {
  const tPatterns = patternsOf(target);
  const tEquip = equipmentKey(target);
  const tPrimary = new Set(target.primaryMuscles);
  const tSecondary = new Set(target.secondaryMuscles);
  const tCategory = norm(target.category);
  const tWords = moveWords(target.name);

  const scored: Alternative[] = [];
  for (const e of library) {
    if (e.id === target.id) continue;
    const cat = norm(e.category);
    if (EXCLUDED_CATEGORIES.has(cat) && cat !== tCategory) continue;

    const overlap = e.primaryMuscles.filter((m) => tPrimary.has(m)).length;
    // A trap bar deadlift (quads) and a barbell deadlift (lower back) share the glutes and legs it works secondarily
    const near = e.primaryMuscles.filter((m) => tSecondary.has(m)).length + e.secondaryMuscles.filter((m) => tPrimary.has(m)).length;
    if (tPrimary.size && overlap === 0 && near === 0) continue;

    const ePatterns = patternsOf(e);
    const shared = [...ePatterns].filter((p) => tPatterns.has(p));
    if (tPatterns.size && shared.length === 0) continue;
    if (!tPatterns.size && (e.mechanic !== target.mechanic || e.force !== target.force)) continue;

    let score = overlap * 10 + near * 4 + shared.length * 8;
    for (const w of moveWords(e.name)) if (tWords.has(w)) score += 12;
    if (e.primaryMuscles[0] && e.primaryMuscles[0] === target.primaryMuscles[0]) score += 8;
    score += e.secondaryMuscles.filter((m) => tSecondary.has(m) || tPrimary.has(m)).length * 2;
    if (e.mechanic === target.mechanic) score += 4;
    if (e.force === target.force) score += 3;
    const pattern = shared[0] ?? null;
    if (pattern) {
      const q1 = qualifierOf(target, pattern);
      if (q1 && q1 === qualifierOf(e, pattern)) score += 5;
    }
    if (e.purpose) score += 6;
    if (e.tags.includes("staple")) score += 2;
    if (e.images.length || e.imageUrl) score += 2;
    if (e.level === "expert" && target.level !== "expert") score -= 8;

    const eq = equipmentKey(e);
    const sameEquipment = eq === tEquip;
    const label = pattern ? (qualifierOf(target, pattern) === qualifierOf(e, pattern) ? (qualifierOf(e, pattern) ?? pattern) : pattern).replace("-", " ") : "movement";
    const reason = sameEquipment ? `Same ${label}, another ${equipmentLabel(eq)} variation` : `Same ${label}, ${equipmentLabel(eq)}`;
    scored.push({ exercise: e, score, pattern, sameEquipment, reason });
  }

  scored.sort((a, b) => b.score - a.score || (a.exercise.slug < b.exercise.slug ? -1 : 1));

  // Different equipment first, interleaved so each kind of gear shows up before any repeats
  const groups = new Map<string, Alternative[]>();
  for (const a of scored.filter((x) => !x.sameEquipment)) {
    const k = equipmentKey(a.exercise);
    groups.set(k, [...(groups.get(k) ?? []), a]);
  }
  const ordered = [...groups.values()];
  const out: Alternative[] = [];
  for (let round = 0; out.length < limit; round++) {
    let added = false;
    for (const g of ordered) {
      if (g[round] && out.length < limit) {
        out.push(g[round]);
        added = true;
      }
    }
    if (!added) break;
  }
  for (const a of scored.filter((x) => x.sameEquipment)) {
    if (out.length >= limit) break;
    out.push(a);
  }
  return out;
}
