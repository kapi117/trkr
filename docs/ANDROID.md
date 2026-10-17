# trkr Android app

A thin native shell around the web app (same UI, it's a WebView on https://trkr-sable.vercel.app) that adds what a browser can't do: read Health Connect in the background and push it to trkr. Garmin Connect, Caliber and Samsung Health all write into Health Connect on Kacper's phone (Android 14+), so this one bridge brings in phone steps, Samsung sleep, Caliber sessions and watch data.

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
      "steps": 2410,                  // optional, from Health Connect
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

Bridge additions: `status()` adds `activityGranted`, `backgroundLocationGranted`, `detecting`, `queuedSegments`; new `openActivityPermissions()` walks through Physical activity, then Location, then "Allow all the time".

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
