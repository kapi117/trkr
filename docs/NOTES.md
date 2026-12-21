# trkr: notes

The problem trkr solves, the principles that decide disputes, and the design references it builds on.

## The problem

- Health data is spread across single-purpose apps (one for the gym, a watch app for cardio and sleep, something else for food). Each one is a silo, and picking an app limits what you can do.
- trkr is **one personal source of truth** that you own, that pulls from everything that can be connected, and that you can feed by talking.
- The app is not the main interface. **Agents are.** The web app is for logging at the gym and for looking at progress. Everything else can happen by telling Claude (or any agent) what you did.

## Who it's for (n = 1)

One person per deployment. The defaults assume:

- Activities: gym strength training, bouldering, running, a cycling commute.
- Device: a Garmin watch and/or an Android phone with Health Connect. Runs, rides, sleep, HRV and resting HR arrive automatically.
- Nutrition: Dr. Greger's **Daily Dozen** (NutritionFacts.org), with calories and macros.
- Supplements: an evidence-based view, not a shopping list.
- Goal: performance, longevity and brain function in about **1 hour a day**, informed by current research.

## Principles (these decide disputes)

1. **API-first, agent-native.** Every entity can be read and written through the REST API and the MCP server. The UI uses the same API. If an agent can't do it, the feature isn't finished.
2. **Talk to log.** "Slept badly, about 6h", "had oats with berries and flax", "bouldered 90 min, sent two V4s" should all end up as structured records. Voice comes first, forms second.
3. **Automatic where possible.** Garmin and Health Connect pulls are automatic. Manual entry is only for things a sensor can't know: sets and reps, food, climbing grades, how you feel.
4. **No streaks, no guilt.** Nothing counts consecutive days, nothing gets "broken", and there are no badges. Show goals, trends and weekly totals, and leave the judgement to you.
5. **You own the data.** It lives in your own Postgres, can be exported, and raw payloads are kept so nothing is lost when a parser improves.
6. **Ask anything.** The database doubles as memory. "How did my sleep change since I started cycling to work?" should be answerable by querying the data directly.
7. **Guidance, not just logging.** Each exercise says what it's for. Workouts can be generated for a goal and time budget. Plans follow the 1h/day constraint.
8. **Beautiful, bold, functional.** Soft neobrutalism: high contrast and chunky targets that work at the gym. Pantone 2026 Color of the Year, *Cloud Dancer* (11-4201), is the canvas. It's a soft white, so it's the base, not an accent.

## Design references

- **Impeccable** (impeccable.style, pbakaus/impeccable): a design skill for coding agents, built on Anthropic's frontend-design skill, with references for typography, color, spacing, motion and UX writing, plus an anti-pattern list. Used while building the UI (not bundled in this repo).
- **shadcn/ui**: components only, not a design opinion.
- **typeui.sh neobrutalism**: cream canvas, black borders, hard offset shadows, saturated flat accents. Softened here: loud on controls and cards, quiet on charts and long lists.
- **Emil Kowalski's skills** (emilkowalski/skills): motion and mobile-native polish (safe areas, tap states, input zoom).

## Decisions

- Stack: TypeScript app, plus Python only where it's clearly better (Garmin). See [PLAN.md](PLAN.md).
- Garmin: the unofficial Garmin Connect login (python-garminconnect). It is against Garmin's ToS and can break without notice; use it at your own risk.
- Hosting: Vercel plus Neon Postgres. Both free tiers are enough for one person.
