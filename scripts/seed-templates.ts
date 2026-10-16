// Seeds the Strength A/B/C templates from data/seed/templates.json and links them to
// the matching weekly plan items. Idempotent by template name.
//   pnpm tsx --env-file=.env.development.local scripts/seed-templates.ts
//   pnpm tsx --env-file=.env.local scripts/seed-templates.ts   (production)
import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { db, pg, schema } from "../src/db";
import { toolsByName } from "../src/lib/tools";

type Seed = { planTitle: string; name: string; goal: string; description: string; items: unknown[] };

async function main() {
  const seeds: Seed[] = JSON.parse(readFileSync("data/seed/templates.json", "utf8"));
  const save = toolsByName.get("save_workout_template")!;
  for (const { planTitle, ...t } of seeds) {
    const [existing] = await db.select().from(schema.workoutTemplates).where(eq(schema.workoutTemplates.name, t.name));
    const saved = (await save.run(
      save.input.parse({ ...(existing ? { id: existing.id } : {}), ...t }),
      { channel: "app" },
    )) as { id?: string; template?: { id: string } };
    const id = saved.id ?? saved.template?.id;
    if (!id) throw new Error(`No id returned for ${t.name}`);
    await db.update(schema.planItems).set({ templateId: id }).where(eq(schema.planItems.title, planTitle));
    console.log(`${existing ? "Updated" : "Created"} ${t.name}`);
  }
  await pg.end();
}

main().catch(async (e) => {
  console.error(e);
  await pg.end();
  process.exit(1);
});
