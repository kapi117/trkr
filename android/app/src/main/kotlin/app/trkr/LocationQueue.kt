package app.trkr

import android.content.Context
import android.location.Location
import org.json.JSONObject
import java.io.File
import java.time.Instant

/**
 * Location history queue (0.7.0): every fix the app already receives is appended to a JSONL file
 * (one point per line, oldest first) until [LocationSync] uploads it. No location request is made
 * for this. Capped at [MAX_POINTS], the oldest points are dropped first. Bookkeeping (count, last
 * point for the computed speed, last upload) lives in a small prefs file so status() never reads the file.
 */
object LocationQueue {
    const val MAX_POINTS = 20_000
    private const val TRIM_SLACK = 500
    const val MAX_ACC_M = 100f
    private const val MAX_SPEED_GAP_MS = 15 * 60_000L

    private val LOCK = Any()

    private fun file(ctx: Context) = File(ctx.applicationContext.filesDir, "locations.jsonl")

    private fun prefs(ctx: Context) =
        ctx.applicationContext.getSharedPreferences("trkr_locations", Context.MODE_PRIVATE)

    /** Whether points may be queued: signed in and the remote setting allows it. */
    fun enabled(ctx: Context): Boolean =
        AppSettings.current(ctx).locationHistory && Store(ctx).token != null

    fun count(ctx: Context): Int = prefs(ctx).getInt("count", 0)

    /** ISO instant of the last successful upload, or null. */
    fun lastUploadAt(ctx: Context): String? = prefs(ctx).getString("lastUploadAt", null)

    fun markUploaded(ctx: Context) {
        prefs(ctx).edit().putString("lastUploadAt", Instant.now().toString()).apply()
    }

    /** Adds a fix from the location sampler. [mode] is "moving" or "idle". Skips poor fixes. */
    fun add(ctx: Context, l: Location, mode: String) {
        val speed = if (l.hasSpeed() && l.speed >= 0f) l.speed * 3.6 else null
        add(ctx, l.time, l.latitude, l.longitude, l.accuracy, speed, mode)
    }

    fun add(ctx: Context, f: Fix, mode: String) = add(ctx, f.tMs, f.lat, f.lng, f.acc, null, mode)

    private fun add(ctx: Context, atMs: Long, lat: Double, lng: Double, acc: Float, reportedKmh: Double?, mode: String) {
        if (acc > MAX_ACC_M || atMs <= 0) return
        if (!enabled(ctx)) return
        try {
            synchronized(LOCK) {
                val p = prefs(ctx)
                val lastAt = p.getLong("lastAt", 0)
                if (atMs == lastAt) return
                var kmh = reportedKmh
                if (kmh == null && lastAt > 0) {
                    val dt = atMs - lastAt
                    if (dt in 1_000..MAX_SPEED_GAP_MS) {
                        val prev = Fix(Double.fromBits(p.getLong("lastLatBits", 0)), Double.fromBits(p.getLong("lastLngBits", 0)), lastAt, 0f)
                        val d = Fix.distanceM(prev, Fix(lat, lng, atMs, acc))
                        kmh = d / (dt / 1000.0) * 3.6
                    }
                }
                val o = JSONObject()
                    .put("at", Instant.ofEpochMilli(atMs).toString())
                    .put("lat", Math.round(lat * 100_000) / 100_000.0)
                    .put("lng", Math.round(lng * 100_000) / 100_000.0)
                    .put("accuracyM", Math.round(acc))
                    .put("mode", mode)
                if (kmh != null && kmh.isFinite()) o.put("speedKmh", Math.round(kmh * 10) / 10.0)
                file(ctx).appendText(o.toString() + "\n")
                var n = p.getInt("count", 0) + 1
                val e = p.edit()
                if (atMs > lastAt) {
                    e.putLong("lastAt", atMs).putLong("lastLatBits", lat.toRawBits()).putLong("lastLngBits", lng.toRawBits())
                }
                if (n > MAX_POINTS + TRIM_SLACK) n = trim(ctx)
                e.putInt("count", n).apply()
            }
        } catch (_: Exception) {
            // History must never break detection.
        }
    }

    /** Rewrites the file with the newest [MAX_POINTS] lines. Returns the new count. Caller holds [LOCK]. */
    private fun trim(ctx: Context): Int {
        val lines = readLines(ctx)
        val kept = lines.takeLast(MAX_POINTS)
        writeLines(ctx, kept)
        return kept.size
    }

    private fun readLines(ctx: Context): List<String> {
        val f = file(ctx)
        if (!f.exists()) return emptyList()
        return f.readLines().filter { it.isNotBlank() }
    }

    private fun writeLines(ctx: Context, lines: List<String>) {
        val f = file(ctx)
        val tmp = File(f.parentFile, "locations.jsonl.tmp")
        tmp.writeText(if (lines.isEmpty()) "" else lines.joinToString("\n", postfix = "\n"))
        if (!tmp.renameTo(f)) {
            f.writeText(tmp.readText())
            tmp.delete()
        }
    }

    /** The oldest [max] queued points as JSON objects, with the raw lines to remove them afterwards. */
    fun peek(ctx: Context, max: Int): List<Pair<String, JSONObject>> = synchronized(LOCK) {
        val out = ArrayList<Pair<String, JSONObject>>()
        for (line in readLines(ctx)) {
            if (out.size >= max) break
            try {
                out.add(line to JSONObject(line))
            } catch (_: Exception) {
                // A torn line is dropped with the next removal.
            }
        }
        out
    }

    /**
     * Removes points the server accepted. Matches by line content, so points appended or trimmed
     * meanwhile are not affected.
     */
    fun remove(ctx: Context, sent: Collection<String>) = synchronized(LOCK) {
        if (sent.isEmpty()) return@synchronized
        val gone = sent.toHashSet()
        val left = readLines(ctx).filter { it !in gone }
        writeLines(ctx, left)
        prefs(ctx).edit().putInt("count", left.size).apply()
    }

    /** Drops everything (setting turned off, signed out). */
    fun clear(ctx: Context) = synchronized(LOCK) {
        try {
            file(ctx).delete()
        } catch (_: Exception) {
        }
        prefs(ctx).edit().putInt("count", 0).remove("lastAt").remove("lastLatBits").remove("lastLngBits").apply()
    }
}
