import { z } from "zod";
import { and, asc, desc, eq, ilike, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { defineTool, isoDateTime, sourceInput, uuid, ToolError, type ToolContext } from "./registry";
import { parseWhen } from "@/lib/time";
import { DOZEN, DOZEN_KEYS } from "@/lib/dozen";
import { GENERIC_FOODS, offByBarcode, scaleFood, searchGeneric, searchOff, sumDozen, sumMacros, type FoodHit } from "@/lib/foods";
import { logEntry } from "./trackers";

// Food database, macro targets and "usuals" (meals and routines logged again with one tap).

type FoodRow = typeof schema.foods.$inferSelect;

const dozenInput = z
  .partialRecord(z.enum(DOZEN_KEYS), z.number().nonnegative())
  .describe(`Daily Dozen servings. Keys: ${DOZEN.filter((d) => d.key !== "exercise").map((d) => d.key).join(", ")}.`);

const asHit = (f: FoodRow): FoodHit => ({
  key: f.id,
  source: f.source as FoodHit["source"],
  barcode: f.barcode,
  name: f.name,
  brand: f.brand,
  kcal: f.kcal,
  proteinG: f.proteinG,
  carbsG: f.carbsG,
  fatG: f.fatG,
  fiberG: f.fiberG,
  sugarG: f.sugarG,
  saltG: f.saltG,
  servingG: f.servingG,
  servingLabel: f.servingLabel,
  dozen: (f.dozen ?? {}) as FoodHit["dozen"],
  saved: true,
  useCount: f.useCount,
});

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BARCODE_RE = /^\d{6,14}$/;

/**
 * A food key (foods uuid, "off:<barcode>", "gen:<slug>" or a bare barcode) as a row in the user's
 * foods, copying it in from Open Food Facts or the whole-food list on first use.
 */
export async function ensureFood(key: string): Promise<FoodRow> {
  const k = key.trim();
  if (UUID_RE.test(k)) {
    const row = await db.query.foods.findFirst({ where: eq(schema.foods.id, k) });
    if (!row) throw new ToolError(`No food ${k}`, 404);
    return row;
  }
  let hit: FoodHit | null | undefined;
  if (k.startsWith("gen:")) {
    hit = GENERIC_FOODS.find((g) => g.key === k);
    if (hit) {
      const existing = await db.query.foods.findFirst({
        where: and(eq(schema.foods.source, "generic"), eq(schema.foods.name, hit.name)),
      });
      if (existing) return existing;
    }
  } else {
    const barcode = k.startsWith("off:") ? k.slice(4) : k;
    if (!BARCODE_RE.test(barcode)) throw new ToolError(`Not a food key or barcode: ${k}`, 422);
    const existing = await db.query.foods.findFirst({ where: eq(schema.foods.barcode, barcode) });
    if (existing) return existing;
    hit = await offByBarcode(barcode);
  }
  if (!hit) throw new ToolError(`Food not found: ${k}`, 404);
  const [row] = await db
    .insert(schema.foods)
    .values({
      source: hit.source,
      barcode: hit.barcode,
      name: hit.name,
      brand: hit.brand,
      kcal: hit.kcal,
      proteinG: hit.proteinG,
      carbsG: hit.carbsG,
      fatG: hit.fatG,
      fiberG: hit.fiberG,
      sugarG: hit.sugarG ?? null,
      saltG: hit.saltG ?? null,
      servingG: hit.servingG,
      servingLabel: hit.servingLabel,
      dozen: hit.dozen,
    })
    .onConflictDoUpdate({ target: schema.foods.barcode, set: { updatedAt: new Date() } })
    .returning();
  return row;
}

export async function countFoodUse(ids: string[]) {
  if (!ids.length) return;
  await db
    .update(schema.foods)
    .set({ useCount: sql`${schema.foods.useCount} + 1`, lastUsedAt: new Date() })
    .where(inArray(schema.foods.id, ids));
}

/** A meal item for an amount of a food, with scaled macros and servings. */
export function foodItem(f: FoodRow, grams: number) {
  const s = scaleFood({ ...f, dozen: (f.dozen ?? {}) as Record<string, number> }, grams);
  return {
    name: f.brand ? `${f.name} (${f.brand})` : f.name,
    quantity: Math.round(grams * 10) / 10,
    unit: "g",
    foodId: f.id,
    calories: s.calories ?? undefined,
    proteinG: s.proteinG ?? undefined,
    carbsG: s.carbsG ?? undefined,
    fatG: s.fatG ?? undefined,
    fiberG: s.fiberG ?? undefined,
    dozen: s.dozen,
  };
}

/** A meal item; with a food key its macros and Daily Dozen servings are filled in. */
export const mealItemInput = z.object({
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

type ItemIn = z.infer<typeof mealItemInput>;

/**
 * Fill items that reference a food from its per-100 g values, then derive any meal totals
 * and Daily Dozen servings the caller left out from the items.
 */
export async function resolveItems<T extends { items?: ItemIn[]; calories?: number; proteinG?: number; carbsG?: number; fatG?: number; fiberG?: number; dozen?: Record<string, number | undefined> }>(i: T) {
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

export const searchFoods = defineTool({
  name: "search_foods",
  description:
    "Search foods with nutrition per 100 g: the user's saved foods first (most used first), then built-in whole foods (oats, lentils, berries, broccoli...), then packaged products from Open Food Facts. Pass `query` (any language) or `barcode`. Each hit has a `key` to pass to log_food or as items[].food in log_meal, plus servingG (one typical portion) and dozen (Daily Dozen servings per 100 g).",
  readOnly: true,
  input: z.object({
    query: z.string().optional(),
    barcode: z.string().regex(BARCODE_RE).optional().describe("EAN or UPC digits"),
    limit: z.number().int().min(1).max(40).default(20),
  }),
  async run({ query, barcode, limit }) {
    if (barcode) {
      const saved = await db.query.foods.findFirst({ where: eq(schema.foods.barcode, barcode) });
      if (saved) return { hits: [asHit(saved)], productsError: null };
      try {
        const p = await offByBarcode(barcode);
        return { hits: p ? [p] : [], productsError: null };
      } catch (e) {
        return { hits: [], productsError: e instanceof Error ? e.message : "Open Food Facts lookup failed" };
      }
    }
    const q = (query ?? "").trim();
    const words = q.split(/\s+/).filter(Boolean);
    const mine = await db
      .select()
      .from(schema.foods)
      .where(words.length ? and(...words.map((w) => ilike(schema.foods.name, `%${w}%`))) : undefined)
      .orderBy(desc(schema.foods.useCount), desc(schema.foods.lastUsedAt))
      .limit(words.length ? 10 : limit);
    const hits: FoodHit[] = mine.map(asHit);
    if (!words.length) return { hits, productsError: null };
    const savedNames = new Set(mine.map((m) => m.name));
    const savedBarcodes = new Set(mine.map((m) => m.barcode).filter(Boolean));
    hits.push(...searchGeneric(q).filter((g) => !savedNames.has(g.name)));
    let productsError: string | null = null;
    if (q.length >= 3 && hits.length < limit) {
      try {
        hits.push(...(await searchOff(q, 12)).filter((p) => !savedBarcodes.has(p.barcode)));
      } catch (e) {
        productsError = e instanceof Error ? e.message : "Open Food Facts search failed";
      }
    }
    return { hits: hits.slice(0, limit), productsError };
  },
});

const foodFields = {
  name: z.string().min(1),
  brand: z.string().optional(),
  barcode: z.string().regex(BARCODE_RE).optional(),
  kcal: z.number().nonnegative().optional().describe("Per 100 g"),
  proteinG: z.number().nonnegative().optional().describe("Per 100 g"),
  carbsG: z.number().nonnegative().optional().describe("Per 100 g"),
  fatG: z.number().nonnegative().optional().describe("Per 100 g"),
  fiberG: z.number().nonnegative().optional().describe("Per 100 g"),
  sugarG: z.number().nonnegative().optional(),
  saltG: z.number().nonnegative().optional(),
  servingG: z.number().positive().optional().describe("Grams in one typical portion"),
  servingLabel: z.string().optional().describe("e.g. '1 bowl', '1 slice', '2 tbsp'"),
  dozen: dozenInput.optional().describe("Daily Dozen servings per 100 g"),
};

export const saveFood = defineTool({
  name: "save_food",
  description:
    "Create or update one of the user's foods (nutrition per 100 g). Pass id to update; omitted fields are kept. Use it for home recipes or products Open Food Facts lacks, or to correct a product's values.",
  input: z.object({ id: uuid.optional(), ...z.object(foodFields).partial().shape }),
  async run({ id, ...f }) {
    if (!id) {
      if (!f.name) throw new ToolError("name is required when creating a food", 422);
      const [row] = await db
        .insert(schema.foods)
        .values({ ...f, name: f.name, source: "custom", dozen: f.dozen ?? {} })
        .returning();
      return asHit(row);
    }
    const patch = Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined));
    const [row] = await db
      .update(schema.foods)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(schema.foods.id, id))
      .returning();
    if (!row) throw new ToolError("Food not found", 404);
    return asHit(row);
  },
});

export const deleteFood = defineTool({
  name: "delete_food",
  description: "Remove one of the user's saved foods. Meals that used it keep their numbers.",
  input: z.object({ id: uuid }),
  async run({ id }) {
    const rows = await db.delete(schema.foods).where(eq(schema.foods.id, id)).returning({ id: schema.foods.id });
    if (!rows.length) throw new ToolError("Food not found", 404);
    return { deleted: id };
  },
});

export const logFood = defineTool({
  name: "log_food",
  description:
    "Log an amount of one food from search_foods: as a new meal, or added to an existing meal (mealId). Macros and Daily Dozen servings scale from its per-100 g values. Give grams, or servings (multiples of its typical portion); defaults to one portion. For a meal of several foods prefer one log_meal with items[].food keys.",
  input: z.object({
    food: z.string().min(1).describe("Hit key from search_foods (uuid, off:<barcode>, gen:<slug>) or a barcode"),
    grams: z.number().positive().optional(),
    servings: z.number().positive().optional(),
    mealId: uuid.optional().describe("Add to this meal instead of creating one"),
    mealName: z.string().optional().describe("breakfast, lunch, dinner, snack..."),
    eatenAt: isoDateTime.optional(),
    source: sourceInput,
  }),
  async run(i, ctx) {
    const f = await ensureFood(i.food);
    const grams = i.grams ?? (i.servings ?? 1) * (f.servingG ?? 100);
    const item = foodItem(f, grams);
    await countFoodUse([f.id]);
    if (i.mealId) {
      const meal = await db.query.meals.findFirst({ where: eq(schema.meals.id, i.mealId) });
      if (!meal) throw new ToolError("Meal not found", 404);
      const items = [...((meal.items ?? []) as Record<string, unknown>[]), item];
      const totals = sumMacros([meal, item]);
      const [row] = await db
        .update(schema.meals)
        .set({
          items,
          ...totals,
          dozen: sumDozen([meal.dozen as Record<string, number>, item.dozen]),
          description: `${meal.description}, ${item.name.toLowerCase()}`,
        })
        .where(eq(schema.meals.id, meal.id))
        .returning();
      return { ...row, raw: undefined };
    }
    const [row] = await db
      .insert(schema.meals)
      .values({
        eatenAt: parseWhen(i.eatenAt),
        name: i.mealName,
        description: `${item.name} (${item.quantity} g)`,
        items: [item],
        ...sumMacros([item]),
        dozen: item.dozen,
        source: i.source ?? (ctx.channel === "app" ? "manual" : "agent"),
      })
      .returning();
    return { ...row, raw: undefined };
  },
});

// ---------- Targets ----------

const TARGETS = "nutrition_targets";

// Defaults for a light, active adult training most days: BMR near 1,550 kcal (Mifflin-St Jeor),
// times about 1.6 for activity. Fat at roughly 25% of energy, carbs fill the rest. Fibre on
// a whole-food vegan diet easily passes the usual 30 g, so the target sits higher.
const DEFAULT_TARGETS = { calories: 2500, fatG: 70, fiberG: 45 };

export type NutritionTargets = { calories: number; proteinG: number; carbsG: number; fatG: number; fiberG: number; proteinFromGoal: boolean };

async function proteinGoal() {
  return db.query.goals.findFirst({ where: and(eq(schema.goals.metric, "protein_avg_g"), eq(schema.goals.active, true)) });
}

export async function getNutritionTargets(): Promise<NutritionTargets> {
  const [row, goal] = await Promise.all([db.query.integrations.findFirst({ where: eq(schema.integrations.provider, TARGETS) }), proteinGoal()]);
  const saved = (row?.config ?? {}) as Partial<NutritionTargets>;
  const calories = saved.calories ?? DEFAULT_TARGETS.calories;
  const fatG = saved.fatG ?? DEFAULT_TARGETS.fatG;
  const proteinG = goal?.target ?? saved.proteinG ?? 110;
  const carbsG = saved.carbsG ?? Math.max(0, Math.round((calories - proteinG * 4 - fatG * 9) / 4));
  return { calories, proteinG, carbsG, fatG, fiberG: saved.fiberG ?? DEFAULT_TARGETS.fiberG, proteinFromGoal: !!goal };
}

export const getNutritionTargetsTool = defineTool({
  name: "get_nutrition_targets",
  description:
    "Daily targets for calories, protein, carbs, fat and fibre. Protein comes from the protein_avg_g goal; carbs default to whatever energy is left after protein and fat.",
  readOnly: true,
  input: z.object({}),
  run: getNutritionTargets,
});

export const saveNutritionTargets = defineTool({
  name: "save_nutrition_targets",
  description:
    "Change daily nutrition targets; omitted fields keep their value. proteinG updates the protein_avg_g goal. Send carbsG: null to go back to carbs derived from the remaining energy.",
  input: z.object({
    calories: z.number().int().min(1000).max(6000).optional(),
    proteinG: z.number().min(20).max(400).optional(),
    carbsG: z.number().min(0).max(1000).nullable().optional(),
    fatG: z.number().min(10).max(300).optional(),
    fiberG: z.number().min(5).max(150).optional(),
  }),
  async run({ proteinG, ...patch }) {
    const row = await db.query.integrations.findFirst({ where: eq(schema.integrations.provider, TARGETS) });
    const next: Record<string, unknown> = { ...((row?.config ?? {}) as object) };
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) delete next[k];
      else if (v !== undefined) next[k] = v;
    }
    if (proteinG !== undefined) {
      const goal = await proteinGoal();
      if (goal) await db.update(schema.goals).set({ target: proteinG, updatedAt: new Date() }).where(eq(schema.goals.id, goal.id));
      else next.proteinG = proteinG;
    }
    await db
      .insert(schema.integrations)
      .values({ provider: TARGETS, config: next })
      .onConflictDoUpdate({ target: schema.integrations.provider, set: { config: next, updatedAt: new Date() } });
    return getNutritionTargets();
  },
});

// ---------- Usuals ----------

const entryInput = z.object({
  tracker: z.string().min(1).describe("Tracker key or name, e.g. 'supplements'"),
  value: z.number().optional(),
  note: z.string().optional(),
});


const usualFields = {
  label: z.string().min(1).describe("Short button text, e.g. 'Porridge' or 'Morning routine'"),
  mealName: z.string().optional().describe("breakfast, lunch, dinner, snack..."),
  description: z.string().optional().describe("What the logged meal says. Omit for a routine without food."),
  items: z.array(mealItemInput).optional().describe("Foods in it, ideally with food keys from search_foods and grams, so it can be adjusted when logged"),
  calories: z.number().int().nonnegative().optional(),
  proteinG: z.number().nonnegative().optional(),
  carbsG: z.number().nonnegative().optional(),
  fatG: z.number().nonnegative().optional(),
  fiberG: z.number().nonnegative().optional(),
  dozen: dozenInput.optional(),
  entries: z.array(entryInput).optional().describe("Tracker entries to log with it, e.g. [{tracker: 'supplements', note: 'D3, omega-3, iodine'}]"),
  sortOrder: z.number().int().optional(),
};

export const listUsuals = defineTool({
  name: "list_usuals",
  description:
    "The user's usuals: meals and routines logged again with one tap (log_usual), e.g. the morning porridge or the supplements routine. Most used first unless sortOrder is set.",
  readOnly: true,
  input: z.object({}),
  async run() {
    return db
      .select()
      .from(schema.mealPresets)
      .where(eq(schema.mealPresets.archived, false))
      .orderBy(asc(schema.mealPresets.sortOrder), desc(schema.mealPresets.useCount), asc(schema.mealPresets.createdAt));
  },
});

export const saveUsual = defineTool({
  name: "save_usual",
  description:
    "Create or update a usual. Pass fromMealId to copy a logged meal (its description, items, macros and Daily Dozen servings); fields you send override the copy. Pass id to update an existing usual.",
  input: z.object({ id: uuid.optional(), fromMealId: uuid.optional(), ...z.object(usualFields).partial().shape }),
  async run({ id, fromMealId, ...f }) {
    let base: Partial<typeof schema.mealPresets.$inferInsert> = {};
    if (fromMealId) {
      const m = await db.query.meals.findFirst({ where: eq(schema.meals.id, fromMealId) });
      if (!m) throw new ToolError("Meal not found", 404);
      base = {
        label: m.name ? m.name[0].toUpperCase() + m.name.slice(1) : m.description.slice(0, 24),
        mealName: m.name,
        description: m.description,
        items: m.items,
        calories: m.calories,
        proteinG: m.proteinG,
        carbsG: m.carbsG,
        fatG: m.fatG,
        fiberG: m.fiberG,
        dozen: m.dozen,
      };
    }
    // Items with food keys get their macros filled in; totals follow the items unless sent
    const given = f.items?.length ? await resolveItems(f) : f;
    const values = { ...base, ...Object.fromEntries(Object.entries(given).filter(([, v]) => v !== undefined)) };
    if (!id) {
      if (!values.label) throw new ToolError("label is required", 422);
      if (!values.description && !(values.entries as unknown[] | undefined)?.length) {
        throw new ToolError("A usual needs a meal description or tracker entries", 422);
      }
      const [row] = await db
        .insert(schema.mealPresets)
        .values({ ...values, label: values.label as string })
        .returning();
      return row;
    }
    const [row] = await db
      .update(schema.mealPresets)
      .set({ ...values, updatedAt: new Date() })
      .where(eq(schema.mealPresets.id, id))
      .returning();
    if (!row) throw new ToolError("Usual not found", 404);
    return row;
  },
});

export const deleteUsual = defineTool({
  name: "delete_usual",
  description: "Remove a usual (archived; meals already logged from it stay).",
  input: z.object({ id: uuid }),
  async run({ id }) {
    const rows = await db
      .update(schema.mealPresets)
      .set({ archived: true, updatedAt: new Date() })
      .where(eq(schema.mealPresets.id, id))
      .returning({ id: schema.mealPresets.id });
    if (!rows.length) throw new ToolError("Usual not found", 404);
    return { deleted: id };
  },
});

export const logUsual = defineTool({
  name: "log_usual",
  description:
    "Log a usual with one call: inserts its meal (macros and Daily Dozen servings included) and logs its tracker entries. Pass id or label. eatenAt defaults to now. For a variation (oat milk instead of soy, no chia, raspberries instead of berries, more oats) pass items: the usual's items from list_usuals with the changes, swapped foods as search_foods keys with grams. Totals and servings are recomputed from them.",
  input: z.object({
    id: uuid.optional(),
    label: z.string().optional(),
    eatenAt: isoDateTime.optional(),
    items: z.array(mealItemInput).optional().describe("Replaces the usual's items for this one log"),
    description: z.string().optional().describe("Overrides the logged description; built from the items when they change"),
    source: sourceInput,
  }),
  async run(i, ctx: ToolContext) {
    if (!i.id && !i.label) throw new ToolError("Pass id or label", 422);
    const u = await db.query.mealPresets.findFirst({
      where: and(eq(schema.mealPresets.archived, false), i.id ? eq(schema.mealPresets.id, i.id) : ilike(schema.mealPresets.label, i.label!)),
    });
    if (!u) throw new ToolError("Usual not found", 404);
    const source = i.source ?? (ctx.channel === "app" ? "manual" : "agent");
    const at = parseWhen(i.eatenAt);
    let meal: typeof schema.meals.$inferSelect | null = null;
    if (u.description || i.items?.length) {
      // A variation: recompute everything from the adjusted items
      const v = i.items?.length
        ? ((await resolveItems({ items: i.items })) as { items: ItemIn[]; calories?: number; proteinG?: number; carbsG?: number; fatG?: number; fiberG?: number; dozen?: Record<string, number> })
        : null;
      const names = v ? v.items.map((x) => `${x.quantity && x.unit === "g" ? `${x.quantity} g ` : ""}${x.name.replace(/\s*\(.*\)$/, "").toLowerCase()}`) : [];
      [meal] = await db
        .insert(schema.meals)
        .values({
          eatenAt: at,
          name: u.mealName,
          description: i.description ?? (v ? `${u.label}: ${names.join(", ")}` : u.description!),
          items: v ? v.items : u.items,
          calories: v ? v.calories : u.calories,
          proteinG: v ? v.proteinG : u.proteinG,
          carbsG: v ? v.carbsG : u.carbsG,
          fatG: v ? v.fatG : u.fatG,
          fiberG: v ? v.fiberG : u.fiberG,
          dozen: v ? v.dozen : u.dozen,
          source,
        })
        .returning();
      if (!v) {
        const foodIds = ((u.items ?? []) as { foodId?: string }[]).map((x) => x.foodId).filter((x): x is string => !!x);
        await countFoodUse(foodIds);
      }
    }
    const entries = [];
    for (const e of (u.entries ?? []) as z.infer<typeof entryInput>[]) {
      entries.push(await logEntry.run({ tracker: e.tracker, value: e.value, note: e.note, at: at.toISOString(), source }, ctx));
    }
    await db
      .update(schema.mealPresets)
      .set({ useCount: sql`${schema.mealPresets.useCount} + 1`, lastUsedAt: new Date() })
      .where(eq(schema.mealPresets.id, u.id));
    return { usual: u.label, meal: meal ? { ...meal, raw: undefined } : null, entries };
  },
});

export default [
  searchFoods,
  saveFood,
  deleteFood,
  logFood,
  getNutritionTargetsTool,
  saveNutritionTargets,
  listUsuals,
  saveUsual,
  deleteUsual,
  logUsual,
];
