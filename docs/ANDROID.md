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
