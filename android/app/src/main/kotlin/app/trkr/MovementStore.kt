package app.trkr

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject

/** The movement currently in progress (ENTER seen, EXIT not yet). */
data class OpenMovement(val type: String, val startMs: Long, val startLoc: JSONObject?)

/**
 * Local state for activity detection: the open movement, the upload queue of finished segments and
 * a few status fields. Plain SharedPreferences JSON, guarded by one process-wide lock.
 */
class MovementStore(context: Context) {
    private val prefs: SharedPreferences =
        context.applicationContext.getSharedPreferences("trkr_movement", Context.MODE_PRIVATE)

    var open: OpenMovement?
        get() = synchronized(LOCK) {
            val raw = prefs.getString("open", null) ?: return null
            try {
                val o = JSONObject(raw)
                OpenMovement(o.getString("type"), o.getLong("start"), o.optJSONObject("startLoc"))
            } catch (_: Exception) {
                null
            }
        }
        set(v) = synchronized(LOCK) {
            val e = prefs.edit()
            if (v == null) {
                e.remove("open")
            } else {
                val o = JSONObject().put("type", v.type).put("start", v.startMs)
                if (v.startLoc != null) o.put("startLoc", v.startLoc)
                e.putString("open", o.toString())
            }
            e.commit()
        }

    fun queue(): List<JSONObject> = synchronized(LOCK) { readQueue() }

    fun queuedCount(): Int = synchronized(LOCK) { readQueue().size }

    /** Adds a finished segment and clears the open movement in one write. */
    fun enqueue(segment: JSONObject) = synchronized(LOCK) {
        val q = readQueue().toMutableList()
        q.add(segment)
        // Bound the queue: keep the newest.
        val kept = q.takeLast(MAX_QUEUE)
        prefs.edit()
            .putString("queue", JSONArray(kept).toString())
            .putString("lastType", segment.optString("type"))
            .putString("lastEnd", segment.optString("end"))
            .remove("open")
            .commit()
    }

    /** Removes segments the server accepted (HTTP 2xx). */
    fun remove(ids: Collection<String>) = synchronized(LOCK) {
        val left = readQueue().filter { it.optString("id") !in ids }
        prefs.edit().putString("queue", JSONArray(left).toString()).commit()
    }

    /** Drops queued segments that never got accepted for [maxAgeMs]. */
    fun dropOlderThan(cutoffEndMs: Long) = synchronized(LOCK) {
        val q = readQueue()
        val left = q.filter {
            try {
                java.time.Instant.parse(it.optString("end")).toEpochMilli() >= cutoffEndMs
            } catch (_: Exception) {
                false
            }
        }
        if (left.size != q.size) prefs.edit().putString("queue", JSONArray(left).toString()).commit()
    }

    val lastType: String? get() = prefs.getString("lastType", null)
    val lastEnd: String? get() = prefs.getString("lastEnd", null)

    /** True when the last transition registration succeeded. Callers also check the permission. */
    var registered: Boolean
        get() = prefs.getBoolean("registered", false)
        set(v) {
            prefs.edit().putBoolean("registered", v).apply()
        }

    var registerError: String?
        get() = prefs.getString("registerError", null)
        set(v) {
            prefs.edit().putString("registerError", v).apply()
        }

    /** Whether the background location request has been shown before (then go to app settings). */
    var backgroundAsked: Boolean
        get() = prefs.getBoolean("backgroundAsked", false)
        set(v) {
            prefs.edit().putBoolean("backgroundAsked", v).apply()
        }

    private fun readQueue(): List<JSONObject> {
        val raw = prefs.getString("queue", null) ?: return emptyList()
        return try {
            val arr = JSONArray(raw)
            (0 until arr.length()).map { arr.getJSONObject(it) }
        } catch (_: Exception) {
            emptyList()
        }
    }

    companion object {
        private val LOCK = Any()
        const val MAX_QUEUE = 500
    }
}
