**This is not medical advice.** It is a research summary for one healthy adult on a vegan or near-vegan diet. Check doses and interactions with a doctor or pharmacist, especially if you have a condition or take medication. Assumes UK latitude (Europe/London) and ~75 kg. Fact-checked 2026-10-16 (NIH ODS read via web.archive.org mirror because ods.od.nih.gov returns 403).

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
| **B12** (cyanocobalamin) | 50 mcg daily **or** 2000 mcg weekly (Greger's regimen, [source](https://nutritionfacts.org/optimum-nutrient-recommendations/)) | Morning, empty stomach (chewable/sublingual fine) | Strong. Not naturally in plant foods; RDA 2.4 mcg, no UL ([NIH ODS](https://ods.od.nih.gov/factsheets/VitaminB12-HealthProfessional/)). Vegans show worse functional B12 markers (higher homocysteine, lower serum B12) than omnivores, better in supplement users ([Niklewicz 2024](https://pubmed.ncbi.nlm.nih.gov/39373282/)). 50 mcg/day sublingual matched 2000 mcg/week in an RCT of marginally deficient vegans/vegetarians ([Del Bo 2019](https://pubmed.ncbi.nlm.nih.gov/29499976/), n = 40) | Every vegan, no exceptions | Very low. No UL, excess is excreted | Serum B12 plus **MMA** (high MMA = functional deficiency) or holoTC, homocysteine. Test at 3 months, then yearly |
| **Vitamin D3** (vegan, lichen) | 2000 IU/day | With a fat-containing meal | Strong for deficiency, weak for disease prevention in replete adults. [VITAL](https://pubmed.ncbi.nlm.nih.gov/30415629/) (2000 IU, n = 25,871) found no CVD or cancer-incidence benefit; cancer death HR 0.83 (95% CI 0.67-1.02, not significant). Daily-dosing trials pooled: 12% lower cancer mortality ([Keller 2023](https://pubmed.ncbi.nlm.nih.gov/37004841/)). The 2024 [Endocrine Society guideline](https://pubmed.ncbi.nlm.nih.gov/38828931/) advises against routine testing and empiric high-dose use in healthy adults under 75. The NHS baseline is 400 IU (10 mcg) Oct-Mar | Everyone in the UK from October to March. Year-round only if tests say so | UL 4000 IU/day (NHS, EFSA, NIH). Hypercalcaemia only at very high doses. Above 125 nmol/L may carry adverse effects (NIH ODS) | **25(OH)D** in late winter. Aim 50-125 nmol/L (20-50 ng/mL): 50+ is sufficient, under 30 deficient (NIH ODS). A 75+ goal has no RCT backing (unverified benefit). 2000 IU is above the NHS 400 IU baseline but within the UL and equals the VITAL dose |
| **Algae EPA+DHA** | 250-500 mg combined EPA+DHA (take ~500 mg) | With a meal | Moderate. Algae oil raises the omega-3 index in vegans (254 mg/day for 4 months: 3.1% to 4.8%, n = 46, [Sarter 2015](https://pubmed.ncbi.nlm.nih.gov/24679552/)). Greger recommends 250 mg ([source](https://nutritionfacts.org/optimum-nutrient-recommendations/)). Hard-outcome benefit is modest ([VITAL](https://pubmed.ncbi.nlm.nih.gov/30415637/), 1 g/day fish oil: MI HR 0.72, total CVD HR 0.92 not significant). ISSN 2025 stand: supports endurance and CV function, sleep quality ([ISSN](https://pubmed.ncbi.nlm.nih.gov/39810703/)). Executive-function benefit emerges above ~500 mg/day in adults 40+ ([BMC Med 2024](https://pubmed.ncbi.nlm.nih.gov/38468309/)) | Vegans (ALA to EPA/DHA conversion is poor). Higher value if you want brain support | Low. Fishy burps, mild GI. Atrial fibrillation risk rises with dose: HR 1.12 at 1 g/day or less, 1.49 above 1 g/day ([Gencer 2021](https://pubmed.ncbi.nlm.nih.gov/34612056/)). 500 mg is below those doses | **Omega-3 index** (dried blood spot). Aim for ~8% and above (proposed target 8-12%; cohorts support under 4% as higher risk and over 8% as lower, [Harris 2017](https://pubmed.ncbi.nlm.nih.gov/28511049/); no RCT shows that targeting it helps). Optional, one test |
| **Creatine monohydrate** | 3-5 g/day (take 5 g). No loading | Any time, with food or fluid | Strong. [ISSN 2017](https://jissn.biomedcentral.com/articles/10.1186/s12970-017-0173-z): safe and the most effective legal ergogenic aid. Cognition: small memory effect, SMD 0.29 in 8 RCTs, driven by older adults (66-76 y: 0.88; young adults: ~0) ([Prokopidis 2023](https://pubmed.ncbi.nlm.nih.gov/35984306/)); 16 RCTs show memory, attention and processing-speed gains but no overall cognitive effect ([Xu 2024](https://pubmed.ncbi.nlm.nih.gov/39070254/)). Reduces sleep-deprivation cognitive decline at 0.2-0.35 g/kg single doses ([Nutrients 2026](https://pubmed.ncbi.nlm.nih.gov/42075005/), n = 29). Vegetarians have lower stores and raise them above omnivore levels with supplementation ([Kaviani 2020](https://pubmed.ncbi.nlm.nih.gov/32349356/)) | Lifters. Vegans likely gain more | Water weight (1-2 kg). Raises creatinine without kidney harm. Mild GI upset if taken in large single doses | Creatinine/eGFR can look worse: use **cystatin C** for a true kidney read |
| **Iodine** | 150 mcg/day (potassium iodide) | With a meal | Moderate. Vegans have the lowest intakes ([Nutrients 2020 review](https://www.mdpi.com/2072-6643/12/6/1606)); unfortified plant milks give very little, and a vegan EAT-Lancet style diet supplies ~54 mcg/day vs a 150 mcg target ([Nicol 2024](https://pubmed.ncbi.nlm.nih.gov/37622183/)). NHS: adults need 140 mcg/day ([NHS](https://www.nhs.uk/conditions/vitamins-and-minerals/iodine/)) | Vegans who do not use iodised salt or eat sea vegetables reliably | Excess can cause thyroid dysfunction. UL 600 mcg/day (EFSA, applies in the UK/EU; the US UL is 1100 mcg). NHS: 500 mcg/day or less is unlikely to harm. Avoid kelp tablets, seaweed iodine ranges 16 to 2,984 mcg/g (NIH ODS) | **TSH** once at baseline (and if symptoms). Free T4 if TSH is off |

## Consider after bloodwork

| Supplement | Dose | Timing | Evidence | Trigger | Risks | Verify |
|---|---|---|---|---|---|---|
| **Iron** | 40 mg elemental, alternate days (RCTs used 60-100 mg under clinician guidance, EFSA safe level 40 mg/day) | Morning, away from tea/coffee, with vitamin C | Strong if truly deficient, harmful if not. Alternate-day dosing absorbs better ([Stoffel 2017](https://pubmed.ncbi.nlm.nih.gov/29032957/)) and matched daily dosing on ferritin with fewer GI effects ([2023 RCT](https://pubmed.ncbi.nlm.nih.gov/38021373/)). Vegetarian iron requirement is 1.8x (NIH ODS) | Ferritin low (below ~30 ug/L), low Hb/MCV, fatigue, falling run performance | Constipation, iron overload in people with haemochromatosis | **Ferritin**, Hb, MCV, transferrin saturation. Retest at 8-12 weeks. Never blind |
| **Zinc** | 8-15 mg | Evening, with food | Moderate. Phytates reduce absorption and vegans have lower intakes and serum zinc ([ODS zinc](https://ods.od.nih.gov/factsheets/Zinc-HealthProfessional/)). The "up to 50% higher need" figure is an IOM estimate not found in the ODS page (unverified) | Low intake of seeds, legumes, tofu, or low serum zinc | Over 25 mg/day long-term depletes copper (NHS and EFSA ceiling 25 mg/day, US UL 40 mg). Nausea on an empty stomach | Serum zinc (imperfect), with copper if supplementing >3 months |
| **Magnesium** (glycinate or citrate) | 200-250 mg elemental (ceilings: EFSA 250, NIH 350, NHS 400) | Evening | Weak. A 2021 meta-analysis of 3 small trials in older adults with insomnia found ~17 min faster sleep onset, low to very low certainty ([review](https://pubmed.ncbi.nlm.nih.gov/33865376/)). A 2026 systematic review of 12 RCTs found inconsistent results, low certainty ([review](https://pubmed.ncbi.nlm.nih.gov/42661485/)). Huberman: 145 mg threonate or 200 mg bisglycinate ([Toolkit for Sleep](https://www.hubermanlab.com/newsletter/toolkit-for-sleep)). One 2024 RCT of Mg-L-threonate reported better sleep quality ([Sleep Med X](https://pubmed.ncbi.nlm.nih.gov/39252819/)) | Poor sleep, cramps, low dietary intake | Loose stools. Caution in kidney disease. Supplemental magnesium only counts toward the UL | Serum Mg is insensitive. Judge by symptoms and a 4-week trial |
| **Choline** | 250 mg (food first) | With a meal | Weak to moderate. AI 550 mg/day men, 425 mg women (NIH ODS); vegan diets often 250-350 mg ([VeganHealth](https://veganhealth.org/choline), secondary) | Diet log shows persistent shortfall (little soy, quinoa, broccoli, peanuts) | Fishy odour, hypotension at high doses | No standard marker. Track dietary intake |
| **Vitamin D year-round** | 1000-2000 IU | With fat | See above | 25(OH)D below ~50 nmol/L in late summer, or low outdoor time | See above | 25(OH)D at the end of summer |

## Skip (and why)

| Item | Why |
|---|---|
| **NMN / NR** | Raises NAD+, but a 2024 meta-analysis of 8 RCTs (342 adults) found no effect on glucose or lipids ([source](https://pubmed.ncbi.nlm.nih.gov/39531138/)), and a 2025 update of 12 studies (513 adults) agrees, flagging exaggerated benefits ([source](https://pubmed.ncbi.nlm.nih.gov/39116016/)). No human longevity or hard-outcome data. Trials last 2-12 weeks. Expensive |
| **Ashwagandha** | Meta-analyses of small RCTs show lower stress and anxiety scores ([2024, 9 RCTs](https://pubmed.ncbi.nlm.nih.gov/39348746/); [2024, 5 RCTs](https://pubmed.ncbi.nlm.nih.gov/39083548/)), with high heterogeneity and short follow-up. Liver injury case series from the US, Iceland and India, including deaths in people with existing liver disease ([2020](https://pubmed.ncbi.nlm.nih.gov/31991029/), [2023](https://pubmed.ncbi.nlm.nih.gov/37756041/)). Denmark banned it in 2023 ([trade report](https://www.foodnavigator.com/Article/2024/05/28/ashwagandha-concerns-branded-pure-horse-s-t-on-trend-herb-thrives-despite-authority-unease/); a Dutch pharmacovigilance signal is unverified). Risk is not worth a modest, uncertain gain |
| **Vitamin K2 (MK-7)** | One 3-year bone trial in postmenopausal women ([Knapen 2013](https://pubmed.ncbi.nlm.nih.gov/23525894/)), and an ongoing calcification trial with no posted results found ([InterVitaminK](https://clinicaltrials.gov/study/NCT05259046)). No reliable marker and no proven benefit in your group. Revisit if results land, or if you take far more than 2000 IU D |
| **Multivitamin shotgun, "longevity" stacks** | Johnson's stack is dozens of compounds (third-party counts range from ~50 to 100+, unverified), taken in a personal protocol that he changes often, and the lists online are inconsistent ([example](https://nutrola.app/en/blog/what-supplements-does-bryan-johnson-take)). It is a self-experiment under constant testing, not a validated template |
| **BCAAs, pre-workout, "testosterone boosters"** | Redundant with adequate protein, or unproven |
| **Whey** | Not vegan. Use pea/soy protein, as a food (see [nutrition.md](nutrition.md)) |

## What Johnson and Huberman push

| Item | Verdict for you |
|---|---|
| Creatine | Agree. Johnson: 5 g/day (+2.5 g in his Longevity Mix) per [Blueprint](https://protocol.bryanjohnson.com). Huberman's show notes list 5 g/day for cognition (his own higher intake is unverified) |
| Omega-3 (Johnson: 800 mg EPA/DHA per [Blueprint](https://protocol.bryanjohnson.com); Huberman has cited 1-2 g EPA) | Agree on algae oil. 500 mg is enough for status, and AF risk rises above 1 g/day |
| Vitamin D3 (Johnson: his own dose is (unverified); his protocol page lists 2000 IU in a postmenopausal-women section) | Agree on 2000 IU as a safe, VITAL-matched dose. Seasonal in the UK |
| Magnesium (Huberman: 145 mg threonate or 200 mg bisglycinate) | Optional, weak evidence. Human threonate data is one small 2024 RCT |
| Ashwagandha (Huberman has promoted it; dose unverified) | Skip, see above |
| NMN/NAD+, spermidine, many polyphenol extracts | Skip, thin human data |
| Rapamycin, metformin, other drugs | Outside scope. Doctor-only, not supplements |

## Bloodwork panel (one test, then yearly)

| Marker | Why | Aim |
|---|---|---|
| B12 + MMA (+ homocysteine) | Confirms the B12 dose works | MMA in range, homocysteine under ~10 umol/L |
| 25(OH)D | Seasonal D dosing | 50-125 nmol/L |
| Ferritin, Hb, MCV, transferrin sat | Iron status | Ferritin ~50+ ug/L suits a runner/climber (low-normal is common cutoff, not an optimum) |
| TSH | Iodine and thyroid | In lab range |
| Omega-3 index (optional) | Confirms EPA/DHA dose | ~8%+ |
| Zinc, magnesium (optional) | Imperfect but cheap | In range |
| Creatinine + cystatin C | Creatine users | Cystatin C normal |
| ApoB, HbA1c, hsCRP, lipids | Longevity baseline | Per lab ranges, ApoB as low as comfortably possible |

Log results as metrics in the app: `b12`, `mma`, `vitamin_d`, `omega3_index`, `ferritin`, `tsh`, `apob`.

## Evidence log

Checked 2026-10-16. NIH ODS pages read via web.archive.org (direct access returns 403).

| Claim | Source | Year | Type |
|---|---|---|---|
| B12 RDA 2.4 mcg, no UL | [NIH ODS](https://ods.od.nih.gov/factsheets/VitaminB12-HealthProfessional/) | 2025 | Reference intake |
| 50 mcg/day vs 2000 mcg/week B12 equally effective | [Del Bo](https://pubmed.ncbi.nlm.nih.gov/29499976/) | 2019 | RCT |
| Vegans: worse functional B12 status | [Niklewicz](https://pubmed.ncbi.nlm.nih.gov/39373282/) | 2024 | Meta-analysis |
| 2000 IU D3: no CVD or cancer benefit | [Manson / VITAL](https://pubmed.ncbi.nlm.nih.gov/30415629/) | 2019 | RCT |
| Daily D3 dosing: 12% lower cancer mortality | [Keller](https://pubmed.ncbi.nlm.nih.gov/37004841/) | 2023 | IPD meta-analysis |
| No routine empiric D or testing in healthy adults | [Endocrine Society](https://pubmed.ncbi.nlm.nih.gov/38828931/) | 2024 | Guideline |
| 25(OH)D under 30 deficient, 50+ sufficient, over 125 adverse; UL 4000 IU | NIH ODS ([archived](https://web.archive.org/web/2025/https://ods.od.nih.gov/factsheets/VitaminD-HealthProfessional/)) | 2025 | Reference intake |
| NHS: 10 mcg (400 IU) Oct-Mar, max 100 mcg | [NHS](https://www.nhs.uk/conditions/vitamins-and-minerals/vitamin-d/) | 2026 (fetched) | Guideline |
| D3 slows telomere attrition (surrogate) | [VITAL telomere](https://pubmed.ncbi.nlm.nih.gov/40409468/) | 2025 | RCT substudy |
| Algae 254 mg/day: omega-3 index 3.1% to 4.8% | [Sarter](https://pubmed.ncbi.nlm.nih.gov/24679552/) | 2015 | Trial (n = 46, uncontrolled) |
| Omega-3 index under 4% high risk, over 8% low risk | [Harris](https://pubmed.ncbi.nlm.nih.gov/28511049/) | 2017 | Cohort meta-estimate |
| Fish oil 1 g: MI HR 0.72, total CVD NS | [Manson / VITAL](https://pubmed.ncbi.nlm.nih.gov/30415637/) | 2019 | RCT |
| Omega-3 and AF, dose-dependent | [Gencer](https://pubmed.ncbi.nlm.nih.gov/34612056/) | 2021 | Meta-analysis (RCTs) |
| Omega-3 for exercise, sleep, brain | [ISSN](https://pubmed.ncbi.nlm.nih.gov/39810703/) | 2025 | Position stand |
| Omega-3 above ~500 mg/day and executive function | [BMC Med](https://pubmed.ncbi.nlm.nih.gov/38468309/) | 2024 | Meta-analysis (RCTs) |
| Creatine safe and effective | [ISSN / Kreider](https://pubmed.ncbi.nlm.nih.gov/28615996/) | 2017 | Position stand |
| Creatine and memory (older adults) | [Prokopidis](https://pubmed.ncbi.nlm.nih.gov/35984306/), [Xu](https://pubmed.ncbi.nlm.nih.gov/39070254/) | 2023, 2024 | Meta-analyses (RCTs) |
| Creatine in vegetarians | [Kaviani](https://pubmed.ncbi.nlm.nih.gov/32349356/) | 2020 | Systematic review |
| Vegan iodine shortfall; plant milks low | [Nicol](https://pubmed.ncbi.nlm.nih.gov/37622183/) | 2024 | Narrative review |
| Iodine UL 600 mcg (EFSA), 1100 mcg (US) | [EFSA UL summary](https://www.efsa.europa.eu/sites/default/files/2024-05/ul-summary-report.pdf) | 2025 | Regulatory |
| Alternate-day iron absorbs better | [Stoffel](https://pubmed.ncbi.nlm.nih.gov/29032957/), [2023 RCT](https://pubmed.ncbi.nlm.nih.gov/38021373/) | 2017, 2023 | RCTs |
| Zinc UL 25 mg (EFSA, NHS), 40 mg (US) | [EFSA](https://www.efsa.europa.eu/sites/default/files/2024-05/ul-summary-report.pdf), [NHS](https://www.nhs.uk/conditions/vitamins-and-minerals/others/) | 2025 | Regulatory |
| Magnesium: sleep latency -17 min, low certainty | [Mah and Pitre](https://pubmed.ncbi.nlm.nih.gov/33865376/) | 2021 | Meta-analysis (3 RCTs) |
| Magnesium for sleep: inconsistent, low certainty | [J Diet Suppl](https://pubmed.ncbi.nlm.nih.gov/42661485/) | 2026 | Systematic review |
| Mg-L-threonate improved sleep quality | [Sleep Med X](https://pubmed.ncbi.nlm.nih.gov/39252819/) | 2024 | RCT |
| Choline AI 550 mg men, 425 mg women | NIH ODS ([archived](https://web.archive.org/web/2025/https://ods.od.nih.gov/factsheets/Choline-HealthProfessional/)) | 2025 | Reference intake |
| NMN: no glucose or lipid effect | [Curr Diab Rep](https://pubmed.ncbi.nlm.nih.gov/39531138/), [Crit Rev Food Sci](https://pubmed.ncbi.nlm.nih.gov/39116016/) | 2024, 2025 | Meta-analyses (RCTs) |
| Ashwagandha: stress benefit, liver injury reports | [Explore](https://pubmed.ncbi.nlm.nih.gov/39348746/), [Liver Int](https://pubmed.ncbi.nlm.nih.gov/31991029/), [Hepatol Commun](https://pubmed.ncbi.nlm.nih.gov/37756041/) | 2020-2024 | Meta-analysis / case series |
| MK-7 3-year bone loss reduction | [Knapen](https://pubmed.ncbi.nlm.nih.gov/23525894/) | 2013 | RCT |
| Huberman sleep stack: 145 mg Mg threonate or 200 mg bisglycinate | [Huberman Lab](https://www.hubermanlab.com/newsletter/toolkit-for-sleep) | 2023 | Expert opinion |
| Johnson: creatine 5 g, EPA/DHA 800 mg | [Blueprint](https://protocol.bryanjohnson.com) | 2026 (fetched) | Expert opinion |

Still unverified: zinc "up to 50% higher need" for vegetarians, a Dutch ashwagandha pharmacovigilance signal, Johnson's personal vitamin D dose, Huberman's own creatine, vitamin D and fish oil doses, benefit of a 75+ nmol/L 25(OH)D target, whether InterVitaminK has reported.
