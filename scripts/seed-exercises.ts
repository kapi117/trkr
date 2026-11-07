import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { db, pg, schema } from "../src/db";

// Seeds the exercise library from the public-domain free-exercise-db dataset
// (data/exercises/free-exercise-db.json) plus our curated guidance and custom
// exercises (data/exercises/guidance.json). Idempotent: upserts by slug.
//
//   pnpm tsx --env-file=.env.development.local scripts/seed-exercises.ts
//   pnpm tsx --env-file=.env.local scripts/seed-exercises.ts   (production)

type Raw = {
  id: string;
  name: string;
  force: string | null;
  level: string | null;
  mechanic: string | null;
  equipment: string | null;
  category: string | null;
  primaryMuscles: string[];
  secondaryMuscles: string[];
  instructions: string[];
  images: string[];
};

type Curated = {
  purpose: string;
  cues: string[];
  setup?: string[];
  feel?: string;
  aliases?: string[];
  tags: string[];
  override?: Partial<Pick<Raw, "category" | "mechanic" | "force" | "equipment" | "level">>;
};

type Custom = Omit<typeof schema.exercises.$inferInsert, "id" | "createdAt" | "images" | "isCustom"> & {
  slug: string;
  name: string;
};

const IMAGE_BASE = "https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises/";
const dir = join(process.cwd(), "data/exercises");
const dataset: Raw[] = JSON.parse(readFileSync(join(dir, "free-exercise-db.json"), "utf8"));
const guidance: { curated: Record<string, Curated>; custom: Custom[] } = JSON.parse(
  readFileSync(join(dir, "guidance.json"), "utf8"),
);

// Dataset text sometimes carries typographic dashes; keep stored text plain.
const clean = (s: string) => s.replace(new RegExp(`\\s*[${String.fromCharCode(0x2013)}${String.fromCharCode(0x2014)}]\\s*`, "g"), ", ");

// Same normalisation as search (src/lib/strength/exercises.ts norm), so aliases compare as words
const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export const slugify = (id: string) =>
  id
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

const rows: (typeof schema.exercises.$inferInsert)[] = [];
const used = new Set<string>();

for (const r of dataset) {
  const g = guidance.curated[r.id];
  const o = g?.override ?? {};
  const slug = slugify(r.id);
  used.add(r.id);
  rows.push({
    slug,
    name: clean(r.name),
    category: o.category ?? r.category,
    mechanic: o.mechanic ?? r.mechanic,
    force: o.force ?? r.force,
    equipment: o.equipment ?? r.equipment,
    level: o.level ?? r.level,
    primaryMuscles: r.primaryMuscles,
    secondaryMuscles: r.secondaryMuscles,
    instructions: r.instructions.map(clean),
    purpose: g?.purpose ?? null,
    cues: g?.cues ?? [],
    setup: g?.setup ?? [],
    feel: g?.feel ?? null,
    aliases: (g?.aliases ?? []).map(norm),
    tags: g?.tags ?? [],
    images: r.images.map((p) => IMAGE_BASE + p),
    isCustom: false,
  });
}

const missing = Object.keys(guidance.curated).filter((id) => !used.has(id));
if (missing.length) throw new Error(`Guidance ids not in dataset: ${missing.join(", ")}`);

for (const c of guidance.custom) {
  rows.push({
    ...c,
    primaryMuscles: c.primaryMuscles ?? [],
    secondaryMuscles: c.secondaryMuscles ?? [],
    instructions: c.instructions ?? [],
    cues: c.cues ?? [],
    setup: c.setup ?? [],
    aliases: (c.aliases ?? []).map(norm),
    tags: c.tags ?? [],
    images: [],
    isCustom: true,
  });
}

const excluded = (col: string) => sql.raw(`excluded.${col}`);

async function main() {
  // Chunked upsert so a single statement stays small
  for (let i = 0; i < rows.length; i += 200) {
    await db
      .insert(schema.exercises)
      .values(rows.slice(i, i + 200))
      .onConflictDoUpdate({
        target: schema.exercises.slug,
        set: {
          name: excluded("name"),
          category: excluded("category"),
          mechanic: excluded("mechanic"),
          force: excluded("force"),
          equipment: excluded("equipment"),
          level: excluded("level"),
          primaryMuscles: excluded("primary_muscles"),
          secondaryMuscles: excluded("secondary_muscles"),
          instructions: excluded("instructions"),
          purpose: excluded("purpose"),
          cues: excluded("cues"),
          setup: excluded("setup"),
          feel: excluded("feel"),
          aliases: excluded("aliases"),
          tags: excluded("tags"),
          images: excluded("images"),
          isCustom: excluded("is_custom"),
        },
      });
  }

  console.log(
    `Seeded ${rows.length} exercises (${Object.keys(guidance.curated).length} curated, ${guidance.custom.length} custom).`,
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => pg.end());
