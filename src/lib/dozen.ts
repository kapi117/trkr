// Dr. Michael Greger's Daily Dozen (NutritionFacts.org). Servings per day.
export const DOZEN = [
  { key: "beans", label: "Beans", target: 3, serving: "½ cup cooked beans/lentils, ¼ cup hummus" },
  { key: "berries", label: "Berries", target: 1, serving: "½ cup fresh/frozen, ¼ cup dried" },
  { key: "other_fruits", label: "Other fruits", target: 3, serving: "1 medium fruit, 1 cup cut fruit" },
  { key: "cruciferous", label: "Cruciferous", target: 1, serving: "½ cup chopped broccoli, kale, cabbage..." },
  { key: "greens", label: "Greens", target: 2, serving: "1 cup raw, ½ cup cooked" },
  { key: "other_vegetables", label: "Other vegetables", target: 2, serving: "½ cup non-leafy vegetables" },
  { key: "flaxseeds", label: "Flaxseeds", target: 1, serving: "1 tbsp ground" },
  { key: "nuts_seeds", label: "Nuts & seeds", target: 1, serving: "¼ cup nuts, 2 tbsp nut butter" },
  { key: "herbs_spices", label: "Herbs & spices", target: 1, serving: "¼ tsp turmeric, plus any others" },
  { key: "whole_grains", label: "Whole grains", target: 3, serving: "½ cup cooked grains, 1 slice bread" },
  { key: "beverages", label: "Beverages", target: 5, serving: "1 glass (water, tea, coffee)" },
  { key: "exercise", label: "Exercise", target: 1, serving: "90 min moderate or 40 min vigorous" },
] as const;

export type DozenKey = (typeof DOZEN)[number]["key"];
export const DOZEN_KEYS = DOZEN.map((d) => d.key) as [DozenKey, ...DozenKey[]];
