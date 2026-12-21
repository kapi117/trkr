import type { DozenKey } from "@/lib/dozen";

// Food lookup: the user's own foods (database), a built-in list of whole foods, and Open Food
// Facts (https://world.openfoodfacts.org, open data, ODbL) for packaged products.
// Everything is per 100 g; a logged amount scales it. Daily Dozen servings per 100 g come
// from the whole-food list or, for products, a cautious guess from Open Food Facts categories.

export type Per100 = {
  kcal: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  fiberG: number | null;
  sugarG?: number | null;
  saltG?: number | null;
};

export type FoodHit = Per100 & {
  /** Stable reference for logging: a foods uuid, "off:<barcode>" or "gen:<slug>" */
  key: string;
  source: "custom" | "generic" | "off";
  barcode: string | null;
  name: string;
  brand: string | null;
  servingG: number | null;
  servingLabel: string | null;
  dozen: Partial<Record<DozenKey, number>>;
  /** True when it is already in the user's foods */
  saved: boolean;
  useCount: number;
};

export type Macros = { calories: number | null; proteinG: number | null; carbsG: number | null; fatG: number | null; fiberG: number | null };

const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Macros and Daily Dozen servings for an amount in grams. */
export function scaleFood(f: Per100 & { dozen: Partial<Record<string, number>> }, grams: number) {
  const k = grams / 100;
  const s = (v: number | null | undefined) => (v == null ? null : r1(v * k));
  const dozen: Record<string, number> = {};
  for (const [key, v] of Object.entries(f.dozen ?? {})) {
    if (typeof v === "number" && v > 0) dozen[key] = r2(v * k);
  }
  return {
    calories: f.kcal == null ? null : Math.round(f.kcal * k),
    proteinG: s(f.proteinG),
    carbsG: s(f.carbsG),
    fatG: s(f.fatG),
    fiberG: s(f.fiberG),
    dozen,
  };
}

/** Sum of item macros; a total stays null only when no item has that value. */
export function sumMacros(items: Partial<Macros>[]): Macros {
  const add = (key: keyof Macros) => {
    const vals = items.map((i) => i[key]).filter((v): v is number => typeof v === "number");
    return vals.length ? r1(vals.reduce((a, b) => a + b, 0)) : null;
  };
  const calories = add("calories");
  return { calories: calories == null ? null : Math.round(calories), proteinG: add("proteinG"), carbsG: add("carbsG"), fatG: add("fatG"), fiberG: add("fiberG") };
}

export function sumDozen(parts: Partial<Record<string, number>>[]) {
  const out: Record<string, number> = {};
  for (const p of parts) {
    for (const [k, v] of Object.entries(p ?? {})) if (typeof v === "number" && v) out[k] = r2((out[k] ?? 0) + v);
  }
  return out;
}

// ---------- Whole foods ----------

type Generic = [slug: string, name: string, kcal: number, p: number, c: number, f: number, fib: number, servingG: number, servingLabel: string, dozen?: Partial<Record<DozenKey, number>>];

// Per 100 g, rounded from USDA FoodData Central. Dozen servings per 100 g follow the
// Daily Dozen serving sizes in src/lib/dozen.ts (e.g. ½ cup cooked beans is about 90 g).
const GENERIC: Generic[] = [
  ["rolled-oats", "Rolled oats (dry)", 379, 13.2, 67.7, 6.5, 10.1, 40, "bowl, dry", { whole_grains: 5 }],
  ["ground-flaxseed", "Ground flaxseed", 534, 18.3, 28.9, 42.2, 27.3, 7, "1 tbsp", { flaxseeds: 14 }],
  ["chia-seeds", "Chia seeds", 486, 16.5, 42.1, 30.7, 34.4, 12, "1 tbsp", { nuts_seeds: 3.3 }],
  ["walnuts", "Walnuts", 654, 15.2, 13.7, 65.2, 6.7, 30, "handful", { nuts_seeds: 3.3 }],
  ["almonds", "Almonds", 579, 21.2, 21.6, 49.9, 12.5, 30, "handful", { nuts_seeds: 3.3 }],
  ["pumpkin-seeds", "Pumpkin seeds", 559, 30.2, 10.7, 49, 6, 30, "handful", { nuts_seeds: 3.3 }],
  ["hemp-seeds", "Hemp seeds", 553, 31.6, 8.7, 48.8, 4, 30, "3 tbsp", { nuts_seeds: 3.3 }],
  ["peanut-butter", "Peanut butter", 588, 25, 20, 50, 6, 32, "2 tbsp", { nuts_seeds: 3.1 }],
  ["blueberries", "Blueberries (fresh or frozen)", 57, 0.7, 14.5, 0.3, 2.4, 75, "½ cup", { berries: 1.33 }],
  ["raspberries", "Raspberries", 52, 1.2, 11.9, 0.7, 6.5, 62, "½ cup", { berries: 1.6 }],
  ["strawberries", "Strawberries", 32, 0.7, 7.7, 0.3, 2, 75, "½ cup", { berries: 1.33 }],
  ["mixed-berries", "Mixed berries (frozen)", 48, 0.8, 11, 0.3, 3.5, 75, "½ cup", { berries: 1.33 }],
  ["banana", "Banana", 89, 1.1, 22.8, 0.3, 2.6, 120, "1 medium", { other_fruits: 0.83 }],
  ["apple", "Apple", 52, 0.3, 13.8, 0.2, 2.4, 180, "1 medium", { other_fruits: 0.56 }],
  ["orange", "Orange", 47, 0.9, 11.8, 0.1, 2.4, 130, "1 medium", { other_fruits: 0.77 }],
  ["pear", "Pear", 57, 0.4, 15.2, 0.1, 3.1, 180, "1 medium", { other_fruits: 0.56 }],
  ["kiwi", "Kiwi", 61, 1.1, 14.7, 0.5, 3, 75, "1 fruit", { other_fruits: 1.33 }],
  ["plum", "Plum", 46, 0.7, 11.4, 0.3, 1.4, 65, "1 plum", { other_fruits: 0.83 }],
  ["mango", "Mango", 60, 0.8, 15, 0.4, 1.6, 165, "1 cup", { other_fruits: 0.6 }],
  ["dates", "Dates (Medjool)", 277, 1.8, 75, 0.2, 6.7, 24, "1 date", { other_fruits: 2.5 }],
  ["avocado", "Avocado", 160, 2, 8.5, 14.7, 6.7, 75, "½ avocado", { other_fruits: 1.33 }],
  ["chickpeas", "Chickpeas (cooked or canned, drained)", 164, 8.9, 27.4, 2.6, 7.6, 90, "½ cup", { beans: 1.1 }],
  ["lentils-cooked", "Lentils (cooked)", 116, 9, 20.1, 0.4, 7.9, 100, "½ cup", { beans: 1 }],
  ["red-lentils-dry", "Red lentils (dry)", 358, 24.6, 63.1, 2.2, 10.8, 50, "portion, dry", { beans: 2.5 }],
  ["black-beans", "Black beans (cooked or canned, drained)", 132, 8.9, 23.7, 0.5, 8.7, 86, "½ cup", { beans: 1.15 }],
  ["kidney-beans", "Kidney beans (cooked or canned, drained)", 127, 8.7, 22.8, 0.5, 6.4, 90, "½ cup", { beans: 1.1 }],
  ["edamame", "Edamame", 121, 11.9, 8.9, 5.2, 5.2, 75, "½ cup", { beans: 1.33 }],
  ["tofu-firm", "Tofu (firm)", 144, 17.3, 2.8, 8.7, 2.3, 100, "100 g", { beans: 0.8 }],
  ["tempeh", "Tempeh", 192, 20.3, 7.6, 10.8, 5, 100, "100 g", { beans: 1.2 }],
  ["hummus", "Hummus", 166, 7.9, 14.3, 9.6, 6, 60, "¼ cup", { beans: 1.67 }],
  ["green-peas", "Green peas (frozen)", 81, 5.4, 14.5, 0.4, 5.1, 80, "½ cup", { beans: 1.1 }],
  ["soy-milk-unsweetened", "Soy milk (unsweetened)", 33, 3.3, 0, 1.8, 0.6, 250, "1 glass", { beans: 0.4 }],
  ["oat-milk", "Oat milk", 46, 1, 6.6, 1.5, 0.8, 250, "1 glass"],
  ["broccoli", "Broccoli", 35, 2.4, 7.2, 0.4, 3.3, 78, "½ cup chopped", { cruciferous: 1.28 }],
  ["kale", "Kale", 35, 2.9, 4.4, 1.5, 4.1, 35, "½ cup chopped", { cruciferous: 2.9 }],
  ["cauliflower", "Cauliflower", 25, 1.9, 5, 0.3, 2, 55, "½ cup", { cruciferous: 1.8 }],
  ["cabbage", "Cabbage", 25, 1.3, 5.8, 0.1, 2.5, 45, "½ cup shredded", { cruciferous: 2.2 }],
  ["brussels-sprouts", "Brussels sprouts", 36, 2.6, 7.1, 0.5, 2.6, 78, "½ cup", { cruciferous: 1.28 }],
  ["rocket", "Rocket (arugula)", 25, 2.6, 3.7, 0.7, 1.6, 20, "1 cup", { greens: 5 }],
  ["spinach-raw", "Spinach (raw)", 23, 2.9, 3.6, 0.4, 2.2, 30, "1 cup", { greens: 3.33 }],
  ["spinach-cooked", "Spinach (cooked or frozen)", 23, 3, 3.8, 0.3, 2.4, 90, "½ cup", { greens: 1.1 }],
  ["salad-leaves", "Mixed salad leaves", 17, 1.2, 3.3, 0.3, 2.1, 30, "1 cup", { greens: 3.33 }],
  ["carrot", "Carrot", 41, 0.9, 9.6, 0.2, 2.8, 64, "½ cup chopped", { other_vegetables: 1.56 }],
  ["tomato", "Tomato", 18, 0.9, 3.9, 0.2, 1.2, 90, "½ cup", { other_vegetables: 1.1 }],
  ["bell-pepper", "Bell pepper", 31, 1, 6, 0.3, 2.1, 75, "½ cup", { other_vegetables: 1.33 }],
  ["onion", "Onion", 40, 1.1, 9.3, 0.1, 1.7, 80, "½ cup", { other_vegetables: 1.25 }],
  ["mushrooms", "Mushrooms", 22, 3.1, 3.3, 0.3, 1, 35, "½ cup", { other_vegetables: 2.85 }],
  ["courgette", "Courgette", 17, 1.2, 3.1, 0.3, 1, 90, "½ cup", { other_vegetables: 1.1 }],
  ["beetroot", "Beetroot (cooked)", 44, 1.7, 10, 0.2, 2, 85, "½ cup", { other_vegetables: 1.18 }],
  ["sweet-potato", "Sweet potato (baked)", 90, 2, 20.7, 0.2, 3.3, 100, "½ cup", { other_vegetables: 1 }],
  ["brown-rice-cooked", "Brown rice (cooked)", 123, 2.7, 25.6, 1, 1.6, 98, "½ cup", { whole_grains: 1 }],
  ["brown-rice-dry", "Brown or wholegrain rice (dry)", 367, 7.5, 76, 2.7, 3.6, 75, "portion, dry", { whole_grains: 3 }],
  ["quinoa-cooked", "Quinoa (cooked)", 120, 4.4, 21.3, 1.9, 2.8, 92, "½ cup", { whole_grains: 1.1 }],
  ["buckwheat-dry", "Buckwheat (dry)", 343, 13.3, 71.5, 3.4, 10, 60, "portion, dry", { whole_grains: 3 }],
  ["wholewheat-pasta-dry", "Wholewheat pasta (dry)", 352, 13.9, 75, 2.9, 9.2, 75, "portion, dry", { whole_grains: 3.5 }],
  ["wholemeal-bread", "Wholemeal bread", 247, 13, 41, 3.4, 7, 40, "1 slice", { whole_grains: 2.5 }],
  ["turmeric", "Turmeric (ground)", 312, 9.7, 67, 3.3, 22.7, 0.8, "¼ tsp", { herbs_spices: 125 }],
  ["ceylon-cinnamon", "Ceylon cinnamon", 247, 4, 81, 1.2, 53, 1.3, "½ tsp", { herbs_spices: 77 }],
  ["cacao-powder", "Cacao powder (unsweetened)", 228, 19.6, 57.9, 13.7, 37, 5, "1 tbsp"],
  ["nutritional-yeast", "Nutritional yeast", 400, 50, 33, 5, 20, 5, "1 tbsp"],
];

export const GENERIC_FOODS: FoodHit[] = GENERIC.map(([slug, name, kcal, proteinG, carbsG, fatG, fiberG, servingG, servingLabel, dozen]) => ({
  key: `gen:${slug}`,
  source: "generic",
  barcode: null,
  name,
  brand: null,
  kcal,
  proteinG,
  carbsG,
  fatG,
  fiberG,
  servingG,
  servingLabel,
  dozen: dozen ?? {},
  saved: false,
  useCount: 0,
}));

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

/** Whole foods whose name contains every word of the query. */
export function searchGeneric(query: string, limit = 8) {
  const words = norm(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return GENERIC_FOODS.filter((f) => {
    const n = norm(f.name);
    return words.every((w) => n.includes(w));
  }).slice(0, limit);
}

// ---------- Open Food Facts ----------

const OFF = "https://world.openfoodfacts.org";
const FIELDS = "code,product_name,product_name_en,generic_name,brands,nutriments,serving_quantity,serving_size,categories_tags";
// Open Food Facts asks every client to identify itself
const UA = "trkr/0.1 (personal health tracker)";
const cache = new Map<string, { at: number; value: FoodHit[] }>();
const TTL_MS = 10 * 60 * 1000;

type OffProduct = {
  code?: string;
  product_name?: string;
  product_name_en?: string;
  generic_name?: string;
  brands?: string;
  nutriments?: Record<string, number | string | undefined>;
  serving_quantity?: number | string;
  serving_size?: string;
  categories_tags?: string[];
};

const numOf = (v: unknown) => {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};

// Category tag (Open Food Facts taxonomy) to Daily Dozen servings per 100 g. Only clear
// whole-food categories; anything processed or mixed gets nothing rather than a wrong guess.
const DOZEN_BY_CATEGORY: [RegExp, Partial<Record<DozenKey, number>>][] = [
  [/^en:hummus/, { beans: 1.67 }],
  [/^en:tofu|^en:tempeh/, { beans: 0.9 }],
  [/^en:(chickpeas|lentils|beans|kidney-beans|black-beans|white-beans|canned-legumes|cooked-legumes)$/, { beans: 1.1 }],
  [/^en:(dried-berries|dried-cranberries|raisins)$/, { berries: 2.5 }],
  [/^en:(blueberries|raspberries|strawberries|blackberries|frozen-berries|berries|frozen-red-fruits)$/, { berries: 1.33 }],
  [/^en:(ground-flaxseeds|flaxseeds|linseeds)$/, { flaxseeds: 14 }],
  [/^en:(nut-butters|peanut-butters|almond-butters)$/, { nuts_seeds: 3.1 }],
  [/^en:(nuts|walnuts|almonds|cashew-nuts|hazelnuts|peanuts|seeds|pumpkin-seeds|sunflower-seeds|chia-seeds|hemp-seeds)$/, { nuts_seeds: 3.3 }],
  [/^en:(oat-flakes|rolled-oats|porridge-oats|oatmeals)$/, { whole_grains: 5 }],
  [/^en:(wholemeal-breads|whole-grain-breads|rye-breads)$/, { whole_grains: 2.5 }],
  [/^en:(whole-wheat-pastas|wholewheat-pastas|brown-rices|wholegrain-rices|quinoa|buckwheat)$/, { whole_grains: 3 }],
  [/^en:(broccoli|kale|cabbages|cauliflowers|brussels-sprouts)$/, { cruciferous: 2 }],
  [/^en:(spinachs|spinach|lettuces|salads|leaf-salads|rockets)$/, { greens: 3.33 }],
];

function guessDozen(tags: string[] = []) {
  for (const [re, d] of DOZEN_BY_CATEGORY) if (tags.some((t) => re.test(t))) return d;
  return {};
}

function fromOff(p: OffProduct): FoodHit | null {
  const n = p.nutriments ?? {};
  const name = (p.product_name || p.product_name_en || p.generic_name || "").trim();
  if (!p.code || !name) return null;
  const kj = numOf(n["energy-kj_100g"]) ?? numOf(n["energy_100g"]);
  const kcal = numOf(n["energy-kcal_100g"]) ?? (kj != null ? Math.round(kj / 4.184) : null);
  const servingG = numOf(p.serving_quantity);
  return {
    key: `off:${p.code}`,
    source: "off",
    barcode: p.code,
    name,
    brand: p.brands?.split(",")[0]?.trim() || null,
    kcal,
    proteinG: numOf(n["proteins_100g"]),
    carbsG: numOf(n["carbohydrates_100g"]),
    fatG: numOf(n["fat_100g"]),
    fiberG: numOf(n["fiber_100g"]),
    sugarG: numOf(n["sugars_100g"]),
    saltG: numOf(n["salt_100g"]),
    servingG: servingG && servingG > 0 ? servingG : null,
    servingLabel: p.serving_size?.trim() || null,
    dozen: guessDozen(p.categories_tags),
    saved: false,
    useCount: 0,
  };
}

async function offFetch(url: string) {
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(7000) });
  if (!res.ok) throw new Error(res.status === 429 || res.status >= 500 ? "Open Food Facts is busy, try again in a minute" : `Open Food Facts returned ${res.status}`);
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    // The search endpoint answers rate limiting with an HTML page
    throw new Error("Open Food Facts is busy, try again in a minute");
  }
}

/** Packaged products by text, most scanned first. Cached for ten minutes. */
export async function searchOff(query: string, limit = 12): Promise<FoodHit[]> {
  const q = query.trim();
  const ck = `${q.toLowerCase()}|${limit}`;
  const hit = cache.get(ck);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const url = `${OFF}/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page_size=${limit}&sort_by=unique_scans_n&fields=${FIELDS}`;
  let products: OffProduct[];
  try {
    products = ((await offFetch(url)) as { products?: OffProduct[] }).products ?? [];
  } catch (e) {
    // The classic search is rate limited to a few calls a minute; the newer search service
    // ranks less well (no popularity) but is rarely busy
    const alt = (await offFetch(`https://search.openfoodfacts.org/search?q=${encodeURIComponent(q)}&page_size=${limit}&fields=${FIELDS}`).catch(() => {
      throw e;
    })) as { hits?: (OffProduct & { brands?: string | string[] })[] };
    products = (alt.hits ?? []).map((h) => ({ ...h, brands: Array.isArray(h.brands) ? h.brands.join(", ") : h.brands }));
  }
  const value = products.map(fromOff).filter((x): x is FoodHit => !!x && x.kcal != null);
  cache.set(ck, { at: Date.now(), value });
  return value;
}

/** One product by barcode, or null when Open Food Facts does not know it. */
export async function offByBarcode(barcode: string): Promise<FoodHit | null> {
  const data = (await offFetch(`${OFF}/api/v2/product/${encodeURIComponent(barcode)}.json?fields=${FIELDS}`)) as {
    status?: number;
    product?: OffProduct;
  };
  if (!data.product || data.status === 0) return null;
  return fromOff({ code: barcode, ...data.product });
}
