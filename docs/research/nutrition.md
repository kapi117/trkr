# Nutrition: Daily Dozen for a plant-based lifter

Assumptions: vegan or near-vegan, ~75 kg bodyweight (rescale everything to your real weight), trains ~7 h/week, UK. Not medical advice.

## Daily Dozen (keys match `src/lib/dozen.ts`)

Source: [Dr. Greger's Daily Dozen](https://nutritionfacts.org/daily-dozen/). It is a checklist of foods to include, not a diet. It covers food, not B12, iodine or EPA/DHA, so see [supplements.md](supplements.md).

| Key | Servings/day | One serving | Why it earns a slot | Protein/serving |
|---|---|---|---|---|
| `beans` | 3 | ½ cup cooked beans/lentils, ¼ cup hummus | Protein, fibre, iron, zinc, slow carbs. Most consistent longevity food in dietary cohorts | ~7 g |
| `berries` | 1 | ½ cup fresh/frozen, ¼ cup dried | Polyphenols, vitamin C (helps iron absorption) | ~0.5 g |
| `other_fruits` | 3 | 1 medium fruit, 1 cup cut | Fibre, potassium, easy carbs around training | ~1 g |
| `cruciferous` | 1 | ½ cup chopped broccoli, kale, cabbage | Sulforaphane, fibre, some calcium | ~2 g |
| `greens` | 2 | 1 cup raw, ½ cup cooked | Nitrates (blood pressure, endurance), folate, calcium, magnesium | ~1-2 g |
| `other_vegetables` | 2 | ½ cup non-leafy | Variety of carotenoids and fibre | ~1 g |
| `flaxseeds` | 1 | 1 tbsp ground | ALA omega-3 (poor conversion to EPA/DHA), lignans | ~1.5 g |
| `nuts_seeds` | 1 | ¼ cup nuts, 2 tbsp nut butter | Unsaturated fat, zinc, magnesium, some protein. Pumpkin seeds are the best for zinc | ~5-8 g |
| `herbs_spices` | 1 | ¼ tsp turmeric, plus any others | Polyphenols. Evidence is mostly mechanistic, cheap to do | ~0 g |
| `whole_grains` | 3 | ½ cup cooked, 1 slice bread | Fibre, B vitamins, training carbs | ~3-4 g |
| `beverages` | 5 | 1 glass (water, tea, coffee) | Hydration, green tea and hibiscus. Greger's target is 60 oz | 0 g |
| `exercise` | 1 | 90 min moderate or 40 min vigorous | Greger's daily activity target | n/a |

Notes
- Minimum servings give only ~50-60 g protein. Anything beyond that must come from deliberate protein foods (see below).
- `exercise`: Greger's bar is high on a daily basis. Your plan averages ~60 min/day and mixes intensities. Treat it as met on days with a hard session plus the commute. Do not chase it on rest days.
- Whole-food Daily Dozen is high fibre (50+ g/day). Increase beans and grains gradually and drink water if bloating appears.

## Protein targets

| Item | Target | Basis |
|---|---|---|
| Daily protein | **1.6-2.2 g/kg** (120-165 g at 75 kg). Aim ~1.8 g/kg = **135 g** | Gains plateau around 1.6 g/kg on average ([Morton 2018 meta-analysis](https://bjsm.bmj.com/content/52/6/376.abstract)). Go to the upper band because plant proteins are less digestible and leucine-poor. ISSN gives 1.4-2.0 g/kg for trained people ([Jäger 2017](https://jissn.biomedcentral.com/articles/10.1186/s12970-017-0177-8)) |
| Per meal | **~0.4 g/kg = ~30 g**, 4 feedings | Per ISSN, ~0.25-0.4 g/kg per feeding maximises muscle protein synthesis. Spreading matters less than the daily total |
| Leucine | **2.5-3 g per main meal** | Threshold-ish for stimulating synthesis. Soy and pea protein are ~7-8% leucine (whey ~11%), so ~30-35 g plant protein is needed per feeding |
| Post-training | 30 g protein within a few hours | Window is wide. Total daily intake matters far more than timing |
| Creatine | 5 g/day | See [supplements.md](supplements.md) |

Plant vs animal: in trials that matched protein, soy gave similar strength and lean mass gains to whey ([Messina 2018 meta-analysis](https://repository.essex.ac.uk/22103/), 9 trials). A larger pooled analysis suggests a slight edge for animal protein on lean mass but not strength (secondary summary, unverified). The practical answer: hit the gram target, use soy and mixed sources, and add 10-20% margin.

## How to hit 135 g on the Daily Dozen

| Fill | Typical protein | Leucine note |
|---|---|---|
| Tofu, firm, 150 g | ~15-20 g | Soy, high quality |
| Tempeh, 100 g | ~19 g | Soy, fermented |
| Seitan, 100 g | ~25 g | Low in lysine, pair with beans |
| Soy milk (unsweetened, fortified), 250 ml | ~7-8 g | Also calcium, iodine, B12 if fortified |
| Edamame, 1 cup shelled | ~17 g | |
| Lentils, 1 cup cooked | ~18 g | Counts as 2 bean servings |
| Pea or soy protein powder, 1 scoop | ~20-25 g | Cheapest, easiest way to close a gap |
| Pumpkin seeds, ¼ cup | ~10 g | Counts as nuts and seeds, plus zinc |
| Peanut butter, 2 tbsp | ~7 g | Counts as nuts and seeds |

Rule of thumb: Daily Dozen base (~55 g) + 2 soy/tempeh/seitan meals (~50 g) + 1 shake (~25 g) + extra beans (~15 g) = ~145 g. Values are approximate, ±10%.

## Practical day examples

Protein totals are rounded. Servings are Daily Dozen servings.

**Day A: strength day (~145 g)**
- Breakfast: ½ cup dry oats (whole_grains 1) cooked in 1 cup soy milk, 1 scoop pea/soy protein, 1 tbsp ground flax (flaxseeds 1), ½ cup blueberries (berries 1), ¼ cup walnuts (nuts_seeds 1). ~42 g.
- Lunch: 1 cup lentils (beans 2) over 1 cup brown rice (whole_grains 2), ½ cup roasted broccoli (cruciferous 1), 1 cup spinach (greens 1), turmeric and cumin (herbs_spices 1). ~33 g.
- Post-gym: shake with 1 scoop protein, banana, 1 cup soy milk (other_fruits 1). ~32 g.
- Dinner: 100 g tempeh stir-fry with ½ cup cooked kale (greens 1), peppers (other_vegetables 1), carrot (other_vegetables 1), 1 cup quinoa (whole_grains 2), ½ cup chickpeas (beans 1). ~37 g.
- Add: 2 pieces of fruit (other_fruits 2), 5 glasses of fluid.

**Day B: office day, low prep (~110 g, add a shake to reach target)**
- Breakfast: 2 slices wholegrain toast (whole_grains 2) with 2 tbsp peanut butter (nuts_seeds 1) and sliced banana, glass of soy milk. ~24 g.
- Lunch: bean and veg wrap or a tin of three-bean salad (beans 1.5), mixed leaves (greens 1), tomato, cucumber (other_vegetables 1), hummus ¼ cup (beans 1). ~25 g.
- Snack: soy yoghurt with ground flax and berries (flaxseeds 1, berries 1), edamame 1 cup. ~25 g.
- Dinner: 150 g tofu curry with spinach and cauliflower (greens 1, cruciferous 1), ½ cup brown rice (whole_grains 1), lentil dal (beans 0.5). ~35 g.
- Add 1 scoop protein (~25 g) to land at ~135 g.

**Day C: climbing day (~140 g)**
- Pre-session (90 min before): oats with soy milk and banana, 1 tbsp flax. ~15 g.
- Post: seitan and bean burrito bowl: 100 g seitan, ½ cup black beans (beans 1), rice (whole_grains 2), kale or romaine (greens 1), peppers (other_vegetables 1), salsa. ~50 g.
- Snack: protein shake + ¼ cup almonds (nuts_seeds 1). ~35 g.
- Dinner: pasta (whole-wheat lentil or chickpea pasta) with tomato sauce and 150 g tofu crumble, broccoli (cruciferous 1). ~40 g.

## Other nutrition points

- **Calories:** do not run a deficit while chasing muscle and VO2max. A mild surplus or maintenance supports training. Use the scale and your strength trend, not a calorie app.
- **Carbs:** around hard sessions (intervals, climbing, heavy legs) eat 30-60 g carbs beforehand if training fasted feels poor. Easy zone 2 is fine fasted.
- **Calcium:** 2 servings of greens plus fortified soy milk, tofu set with calcium, or fortified plant milks usually cover it.
- **Iron and zinc:** plant sources are less absorbed (vegetarian needs are commonly cited as up to 1.8x for iron). Eat vitamin C with meals, keep tea and coffee away from iron-rich meals, and check ferritin. See [supplements.md](supplements.md).
- **Choline:** soy foods, quinoa and broccoli help. See [choline](https://veganhealth.org/choline).
- **Alcohol:** the less the better. It worsens sleep, HRV and recovery. Johnson treats zero as the target, and there is no health reason to start drinking.
- **Caffeine:** fine for performance. Stop ~8-10 hours before bed to protect sleep.
- **Logging:** log food by Daily Dozen servings and an approximate protein number. Rough is fine, the point is the pattern and the protein gap.
