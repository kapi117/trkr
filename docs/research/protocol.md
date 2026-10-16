# Protocol: performance, longevity, brain in ~1 h/day

Not medical advice. Assumes a healthy adult, vegan or near-vegan diet, Garmin wearer, UK. Companion files: [nutrition.md](nutrition.md), [supplements.md](supplements.md). Seed data: `data/seed/*.json`.

## The short version

1. Aerobic base plus one hard interval session a week (biggest lever for lifespan).
2. Lift 3x/week, protein ~1.8 g/kg (second biggest, and protects brain and joints).
3. Sleep 7.5 h on average, regular timing.
4. Eat the Daily Dozen, close the protein gap, supplement B12, D (winter), algae omega-3, creatine, iodine.
5. Brain health is mostly 1 to 4 done consistently. Add novelty (bouldering, new skills) and daylight.

The commute is what makes the time budget work: 5 x 30 min of easy riding is ~2.5 h/week of zone 2 for free.

## Pillars ranked by impact

| # | Pillar | Evidence | Key facts |
|---|---|---|---|
| 1 | **Cardiorespiratory fitness (VO2max): zone 2 + intervals** | Strong (observational, very consistent, plus RCTs for training effect) | In 122,007 treadmill tests, low fitness carried ~5x the mortality of elite fitness, with no upper limit of benefit and the biggest gain from low to average ([Mandsager 2018](https://doi.org/10.1001/jamanetworkopen.2018.3605)). WHO: 150-300 min/week moderate or 75-150 vigorous ([WHO 2020](https://www.who.int/publications/i/item/9789240015128)). Long-interval HIIT (4 min bouts) beats moderate training for VO2max in trials (Helgerud 2007; Wen 2019 meta-analysis) |
| 2 | **Strength and muscle mass** | Strong for function and mortality (mostly observational), strong for training mechanics | Muscle-strengthening is linked to ~15% lower all-cause mortality with an optimum of ~30-60 min/week, and ~40% lower mortality combined with aerobic work ([Momma 2022](https://bjsm.bmj.com/content/56/13/755)). Grip strength predicts death better than systolic BP: each 5 kg lower grip = 16% higher all-cause mortality ([Leong 2015](https://pubmed.ncbi.nlm.nih.gov/25982160/)). Observational, so grip is a marker, not a lever on its own. 10+ sets per muscle per week beats fewer (Schoenfeld 2017 dose-response meta-analysis) |
| 3 | **Sleep** | Strong | 7+ h per night is the consensus floor, with regular timing ([AASM/SRS](https://aasm.org/seven-or-more-hours-of-sleep-per-night-a-health-necessity-for-adults/)). Short sleep is linked to worse metabolic, cardiovascular and mood outcomes and poorer training adaptation |
| 4 | **Nutrition pattern** | Strong for plant-predominant diets, moderate for the Daily Dozen specifically | Whole-food plant diet, high fibre, legumes daily. Protein to ~1.8 g/kg for lifting ([Morton 2018](https://bjsm.bmj.com/content/52/6/376.abstract)). See [nutrition.md](nutrition.md) |
| 5 | **Brain** | Moderate | See below. Overlaps with 1 to 4 |
| 6 | **Supplements** | Narrow: mostly fill-the-gap for veganism | See [supplements.md](supplements.md) |

Things that matter more than any of the above and are easy to forget: no smoking, little or no alcohol, blood pressure, ApoB and HbA1c checked, social connection, a sense of purpose.

### Brain function

| Lever | Evidence | Practical |
|---|---|---|
| Aerobic exercise | Moderate. Trials show small gains in executive function and memory, plus hippocampal volume preservation in older adults. Strongly supported by dementia-risk research | The cardio you already do. Do not skimp on zone 2 |
| Strength training | Moderate. Cognitive benefits in older adults in trials | Already in plan |
| Sleep | Strong | 7.5 h. Protect it before everything else |
| Cardiovascular risk control | Strong. The Lancet Commission lists modifiable risks (hearing, BP, LDL, smoking, inactivity, diabetes, alcohol, depression, social isolation and more) covering up to ~45% of dementia ([Livingston 2024](https://www.thelancet.com/journals/lancet/article/PIIS0140-6736(24)01296-0/fulltext), cited from memory) | Check BP, ApoB, HbA1c yearly. Keep hearing and social life in good shape |
| Multidomain lifestyle | Moderate. FINGER trial: diet + exercise + cognitive training + vascular monitoring slowed cognitive decline in at-risk older adults ([Ngandu 2015](https://pubmed.ncbi.nlm.nih.gov/25771249/), from memory) | You are already doing most of it |
| Daylight | Moderate for circadian entrainment. Morning light shifts the body clock and helps sleep timing | 10 to 30 min outside in the first hours of the day. The commute covers it. The strict "within 30-60 minutes" window is oversold. Regularity matters more |
| Learning novel skills | Moderate to weak. Mechanistically sound | Bouldering (problem solving + motor learning), languages, instruments |
| Omega-3, creatine | Weak to moderate | In stack |
| Nootropics | Weak | Skip |

## What Johnson and Huberman recommend, and where it is weak

Caveat: the Blueprint lists online are mostly third-party and inconsistent. Johnson changes his protocol often. Treat both as idea sources, not templates. Huberman: foundational fitness covers 150-200 min zone 2/week, 1-2 HIIT sessions and 2-4 resistance sessions (from [episode #94](https://www.hubermanlab.com/), per secondary summaries).

| Topic | Johnson / Huberman | Verdict |
|---|---|---|
| Daily exercise ~1 h | Johnson: daily, mixed zone 2, VO2max, strength | Matches the evidence and this plan |
| Zone 2 ~180-200 min/week | Huberman, Attia | Reasonable. Exact "zone 2" mechanism (mitochondria, lactate) is more theory than RCT. Volume of easy aerobic work is what the cohorts support |
| Weekly VO2max intervals (4x4) | Huberman, Attia, Johnson | Strong rationale. One session a week is enough for most |
| 3 resistance sessions | Both | Strong |
| 8+ h sleep, strict routine | Johnson (8.5 h in bed, very early dinner) | Good directionally. The extreme routine is beyond the evidence, and rigidity can backfire |
| Morning light | Huberman | Good. Timing windows and the "cortisol +50%" claim are weakly sourced |
| Cold exposure, sauna | Huberman, Johnson | Sauna: observational Finnish cohorts suggest benefit, no trial proof. Cold: weak, can blunt hypertrophy if done right after lifting. Optional |
| Supplement stacks (40+ items), NMN, rapamycin | Johnson | Mostly unproven or drug territory. Johnson's own protocol shifts over time. See [supplements.md](supplements.md) |
| Extreme calorie control, last meal 11 am | Johnson | Not needed. Risky for a lifter. Meal timing evidence is weak |
| Biomarker tracking | Both | Good, and cheap: one annual blood panel is most of the value |

## Weekly template (about 7.25 h)

Seeded in `data/seed/plan.json`. 0 = Monday.

| Day | Session | Min | Notes |
|---|---|---|---|
| Mon | Commute ride + **Strength A** (lower focus + push) | 30 + 45 | Heavy legs, 48 h before intervals |
| Tue | Commute ride + **Bouldering** | 30 + 60 | Quality attempts near limit, no hangboard |
| Wed | Commute ride + **Interval run** (4x4 at 85-95% HRmax) | 30 + 40 | 10 warm-up, 4 x 4 hard, 3 easy between, 5 cool-down |
| Thu | Commute ride + **Strength B** (upper pull + press, carries) | 30 + 45 | 48 h after climbing |
| Fri | Commute ride + **Mobility** | 30 + 15 | Hips, thoracic, shoulders, forearms |
| Sat | **Strength C** (full body + hinge), or swap for 2nd bouldering | 40 | Flexible slot |
| Sun | **Easy run** (zone 2, conversational) | 40 | |

Totals: ride 150 min (commute, assumed 2 x 15 min, edit to your real commute), strength 130, bouldering 60, running 80, mobility 15 = ~435 min.
- Zone 2 (commute + Sunday run) is ~190 min/week. Interval run adds another ~40 min of hard work.
- Strength 3 sessions, ~130 min. Comfortably above the 30-60 min/week level where mortality benefit peaks in cohorts, giving enough volume for hypertrophy.
- Hard days per week: legs (Mon), intervals (Wed), climbing (Tue), Sat strength. Spaced so legs and intervals are 48 h apart.
- Rules of thumb: if HRV and sleep are poor for 3+ days, swap intervals for zone 2. If time collapses, protect (in order): 2 strength sessions, the commute, 1 interval session.
- Concurrent training interference is small at this volume. Keep intervals away from heavy leg days and eat enough protein and calories.

### Session guidance

- **Strength**: 3-4 working sets of 5-10 reps on compounds, 1-3 reps in reserve, progress by adding reps then weight (double progression). 10+ weekly sets per major muscle group. Include a hinge, squat or lunge, push, pull, carry. Grip work comes from carries, dead hangs and climbing.
- **Climbing**: hard attempts with long rests, finish easy. Protect fingers: no hangboard if you climb twice, and increase load slowly.
- **Zone 2**: 60-70% max HR, nose-breathing or full sentences. Garmin zone 2 is fine if max HR is set correctly. The commute counts only if the effort is truly easy: slow down on hills.
- **Intervals**: do 4 x 4 min at ~90% HRmax, equal-effort each rep. One per week, 24-72 h after any leg session.

## Target metrics

| Metric | Target | Notes |
|---|---|---|
| Zone 2 minutes | **180-200 min/week** | Commute rides + easy runs. App `zone2_minutes` counts all run/ride/walk/hike, so it overstates by the interval session |
| Intervals | **1 session/week** (4 x 4 min) | 2 is optional |
| Strength sessions | **3/week** (minimum 2) | 10+ sets per muscle/week |
| Bouldering | 1-2/week | |
| Mobility | 15 min/week plus warm-ups | |
| Protein | **~135 g/day** (1.8 g/kg at 75 kg), 30 g x 4 meals | Range 120-165 g. See [nutrition.md](nutrition.md) |
| Daily Dozen | ~80% average | Not perfection |
| Sleep | **7.5 h average**, minimum 7 h most nights | Also keep bed and wake times within ~1 h. Garmin sleep stage splits are rough, treat duration and regularity as the real data |
| Resting HR | Trend down over months, e.g. 55 or below | Compare against your own 4-week baseline |
| HRV (Garmin overnight avg) | Stay within your own baseline band | Only your own trend matters. A single low night means nothing, 3+ days below band means ease off |
| VO2max (Garmin estimate) | Trend up. Rough targets: top quintile for your age and sex | Garmin estimates are typically off by 5-10% ([accuracy literature](https://pmc.ncbi.nlm.nih.gov/articles/PMC11723475/)), worse in very fit athletes. Use for direction only. Consider a lab test once |
| Grip strength | Dynamometer once a quarter. Men: aim above ~45 kg, women ~30 kg (right hand, rough healthy reference values) | Predictor of mortality ([Leong 2015](https://pubmed.ncbi.nlm.nih.gov/25982160/)). Track change |
| Weight / waist | Stable or slowly recomposing | Weigh weekly, not daily |
| Blood work | Annual panel (see [supplements.md](supplements.md)) | B12 + MMA, 25(OH)D, ferritin, TSH, ApoB, HbA1c, omega-3 index |

## No streaks

Everything above is a weekly total or a trend. Missing a day changes nothing. The week is the unit, and the plan is a default you flex around work, travel and recovery.

## Open items

- Replace assumed bodyweight (75 kg), commute (30 min/day) and age-based targets with real values.
- Confirm real max HR (hard run test or highest observed) so Garmin zones are right.
- Get baseline bloodwork before anything in the "consider" tier.
