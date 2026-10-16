# trkr: notes

What you asked for, pulled apart into the problem, the principles and the open questions. It's transcribed from speech, so I've noted where I interpreted something.

## The problem

- Health data is spread across single-purpose apps (Caliber for gym, Garmin for cardio and sleep, something else for food). Each one is a silo, and picking an app limits what you can do.
- You want **one personal source of truth** that you own, that pulls from everything that can be connected, and that you can feed by talking.
- The app is not the main interface. **Agents are.** The web app is for logging at the gym and for looking at progress. Everything else should happen by telling Claude (or any agent) what you did.

## Who it's for (n = 1)

- Activities: gym strength training, **bouldering** ("building" in the transcript), running, cycling commute to the office.
- Device: Garmin watch. Runs and rides should appear automatically. Sleep, HRV and resting HR too.
- Nutrition: Dr. Greger's **Daily Dozen** ("Greener" in the transcript; NutritionFacts.org).
- Supplements: asking about B12, vitamin D, omega-3. Wants an evidence-based view, not a shopping list.
- Goal: **maximise performance, longevity and brain function** in about **1 hour a day**, informed by Bryan Johnson (Blueprint), Andrew Huberman and current research.

## Principles (these decide disputes)

1. **API-first, agent-native.** Every entity can be read and written through the REST API and the MCP server. The UI uses the same API. If an agent can't do it, the feature isn't finished.
2. **Talk to log.** "Slept badly, about 6h", "had oats with berries and flax", "bouldered 90 min, sent two V4s" should all end up as structured records. Voice comes first, forms second.
3. **Automatic where possible.** Garmin pulls are automatic. Manual entry is only for things a sensor can't know: sets and reps, food, climbing grades, how you feel.
4. **No streaks, no guilt.** You don't like trackers that make the routine feel unnatural. So nothing counts consecutive days, nothing gets "broken", and there are no badges. Show goals, trends and weekly totals, and leave the judgement to you.
5. **You own the data.** It lives in your own Postgres, can be exported, and raw payloads are kept so nothing is lost when a parser improves.
6. **Ask anything.** The database doubles as memory. "How did my sleep change since I started cycling to work?" should be answerable by querying the data directly.
7. **Guidance, not just logging.** Each exercise says what it's for. Workouts can be generated for a goal and time budget. Plans follow the 1h/day constraint.
8. **Beautiful, bold, functional.** Soft neobrutalism (you picked it): high contrast and chunky targets that work at the gym. Pantone 2026 Color of the Year, *Cloud Dancer* (11-4201), is the canvas. It's a soft white, so it's the base, not an accent. Built with an opinionated design system (Impeccable) so it doesn't look like generic AI UI.

## Things I interpreted

| Transcript | Interpreted as |
|---|---|
| "Calibre" | Caliber (free strength + nutrition app) |
| "go building" | bouldering / climbing (confirmed) |
| "daily dozen from Greener" | Dr. Michael Greger's Daily Dozen |
| "whisper to it" | voice input via the browser mic and Claude's voice mode with the MCP connector |
| "your selection for 2026" | Pantone Color of the Year 2026: Cloud Dancer |

## Decisions made with you (2026-10-16)

- Scope tonight: notes, plan, working MVP, deployed.
- Stack: my call (see PLAN.md). TypeScript app, plus Python only where it's clearly better (Garmin).
- Garmin: the unofficial Garmin Connect login (python-garminconnect). Accepted as against Garmin ToS and able to break without notice.
- Hosting: your personal Vercel scope plus Neon Postgres (free tier). Kept out of the Letty Supabase orgs on purpose.

## Opinionated AI design frameworks (your question)

- **Impeccable** (impeccable.style, pbakaus/impeccable): a design skill for Claude Code, Cursor and others. It's built on Anthropic's frontend-design skill and adds references for typography, color, spacing, motion and UX writing, plus /audit, /polish and an anti-pattern list (no Inter + purple gradients, no nested cards). This is probably the one you remember. **Using it.**
- **Anthropic frontend-design skill**: the original Impeccable builds on.
- **shadcn/ui**: components only, not a design opinion. Used underneath.
- **typeui.sh neobrutalism**: the style you picked. Cream canvas, black borders, hard offset shadows, saturated flat accents. **Using it**, softened: loud on controls and cards, quiet on charts and long lists.
- **Emil Kowalski's skills** (emilkowalski/skills): mostly motion, plus mobile-native polish (safe areas, tap states, input zoom). **Using it** for motion and phone feel.
- **21st.dev**: a component marketplace, not a style. Pull individual components from it when one fits.

## Open questions (answer whenever)

- Timezone: I assumed Europe/London (`TRKR_TZ`). Tell me if you're elsewhere.
- Body metrics: do you want weight, body fat, blood pressure? (The schema supports any metric already.)
- Bloodwork: upload lab results so supplement advice is based on your actual B12, D, omega-3 index and ferritin?
- Do you want a morning brief (sleep, readiness, today's plan) pushed somewhere: email, Slack, phone notification?
- Food logging precision: rough estimates are fine (Daily Dozen servings plus an approximate protein figure), or do you want calorie-accurate tracking?
