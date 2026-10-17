import { eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";

export type Exercise = typeof schema.exercises.$inferSelect;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** Lowercase words only, so "Pull-Ups" and "pull ups" compare equal. */
export const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const compact = (s: string) => norm(s).replace(/ /g, "");
const stem = (t: string) => (t.length > 3 && t.endsWith("s") ? t.slice(0, -1) : t);
const STOP = new Set(["the", "a", "an", "with", "on", "of", "and", "to"]);

// Common gym shorthand mapped to the library slug they usually mean.
// Keys are norm()ed phrases.
const ALIASES: Record<string, string> = {
  squat: "barbell-squat",
  squats: "barbell-squat",
  "back squat": "barbell-squat",
  "front squat": "front-barbell-squat",
  deadlift: "barbell-deadlift",
  deadlifts: "barbell-deadlift",
  rdl: "romanian-deadlift",
  "romanian dl": "romanian-deadlift",
  bench: "barbell-bench-press-medium-grip",
  "bench press": "barbell-bench-press-medium-grip",
  "dumbbell bench": "dumbbell-bench-press",
  "db bench": "dumbbell-bench-press",
  ohp: "barbell-shoulder-press",
  "overhead press": "barbell-shoulder-press",
  "shoulder press": "dumbbell-shoulder-press",
  "military press": "barbell-shoulder-press",
  row: "bent-over-barbell-row",
  rows: "bent-over-barbell-row",
  "barbell row": "bent-over-barbell-row",
  "dumbbell row": "one-arm-dumbbell-row",
  "pull up": "pullups",
  "pull ups": "pullups",
  pullup: "pullups",
  pullups: "pullups",
  "chin up": "chin-up",
  "chin ups": "chin-up",
  chinup: "chin-up",
  "push up": "pushups",
  "push ups": "pushups",
  pushup: "pushups",
  pushups: "pushups",
  dip: "dips-triceps-version",
  dips: "dips-triceps-version",
  lunge: "barbell-walking-lunge",
  lunges: "barbell-walking-lunge",
  "walking lunge": "bodyweight-walking-lunge",
  "step up": "dumbbell-step-ups",
  "step ups": "dumbbell-step-ups",
  "split squat": "split-squat-with-dumbbells",
  "bulgarian split squat": "split-squat-with-dumbbells",
  "hip thrust": "barbell-hip-thrust",
  "lat pulldown": "wide-grip-lat-pulldown",
  pulldown: "wide-grip-lat-pulldown",
  "face pulls": "face-pull",
  "farmer carry": "farmers-walk",
  "farmers carry": "farmers-walk",
  "farmer walk": "farmers-walk",
  "farmers walk": "farmers-walk",
  "calf raise": "standing-dumbbell-calf-raise",
  "calf raises": "standing-dumbbell-calf-raise",
  "side plank": "side-bridge",
  "hanging leg raises": "hanging-leg-raise",
  "dead hangs": "dead-hang",
  hang: "dead-hang",
  "nordic curls": "nordic-curl",
  nordics: "nordic-curl",
  "hangboard repeater": "hangboard-repeaters",
  hangboard: "hangboard-repeaters",
  "tib raise": "tibialis-raise",
  "tib raises": "tibialis-raise",
  "tibialis raises": "tibialis-raise",
  "copenhagen plank": "copenhagen-plank",
  "copenhagen planks": "copenhagen-plank",
  "kettlebell swing": "one-arm-kettlebell-swings",
  "kettlebell swings": "one-arm-kettlebell-swings",
  swings: "one-arm-kettlebell-swings",
  "goblet squats": "goblet-squat",
};

export type Match = { exercise: Exercise; score: number };

/** Find the best library match for a free-text name. Score 50 to 100, or null. */
export async function findExerciseByName(text: string): Promise<Match | null> {
  const q = norm(text);
  if (!q) return null;

  const aliasSlug = ALIASES[q];
  if (aliasSlug) {
    const hit = await db.query.exercises.findFirst({ where: eq(schema.exercises.slug, aliasSlug) });
    if (hit) return { exercise: hit, score: 98 };
  }

  const qTokens = q
    .split(" ")
    .filter((t) => t.length > 1 && !STOP.has(t))
    .map(stem);
  if (!qTokens.length) return null;
  const qCompact = compact(q);
  const qCompactStem = stem(qCompact);

  const conds: SQL[] = qTokens.map((t) => ilike(schema.exercises.name, `%${t}%`));
  // Catches "pull-ups" vs "Pullups" style differences
  const compactName = sql`regexp_replace(lower(${schema.exercises.name}), '[^a-z0-9]', '', 'g')`;
  conds.push(sql`${compactName} in (${qCompact}, ${qCompact + "s"}, ${qCompactStem})`);

  const rows = await db
    .select()
    .from(schema.exercises)
    .where(or(...conds))
    .limit(400);

  let best: Match | null = null;
  for (const ex of rows) {
    const nCompact = compact(ex.name);
    const nTokens = norm(ex.name)
      .split(" ")
      .filter((t) => !STOP.has(t))
      .map(stem);
    let score = 0;
    if (nCompact === qCompact || stem(nCompact) === qCompactStem) score = 95;
    else if (qTokens.every((qt) => nTokens.some((nt) => nt.startsWith(qt)))) {
      score = 50 + 40 * Math.min(1, qTokens.length / nTokens.length);
    }
    if (!score) continue;
    // Prefer curated and staple exercises, then user-created ones over raw dataset rows
    if (ex.tags.includes("staple")) score += 4;
    if (ex.purpose) score += 3;
    if (ex.isCustom) score += 2;
    if (!best || score > best.score || (score === best.score && ex.slug < best.exercise.slug)) {
      best = { exercise: ex, score };
    }
  }
  return best;
}

/** Resolve a uuid, slug or name to a library exercise. Returns null if nothing fits. */
export async function findExercise(ref: string, minScore = 70): Promise<Exercise | null> {
  const r = ref.trim();
  if (UUID_RE.test(r)) {
    return (await db.query.exercises.findFirst({ where: eq(schema.exercises.id, r) })) ?? null;
  }
  const bySlug = await db.query.exercises.findFirst({ where: eq(schema.exercises.slug, slugify(r)) });
  if (bySlug) return bySlug;
  const match = await findExerciseByName(r);
  return match && match.score >= minScore ? match.exercise : null;
}

export async function exercisesByIds(ids: string[]) {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Map<string, Exercise>();
  const rows = await db.select().from(schema.exercises).where(inArray(schema.exercises.id, unique));
  return new Map(rows.map((e) => [e.id, e]));
}

export async function exercisesBySlugs(slugs: string[]) {
  const unique = [...new Set(slugs)];
  if (!unique.length) return new Map<string, Exercise>();
  const rows = await db.select().from(schema.exercises).where(inArray(schema.exercises.slug, unique));
  return new Map(rows.map((e) => [e.slug, e]));
}

/** Best still image for lists: the library photo, else an enriched (wger) one. */
export const thumbOf = (e: Pick<Exercise, "images" | "imageUrl">) => e.images[0] ?? e.imageUrl ?? null;

/** Create a user exercise, or return the existing one with the same slug. */
export async function createExercise(values: Omit<typeof schema.exercises.$inferInsert, "slug" | "isCustom"> & { name: string }) {
  const slug = slugify(values.name);
  const existing = await db.query.exercises.findFirst({ where: eq(schema.exercises.slug, slug) });
  if (existing) return { exercise: existing, created: false };
  const [row] = await db
    .insert(schema.exercises)
    .values({ ...values, slug, isCustom: true })
    .returning();
  return { exercise: row, created: true };
}

/** Compact shape for lists: no instructions or full image set. */
export function compactExercise(e: Exercise) {
  return {
    id: e.id,
    slug: e.slug,
    name: e.name,
    equipment: e.equipment,
    mechanic: e.mechanic,
    level: e.level,
    primaryMuscles: e.primaryMuscles,
    tags: e.tags,
    purpose: e.purpose,
    image: thumbOf(e),
    isCustom: e.isCustom,
  };
}
