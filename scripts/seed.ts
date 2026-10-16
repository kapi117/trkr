// Seeds the starting weekly plan, goals and supplement stack from data/seed/*.json.
// Idempotent: replaces plan items, upserts goals and supplements by title/name.
//   pnpm db:seed                                        (local)
//   pnpm tsx --env-file=.env.local scripts/seed.ts      (production)
// Resets plan items, so run scripts/seed-templates.ts afterwards to relink templates.
import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { db, pg, schema } from "../src/db";

const load = <T>(name: string): T => JSON.parse(readFileSync(`data/seed/${name}.json`, "utf8"));

type PlanItem = typeof schema.planItems.$inferInsert;
type Goal = typeof schema.goals.$inferInsert;
type Supplement = typeof schema.supplements.$inferInsert;

async function main() {
  const plan = load<PlanItem[]>("plan");
  await db.delete(schema.planItems);
  if (plan.length) await db.insert(schema.planItems).values(plan);

  for (const goal of load<Goal[]>("goals")) {
    const [existing] = await db.select().from(schema.goals).where(eq(schema.goals.title, goal.title));
    if (existing) await db.update(schema.goals).set({ ...goal, updatedAt: new Date() }).where(eq(schema.goals.id, existing.id));
    else await db.insert(schema.goals).values(goal);
  }

  for (const s of load<Supplement[]>("supplements")) {
    const [existing] = await db.select().from(schema.supplements).where(eq(schema.supplements.name, s.name));
    if (existing) await db.update(schema.supplements).set({ ...s, updatedAt: new Date() }).where(eq(schema.supplements.id, existing.id));
    else await db.insert(schema.supplements).values(s);
  }

  console.log(`Seeded ${plan.length} plan items, goals and supplements.`);
  await pg.end();
}

main().catch(async (e) => {
  console.error(e);
  await pg.end();
  process.exit(1);
});
