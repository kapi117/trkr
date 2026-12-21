# trkr Android

A WebView shell around your trkr deployment plus a Health Connect sync, (0.2.0) automatic activity detection and (0.3.0) self-update, notifications and remote settings (0.4.0) reminders as exact-alarm notifications and (0.5.0) a home-screen voice widget, a new launcher icon and theme-aware system bars, (0.6.0) GPS-backed ride detection and fresher data and (0.7.0) location history. Spec and ingest contract: `docs/ANDROID.md`.

## Point it at your deployment

The app talks to one trkr URL, baked in at build time. Set it in `android/local.properties` (gitignored):

```properties
trkr.baseUrl=https://your-trkr.vercel.app
```

or pass `-Ptrkr.baseUrl=...` to Gradle, or set `TRKR_BASE_URL`. Without it the build points at the placeholder `https://your-trkr.vercel.app`. On first launch, log in to the site inside the app; Settings > Android app hands the API token to the app through the JS bridge.

## Build and release

```sh
android/scripts/release.sh "What changed in this version"
```

The script builds `assembleRelease` (JDK 17 and the Android SDK are found at the Homebrew paths, override with `JAVA_HOME` and `ANDROID_HOME`), checks that the signing certificate matches `TRKR_ANDROID_CERT_SHA256` (when set) and the current `public/trkr.apk`, copies the APK to `public/trkr.apk`, and rewrites `src/lib/app-version.ts` (version from `app/build.gradle.kts`, the notes argument, sha256, size). Then commit and deploy the site. Phones update themselves.

`public/trkr.apk` is committed and served behind the site login. Toolchain: Gradle 8.11.1 (wrapper), AGP 8.9.1, Kotlin 2.0.21, JDK 17.

`compileSdk` is 36 because `androidx.health.connect:connect-client:1.1.0` requires it. `targetSdk` stays 35, so runtime behaviour is Android 15.

R8 is off (the APK is about 14 MB). Turn it on later with keep rules for the JS bridge.

## Signing

The release build is signed with `android/keystore/trkr-release.jks` (alias `trkr`, PKCS12, so one password for store and key). Gradle reads the password from, in order:

1. env `TRKR_ANDROID_KEYSTORE_PASSWORD` and `TRKR_ANDROID_KEY_PASSWORD`
2. `android/keystore.properties` with `storePassword=` and `keyPassword=`

The keystore and properties file are gitignored; keep the passwords in a password manager. Without credentials the release APK is built unsigned. Back up the keystore: Android only updates an app when the signature matches, so losing it means uninstalling and reinstalling (and losing app data).

## Bump the version

In `app/build.gradle.kts`, raise `versionCode` by one and set `versionName`, then run `android/scripts/release.sh "notes"` (see above). The app installs over the old one.

## How sync works

- `SyncWorker` runs hourly (network required) and on demand (`TrkrAndroid.syncNow()`).
- First run per record type: backfill 180 days with the history permission, else 30 days. Daily aggregates are backfilled the same way once.
- After that each record type has its own Health Connect changes token (so deletions know their type). An expired token triggers a re-read of the last 30 days.
- Every run also re-reads exercise sessions of the last 3 days (heart rate often lands after the session) and sends daily aggregates for the last 3 local days.
- Batches hold at most 300 records. A 401 is stored as the last result and not retried.

## Activity detection (0.2.0)

- `Detection` registers Activity Recognition transitions (ENTER and EXIT for walking, running, cycling, vehicle) with a mutable `PendingIntent` to `TransitionReceiver`. It re-registers on app start and resume, in the hourly `SyncWorker`, and on boot or app update (`BootReceiver`).
- ENTER stores an open movement `{type, start, startLoc}` in `MovementStore` (SharedPreferences `trkr_movement`). EXIT of the same type, or an ENTER of a different type, closes it into a segment. Open movements older than 6 h are dropped. Segments under 2 minutes are dropped on the phone (the server needs 5 to 10).
- Locations come from fused location (balanced power, `lastLocation` fallback), rounded to 4 decimals with `accuracyM`, and are skipped without permission. Steps are the Health Connect `COUNT_TOTAL` over the window for walk and run. Confidence is a heuristic: 70, 85 with steps, 50 when Health Connect shows none (the Transition API gives no confidence).
- The receiver does its work under `goAsync()` with a 9 s cap (location 4 s + 1 s fallback, steps 2 s, so a close always fits). Segments queue locally (max 500, aged out after 14 days) and `MovementWorker` uploads them to `POST /api/ingest/movement` right after an exit (network constraint) and from `SyncWorker`. A segment leaves the queue only on HTTP 2xx. A batch rejected with 400, 413 or 422 is retried one by one.
- Bridge: `openActivityPermissions()` walks Physical activity, Location, then a short explanation and "Allow all the time". `openBatterySettings()` asks for the battery optimisation exemption (fallback: app details). `status()` adds `activityGranted`, `locationGranted`, `backgroundLocationGranted`, `detecting`, `queuedSegments`, `lastSegment` and `batteryUnrestricted`.
- The WebView grants geolocation to the trkr origin once the runtime location permission is held, so Settings > Places can set Home and Office.
- Play services pulls in an old Fragment that fails the ActivityResult lint check, so `androidx.fragment` is pinned.

## Updates, notifications, remote settings (0.3.0)

- `Updater` calls `GET /api/app/latest` (Bearer) and compares `versionCode` with `BuildConfig.VERSION_CODE`. A newer build is downloaded from `/trkr.apk` with the same Bearer header (OkHttp, streamed to `cacheDir/update`), checked against the sha256, and installed through a `PackageInstaller` session (`USER_ACTION_NOT_REQUIRED` on Android 12+). `InstallReceiver` gets the status: when Android wants a tap it shows the confirmation if the app is open, otherwise a notification "trkr X ready, tap to update". It checks on app start (at most every 30 min) and in every `SyncWorker` run, only when the remote `autoUpdate` is true. Needs "Install unknown apps" for trkr once (`REQUEST_INSTALL_PACKAGES`); the Settings Update button and the notification open that screen when it is off.
- After a movement upload, each newly inserted item in the response `items` becomes a notification "Commute ride, 22 min, logged" (channel "Detected activity") with Undo (a Worker calls `delete_activity`, then the text becomes "Removed") and Open (the app at `/log`). Channel "Updates" carries update notifications. `POST_NOTIFICATIONS` is requested as a step of `openActivityPermissions()` and by `openNotificationPermission()`.
- `AppSettings` fetches `GET /api/app/settings` at the start of every sync and at app start, caches it in prefs and applies it: `detectionEnabled` (unregisters or registers transitions), `syncIntervalMinutes` (clamped 15..360, the periodic work is replaced with `UPDATE` only when it changed), `minWalkMinutes` and `minRideMinutes` (segments below them are dropped before upload), `notifyDetected`, `autoUpdate`.
- Bridge additions: `status()` adds `updateAvailable` (`{versionName, notes}` or null), `canInstallPackages`, `updating`, `updateError`, `notificationsGranted` and `settings`; new `checkForUpdate()`, `installUpdate()` and `openNotificationPermission()`.

## Reminders (0.4.0)

- `ReminderScheduler` (`Reminders.kt`) fetches `GET /api/app/reminders` (Bearer) and caches the JSON in prefs `trkr_reminders`. For each reminder it computes the next occurrence in the server `tz` (`ZonedDateTime`: daily = next time on an allowed weekday, today if still ahead; once = `at` if in the future, else skipped) and arms one alarm with `setExactAndAllowWhileIdle` (`RTC_WAKEUP`). Each alarm has its own `PendingIntent` (request code from the id hash, plus a per-id data URI, `FLAG_IMMUTABLE | FLAG_UPDATE_CURRENT`). Alarms of reminders that disappeared or became inactive are cancelled. Signing out clears the cache and all alarms.
- Permissions: `USE_EXACT_ALARM` (no prompt, allowed for reminder apps) and `SCHEDULE_EXACT_ALARM` with `maxSdkVersion=32`. If `canScheduleExactAlarms()` is false (Android 12, 12L) it falls back to `setAndAllowWhileIdle` (can be late); `status().reminders.exactAllowed` shows this.
- Runs on app start, every `SyncWorker` run, bridge `refreshReminders()`, `BOOT_COMPLETED` and `MY_PACKAGE_REPLACED` (`BootReceiver`, from the cache first, then a fetch), and after an alarm fires (daily re-arm, done before the check so it survives a crash).
- `ReminderReceiver` (alarm, `goAsync`) calls `POST /api/app/reminders/{id}/check` with a 5 s timeout. `fire=false` is skipped silently. Otherwise, or on any network error, it posts the notification (channel "Reminders", `IMPORTANCE_HIGH`) from the server or cached title and body. Tap opens `MainActivity`.
- Actions: **Done** (only with a `trackerKey`) shows "Logging", enqueues `ReminderDoneWorker` (network constraint, retries) that POSTs `log_entry {"tracker": key, "source": "phone"}`, then shows "Logged" without actions. **Snooze 15 min** removes the notification and sets a one-shot alarm that re-posts the same notification without a check.
- Bridge: `refreshReminders()`; `status()` adds `reminders: {count, nextAt, exactAllowed}` (upcoming alarms from the cache).

## Widget, icon, theme (0.5.0)

- Launcher icon: adaptive. Background is solid `#F0EEE9` (`@color/ic_launcher_background`), foreground `drawable/ic_launcher_foreground.xml` is `src/app/icon.svg` (shadow square, lemon square with border, "t") scaled 1.1x and centred, so everything stays inside the 72dp circle of the 108dp canvas. `ic_launcher_monochrome.xml` is only the "t" (themed icons, Android 13+). `mipmap-anydpi-v26/ic_launcher.xml` and `ic_launcher_round.xml` use them; the PNGs in `mipmap-*dpi` are legacy fallbacks (unused at minSdk 28). The notification small icon `ic_stat_trkr` is the same "t".
- Widget "Talk to trkr" (`TalkWidget`, `res/xml/talk_widget_info.xml`, layout `widget_talk.xml`): default 4x1, resizable (below about 190dp wide the label is hidden), Cloud Dancer card with a 2dp border and offset shadow, dark colours from `values-night` (`widget_*` colours). Preview: `drawable-nodpi/widget_preview.png` (and the layout itself on Android 12+).
- Mic: `VoiceActivity` (translucent, no UI, `taskAffinity=""`) starts `RecognizerIntent.ACTION_RECOGNIZE_SPEECH` (free form, `en-GB`, prompt "Tell trkr"). The first time on Android 13+ it asks for the notification permission. Not connected: opens the app at `/settings`. No recogniser: opens `/?compose=1`. A result goes to `Assistant.send`, which posts the ongoing notification "Sending to trkr..." (channel "Assistant", high importance) and enqueues an expedited `AssistantWorker` (network constraint). The worker POSTs `{"text"}` to `/api/assistant/quick` (Bearer) and the reply replaces the notification (BigTextStyle, Open action, the spoken text as subtext). 401 shows a reconnect message, other failures show the server `reply` or a generic "Nothing was saved". It retries only when the request never left the phone (unknown host, connection refused), never after a read timeout, so an action is not run twice.
- Type: opens `MainActivity` at `/?compose=1`. `Notifier.voiceIntent` (extra `voice=true`, appends `voice=1`) is there for later.
- Bridge: `setTheme("light" | "dark")` (the web calls `window.TrkrAndroid?.setTheme?.(resolved)`). It sets the root and WebView background (the app draws edge to edge, so that is what colours the bars), status and navigation bar colours (`#F0EEE9` or `#151411`) and the icon contrast (`isAppearanceLightStatusBars` and navigation). The mode is kept in prefs `trkr_settings.themeMode` and applied in `onCreate` before the page loads; without it the system night mode decides.
- Add the widget: long-press the home screen, Widgets, trkr, "Talk to trkr".

## Better ride detection (0.6.0)

Why: a 2.5 km, 10 minute ride was logged as "Walk, 23 min, home to home, 101 steps" (Activity Recognition said WALKING, the end place was a cached fix at home, the timing was off). Supersedes the 0.2.0 notes on locations and steps below.

- **Fresh places.** `Fixes.best` uses `getCurrentLocation(PRIORITY_HIGH_ACCURACY)` with a cancellation token (20 s), then `lastLocation` only if younger than 2 minutes, else no location. A stale fix is never sent. The broadcast receiver cannot wait 20 s (goAsync gives about 10), so it only persists state. A closed segment is queued right away, marked `xPending`, and `SegmentWorker` (plain WorkManager, no constraints) adds the end place and the Health Connect steps. The end place is the last tracked fix when it is within 2 minutes of the end, else a fresh fix when the segment ended under 5 minutes ago, else none. The start place of an Activity Recognition movement is a tracked fix within 2 minutes, else a fresh fix from the worker.
- **GPS sampling** (`Tracking.kt`). One PendingIntent to `LocationReceiver`, two profiles, re-requested by `Detection.register` (app start and resume, the hourly worker, boot and app update). `segment`: a walk, run or ride is open, high accuracy, 30 s, 20 m displacement, batched up to 90 s; accumulates path distance, max speed, the last fix and the fastest stretch (above 8 km/h, tolerating pauses under 90 s) in the open movement (persisted, so process death loses nothing). Fixes with accuracy over 50 m, out of order, or an implied speed over 60 km/h are ignored; the implied speed is the floor of the speed used because reported speed is often 0. Segment sampling stops when the movement closes or after 3 hours. `idle`: nothing open, balanced power, 60 s, 50 m displacement, batched up to 3 minutes. `off`: detection disabled remotely, not signed in, no "Allow all the time", or a segment open for over 3 hours.
- **Faster pickup.** In `idle`, two consecutive fixes above 8 km/h (and under 45 km/h) open a movement with `source=gps`, starting at the fix before the first fast one. If Activity Recognition then reports an ENTER, it relabels that movement instead of splitting it. A gps-opened movement not confirmed by Activity Recognition closes at its last moving fix after 3 minutes below 2 km/h (a delayed `TrackCheckWorker` notices it, since a still phone sends no fixes). Its type comes from the average speed: 11 to 35 km/h ride, 8 to 11 run, otherwise dropped, and dropped too when Activity Recognition reported a vehicle around then (bus, car).
- **Local classification** (`SegmentRules`). Before upload a walk or run with `distanceM / duration >= 11 km/h` and steps unknown or under 60 a minute becomes a ride (same condition as the server). Beyond the server: a walk or run whose fastest GPS stretch lasted 3 minutes or more at 11 km/h or more becomes a ride trimmed to that stretch (start, end, places, distance), which fixes an Activity Recognition walk that swallowed a ride. Then neighbours of the same final type less than 3 minutes apart are merged (sum of distance and steps, max speed, first start place, last end place), and a segment under 3 minutes of another type between two of the same type is absorbed (red light reported as WALKING or STILL).
- **Hold-back.** Merging needs the next segment, so upload is delayed: `flush` skips segments younger than 3 minutes, segments still pending their end place, and segments followed by a movement that started less than 3 minutes after them (all capped at 30 minutes after the end). The upload work has a 3 minute initial delay and reschedules itself while something is held. Detected-activity notifications therefore arrive about 3 minutes after the end.
- **Steps** are `COUNT_TOTAL` over the window, sent only when above 0. Null or 0 means unknown (Health Connect is sparse on this phone) and is omitted; confidence is 70, 80 with GPS distance, 85 with steps.
- **Sync on open.** `Sync.syncOnOpen` (from `MainActivity.onResume`) enqueues the Health Connect and movement sync at most every 10 minutes.
- **Widget.** `AssistantWorker` adds `location: {lat, lng, accuracyM}` to the `/api/assistant/quick` body: a fresh fix (5 s), else `lastLocation` under 5 minutes old, else omitted.
- **Debug.** `status().detection` has `lastSegments` (last 5, newest first, queued ones included: `id`, `type`, `start`, `end`, `distanceM`, `avgSpeedKmh`, `steps`, `uploaded`, optional `note`), `samplingMode` (`off`, `idle`, `segment`) and `samplingError`.
- **Battery.** The idle profile is the recurring cost: a balanced-power request with a 50 m displacement filter and batching, so a phone lying still produces no wakeups. It runs only while the remote `detectionEnabled` is true, the phone is signed in and "Allow all the time" is granted; turning detection off removes the request. The segment profile is high accuracy but only during walks, rides and runs. There is no separate switch. Android limits location delivery to apps in the background (a few updates an hour for apps without a foreground service, less under ColorOS battery limits), so the 30 s cadence is a request, not a promise: batching and "Allow all the time" plus the battery exemption help, only a foreground service with a visible notification would guarantee it (not built). Expect the fast pickup to be late or absent at times; Activity Recognition remains the primary trigger.
- Not built: trimming the end of an Activity Recognition segment to the last moving fix (a still phone sends no fixes, so silence cannot be told from lost signal).

## Location history (0.7.0)

- `LocationQueue` keeps every fix the app already receives in `filesDir/locations.jsonl` (one JSON point per line, oldest first): idle and in-segment sampling (`Tracking.onLocations`, mode `idle` or `moving` by whether a walk, run or ride is open) plus the fresh fixes `SegmentWorker` takes at a segment start and end (`moving`). Point: `at` (ISO), `lat`, `lng` (5 decimals), `accuracyM`, `speedKmh`, `mode`. Fixes with accuracy over 100 m are skipped, a repeat of the last timestamp is ignored. `speedKmh` is `Location.speed` when the fix has one, else the distance from the previous queued fix over the time between them (up to 15 minutes apart), else omitted. The queue is capped at 20,000 points (the oldest are dropped, trimmed in steps of 500). Count, last upload time and the previous fix are in prefs `trkr_locations`, so `status()` never reads the file.
- No new location request: this only stores what detection samples, so it needs detection enabled, "Allow all the time" and sign-in like everything else.
- `LocationSync.flush` runs in every `SyncWorker` run (hourly or the interval from remote settings, and the on-open sync, which is a `SyncWorker` run): up to 2000 points per `POST /api/ingest/locations` (Bearer, `{deviceId, points}`), at most 10 batches per run, removed from the queue only on 2xx. 401 stops (no retry), other 4xx leave the points queued, 5xx and network errors throw so WorkManager retries.
- Remote `locationHistory` (default true when the server omits it): false stops queueing and clears the queue (done when the setting is fetched as false, and again at the start of an upload run). Signing out clears it too.
- Bridge: `status().locationHistory` is `{enabled, queued, lastUploadAt}`.
- Short rides fix: the local floor for a closed movement is now `min(minWalkMinutes, minRideMinutes)` capped at 2 minutes (was a fixed 2), the trim-to-ride rule needs a fast stretch of `minRideMinutes` (was a fixed 3 minutes), and the default `minRideMinutes` before the first fetch is 2. `MovementWorker` refreshes the remote settings when the cache is older than 10 minutes before it judges lengths, so a segment is not dropped as "below the minimum length" on an old copy. The merge hold now ignores a movement that cannot merge (a different type that already lasts 3 minutes or more), so a ride that ends at home no longer waits for the walk to the door (cap was 30 minutes). `SyncWorker` also reschedules a held upload instead of waiting an hour.
- Battery: no extra wakeups or location requests. The cost is a file append per delivered batch (about one a minute while moving, one every few minutes idle) and one HTTPS POST per sync (about 100 bytes a point, so roughly 150 KB for a busy hour).

## Phone setup

Install the APK, open the app, sign in, go to Settings, tap Connect this phone, then Health Connect permissions (allow all, including background and history), then Sync now.

For detection: Settings > Detection > Enable detection (allow Physical activity, Location, then Location > Allow all the time), then Battery: allow background. Set Home and Office under Places.

For the widget: allow notifications (the reply comes as one) and connect the phone. For reminders: keep notifications allowed (including the Reminders channel). No exact-alarm prompt is needed on Android 13+.
