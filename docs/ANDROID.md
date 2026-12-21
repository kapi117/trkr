# trkr Android app

A thin native shell around the web app (same UI, it's a WebView on your trkr deployment, set with `trkr.baseUrl`, see `android/README.md`) that adds what a browser can't do: read Health Connect in the background and push it to trkr. Garmin Connect, Caliber and Samsung Health all write into Health Connect on the phone (Android 14+), so this one bridge brings in phone steps, Samsung sleep, Caliber sessions and watch data.

## Ingest contract

`POST /api/ingest/health-connect`, header `Authorization: Bearer <TRKR_API_TOKEN>`, JSON body:

```jsonc
{
  "deviceId": "pixel-8",            // stable per install
  "appVersion": "0.1.0",
  "records": [
    {
      "type": "ExerciseSession",    // see types below
      "id": "hc-metadata-uuid",     // Record.metadata.id, stable
      "origin": "com.garmin.android.apps.connectmobile", // metadata.dataOrigin.packageName
      "start": "2026-10-16T18:02:00Z",  // ISO instant (UTC)
      "end": "2026-10-16T19:10:00Z",    // omit for instantaneous records
      "data": { /* type-specific, below */ }
    }
  ],
  "daily": [
    // HC aggregate API per local day (already deduped across apps by HC priority)
    { "date": "2026-10-16", "steps": 8123, "distanceM": 6120.5, "activeKcal": 412, "totalKcal": 2410, "floors": 9 }
  ],
  "deleted": [ { "type": "ExerciseSession", "id": "hc-metadata-uuid" } ]
}
```

Record types and `data`:

| type | data |
|---|---|
| ExerciseSession | `{ exerciseType: number, exerciseTypeName: string, title?, notes?, distanceM?, activeKcal?, avgHr?, maxHr?, segments?: [{ start, end, segmentType: number, segmentTypeName: string, repetitions? }] }` (distance, kcal, HR aggregated by the app over the session window) |
| SleepSession | `{ title?, notes?, stages: [{ start, end, stage: number }] }` (HC stage ints: 1 awake, 2 sleeping, 3 out of bed, 4 light, 5 deep, 6 REM, 7 awake in bed) |
| RestingHeartRate | `{ bpm }` |
| HeartRateVariabilityRmssd | `{ rmssdMs }` |
| Weight | `{ kg }` |
| BodyFat | `{ percent }` |
| OxygenSaturation | `{ percent }` |
| Nutrition | `{ name?, mealType?: number, energyKcal?, proteinG?, carbsG?, fatG?, fiberG? }` |

Response: `{ data: { activities: {inserted, updated, skipped}, sleep: {...}, metrics: {...}, meals: {...} } }`. Idempotent: re-sending the same records updates in place (`external_id = hc:<type>:<id>`).

Server rules:
- Exercise sessions from Garmin Connect are skipped when the direct Garmin sync is connected (it already has them, with richer data). Any session overlapping an existing activity of the same type within 10 minutes is merged instead of duplicated.
- Daily aggregates become metrics `steps`, `distance_km`, `active_kcal` with source `health_connect`.

## App

- Kotlin, package `app.trkr`, minSdk 28, target/compile 35. Release APK signed with `android/keystore/trkr-release.jks` (gitignored; passwords in `.env.secrets.production`). Losing the keystore means uninstalling to update.
- WebView with persistent cookies, file upload (camera + gallery) and microphone for the assistant.
- JS bridge `window.TrkrAndroid` (only for the trkr origin): `setToken(token)`, `status()` (JSON), `syncNow()`, `openHealthPermissions()`.
- Health Connect read permissions for the types above, plus `READ_HEALTH_DATA_IN_BACKGROUND` and `READ_HEALTH_DATA_HISTORY`. WorkManager syncs hourly; first run backfills 180 days.
- Install: download `/trkr.apk` from the logged-in site, allow "Install unknown apps" for Chrome, open it.

## Activity detection (0.2.0)

The app listens to Android's Activity Recognition Transition API (Google Play services) for WALKING, RUNNING, ON_BICYCLE and IN_VEHICLE enter/exit events. A finished movement (enter, then exit of the same type) becomes a segment with its start/end location (fused location, rounded to 4 decimals) and step count from Health Connect over the window. Segments queue locally and upload with the next sync (and immediately after an exit when online).

`POST /api/ingest/movement`, header `Authorization: Bearer <TRKR_API_TOKEN>`:

```jsonc
{
  "deviceId": "cph2399-7601",
  "segments": [
    {
      "id": "uuid-generated-on-device",
      "type": "walk",                 // walk | run | ride | vehicle
      "start": "2026-10-17T07:41:00Z",
      "end": "2026-10-17T08:03:00Z",
      "startLoc": { "lat": 51.5321, "lng": -0.1053, "accuracyM": 25 },   // optional
      "endLoc": { "lat": 51.5079, "lng": -0.0877, "accuracyM": 30 },     // optional
      "steps": 2410,                  // optional, from Health Connect; omitted when unknown or 0
      "distanceM": 2480,              // optional, GPS path length (0.6.0)
      "maxSpeedKmh": 21.4,            // optional, GPS (0.6.0)
      "confidence": 80                // optional
    }
  ]
}
```

Server rules (src/lib/tools/movement.ts):
- Minimum length: walk 10 min, run 5 min, ride 5 min. Vehicle segments are not activities; they are dropped.
- Places: `home` and `office` (Settings > Places, saved with save_places). A ride or walk that starts within 300 m of one and ends within 300 m of the other is a commute (`isCommute`, title "Commute ride" / "Commute walk"). Other titles: "Walk", "Ride", "Run".
- Skips anything overlapping an existing activity (watch, Caliber, manual). When a watch activity arrives later and overlaps a phone-detected one, the phone one is removed (the watch has better data).
- Idempotent on `phone:<id>`, source `phone`.
- A walk or run with `distanceM / duration >= 11 km/h` and steps unknown or under 60 a minute is reclassified as a ride (the phone does the same before upload, so both agree).

Bridge additions: `status()` adds `activityGranted`, `backgroundLocationGranted`, `detecting`, `queuedSegments`; new `openActivityPermissions()` walks through Physical activity, then Location, then "Allow all the time".

## Better ride detection (0.6.0)

A 2.5 km, 10 minute ride was logged as a 23 minute walk (Activity Recognition said WALKING, the end place was a stale cached fix). Changes, all on the phone except the two new segment fields:

- Segments carry `distanceM` (GPS path length, fixes with accuracy over 50 m or an implied speed over 60 km/h ignored) and `maxSpeedKmh`, when the phone had at least two fixes. `steps` is omitted when Health Connect has none or 0 (sparse on this phone): unknown is not zero. `startLoc` and `endLoc` come from a fresh high accuracy fix (20 s) or a fix younger than 2 minutes, else they are omitted; a stale cached fix is never sent.
- While a walk, run or ride is open the phone samples location (30 s, 20 m displacement, batched) in the background (needs "Allow all the time"), for at most 3 hours. With nothing open it samples at the slower idle cadence (60 s, 50 m, balanced power) and opens a movement itself after two consecutive fixes above 8 km/h, closing it after 3 minutes below 2 km/h unless Activity Recognition confirmed it. Both depend on the remote `detectionEnabled`.
- Local classification before upload: walk or run at 11 km/h or more average (steps unknown or under 60 a minute) becomes `ride`; an Activity Recognition walk containing a 3 minute or longer stretch at 11 km/h or more becomes a `ride` trimmed to that stretch. Segments of the same final type less than 3 minutes apart are merged (a short segment of another type between two of them is absorbed). Upload is delayed about 3 minutes to allow this, so the "logged" notification comes about 3 minutes after the end.
- App open or resume enqueues the Health Connect and movement sync (at most every 10 minutes).
- `POST /api/assistant/quick` now accepts `{ "text": "...", "location": { "lat": 51.5321, "lng": -0.1053, "accuracyM": 12 } }` from the widget: a fresh fix (5 s), else a cached one under 5 minutes old, else `location` is omitted.
- Bridge: `status().detection` adds `lastSegments` (last 5, newest first: `id`, `type`, `start`, `end`, `distanceM`, `avgSpeedKmh`, `steps`, `uploaded`, optional `note`), `samplingMode` (`off`, `idle`, `segment`) and `samplingError`.

Limits: Android throttles background location for apps without a foreground service, so the requested cadence is not guaranteed and pickup can be late. Activity Recognition stays the primary trigger. Battery: the idle profile is the recurring cost and is only active while `detectionEnabled` is true.

## Updates, notifications, remote settings (0.3.0)

**Self-update.** `GET /api/app/latest` (Bearer token) returns `{ versionCode, versionName, notes, sha256, sizeBytes, url: "/trkr.apk" }`, generated from `src/lib/app-version.ts` (rewritten by `android/scripts/release.sh` on every release). The app checks on start and in the hourly worker. When `versionCode` is newer it downloads `/trkr.apk` with the same Bearer header (the proxy lets a valid Bearer through for that one path), verifies sha256, and installs through a `PackageInstaller` session with `setRequireUserAction(USER_ACTION_NOT_REQUIRED)`. The first self-update shows Android's confirm screen; once trkr is its own installer of record, later updates usually apply silently. A notification ("trkr 0.3.1 ready, tap to update") covers the cases where Android still wants a tap.

**Detection notifications.** `POST /api/ingest/movement` responds with `{ inserted, updated, skipped, reasons, items: [{ segmentId, activityId, title, type, minutes, isCommute }] }`. For each newly inserted item the app posts a notification "Commute ride, 22 min, logged" with actions **Undo** (calls `POST /api/v1/tools/delete_activity {id}` with the Bearer token, then updates the notification to "Removed") and **Open** (opens the app at `/log`). Channel "Detected activity". Respects the remote setting below.

**Remote app settings.** Tools `get_app_settings` / `save_app_settings` (agents and the web can change them), stored server-side. The app reads them via `GET /api/app/settings` (Bearer) on every sync:

```jsonc
{
  "detectionEnabled": true,
  "notifyDetected": true,
  "minWalkMinutes": 10,      // server also enforces
  "minRideMinutes": 5,
  "syncIntervalMinutes": 60, // 15..360
  "autoUpdate": true
}
```

## Reminders (0.4.0)

`GET /api/app/reminders` (Bearer) returns `{ tz, now, reminders: [{ id, title, body, repeat: "daily"|"once", time: "21:30"|null, weekdays: [1..7] (1 = Monday), at: ISO|null, trackerKey, skipIfLogged, updatedAt }] }`. The app fetches it on every sync, on app start, and when the web page calls `TrkrAndroid.refreshReminders()` (the assistant does this after it changes a reminder), and schedules each one as an exact alarm (AlarmManager.setExactAndAllowWhileIdle) for its next occurrence in `tz`, cancelling alarms whose reminder disappeared. Alarms are re-armed after they fire, on boot and on app update.

When an alarm fires the app calls `POST /api/app/reminders/{id}/check` (Bearer, 5 s timeout) which returns `{ fire: true, title, body, trackerKey }` or `{ fire: false, reason: "inactive"|"already_logged" }`. Offline or on error it fires with the cached title. The notification (channel "Reminders", high importance) has actions:
- **Done** (only when trackerKey is set): `POST /api/v1/tools/log_entry {"tracker": trackerKey, "source": "phone"}`, then the notification changes to "Logged".
- **Snooze 15 min**: re-posts in 15 minutes locally.
Tapping it opens the app.

Trackers and reminders are plain tools (`list_trackers`, `log_entry`, `tracker_summary`, `list_reminders`, `save_reminder`, ...), so agents manage them like everything else.

## Widget, icon and theme (0.5.0)

- Home-screen widget "Talk to trkr". The mic opens the system speech dialog (en-GB), then the phone sends `POST /api/assistant/quick {"text"}` (Bearer) in an expedited background job and shows the returned `reply` as a notification (channel "Assistant"). The Type button opens the app at `/?compose=1`; the web app should focus the chat input when it sees `compose=1` (a native `voice=1` variant exists for later). Not connected: the app opens at `/settings`.
- Bridge: `setTheme("light" | "dark")` colours the status and navigation bars. The web app should call `window.TrkrAndroid?.setTheme?.(resolved)` whenever the effective theme changes.
- The launcher icon is an adaptive version of `src/app/icon.svg` with a themed (monochrome) layer.

## Location history (0.7.0)

When the remote setting `locationHistory` is true, the app keeps every GPS fix it already takes (about every 30 s during a walk/ride/run, about every 60 s otherwise) in a local queue and uploads them on each sync to `POST /api/ingest/locations` (Bearer): `{ deviceId, points: [{ at: ISO, lat, lng, accuracyM, speedKmh, mode: "moving"|"idle" }] }`, at most 2000 per request, removing them from the queue on 2xx. Duplicate timestamps are ignored server-side; the server enforces `keepLocationDays` retention. Tool `location_history` (date) returns the day's points, movement, distance and time at Home/Office for maps and questions.

Phone side (0.7.0): points are appended to a local file queue capped at 20,000 (oldest dropped), fixes with accuracy over 100 m are skipped, `speedKmh` is `Location.speed` or computed from the previous fix (omitted when unknown), and `mode` is `moving` while a walk, ride or run is open (including the fresh fixes at its start and end), else `idle`. Upload runs in every sync (hourly worker and the on-open sync), at most 2000 points per request, and points leave the queue only on 2xx. Setting `locationHistory` to false stops queueing and clears the queue. No extra location requests are made. Bridge: `status().locationHistory` is `{ enabled, queued, lastUploadAt }`.

Short rides: the phone's local minimum lengths follow the remote `minWalkMinutes` and `minRideMinutes` (local floor capped at 2 minutes so merging still works), the settings are refreshed before an upload judges a segment if the cache is older than 10 minutes, and a ride is no longer held for merging by a movement of another type that has lasted 3 minutes or more, so a short ride that ends at Home uploads about 3 minutes after it ends.

Pottering walks: Activity Recognition can stay in WALKING for hours while the phone is carried around an office or a flat. The server drops a walk under 40 steps a minute (`low_cadence`), or without steps one that averages under 1.5 km/h on GPS (`stationary`), and keeps only the better of two phone segments over the same stretch (`duplicate_phone`). Old rows are listed and backed up by `scripts/cleanup-phone-walks.ts` (dry run by default).

## Offline gym session (web, no app change)

The live session (`/train/session/<id>`) works on a bad or missing connection. Writes (log, edit, delete set, remove exercise, finish) apply on screen at once and go to a localStorage outbox (`trkr.outbox.v1`, src/lib/offline/outbox.ts), replayed in order with an 8 s timeout and backoff. New sets carry a phone-made uuid and `log_set` ignores an id it already has, so a retry never duplicates a set. The session as last shown is kept in `trkr.session.<id>`.

`public/sw.js` (registered from the session screen in production only) caches `/_next/static/*` and the session page, serves the page from cache after 4 s or offline, and sends an offline app start at `/` to the open workout. It runs in the WebView as is: `domStorageEnabled` is on, `cacheMode = LOAD_DEFAULT` is fine, and a page the worker serves never reaches `onReceivedError`, so the native offline page still covers everything else. Starting a workout, swapping an exercise and discarding still need a connection.
