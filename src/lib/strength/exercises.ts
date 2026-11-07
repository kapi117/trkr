import { and, asc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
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
  "bulgarian split squat": "bulgarian-split-squat",
  bulgarian: "bulgarian-split-squat",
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
  const raw = norm(text);
  if (!raw) return null;

  // Aliases as typed first ("pec deck"), then with shorthand spelled out ("db row")
  const expanded = expandWords(raw);
  for (const phrase of expanded === raw ? [raw] : [raw, expanded]) {
    const aliasSlug = ALIASES[phrase];
    if (aliasSlug) {
      const hit = await db.query.exercises.findFirst({ where: eq(schema.exercises.slug, aliasSlug) });
      if (hit) return { exercise: hit, score: 98 };
    }
    // Names stored on the exercise itself ("pec deck" on Butterfly), visible ones first
    const [byAlias] = await db
      .select()
      .from(schema.exercises)
      .where(sql`${phrase} = any(${schema.exercises.aliases})`)
      .orderBy(asc(schema.exercises.hidden), sql`(${schema.exercises.purpose} is null)`)
      .limit(1);
    if (byAlias) return { exercise: byAlias, score: 97 };
  }
  const q = expanded;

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
    if (ex.hidden) score -= 5;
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
    hidden: e.hidden,
  };
}

// ---------- Search ----------

// Gym shorthand for single words, so "db row" finds dumbbell rows
const WORD_SYNONYMS: Record<string, string> = {
  db: "dumbbell",
  dbs: "dumbbell",
  bb: "barbell",
  kb: "kettlebell",
  dl: "deadlift",
  hammy: "hamstring",
  quad: "quadricep",
  quads: "quadricep",
  delt: "shoulder",
  delts: "shoulder",
  pec: "chest",
  pecs: "chest",
  abs: "abdominal",
};

/** Spell out gear shorthand ("db" to "dumbbell"); muscle nicknames stay, they read as names. */
function expandWords(q: string) {
  return q
    .split(" ")
    .map((t) => (GEAR_WORDS.has(t) ? WORD_SYNONYMS[t] : t))
    .join(" ");
}
const GEAR_WORDS = new Set(["db", "dbs", "bb", "kb"]);

function trigrams(s: string) {
  const padded = `  ${s} `;
  const out = new Set<string>();
  for (let i = 0; i < padded.length - 2; i++) out.add(padded.slice(i, i + 3));
  return out;
}

/** Dice similarity of two strings' trigrams, 0 to 1. Tolerates typos and missing letters. */
export function similarity(a: string, b: string) {
  if (!a || !b) return 0;
  const ta = trigrams(a);
  const tb = trigrams(b);
  let common = 0;
  for (const t of ta) if (tb.has(t)) common++;
  return (2 * common) / (ta.size + tb.size);
}

/** At most one edit apart (insert, delete or substitute), for typo-tolerant word matching. */
function nearWord(a: string, b: string) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 4) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/** How well a free-text query fits an exercise name or one of its aliases, 0 to 1. */
export function fuzzyScore(query: string, ex: Pick<Exercise, "name" | "aliases">) {
  const q = norm(query);
  if (!q) return 0;
  const qTokens = q.split(" ").filter((t) => !STOP.has(t));
  let best = 0;
  for (const label of [ex.name, ...ex.aliases]) {
    const n = norm(label);
    const nTokens = n.split(" ").filter((t) => !STOP.has(t));
    const dice = similarity(compact(q), compact(n));
    const hits = qTokens.filter((qt) => nTokens.some((nt) => nt.startsWith(qt) || nearWord(qt, nt) || nearWord(qt, nt.slice(0, qt.length)))).length;
    const words = qTokens.length ? (0.9 * hits) / qTokens.length : 0;
    best = Math.max(best, dice, words);
  }
  return best;
}

export type SearchInput = {
  query?: string;
  muscle?: string;
  equipment?: string;
  tag?: string;
  curatedOnly?: boolean;
  includeHidden?: boolean;
  hiddenOnly?: boolean;
  limit: number;
};

/**
 * Library search. Order: exact alias hits ("pec deck", "rdl"), then rows where every word
 * matches the name, aliases, muscles, tags or gear (curated and shorter names first), then
 * typo-tolerant matches on names and aliases. Hidden exercises are left out unless asked for.
 */
export async function searchLibrary(i: SearchInput): Promise<Exercise[]> {
  const e = schema.exercises;
  const filters: SQL[] = [];
  if (i.hiddenOnly) filters.push(eq(e.hidden, true));
  else if (!i.includeHidden) filters.push(eq(e.hidden, false));
  if (i.muscle) filters.push(sql`array_to_string(${e.primaryMuscles} || ${e.secondaryMuscles}, ' ') ilike ${`%${i.muscle}%`}`);
  if (i.equipment) filters.push(ilike(e.equipment, `%${i.equipment}%`));
  if (i.tag) filters.push(sql`${i.tag.toLowerCase()} = any(${e.tags})`);
  if (i.curatedOnly) filters.push(sql`${e.purpose} is not null`);

  const q = norm(i.query ?? "");
  const ordered = [sql`(${e.purpose} is null)`, sql`length(${e.name})`, asc(e.name)];
  if (!q) {
    return db
      .select()
      .from(e)
      .where(and(...filters))
      .orderBy(...ordered)
      .limit(i.limit);
  }

  const out: Exercise[] = [];
  const seen = new Set<string>();
  const add = (rows: Exercise[]) => {
    for (const r of rows) {
      if (out.length >= i.limit || seen.has(r.id)) continue;
      seen.add(r.id);
      out.push(r);
    }
  };

  // 1. The phrase is a known alias
  const aliasSlug = ALIASES[q];
  add(
    await db
      .select()
      .from(e)
      .where(and(...filters, or(sql`${q} = any(${e.aliases})`, aliasSlug ? eq(e.slug, aliasSlug) : undefined)))
      .orderBy(...ordered)
      .limit(i.limit),
  );

  // 2. Every word matches somewhere
  const words: SQL[] = [];
  for (const tok of q.split(" ").filter((t) => t && !STOP.has(t))) {
    const alts = [...new Set([tok, stem(tok), WORD_SYNONYMS[tok]].filter((a): a is string => !!a))];
    words.push(
      or(
        ...alts.flatMap((a) => {
          const p = `%${a}%`;
          // Short words only match at a word start, so "rdl" does not find "Hurdle Hops"
          const word = `\\m${a.replace(/[^a-z0-9]/g, "")}`;
          return [
            a.length <= 3 ? sql`${e.name} ~* ${word}` : ilike(e.name, p),
            a.length <= 3 ? sql`${e.slug} ~* ${word}` : ilike(e.slug, p),
            sql`array_to_string(${e.aliases}, ' ') ilike ${p}`,
            sql`array_to_string(${e.primaryMuscles} || ${e.secondaryMuscles}, ' ') ilike ${p}`,
            sql`array_to_string(${e.tags}, ' ') ilike ${p}`,
            ilike(e.equipment, p),
          ];
        }),
      )!,
    );
  }
  if (words.length && out.length < i.limit) {
    add(
      await db
        .select()
        .from(e)
        .where(and(...filters, ...words))
        .orderBy(...ordered)
        .limit(i.limit),
    );
  }

  // 3. Typos and near misses: score the whole (filtered) library in memory, it is small
  if (out.length < i.limit) {
    const pool = await db
      .select()
      .from(e)
      .where(and(...filters));
    const scored = pool
      .filter((r) => !seen.has(r.id))
      .map((r) => ({ r, score: fuzzyScore(q, r) + (r.purpose ? 0.03 : 0) }))
      .filter((x) => x.score >= 0.5)
      .sort((a, b) => b.score - a.score || a.r.name.length - b.r.name.length);
    add(scored.map((x) => x.r));
  }
  return out;
}

/** Hide or show an exercise. Hidden ones keep their history and templates. */
export async function setHidden(id: string, hidden: boolean) {
  const [row] = await db.update(schema.exercises).set({ hidden }).where(eq(schema.exercises.id, id)).returning();
  return row;
}

/** Where an exercise is used: logged sets and live templates. */
export async function exerciseUsage(id: string) {
  const [{ sets }] = await db
    .select({ sets: sql<number>`count(*)::int` })
    .from(schema.sets)
    .where(eq(schema.sets.exerciseId, id));
  const templates = await db
    .select({ id: schema.workoutTemplates.id, name: schema.workoutTemplates.name })
    .from(schema.workoutTemplates)
    .where(
      and(
        eq(schema.workoutTemplates.archived, false),
        sql`exists (select 1 from jsonb_array_elements(${schema.workoutTemplates.items}) it where it->>'exerciseId' = ${id})`,
      ),
    );
  return { sets, templates };
}
