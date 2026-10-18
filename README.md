<p align="center">
  <img src="docs/readme/hero.jpg" alt="trkr: five phone screens showing Today, the morning brief with a recovery score and energy curve, Food with Daily Dozen servings, weekly Insights, and Train templates" width="100%">
</p>

**trkr** is a personal health source of truth for one person. Gym sessions, bouldering, runs, bike commutes, vegan food (Dr. Greger's Daily Dozen), sleep, recovery and supplements all live in one Postgres database. Most logging happens by talking to an assistant ("had the curry bowl, slept 8.5 h, 4x4 felt like RPE 8"). The app is for logging at the gym and for looking at trends.

## What it feels like

- **Tell it, don't fill forms.** One box on Today takes text, photos (meals, workout screenshots, lab reports) or voice. The assistant turns that into structured logs and says what it assumed.
- **A morning brief.** Last night's sleep, recovery against your own baselines, the plan for today and the weather. It also shows a modelled energy curve: when to do deep work, when to train, last coffee, and a bedtime target.
- **Goals, not guilt.** Weekly totals and trends against goals (zone 2 minutes, strength sessions, protein, sleep average). No streaks, badges or "you missed a day."
- **Sensors first.** Garmin and Health Connect fill in activities, sleep, HR and steps. You only type what a sensor can't know.
- **Built for a phone at the gym.** Soft neobrutalism on Pantone Cloud Dancer: 2px ink borders, hard shadows, chunky 48px targets. It stays legible in bright light and with chalky thumbs.

<p align="center">
  <img src="docs/readme/screens.jpg" alt="More screens: the brief and trends in dark mode, the log, trackers and Daily Dozen grid, and Food in dark mode" width="100%">
</p>

## How it fits together

Every feature is a **tool**: a typed function defined once and exposed three ways. The UI, the in-app assistant, external agents (Claude via MCP) and scripts all read and write through the same layer. The UI never does anything an agent can't.

```mermaid
flowchart LR
  subgraph Sources
    W[Garmin watch]
    P[Android app<br/>Health Connect, GPS,<br/>voice widget, reminders]
    Y[You, by text, photo or voice]
  end

  subgraph Vercel["Next.js 16 on Vercel"]
    UI[Web UI / PWA<br/>Today, Train, Log, Food, Insights]
    AS[Assistant<br/>Gemini + AI SDK 7]
    T{{~100 tools<br/>defineTool registry}}
    REST["REST<br/>/api/v1/tools"]
    MCP["MCP<br/>/api/mcp"]
    G[Garmin sync<br/>Python cron, daily]
  end

  DB[(Neon Postgres<br/>Drizzle)]
  EXT[Claude and other agents]
  SC[Scripts and shortcuts]

  Y --> UI --> AS --> T
  P -- ingest --> T
  W --> G --> T
  EXT --> MCP --> T
  SC --> REST --> T
  T --> DB
```

| Piece | What it does |
|---|---|
| `src/lib/tools/` | The tool registry: activities, strength, climbing, nutrition, sleep, readiness, goals, plans, trackers, supplements, reminders, weather, SQL. |
| `src/app/(app)/` | The screens: Today, Train, Log (with a daily map), Food, Insights, Track, Settings. |
| `src/app/api/chat` | The in-app assistant. It streams replies and calls tools with today's context already loaded. |
| `src/app/api/mcp`, `api/v1/tools` | The same tools for outside agents (MCP) and scripts (REST plus OpenAPI, bearer token). |
| `api/garmin`, `scripts/garmin/` | Garmin Connect sync (a daily cron on Vercel plus a local launchd job). It can also push structured workouts, such as a Norwegian 4x4, to the watch. |
| `android/` | A Kotlin WebView shell with Health Connect sync, activity and ride detection, location history, reminders, a voice widget and self-update. |

## Recovery and energy model

The morning brief scores recovery from 0 to 100, compared with your own rolling baselines:

| Input | Weight |
|---|---|
| HRV | 25% |
| Sleep duration vs need | 25% |
| Resting HR | 15% |
| Sleep debt | 15% |
| Sleep regularity | 10% |
| Training load | 10% |

It always shows how many inputs it is standing on. With less than a third of the inputs it shows no number and says what it is waiting for. The energy curve is a two-process sleep model built from today's wake time and sleep debt. It is labelled as modelled, not measured.

## Stack

Next.js 16 (App Router), React, Tailwind 4, TypeScript · AI SDK 7 with Gemini · Drizzle ORM on Neon Postgres · Leaflet maps · Python (uv, python-garminconnect) for Garmin · Kotlin for Android · deployed on Vercel.

## Running it

```sh
pnpm install
pnpm db:push          # schema to the local database in .env.development.local
pnpm db:seed          # exercises, templates, goals
pnpm dev
```

Deploy with `vercel deploy --prod`. Secrets live in gitignored `.env*` files.

## More docs

- [`PRODUCT.md`](PRODUCT.md): who it's for and its principles
- [`docs/DESIGN.md`](docs/DESIGN.md): palette, contrast checks, components
- [`docs/GARMIN.md`](docs/GARMIN.md): sync, tokens, workouts
- [`docs/ANDROID.md`](docs/ANDROID.md): the app and its ingest contract
- [`docs/MORNING.md`](docs/MORNING.md): the morning brief
- [`docs/PLAN.md`](docs/PLAN.md), [`docs/NOTES.md`](docs/NOTES.md): roadmap and decisions
