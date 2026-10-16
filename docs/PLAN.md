# trkr: plan

Read with [NOTES.md](NOTES.md) (intent and principles) and `docs/research/` (the health protocol).

## Architecture

```
            you (voice / text)                 Garmin watch
       ┌──────────┼───────────────┐                 │
  web app      Claude app      any agent      Garmin Connect
  (Next.js)   (MCP connector)  (REST/MCP)          │  unofficial API
       │           │               │          garmin sync (Python)
       └───────────┴──── tool registry ───────────┘   runs on Vercel cron,
                         src/lib/tools/*              or locally via launchd
                               │
                        Postgres (Neon)
```

- **One tool registry** (`src/lib/tools`). Each capability is a typed tool `{ name, description, zod input, run }`. The same definition is exposed as:
  - REST: `POST /api/v1/tools/{name}` with a JSON body, OpenAPI at `/api/v1/openapi.json`, list at `GET /api/v1/tools`
  - MCP: `/api/mcp` (bearer header) and `/api/mcp/{secret}` (for claude.ai connectors, which can't send headers)
  - In-app assistant: AI SDK tools, using the same functions
- **Postgres** is the source of truth. Every row keeps `source` (manual, agent, garmin, import) and `raw` (the original payload).
- **Auth** (single user): password login with a signed cookie for the UI, and a bearer token for API and MCP. OAuth for MCP is on the roadmap.
- **Garmin**: Python using `python-garminconnect`. You log in once interactively on your Mac (MFA). The saved tokens are uploaded and encrypted, and the scheduled sync only refreshes with them. Garmin may block logins from datacenter IPs, so the same script can also run locally on a schedule. This is against Garmin ToS and may break; you accepted that.
- **Hosting**: Vercel (personal scope `kacpers-projects-ca9d830d`, project `trkr`) with Neon Postgres on the free tier. No paid tiers without asking.

### Stack

Next.js 16 (App Router), TypeScript, Drizzle + postgres-js, zod 4, AI SDK 7 via Vercel AI Gateway, mcp-handler 2, Tailwind 4, Impeccable design skill. Python 3.12+ only for Garmin.

## Tool contract

Agents and UI code use these names. `*` = read-only.

| Module | Tools |
|---|---|
| activities | `log_activity`, `list_activities*`, `get_activity*`, `update_activity`, `delete_activity` |
| strength | `search_exercises*`, `get_exercise*`, `create_exercise`, `list_workout_templates*`, `get_workout_template*`, `save_workout_template`, `delete_workout_template`, `start_workout`, `log_set`, `update_set`, `delete_set`, `finish_workout`, `log_workout`, `exercise_history*`, `generate_workout*` |
| climbing | `log_climbing_session`, `climbing_summary*` |
| nutrition | `log_meal`, `list_meals*`, `update_meal`, `delete_meal`, `daily_dozen*` |
| recovery | `log_sleep`, `list_sleep*`, `log_metric`, `list_metrics*` |
| supplements | `list_supplements*`, `save_supplement`, `delete_supplement` |
| journal | `log_note`, `list_notes*` |
| goals | `list_goals*` (with live progress), `save_goal`, `delete_goal`, `get_week_plan*`, `save_plan_item`, `delete_plan_item` |
| summary | `get_day*`, `get_week_summary*`, `get_trends*` |
| sql | `query_sql*` (read-only transaction), `describe_schema*` |
| garmin | `garmin_status*`, internal (REST only): `garmin_upsert_activities`, `garmin_upsert_sleep`, `garmin_upsert_metrics`, `garmin_get_tokens`, `garmin_save_tokens`, `garmin_record_sync` |

Conventions: inputs use human units (`durationMin`, `distanceKm`, `weightKg`), and times are ISO strings in the user's timezone (`TRKR_TZ`, default Europe/London). Outputs are plain JSON rows. Errors throw `ToolError(message, status)`.

## Screens

Mobile-first. You use it at the gym on your phone.

1. **Today**: the assistant input (text plus mic) up top, then today's plan, what's been logged, Daily Dozen progress, last night's sleep, and goals for this week. No streaks.
2. **Train**: templates, generate a workout (goal and minutes), and the active workout screen (sets, reps, weight, rest timer, last-time values, and what each exercise is for).
3. **Log**: a timeline of everything (activities, meals, sleep, notes) with edit and delete.
4. **Food**: Daily Dozen grid with quick taps, plus the meal list.
5. **Insights**: weekly volume per activity, sleep and HRV trends, goals over time, and "ask anything".
6. **Settings**: Garmin status and sync, API token and MCP URLs with copy buttons, supplements stack, timezone.

## Phases

**Tonight (MVP, deployed)**
1. Skeleton: schema, registry, REST, MCP, auth. *(done)*
2. In parallel: research docs; strength + climbing tools with the exercise library seeded from free-exercise-db (public domain) plus "what it's for" guidance; nutrition, recovery, supplements, journal, goals, summary and SQL tools; Garmin sync; design system (Cloud Dancer + Impeccable).
3. UI screens and the in-app assistant with voice dictation.
4. Seed your starting plan, goals and supplement stack from the research.
5. Deploy, push the schema to Neon, smoke-test REST and MCP on production.

**Next**
- OAuth for MCP, so the claude.ai connector doesn't depend on a secret URL.
- Bloodwork import (PDF to metrics) feeding supplement guidance.
- A morning brief: sleep and readiness, plus today's session, sent as a push notification or email.
- Progression engine: double progression and auto-deload from `exercise_history`.
- Import historic data from Caliber and the Garmin bulk export.
- Apple Health / Health Connect, smart scale, CGM: each one is just another source writing to the same tools.
- PWA install, offline set logging.

## Design rules

- Cloud Dancer `#F0EEE9` is the canvas. Accents are chosen for contrast and calm (see `docs/DESIGN.md`).
- No streaks, flames, badges or "don't break the chain". Progress means weekly totals vs goals, plus trends.
- Show guidance where you act: why this exercise, why this serving, why this supplement.
- Fast at the gym: big touch targets, one-thumb set logging, last-time values prefilled.
