<p align="center">
  <img src="docs/readme/hero.jpg" alt="trkr: five phone screens showing Today, the morning brief with a recovery score and energy curve, Food with Daily Dozen servings, weekly Insights, and Train templates" width="100%">
</p>

**trkr** is a self-hosted, single-user health source of truth. Gym sessions, bouldering, runs, bike commutes, vegan food (Dr. Greger's Daily Dozen), sleep, recovery and supplements all live in one Postgres database that you own. Most logging happens by talking to an assistant ("had the curry bowl, slept 8.5 h, 4x4 felt like RPE 8"). The app is for logging at the gym and for looking at trends.

One deployment serves one person: there are no accounts, just a password for the web UI and a token for agents.

## What it feels like

- **Tell it, don't fill forms.** One box on Today takes text, photos (meals, workout screenshots, lab reports) or voice. The assistant turns that into structured logs and says what it assumed.
- **A morning brief.** Last night's sleep, recovery against your own baselines, the plan for today and the weather. It also shows a modelled energy curve: when to do deep work, when to train, last coffee, and a bedtime target.
- **Goals, not guilt.** Weekly totals and trends against goals (zone 2 minutes, strength sessions, protein, sleep average). No streaks, badges or "you missed a day."
- **Sensors first.** Garmin and Health Connect fill in activities, sleep, HR and steps. You only type what a sensor can't know.
- **Built for a phone at the gym.** Soft neobrutalism on Pantone Cloud Dancer: 2px ink borders, hard shadows, chunky 48px targets. It stays legible in bright light and with chalky thumbs.

<p align="center">
  <img src="docs/readme/screens.jpg" alt="More screens: the brief and trends in dark mode, the log, trackers and Daily Dozen grid, and Food in dark mode" width="100%">
</p>

## Features

- **Training**: workout templates with supersets, a live session screen (sets, rest timer, last time and a suggested target), generated workouts, exercise history and estimated 1RM, a library of about 900 exercises with "what it's for" guidance.
- **Climbing, running, cycling**: sessions from Garmin or the phone, commute detection, a weekly plan you can shuffle for one week.
- **Food**: Daily Dozen servings, calories and macros, food search (your foods, built-in whole foods, Open Food Facts), "usuals" you log with one tap, nutrition targets.
- **Recovery**: sleep, HRV, resting HR, a 0 to 100 recovery score and an energy curve.
- **Everything else**: custom trackers (reading, water, symptoms...), supplements, a journal, reminders, a day plan that can mirror Todoist, weather, places and routes, a daily location map (Android).
- **Agents**: about 100 tools over MCP and REST (with OpenAPI), plus read-only SQL for "ask anything".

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
| `api/garmin`, `scripts/garmin/` | Garmin Connect sync (a daily cron on Vercel and/or a local scheduled job). It can also push structured workouts, such as a Norwegian 4x4, to the watch. |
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

Next.js 16 (App Router), React 19, Tailwind 4, TypeScript · AI SDK 7 with Gemini · Drizzle ORM on Neon Postgres · Leaflet maps · Python (uv, python-garminconnect) for Garmin · Kotlin for Android · deployed on Vercel.

## Quick start

You need Node.js 20+, pnpm, and a Postgres database ([Neon](https://neon.tech) free tier works well). Python 3.12+ and [uv](https://docs.astral.sh/uv/) only for Garmin.

```sh
git clone <this repo> trkr && cd trkr
pnpm install
cp .env.example .env.development.local   # fill in at least the required variables
```

Generate the secrets:

```sh
openssl rand -hex 32      # TRKR_SESSION_SECRET, TRKR_API_TOKEN, TRKR_MCP_PATH_SECRET (one each)
openssl rand -base64 32   # TRKR_ENCRYPTION_KEY
```

Create the schema and seed the data:

```sh
pnpm db:push                                                       # schema (drizzle-kit push)
pnpm tsx --env-file=.env.development.local scripts/seed-exercises.ts  # exercise library
pnpm db:seed                                                       # starting weekly plan, goals, supplements
pnpm tsx --env-file=.env.development.local scripts/seed-templates.ts  # Strength A/B/C templates, linked to the plan
pnpm dev
```

Open http://localhost:3000 and log in with `TRKR_PASSWORD`. The seed data in `data/seed/` is an example (a plant-based lifter who climbs and cycles to work); change it to your own plan, or edit everything in the app or through the assistant afterwards.

Optional: `scripts/enrich-exercises.ts` adds images and videos from wger.de to the exercise library.

### Environment variables

All of them are listed in [`.env.example`](.env.example).

| Variable | Required | What it does |
|---|---|---|
| `DATABASE_URL` | yes | Postgres connection string. |
| `DATABASE_URL_UNPOOLED` | no | Direct connection for `drizzle-kit` (falls back to `DATABASE_URL`). |
| `TRKR_PASSWORD` | yes | Password for the web login. |
| `TRKR_SESSION_SECRET` | yes | Signs the session cookie. |
| `TRKR_API_TOKEN` | yes | Bearer token for REST, MCP, the Android app and the Garmin sync. |
| `TRKR_MCP_PATH_SECRET` | for claude.ai | Secret path segment for `/api/mcp/<secret>` (connectors that can't send headers). |
| `TRKR_ENCRYPTION_KEY` | for Garmin | Base64 of 32 random bytes; encrypts Garmin tokens at rest. |
| `GOOGLE_GENERATIVE_AI_API_KEY` | for the assistant | Gemini key for the in-app chat, voice transcription and web search. |
| `CHAT_MODEL` | no | Gemini model id (default `gemini-3.8-flash`). |
| `CHAT_THINKING` | no | `minimal`, `low`, `medium` (default) or `high`. |
| `TRKR_USER_PROFILE` | no | Free text about you (name, pronouns, body stats, goals, weekly schedule, preferences), appended to the instructions for MCP agents and the in-app assistant. |
| `TRKR_TZ`, `NEXT_PUBLIC_TRKR_TZ` | no | IANA timezone for day boundaries (default `Europe/London`). Set both. |
| `TRKR_DEFAULT_LAT`, `TRKR_DEFAULT_LNG`, `TRKR_DEFAULT_LABEL` | no | Fallback location for weather and place search before a Home is saved (default London). |
| `NEXT_PUBLIC_TRKR_DEFAULT_LAT`, `NEXT_PUBLIC_TRKR_DEFAULT_LNG` | no | Location for the "Auto" theme's sunrise and sunset (default London). |
| `TRKR_GEOCODE_COUNTRIES`, `TRKR_GEOCODE_VIEWBOX` | no | Override the place-search bias (country codes, viewbox); empty switches it off. |
| `TODOIST_API_TOKEN` | no | Mirrors the day plan with Todoist. |
| `CRON_SECRET` | for the Vercel cron | Vercel sends it on cron calls to `/api/garmin/sync`. |
| `TRKR_BASE_URL`, `TRKR_URL` | no | Public URL of the deployment for the server's own Garmin sync calls; on Vercel `VERCEL_PROJECT_PRODUCTION_URL` is used instead. `TRKR_URL` is also read by the Python Garmin scripts. |

Garmin scripts also read `GARMIN_EMAIL`, `TRKR_ENV_FILE` (default `~/.config/trkr/env`) and `TRKR_TODAY` (fixture testing). See [`docs/GARMIN.md`](docs/GARMIN.md).

## Deploy to Vercel

1. Create a Neon database (the Vercel Neon integration sets `DATABASE_URL` for you).
2. Import the repo into Vercel, or run `vercel link`. `vercel.json` sets the framework to Next.js, configures the Python Garmin function and a daily cron (`/api/garmin/sync` at 05:00 UTC).
3. Add the environment variables above to the Production environment.
4. Push the schema and seed the production database from your machine, with the production `DATABASE_URL` in `.env.local`:

   ```sh
   pnpm db:push:prod
   pnpm tsx --env-file=.env.local scripts/seed-exercises.ts
   pnpm tsx --env-file=.env.local scripts/seed.ts
   pnpm tsx --env-file=.env.local scripts/seed-templates.ts
   ```

5. Deploy (`vercel deploy --prod` or a push to the production branch) and add the site to your phone's home screen. It runs as a PWA.

## Connect Claude (MCP)

Settings > Agent access in the app shows both URLs with copy buttons.

- **claude.ai and the Claude apps**: Settings, Connectors, Add custom connector, URL `https://<your-domain>/api/mcp/<TRKR_MCP_PATH_SECRET>`. Keep this URL private: the secret is in the path.
- **Claude Code** (or any client that can send headers):

  ```sh
  claude mcp add --transport http trkr https://<your-domain>/api/mcp --header "Authorization: Bearer <TRKR_API_TOKEN>"
  ```

- **REST**: `POST /api/v1/tools/{name}` with a JSON body and the same bearer token; `GET /api/v1/openapi.json` describes every tool.

Then try "Breakfast was oats, berries and flax" or "How did I sleep this week?".

## Garmin

An optional sync pulls activities, sleep, HRV, resting HR, steps, VO2max and Training Readiness from Garmin Connect, and pushes logged strength sets and climbs back. It uses the **unofficial** Garmin Connect API (python-garminconnect), which is against Garmin's ToS and can break. Log in once with `uv run scripts/garmin/login.py`; the daily Vercel cron or a local scheduled job keeps it in sync. Details: [`docs/GARMIN.md`](docs/GARMIN.md).

## Android app

`android/` is a small Kotlin app: the web UI in a WebView plus a Health Connect sync (Garmin, Samsung Health and other apps that write to Health Connect), activity and ride detection, location history, reminders as notifications, a voice widget and self-update. Set your deployment URL in `android/local.properties` (`trkr.baseUrl=https://your-trkr.vercel.app`) before building. Build and release steps: [`android/README.md`](android/README.md); ingest contract: [`docs/ANDROID.md`](docs/ANDROID.md).

## Tests and checks

```sh
pnpm test        # unit tests (node:test via tsx)
pnpm typecheck
pnpm lint
```

## More docs

- [`PRODUCT.md`](PRODUCT.md): who it's for and its principles
- [`docs/DESIGN.md`](docs/DESIGN.md): palette, contrast checks, components
- [`docs/GARMIN.md`](docs/GARMIN.md): sync, tokens, workouts
- [`docs/ANDROID.md`](docs/ANDROID.md): the app and its ingest contract
- [`docs/PLAN.md`](docs/PLAN.md), [`docs/NOTES.md`](docs/NOTES.md): architecture, principles and decisions
- [`docs/research/`](docs/research/): the evidence behind the defaults (protocol, nutrition, supplements)

## Contributing

trkr is built for one person per deployment and shaped by its author's routine, but issues and pull requests are welcome. Keep the principles in [`docs/NOTES.md`](docs/NOTES.md) in mind (agent-first, no streaks, sensors first), run `pnpm test`, `pnpm typecheck` and `pnpm lint` before opening a PR, and add new features as tools in `src/lib/tools/` so agents get them too.

Nothing here is medical advice.

## Credits and data licences

- **Exercise library**: [free-exercise-db](https://github.com/yuhonas/free-exercise-db) by yuhonas, released into the public domain under [The Unlicense](https://unlicense.org). Bundled as `data/exercises/free-exercise-db.json`; exercise photos are loaded from that repository.
- **Exercise media**: [wger](https://wger.de) exercise data and media, licensed per item (mostly [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), some CC BY-SA 3.0 and CC0, with authors listed per entry). The cached catalogue `data/exercises/wger-exerciseinfo.json` keeps those licence and author fields, and the app shows the credit next to each image or video. That file and the media remain under their original licences, not MIT.
- **Packaged food data**: [Open Food Facts](https://world.openfoodfacts.org), queried at runtime, [ODbL](https://opendatacommons.org/licenses/odbl/1-0/).
- **Whole-food nutrition values**: rounded from [USDA FoodData Central](https://fdc.nal.usda.gov) (public domain).
- **Daily Dozen**: the checklist is by Dr. Michael Greger, [NutritionFacts.org](https://nutritionfacts.org/daily-dozen/). trkr is not affiliated with it.
- **Maps, places and routes**: map tiles and Nominatim geocoding from [OpenStreetMap](https://www.openstreetmap.org/copyright) (data ODbL, attribution shown on the map), routing via the FOSSGIS [OSRM](https://routing.openstreetmap.de) service.
- **Weather**: [Open-Meteo](https://open-meteo.com) (CC BY 4.0).
- **Fonts**: Bricolage Grotesque and Hanken Grotesk, [SIL Open Font License 1.1](https://openfontlicense.org), served via `next/font/google`.
- **Garmin**: [python-garminconnect](https://github.com/cyberjunky/python-garminconnect) (MIT). Garmin is a trademark of Garmin Ltd.; this project is not affiliated with or endorsed by Garmin.

## Licence

Code is [MIT](LICENSE). Bundled third-party data keeps its own licence (see above).
