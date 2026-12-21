# Garmin sync

Pulls activities, sleep and daily metrics from Garmin Connect into trkr. It uses the **unofficial** Garmin Connect API through [python-garminconnect](https://github.com/cyberjunky/python-garminconnect) (pinned to 0.3.19). That is against Garmin's ToS, it can break without notice, and Garmin tightened bot protection in March 2026.

## The one morning command

```bash
cd trkr   # the repo root
uv run scripts/garmin/login.py
```

It asks for:

1. trkr URL and `TRKR_API_TOKEN` (only if `~/.config/trkr/env` does not exist; it offers to write that file with mode 600),
2. Garmin email and password (password input is hidden, used once, never stored),
3. the MFA code, if your account has MFA.

Then it uploads the session tokens to trkr (AES-256-GCM at rest, see `src/lib/crypto.ts`) and runs a first 7 day sync. Check the result with `garmin_status` (or Settings in the app).

To pull more history afterwards:

```bash
uv run scripts/garmin/sync.py --days 90      # backfill, up to 400
uv run scripts/garmin/sync.py --dry-run -v   # pull and print mapped rows, push nothing
```

## How it works

```
login.py (your computer, once)  -- tokens -->  garmin_save_tokens  -->  integrations.secret (encrypted)

sync.py (launchd, every 3h)   \                                  /--> garmin_upsert_activities
api/garmin/sync.py (Vercel     >-- garmin_get_tokens --> resume -+---> garmin_upsert_sleep
cron, daily)                  /    session, no password         \--> garmin_upsert_metrics
                                                                     garmin_record_sync
```

- The saved blob is the library's `client.dumps()` JSON (`di_token`, `di_refresh_token`, `di_client_id`). Sync calls `Garmin().login(<that json>)`, which resumes the session and refreshes the access token with the refresh token. No password is involved.
- Garmin rotates refresh tokens. Sync compares the blob after login and after the pull, and uploads it again (`garmin_save_tokens`) when it changed.
- All upserts are idempotent: activities and metrics on `(source='garmin', external_id)`, sleep on `(date, source='garmin')`. Re-running any window is safe. On existing activity rows, `title`, `notes`, `rpe` and `isCommute` are left as you edited them.
- Each run ends with `garmin_record_sync` (`lastSyncAt`, `lastStatus`, `lastError`). Statuses: `ok`, `partial` (some endpoints failed, the rest was saved), `error`, `reauth_required`.
- The raw Garmin payload is kept in `raw` (big minute-level arrays in sleep payloads are dropped).
- The sync and token tools are `internal` (REST only, hidden from MCP and the in-app assistant). `garmin_status` is the only agent-visible one.

### What is mapped

| Garmin | trkr |
|---|---|
| running, trail, treadmill, track, virtual run | `run` |
| cycling, road, gravel, mountain, e-bike, indoor, virtual ride | `ride` |
| bouldering, indoor climbing, rock climbing | `climb` |
| strength training, HIIT | `strength` |
| walking, hiking, swimming, yoga | `walk`, `hike`, `swim`, `yoga` |
| pilates, stretching, breathwork | `mobility` |
| tennis, padel, football, ... | `sport` |
| anything else | `other` |
| sleep | `sleep` row: duration, deep/light/REM/awake, score, avg overnight HRV, resting HR, respiration |
| daily summary | `metrics`: `resting_hr`, `steps`, `stress`, `body_battery` (day high) |
| HRV, VO2 max, weigh-ins | `metrics`: `hrv` (last night avg, HRV status and baseline in `raw`), `vo2max` (on the day it changed, also from Training Status), `weight` (kg) |
| sleep extras (newer watches, e.g. Venu 4) | `metrics`: `spo2` (sleep average, %), `skin_temp_dev` (deviation from your baseline, C) |
| Training Readiness | `metrics`: `training_readiness` (morning score; level, recovery time in minutes and the factors in `raw`) |
| Training Status | `metrics`: `training_load_acute`, `training_load_chronic`, `acwr` (status phrase and load balance in `raw`) |

`get_readiness` shows Garmin's Training Readiness, HRV status and recovery time next to trkr's own score (not averaged in: Garmin's number already weighs sleep, HRV and load).

### Fresh data after waking

The Vercel cron runs at 05:00 UTC, before you wake, so last night's Garmin sleep used to arrive a day late. `morning_brief` for today and `finish_workout` now ask `/api/garmin/sync?days=2` for a run after the response (`src/lib/garmin-refresh.ts`): the brief when the last sync is over 90 minutes old, at most every 15 minutes; finishing a workout always (at most every 2 minutes).

### Strength: one session, sets on Garmin

Sets are logged in the trkr app, not on the watch.

- **Merge.** A watch "Strength" recording that overlaps a completed strength session logged in trkr (20 min slack either side) is merged into it on upsert (`src/lib/garmin-merge.ts`). The trkr row keeps its id, title, notes, RPE, template and sets, and takes the watch's source, external id, start, duration, heart rate and calories. The Garmin row is deleted. Both originals are kept in `raw._merge`, which later syncs preserve, so a merge can be undone by hand. `garmin_merge_duplicates` runs the same merge over a window.
- **Push.** After pulling, the sync writes trkr's sets to Garmin (`push_strength` in `trkr_garmin.py`) for completed sessions from the last 14 days:
  - merged with a watch recording: `PUT /activity-service/activity/{id}/exerciseSets` replaces that activity's sets, and its name becomes the trkr title
  - no watch recording, 3 h after the session ended (so a recording that is still uploading gets merged instead): a private manual `strength_training` activity is created on Garmin, linked to the trkr session (`garmin_mark_pushed` with `link`), then given the sets. Sessions before 2026-11-07 are not recreated.
- Sets go up as ACTIVE sets with REST gaps, timed from when each set was logged (spread evenly when they were all logged at once). Weight is in grams. Exercise names map to Garmin's FIT categories by keyword (`CATEGORY_RULES`); sub-category names are only sent when known to be accepted, and a 400 retries without them.
- A session is pushed again only when its sets change (hash kept in `integrations.config.pushed`).
- A manual activity has no heart rate, so it does not add to Garmin's own training load or Training Readiness. Recording "Strength" on the watch (one button, no sets) fixes that; trkr then merges it and adds the sets.

### Climbing without the watch

Log the session in the app or tell the assistant (`log_climbing_session` with minutes and RPE). trkr's load counts it; a climb or gym session logged without minutes counts as 60 minutes.

After pulling, the sync also puts these climbs on Garmin (`push_climbs` in `trkr_garmin.py`, reading `garmin_climbs_to_push`), with the same rules as strength: completed climbs from the last 14 days, from 2026-11-07 on, 3 h after the session ended.

- A private manual activity is created: `bouldering`, or `indoor_climbing` when the title or notes mention rope, lead, belay or route (or every logged route is lead/top rope), or `rock_climbing` for outdoor/crag. Duration is the logged minutes, else 60. Name is the trkr title, else "Bouldering". RPE is then set with a partial update (`summaryDTO.directWorkoutRpe` = RPE x 10); if Garmin rejects that, the activity stays without RPE.
- The trkr row is then linked to it (`garmin_mark_pushed` with `link`: source garmin, the new external id), so the next pull updates that row instead of importing a second climb. A climb logged without minutes becomes 60 minutes in trkr after that round trip.
- A climb that overlaps a climb the watch recorded (20 min slack) is not pushed. Both rows stay in trkr, as before.
- Later title or RPE edits are sent as partial updates (hash in `integrations.config.pushed`). Time and duration edits are not.

A manual activity has no heart rate, so Garmin's own load and Training Readiness still will not count it.

Daily metrics are stamped at 12:00 local time (`TRKR_TZ`, default Europe/London) so they fall on the right day. Today's steps are updated on each run until the day ends.

### Commute detection

A ride is marked `isCommute` when it is not indoor or virtual, starts on a weekday between 06:00-10:00 or 16:00-20:00 local time, and lasts under 60 minutes. It is only decided when a row is first inserted. Change the rules in `integrations.config.commute` through the internal tool:

```bash
curl -s -X POST "$TRKR_URL/api/v1/tools/garmin_set_config" \
  -H "authorization: Bearer $TRKR_API_TOKEN" -H 'content-type: application/json' \
  -d '{"commute":{"maxMinutes":75,"windows":[{"from":"06:30","to":"09:30"},{"from":"16:30","to":"19:30"}]}}'
```

Fields: `enabled`, `weekdays` (1 = Monday), `windows`, `maxMinutes`, `types`.

## Schedules

You only need one of these. **Local is the primary** because Garmin may block datacenter IPs. Both can run together (the second one just re-upserts the same rows), but they would race on token rotation, so prefer one.

### Local (launchd, every 3 hours)

```bash
scripts/garmin/install-launchd.sh             # install and start
scripts/garmin/install-launchd.sh --status    # state and last log lines
scripts/garmin/install-launchd.sh --uninstall
```

Runs `uv run scripts/garmin/sync.py` against the URL in `~/.config/trkr/env`. Logs: `~/Library/Logs/trkr-garmin.log`. This is macOS only (use cron or a systemd timer elsewhere). The Mac must be awake; launchd runs missed intervals after wake.

### Vercel cron (daily)

`vercel.json` schedules `GET /api/garmin/sync` at 05:00 UTC daily. Vercel Hobby allows only one run per day with up to 59 minutes of jitter, which is enough for sleep. The function is `api/garmin/sync.py` (Python 3.12, `requirements.txt` at the repo root) next to the Next.js app, and it runs the same code as `sync.py`.

Needed in the Vercel project env (Production):

- `CRON_SECRET`: any random string. Vercel sends it as `Authorization: Bearer ...` on cron calls. Example: `openssl rand -hex 24 | vercel env add CRON_SECRET production`
- the existing `TRKR_API_TOKEN`, `TRKR_ENCRYPTION_KEY` (the function reads tokens through `garmin_get_tokens`)
- optional `TRKR_URL`; otherwise `VERCEL_PROJECT_PRODUCTION_URL` is used

Manual runs: `curl -H "authorization: Bearer $TRKR_API_TOKEN" "$TRKR_URL/api/garmin/sync?days=3"` (days 1-30, 120 s limit).

Diagnostics without touching your account: `GET /api/garmin/sync?probe=1` (same auth) reports the Python runtime, that `garminconnect` and `curl_cffi` import, and whether Garmin's token endpoint answers from Vercel (HTTP 400 `invalid_grant` is the healthy answer; 403 or an HTML body means Vercel's IPs are blocked).

`vercel.json` sets `"framework": "nextjs"`. The Vercel project's preset is currently "Other", and with that setting a build outputs only static files and drops the Next.js app. Keep that line, or set the preset to Next.js in the dashboard.

## Config

Scripts read `TRKR_URL` and `TRKR_API_TOKEN` from the environment, else from `~/.config/trkr/env` (`KEY=value` lines). `TRKR_TZ` is honored too. Nothing else is stored locally: no tokens, no password.

## Failure modes

| Symptom (`garmin_status.lastStatus`) | Cause | What to do |
|---|---|---|
| `reauth_required` | Refresh token expired or revoked, you changed your Garmin password, or Garmin rejected the session | `uv run scripts/garmin/login.py` |
| `error`: "rate limited" / HTTP 429 | Too many logins or requests | Wait 15-30 minutes. Do not loop login attempts |
| `error`: "Garmin login failed ... blocked" | Bot protection (Cloudflare) on this network, typical for datacenter IPs | Use the local schedule; disable the Vercel cron by removing `crons` from `vercel.json`. Check `?probe=1` |
| `error`: "cannot reach trkr" | Wrong `TRKR_URL` or token, or trkr is down | Check `~/.config/trkr/env` |
| `partial` | One endpoint failed (for example no HRV on that day) | Usually fine. `lastError` lists which. A persistent one means a Garmin response shape changed, see below |
| Login itself fails in `login.py` | Library out of date after a Garmin change | Bump `garminconnect` in the `# /// script` header of `login.py`/`sync.py` and in `requirements.txt` (check the project's GitHub issues), then retry |
| Rows missing or fields empty | Garmin renamed fields | Mapping lives in `scripts/garmin/trkr_garmin.py` (`map_*`). Raw payloads are in `raw`, so a fixed parser can be backfilled with `--days` |
| Duplicate-looking data after switching schedules | None expected | Upserts are idempotent; nothing to do |

If the Vercel cron and the local job both refresh tokens at nearly the same moment, one may save an older blob. The symptom is a single `reauth_required`; run `login.py` again. Prefer a single schedule to avoid it.

## Testing without Garmin

`scripts/garmin/fixtures/` holds Garmin-shaped sample payloads. Run the full mapping and push path against a dev server:

```bash
TRKR_TODAY=2026-10-16 TRKR_URL=http://localhost:3077 TRKR_API_TOKEN=dev-token \
  python3 scripts/garmin/trkr_garmin.py --days 3 --fixtures scripts/garmin/fixtures [--dry-run -v]
```

Fixture mode skips the Garmin login, token handling and status recording. The payload shapes in the fixtures follow python-garminconnect 0.3.19 and Garmin's usual responses, but they were written without a live account, so the first real `--dry-run -v` is the real check.

## Watch item: two runners

Both the local LaunchAgent (every 3h) and the Vercel cron (daily, 05:00 UTC) refresh and save tokens. If one run reports `reauth_required` right after the other succeeded, they are overwriting each other's tokens. Fix: only save tokens back when the long-lived part changed, or disable one runner.
