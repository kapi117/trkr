package app.trkr

import android.content.Context
import org.json.JSONObject

/** Remote app settings (GET /api/app/settings), see docs/ANDROID.md. */
data class AppSettingsData(
    val detectionEnabled: Boolean = true,
    val notifyDetected: Boolean = true,
    val minWalkMinutes: Int = 10,
    val minRideMinutes: Int = 2,
    val syncIntervalMinutes: Int = 60,
    val autoUpdate: Boolean = true,
    val locationHistory: Boolean = true,
) {
    fun toJson(): JSONObject = JSONObject()
        .put("detectionEnabled", detectionEnabled)
        .put("notifyDetected", notifyDetected)
        .put("minWalkMinutes", minWalkMinutes)
        .put("minRideMinutes", minRideMinutes)
        .put("syncIntervalMinutes", syncIntervalMinutes)
        .put("autoUpdate", autoUpdate)
        .put("locationHistory", locationHistory)

    companion object {
        fun parse(o: JSONObject): AppSettingsData {
            val d = AppSettingsData()
            return AppSettingsData(
                detectionEnabled = o.optBoolean("detectionEnabled", d.detectionEnabled),
                notifyDetected = o.optBoolean("notifyDetected", d.notifyDetected),
                minWalkMinutes = o.optInt("minWalkMinutes", d.minWalkMinutes).coerceIn(1, 240),
                minRideMinutes = o.optInt("minRideMinutes", d.minRideMinutes).coerceIn(1, 240),
                syncIntervalMinutes = o.optInt("syncIntervalMinutes", d.syncIntervalMinutes).coerceIn(15, 360),
                autoUpdate = o.optBoolean("autoUpdate", d.autoUpdate),
                locationHistory = o.optBoolean("locationHistory", d.locationHistory),
            )
        }
    }
}

object AppSettings {
    private fun prefs(ctx: Context) =
        ctx.applicationContext.getSharedPreferences("trkr_settings", Context.MODE_PRIVATE)

    /** Last settings fetched from the server, or the defaults before the first fetch. */
    fun current(ctx: Context): AppSettingsData {
        val raw = prefs(ctx).getString("json", null) ?: return AppSettingsData()
        return try {
            AppSettingsData.parse(JSONObject(raw))
        } catch (_: Exception) {
            AppSettingsData()
        }
    }

    /** Blocking GET. Null on any failure (offline, 401, bad body): the cache stays. */
    private fun fetch(token: String): AppSettingsData? {
        return try {
            Http.client.newCall(Http.request("/api/app/settings", token).get().build()).execute().use { res ->
                if (!res.isSuccessful) return null
                val o = JSONObject(res.body?.string().orEmpty())
                AppSettingsData.parse(Http.unwrap(o, "detectionEnabled"))
            }
        } catch (_: Exception) {
            null
        }
    }

    /** Fetches, caches and applies the settings. Returns the settings now in force. */
    suspend fun refresh(ctx: Context): AppSettingsData {
        val app = ctx.applicationContext
        val token = Store(app).token ?: return current(app)
        val old = current(app)
        val fresh = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { fetch(token) } ?: return old
        prefs(app).edit().putString("json", fresh.toJson().toString()).putLong("fetchedAtMs", System.currentTimeMillis()).apply()
        if (!fresh.locationHistory) LocationQueue.clear(app)

        if (fresh.detectionEnabled != old.detectionEnabled) {
            if (fresh.detectionEnabled) Detection.register(app) else Detection.unregister(app)
        }
        // Reschedules only when the interval differs from what is scheduled (see Sync).
        Sync.schedulePeriodic(app)
        return fresh
    }

    /**
     * Refreshes the settings when the cache is older than [maxAgeMs], so a decision made right after a
     * segment closes (minimum lengths) does not rest on settings changed on the server since.
     */
    suspend fun refreshIfStale(ctx: Context, maxAgeMs: Long = 10 * 60_000L) {
        val at = prefs(ctx).getLong("fetchedAtMs", 0)
        if (System.currentTimeMillis() - at >= maxAgeMs) refresh(ctx)
    }

    /** The interval the periodic worker was last enqueued with. */
    fun scheduledInterval(ctx: Context): Int = prefs(ctx).getInt("scheduledInterval", 60)

    fun setScheduledInterval(ctx: Context, minutes: Int) {
        prefs(ctx).edit().putInt("scheduledInterval", minutes).apply()
    }
}
