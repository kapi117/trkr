**This is not medical advice.** It is a research summary for one healthy adult on a vegan or near-vegan diet. Check doses and interactions with a doctor or pharmacist, especially if you have a condition or take medication. Assumes UK latitude (Europe/London) and ~75 kg.

## Recommendation tiers

| Tier | Items | Principle |
|---|---|---|
| **Take** (start now) | B12, vitamin D3 (Oct-Mar), algae EPA/DHA, creatine, iodine | Strong or well-reasoned for a vegan lifter, cheap, low risk |
| **Consider after bloodwork** | Iron, zinc, magnesium, choline, year-round D | Take only if a marker, intake log or symptom says so |
| **Skip** | NMN/NR, ashwagandha, K2 (as a default), most "longevity stack" extras | Weak human evidence, short trials, or real safety signals |

Seed data for the app is in `data/seed/supplements.json` (take tier active, bloodwork tier inactive).

## Take

| Supplement | Dose | Timing | Evidence | Who needs it | Risks | Verify |
|---|---|---|---|---|---|---|
| **B12** (cyanocobalamin) | 50 mcg daily **or** 2000 mcg weekly (Greger's regimen, [source](https://nutritionfacts.org/optimum-nutrient-recommendations/)) | Morning, empty stomach (chewable/sublingual fine) | Strong. Vegans have no reliable unfortified source ([NIH ODS](https://ods.od.nih.gov/factsheets/VitaminB12-HealthProfessional/)). Deficiency is common in unsupplemented vegans | Every vegan, no exceptions | Very low. No UL, excess is excreted | Serum B12 plus **MMA** (high MMA = functional deficiency) or holoTC, homocysteine. Test at 3 months, then yearly |
| **Vitamin D3** (vegan, lichen) | 2000 IU/day | With a fat-containing meal | Strong for deficiency, weak for disease prevention in replete adults. [VITAL](https://pubmed.ncbi.nlm.nih.gov/31733345/) found no CVD or cancer-incidence benefit at 2000 IU, possible cancer-mortality signal | Everyone in the UK from October to March. Year-round only if tests say so | UL 4000 IU/day. Hypercalcaemia only at very high doses | **25(OH)D** in late winter. Target ~75-125 nmol/L (30-50 ng/mL). Under 50 nmol/L low, under 25 deficient |
| **Algae EPA+DHA** | 250-500 mg combined EPA+DHA (take ~500 mg) | With a meal | Moderate. Algae oil raises the omega-3 index in vegans (a 243 mg/day study went 3.1% to 4.8%, [summary](https://www.nutraingredients.com/Article/2014/03/24/Vegans-respond-robustly-to-algal-derived-omega-3-fatty-acid-supplement/)). Greger recommends 250 mg ([source](https://nutritionfacts.org/optimum-nutrient-recommendations/)). Hard-outcome benefit is modest ([VITAL](https://pubmed.ncbi.nlm.nih.gov/31733345/): fewer heart attacks, no change in total CVD) | Vegans (ALA to EPA/DHA conversion is poor). Higher value if you want brain support | Low. Fishy burps, mild GI. Very high doses (>3 g) raise bleeding or AF concerns | **Omega-3 index** (dried blood spot). Aim for ~8% and above (Harris' proposed target range 8-12%, reference knowledge, not re-verified here). Optional, one test |
| **Creatine monohydrate** | 3-5 g/day (take 5 g). No loading | Any time, with food or fluid | Strong. [ISSN 2017](https://jissn.biomedcentral.com/articles/10.1186/s12970-017-0173-z): safe and the most effective legal ergogenic aid. Cognition: small memory effect (a 24-trial meta-analysis, [summary](https://gwern.net/creatine)), biggest under sleep loss. Vegans/vegetarians start with lower muscle stores | Lifters. Vegans likely gain more | Water weight (1-2 kg). Raises creatinine without kidney harm. Mild GI upset if taken in large single doses | Creatinine/eGFR can look worse: use **cystatin C** for a true kidney read |
| **Iodine** | 150 mcg/day (potassium iodide) | With a meal | Moderate. Vegans have the lowest intakes ([Nutrients 2020 review](https://www.mdpi.com/2072-6643/12/6/1606)). Thyroid function depends on it | Vegans who do not use iodised salt or eat sea vegetables reliably | Excess (UL 1100 mcg) can cause thyroid dysfunction. Avoid kelp tablets, their iodine content varies wildly | **TSH** once at baseline (and if symptoms). Free T4 if TSH is off |

## Consider after bloodwork

| Supplement | Dose | Timing | Evidence | Trigger | Risks | Verify |
|---|---|---|---|---|---|---|
| **Iron** | 18 mg elemental, alternate days | Morning, away from tea/coffee, with vitamin C | Strong if truly deficient, harmful if not | Ferritin low (below ~30 ug/L), low Hb/MCV, fatigue, falling run performance | Constipation, iron overload in people with haemochromatosis | **Ferritin**, Hb, MCV, transferrin saturation. Retest at 8-12 weeks. Never blind |
| **Zinc** | 8-15 mg | Evening, with food | Moderate. Phytates reduce absorption, vegetarian needs may run higher ([ODS zinc](https://ods.od.nih.gov/factsheets/Zinc-HealthProfessional/)) | Low intake of seeds, legumes, tofu, or low serum zinc | Over 25 mg/day long-term depletes copper. Nausea on an empty stomach | Serum zinc (imperfect), with copper if supplementing >3 months |
| **Magnesium** (glycinate or citrate) | 200-400 mg elemental | Evening | Weak. A 2021 meta-analysis of 3 small trials found ~17 min faster sleep onset, low certainty ([review](https://pubmed.ncbi.nlm.nih.gov/35184264/)) | Poor sleep, cramps, low dietary intake | Loose stools. Caution in kidney disease | Serum Mg is insensitive. Judge by symptoms and a 4-week trial |
| **Choline** | 250 mg (food first) | With a meal | Weak to moderate. AI 550 mg/day men, vegan diets often 250-350 mg ([VeganHealth](https://veganhealth.org/choline)) | Diet log shows persistent shortfall (little soy, quinoa, broccoli, peanuts) | Fishy odour, hypotension at high doses | No standard marker. Track dietary intake |
| **Vitamin D year-round** | 1000-2000 IU | With fat | See above | 25(OH)D below ~75 nmol/L in late summer, or low outdoor time | See above | 25(OH)D at the end of summer |

## Skip (and why)

| Item | Why |
|---|---|
| **NMN / NR** | Raises NAD+, but a 2024 meta-analysis of 8 RCTs (342 adults) found no effect on glucose or lipids ([source](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11557618/)). No human longevity or hard-outcome data. Trials last 2-12 weeks. Expensive |
| **Ashwagandha** | Small-trial evidence for stress and anxiety but low certainty. Case reports of liver injury, and a Dutch pharmacovigilance signal in 2023, with Denmark advising against it ([overview](https://www.merckmanuals.com/professional/special-subjects/dietary-supplements/ashwagandha)). Risk is not worth a modest, uncertain gain |
| **Vitamin K2 (MK-7)** | One 3-year bone trial in postmenopausal women, and ongoing trials on calcification (e.g. [InterVitaminK](https://clinicaltrials.gov/study/NCT05259046)). No reliable marker and no proven benefit in your group. Revisit if results land, or if you take far more than 2000 IU D |
| **Multivitamin shotgun, "longevity" stacks** | Johnson's stack is 40+ compounds, taken in a personal protocol that he changes often, and the lists online are third-party and inconsistent ([example](https://nutrola.app/en/blog/what-supplements-does-bryan-johnson-take)). It is a self-experiment under constant testing, not a validated template |
| **BCAAs, pre-workout, "testosterone boosters"** | Redundant with adequate protein, or unproven |
| **Whey** | Not vegan. Use pea/soy protein, as a food (see [nutrition.md](nutrition.md)) |

## What Johnson and Huberman push

| Item | Verdict for you |
|---|---|
| Creatine | Agree. Also strong evidence |
| Omega-3 (Johnson ~800 mg EPA/DHA/DPA, third-party figure) | Agree, algae oil, 500 mg is enough |
| Vitamin D3 (Johnson ~2000 IU) | Agree, seasonal in the UK |
| Magnesium (Huberman: threonate or glycinate for sleep) | Optional, weak evidence. Threonate has mostly animal data |
| Ashwagandha (Huberman has promoted it) | Skip, see above |
| NMN/NAD+, spermidine, many polyphenol extracts | Skip, thin human data |
| Rapamycin, metformin, other drugs | Outside scope. Doctor-only, not supplements |

## Bloodwork panel (one test, then yearly)

| Marker | Why | Aim |
|---|---|---|
| B12 + MMA (+ homocysteine) | Confirms the B12 dose works | MMA in range, homocysteine under ~10 umol/L |
| 25(OH)D | Seasonal D dosing | ~75-125 nmol/L |
| Ferritin, Hb, MCV, transferrin sat | Iron status | Ferritin ~50+ ug/L suits a runner/climber (low-normal is common cutoff, not an optimum) |
| TSH | Iodine and thyroid | In lab range |
| Omega-3 index (optional) | Confirms EPA/DHA dose | ~8%+ |
| Zinc, magnesium (optional) | Imperfect but cheap | In range |
| Creatinine + cystatin C | Creatine users | Cystatin C normal |
| ApoB, HbA1c, hsCRP, lipids | Longevity baseline | Per lab ranges, ApoB as low as comfortably possible |

Log results as metrics in the app: `b12`, `mma`, `vitamin_d`, `omega3_index`, `ferritin`, `tsh`, `apob`.
