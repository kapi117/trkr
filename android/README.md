# trkr Android

A WebView shell around https://trkr-sable.vercel.app plus a Health Connect sync and (0.2.0) automatic activity detection. Spec and ingest contract: `docs/ANDROID.md`.

## Build

```sh
export JAVA_HOME=/opt/homebrew/opt/openjdk@17 ANDROID_HOME=/opt/homebrew/share/android-commandlinetools
cd android
./gradlew assembleRelease
cp app/build/outputs/apk/release/app-release.apk ../public/trkr.apk
```

`public/trkr.apk` is committed and served behind the site login. Toolchain: Gradle 8.11.1 (wrapper), AGP 8.9.1, Kotlin 2.0.21, JDK 17.

`compileSdk` is 36 because `androidx.health.connect:connect-client:1.1.0` requires it. `targetSdk` stays 35, so runtime behaviour is Android 15.

R8 is off (the APK is about 14 MB). Turn it on later with keep rules for the JS bridge.

## Signing

The release build is signed with `android/keystore/trkr-release.jks` (alias `trkr`, PKCS12, so one password for store and key). Gradle reads the password from, in order:

1. env `TRKR_ANDROID_KEYSTORE_PASSWORD` and `TRKR_ANDROID_KEY_PASSWORD`
2. `android/keystore.properties` with `storePassword=` and `keyPassword=`

The keystore and properties file are gitignored. The passwords are also in `.env.secrets.production`. Without credentials the release APK is built unsigned. Back up the keystore: Android only updates an app when the signature matches, so losing it means uninstalling and reinstalling (and losing app data).

## Bump the version

In `app/build.gradle.kts`, raise `versionCode` by one and set `versionName`. Rebuild, copy the APK to `public/trkr.apk`, deploy the site. The app installs over the old one.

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

## Phone setup

Install the APK, open the app, sign in, go to Settings, tap Connect this phone, then Health Connect permissions (allow all, including background and history), then Sync now.

For detection: Settings > Detection > Enable detection (allow Physical activity, Location, then Location > Allow all the time), then Battery: allow background. Set Home and Office under Places.
