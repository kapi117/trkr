package app.trkr

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject

/**
 * The movement currently in progress (ENTER seen, EXIT not yet). [source] is "ar" (Activity
 * Recognition opened it) or "gps" (the location sampler saw sustained speed first); a gps one is
 * [confirmed] once Activity Recognition reports an ENTER and relabels it. [track] holds the path
 * statistics from location fixes.
 */
data class OpenMovement(
    val type: String,
    val startMs: Long,
    val startLoc: JSONObject?,
    val source: String = "ar",
    val confirmed: Boolean = true,
    val startLocPending: Boolean = false,
    val track: Track = Track(),
)

/**
 * Local state for activity detection: the open movement, the upload queue of finished segments and
 * a few status fields. Plain SharedPreferences JSON, guarded by one process-wide lock.
 */
class MovementStore(context: Context) {
    private val app: Context = context.applicationContext
    private val prefs: SharedPreferences =
        context.applicationContext.getSharedPreferences("trkr_movement", Context.MODE_PRIVATE)

    var open: OpenMovement?
        get() = synchronized(LOCK) {
            val raw = prefs.getString("open", null) ?: return null
            try {
                val o = JSONObject(raw)
                OpenMovement(
                    o.getString("type"), o.getLong("start"), o.optJSONObject("startLoc"),
                    source = o.optString("source", "ar"),
                    confirmed = o.optBoolean("confirmed", true),
                    startLocPending = o.optBoolean("startLocPending", false),
                    track = Track.from(o.optJSONObject("track")),
                )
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
                    .put("source", v.source).put("confirmed", v.confirmed)
                    .put("startLocPending", v.startLocPending).put("track", v.track.toJson())
                if (v.startLoc != null) o.put("startLoc", v.startLoc)
                e.putString("open", o.toString())
            }
            e.commit()
        }

    /** Read-modify-write of the open movement. [f] returns the new value (null leaves it unchanged). */
    fun updateOpen(f: (OpenMovement) -> OpenMovement?) = synchronized(LOCK) {
        val cur = open ?: return@synchronized
        val next = f(cur) ?: return@synchronized
        open = next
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

    /** Replaces the queued segment with [id] by [transform] of it. No-op when it is gone. */
    fun updateSegment(id: String, transform: (JSONObject) -> JSONObject) = synchronized(LOCK) {
        val q = readQueue().map { if (it.optString("id") == id) transform(it) else it }
        prefs.edit().putString("queue", JSONArray(q).toString()).commit()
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

    /** Location sampler bookkeeping: the last idle track (no movement open) and the active mode. */
    var idleTrack: Track
        get() = synchronized(LOCK) {
            val raw = prefs.getString("idleTrack", null) ?: return Track()
            try {
                Track.from(JSONObject(raw))
            } catch (_: Exception) {
                Track()
            }
        }
        set(v) = synchronized(LOCK) {
            prefs.edit().putString("idleTrack", v.toJson().toString()).commit()
            Unit
        }

    /** "off", "idle" or "segment": what the last successful location request was. */
    var trackMode: String
        get() = prefs.getString("trackMode", "off") ?: "off"
        set(v) {
            prefs.edit().putString("trackMode", v).apply()
        }

    var trackRequestedMs: Long
        get() = prefs.getLong("trackRequestedMs", 0)
        set(v) {
            prefs.edit().putLong("trackRequestedMs", v).apply()
        }

    var trackError: String?
        get() = prefs.getString("trackError", null)
        set(v) {
            prefs.edit().putString("trackError", v).apply()
        }

    var trackCheckAtMs: Long
        get() = prefs.getLong("trackCheckAtMs", 0)
        set(v) {
            prefs.edit().putLong("trackCheckAtMs", v).apply()
        }

    /** Last time Activity Recognition said IN_VEHICLE (enter or exit), to keep buses out of gps-opened rides. */
    var lastVehicleMs: Long
        get() = prefs.getLong("lastVehicleMs", 0)
        set(v) {
            prefs.edit().putLong("lastVehicleMs", v).apply()
        }

    /** Segments that left the queue (uploaded or dropped by a rule), newest last, for status(). */
    fun addHistory(entry: JSONObject) = synchronized(LOCK) {
        val h = readArray("history").toMutableList()
        h.removeAll { it.optString("id") == entry.optString("id") }
        h.add(entry)
        prefs.edit().putString("history", JSONArray(h.takeLast(HISTORY_MAX)).toString()).commit()
    }

    /** The last [n] segments, queued ones included (uploaded=false), newest first. */
    fun recentSegments(n: Int): List<JSONObject> = synchronized(LOCK) {
        val history = readArray("history")
        val ids = history.map { it.optString("id") }.toSet()
        val queued = readQueue().filter { it.optString("id") !in ids }
            .map { SegmentRules.summary(SegmentRules.classify(it, minRunSeconds(AppSettings.current(app))), false, null) }
        (history + queued).sortedByDescending { it.optString("start") }.take(n)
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

    private fun readQueue(): List<JSONObject> = readArray("queue")

    private fun readArray(key: String): List<JSONObject> {
        val raw = prefs.getString(key, null) ?: return emptyList()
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
        const val HISTORY_MAX = 10
    }
}
