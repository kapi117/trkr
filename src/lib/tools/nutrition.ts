import { z } from "zod";
import { and, desc, eq, gte, lt } from "drizzle-orm";
import { db, schema } from "@/db";
import { defineTool, isoDate, isoDateTime, sourceInput, uuid, ToolError } from "./registry";
import { addDays, localDate, parseWhen, startOfLocalDay } from "@/lib/time";
import { DOZEN, DOZEN_KEYS } from "@/lib/dozen";
import { dozenForDay } from "@/lib/goals";
import { sumDozen, sumMacros } from "@/lib/foods";
import { countFoodUse, ensureFood, foodItem } from "./foods";

const dozenKey = z.enum(DOZEN_KEYS);

const dozenInput = z
  .partialRecord(dozenKey, z.number().nonnegative())
  .describe(
    `Daily Dozen servings this meal contributes, by category. Keys: ${DOZEN.map((d) => `${d.key} (1 serving = ${d.serving})`).join("; ")}. Omit categories that are zero. Do not include 'exercise' (it is counted automatically from activities).`,
  );

const itemInput = z.object({
  name: z.string(),
  quantity: z.number().optional(),
  unit: z.string().optional().describe("e.g. g, ml, cup, tbsp, slice, piece"),
  food: z
    .string()
    .optional()
    .describe("Food key from search_foods. With unit 'g' (or no unit) quantity is grams, otherwise portions; missing macros and servings are filled from the food."),
  foodId: z.string().optional().describe("Set by trkr when the item came from a saved food"),
  calories: z.number().optional(),
  proteinG: z.number().optional(),
  carbsG: z.number().optional(),
  fatG: z.number().optional(),
  fiberG: z.number().optional(),
  dozen: z.record(z.string(), z.number()).optional(),
});

type ItemIn = z.infer<typeof itemInput>;

/**
 * Fill items that reference a food from its per-100 g values, then derive any meal totals
 * and Daily Dozen servings the caller left out from the items.
 */
async function resolveItems<T extends { items?: ItemIn[]; calories?: number; proteinG?: number; carbsG?: number; fatG?: number; fiberG?: number; dozen?: Record<string, number | undefined> }>(i: T) {
  if (!i.items?.length) return i;
  const used: string[] = [];
  const items = [];
  for (const it of i.items) {
    if (!it.food) {
      items.push(it);
      continue;
    }
    const f = await ensureFood(it.food);
    used.push(f.id);
    const grams = !it.unit || it.unit === "g" ? (it.quantity ?? f.servingG ?? 100) : (it.quantity ?? 1) * (f.servingG ?? 100);
    const filled = foodItem(f, grams);
    const { food: _food, ...rest } = it;
    void _food;
    items.push({ ...filled, ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)), quantity: filled.quantity, unit: "g" });
  }
  await countFoodUse(used);
  const sums = sumMacros(items);
  return {
    ...i,
    items,
    calories: i.calories ?? sums.calories ?? undefined,
    proteinG: i.proteinG ?? sums.proteinG ?? undefined,
    carbsG: i.carbsG ?? sums.carbsG ?? undefined,
    fatG: i.fatG ?? sums.fatG ?? undefined,
    fiberG: i.fiberG ?? sums.fiberG ?? undefined,
    dozen: i.dozen ?? sumDozen(items.map((x) => (x as { dozen?: Record<string, number> }).dozen ?? {})),
  };
}

const mealFields = {
  description: z.string().min(1).describe("What was eaten, in plain words, e.g. 'oats with berries, flaxseed and soy milk'"),
  eatenAt: isoDateTime.optional(),
  name: z.string().optional().describe("breakfast, lunch, dinner, snack..."),
  items: z.array(itemInput).optional().describe("Optional breakdown of foods"),
  calories: z.number().int().nonnegative().optional().describe("Total kcal for the meal (estimate is fine)"),
  proteinG: z.number().nonnegative().optional().describe("Total protein in grams (estimate is fine)"),
  carbsG: z.number().nonnegative().optional().describe("Total carbohydrate in grams (estimate is fine)"),
  fatG: z.number().nonnegative().optional().describe("Total fat in grams (estimate is fine)"),
  fiberG: z.number().nonnegative().optional().describe("Total fibre in grams (estimate is fine)"),
  dozen: dozenInput.optional(),
};

const cleanDozen = (d: Record<string, number | undefined> | undefined) =>
  Object.fromEntries(Object.entries(d ?? {}).filter(([, v]) => typeof v === "number" && v !== 0));

const stripRaw = <T extends { raw?: unknown }>(row: T) => ({ ...row, raw: undefined });

export const logMeal = defineTool({
  name: "log_meal",
  description:
    "Log a meal or snack. Always estimate and fill in calories, proteinG, carbsG, fatG, fiberG and the dozen servings (Dr. Greger's Daily Dozen, see the dozen field for categories and serving sizes) from the food description, even when the user gives no numbers; rough estimates are fine and preferred over omitting them. For packaged products or exact amounts, look foods up with search_foods and pass items with `food` keys and grams: their macros and servings are then filled in and totalled for you. eatenAt defaults to now. To adjust Daily Dozen without a real meal use log_dozen_servings; for a meal he eats often use log_usual.",
  input: z.object({ ...mealFields, source: sourceInput }),
  async run(raw, ctx) {
    const i = await resolveItems(raw);
    const [row] = await db
      .insert(schema.meals)
      .values({
        eatenAt: parseWhen(i.eatenAt),
        name: i.name,
        description: i.description,
        items: i.items ?? [],
        calories: i.calories,
        proteinG: i.proteinG,
        carbsG: i.carbsG,
        fatG: i.fatG,
        fiberG: i.fiberG,
        dozen: cleanDozen(i.dozen),
        source: i.source ?? (ctx.channel === "app" ? "manual" : "agent"),
      })
      .returning();
    return stripRaw(row);
  },
});

export const listMeals = defineTool({
  name: "list_meals",
  description:
    "List meals, newest first. Pass `date` for one local day, or `from`/`to` for a local date range [from, to). Defaults to today. Rows named 'dozen' are quick-add Daily Dozen taps, not real meals.",
  readOnly: true,
  input: z.object({
    date: isoDate.optional().describe("One local day. Defaults to today when no range is given."),
    from: isoDate.optional(),
    to: isoDate.optional().describe("Exclusive end date"),
    limit: z.number().int().min(1).max(500).default(100),
  }),
  async run(i) {
    let from: string;
    let to: string;
    if (i.from || i.to) {
      from = i.from ?? "1970-01-01";
      to = i.to ?? addDays(localDate(), 1);
    } else {
      from = i.date ?? localDate();
      to = addDays(from, 1);
    }
    const rows = await db
      .select()
      .from(schema.meals)
      .where(and(gte(schema.meals.eatenAt, startOfLocalDay(from)), lt(schema.meals.eatenAt, startOfLocalDay(to))))
      .orderBy(desc(schema.meals.eatenAt))
      .limit(i.limit);
    return rows.map(stripRaw);
  },
});

export const updateMeal = defineTool({
  name: "update_meal",
  description:
    "Update fields on a meal. Only the fields you send change. Sending `dozen` or `items` replaces the whole object/list.",
  input: z.object({ id: uuid, ...z.object(mealFields).partial().shape }),
  async run(raw) {
    const { id, eatenAt, dozen, ...rest } = await resolveItems(raw);
    const patch: Partial<typeof schema.meals.$inferInsert> = { ...rest };
    if (eatenAt) patch.eatenAt = parseWhen(eatenAt);
    if (dozen) patch.dozen = cleanDozen(dozen);
    if (!Object.keys(patch).length) throw new ToolError("Nothing to update", 422);
    const [row] = await db.update(schema.meals).set(patch).where(eq(schema.meals.id, id)).returning();
    if (!row) throw new ToolError("Meal not found", 404);
    return stripRaw(row);
  },
});

export const deleteMeal = defineTool({
  name: "delete_meal",
  description: "Delete a meal.",
  input: z.object({ id: uuid }),
  async run({ id }) {
    const rows = await db.delete(schema.meals).where(eq(schema.meals.id, id)).returning({ id: schema.meals.id });
    if (!rows.length) throw new ToolError("Meal not found", 404);
    return { deleted: id };
  },
});

export const dailyDozen = defineTool({
  name: "daily_dozen",
  description:
    "Daily Dozen progress for one local day (default today): per category { key, label, target, servings, pct (0-100, capped), auto } plus overall `pct`. Overall pct = average over the 12 categories of min(servings/target, 1), as 0-100. Servings are summed from meals.dozen for that day. Exercise is counted automatically as 1 serving when the day has 40+ minutes of activities (auto: true). Also returns mealCount, the day's calories, proteinG, carbsG, fatG and fiberG (targets: get_nutrition_targets), and activityMinutes.",
  readOnly: true,
  input: z.object({ date: isoDate.optional().describe("Local day, default today") }),
  async run({ date }) {
    return dozenForDay(date ?? localDate());
  },
});

export const logDozenServings = defineTool({
  name: "log_dozen_servings",
  description:
    "Quick add or remove Daily Dozen servings without a full meal (used by the one-tap Food grid). `servings` is a delta, e.g. 1 adds a serving and -1 removes one. Stored as a single meal row named 'dozen' per category per day. Returns the updated daily_dozen for that date. For real meals use log_meal instead.",
  input: z.object({
    date: isoDate.optional().describe("Local day, default today"),
    key: dozenKey,
    servings: z.number().describe("Delta in servings, e.g. 1 or -1"),
  }),
  async run(i, ctx) {
    const date = i.date ?? localDate();
    const label = DOZEN.find((d) => d.key === i.key)!.label.toLowerCase();
    if (i.key === "exercise") throw new ToolError("Exercise is counted automatically from activities. Log an activity instead.", 422);
    const dayRows = await db
      .select()
      .from(schema.meals)
      .where(
        and(
          eq(schema.meals.name, "dozen"),
          gte(schema.meals.eatenAt, startOfLocalDay(date)),
          lt(schema.meals.eatenAt, startOfLocalDay(addDays(date, 1))),
        ),
      );
    const existing = dayRows.find((r) => {
      const keys = Object.keys((r.dozen ?? {}) as object);
      return keys.length === 1 && keys[0] === i.key;
    });
    const description = (n: number) => `Quick add: ${n} serving${Math.abs(n) === 1 ? "" : "s"} ${label}`;
    if (existing) {
      const next = Math.round((((existing.dozen as Record<string, number>)[i.key] ?? 0) + i.servings) * 100) / 100;
      if (next === 0) {
        await db.delete(schema.meals).where(eq(schema.meals.id, existing.id));
      } else {
        await db
          .update(schema.meals)
          .set({ dozen: { [i.key]: next }, description: description(next) })
          .where(eq(schema.meals.id, existing.id));
      }
    } else if (i.servings !== 0) {
      const eatenAt =
        date === localDate() ? new Date() : new Date(startOfLocalDay(date).getTime() + 12 * 3600 * 1000);
      await db.insert(schema.meals).values({
        eatenAt,
        name: "dozen",
        description: description(i.servings),
        dozen: { [i.key]: i.servings },
        source: ctx.channel === "app" ? "manual" : "agent",
      });
    }
    return dozenForDay(date);
  },
});

export default [logMeal, listMeals, updateMeal, deleteMeal, dailyDozen, logDozenServings];
