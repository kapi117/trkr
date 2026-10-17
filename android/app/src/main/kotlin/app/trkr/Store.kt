package app.trkr

import android.content.Context
import android.content.SharedPreferences
import android.os.Build
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import java.time.Instant
import java.util.UUID

/** Private app state: the API token (encrypted when possible) and sync bookkeeping. */
class Store(context: Context) {
    private val ctx = context.applicationContext
    private val state: SharedPreferences = ctx.getSharedPreferences("trkr_state", Context.MODE_PRIVATE)

    private val secure: SharedPreferences by lazy {
        try {
            val key = MasterKey.Builder(ctx).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build()
            EncryptedSharedPreferences.create(
                ctx,
                "trkr_secure",
                key,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
            )
        } catch (_: Exception) {
            ctx.getSharedPreferences("trkr_secure_fallback", Context.MODE_PRIVATE)
        }
    }

    var token: String?
        get() = secure.getString("token", null)?.takeIf { it.isNotBlank() }
        set(v) {
            secure.edit().apply { if (v.isNullOrBlank()) remove("token") else putString("token", v.trim()) }.apply()
        }

    val deviceId: String
        get() {
            state.getString("deviceId", null)?.let { return it }
            val model = Build.MODEL.lowercase().replace(Regex("[^a-z0-9]+"), "-").trim('-').ifEmpty { "android" }
            val id = "$model-${UUID.randomUUID().toString().take(4)}"
            state.edit().putString("deviceId", id).apply()
            return id
        }

    var lastSyncAt: String?
        get() = state.getString("lastSyncAt", null)
        set(v) = state.edit().putString("lastSyncAt", v).apply()

    var lastResult: String?
        get() = state.getString("lastResult", null)
        set(v) = state.edit().putString("lastResult", v).apply()

    /** Last known granted Health Connect permissions, refreshed by [Hc.refreshGranted]. */
    var grantedCache: Set<String>
        get() = state.getStringSet("granted", emptySet()) ?: emptySet()
        set(v) = state.edit().putStringSet("granted", v).apply()

    /** Changes token per record type name, so deletions can be attributed to a type. */
    fun changesToken(type: String): String? = state.getString("ct_$type", null)

    fun setChangesToken(type: String, token: String?) =
        state.edit().apply { if (token == null) remove("ct_$type") else putString("ct_$type", token) }.apply()

    /** Which aggregate permissions the daily backfill ran with; a change triggers a new backfill. */
    var dailyBackfillKey: String?
        get() = state.getString("dailyBackfillKey", null)
        set(v) = state.edit().putString("dailyBackfillKey", v).apply()

    /** Epoch millis when the running sync started, 0 when idle. */
    var syncingSince: Long
        get() = state.getLong("syncingSince", 0L)
        set(v) = state.edit().putLong("syncingSince", v).apply()

    fun recordResult(result: String, success: Boolean) {
        lastResult = result
        if (success) lastSyncAt = Instant.now().toString()
    }

    fun clearSyncState() {
        state.edit().clear().apply()
    }
}
