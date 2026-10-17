package app.trkr

import org.json.JSONObject
import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt

/** One location fix: wall-clock time in ms, accuracy in metres. */
data class Fix(val lat: Double, val lng: Double, val tMs: Long, val acc: Float) {
    fun toJson(): JSONObject = JSONObject().put("lat", lat).put("lng", lng).put("t", tMs).put("acc", acc.toDouble())

    /** The shape the server expects: 4 decimals plus accuracyM. */
    fun loc(): JSONObject = JSONObject()
        .put("lat", Math.round(lat * 10_000) / 10_000.0)
        .put("lng", Math.round(lng * 10_000) / 10_000.0)
        .put("accuracyM", Math.round(acc))

    companion object {
        fun from(o: JSONObject?): Fix? = o?.let {
            try {
                Fix(it.getDouble("lat"), it.getDouble("lng"), it.getLong("t"), it.optDouble("acc", 0.0).toFloat())
            } catch (_: Exception) {
                null
            }
        }

        /** Great-circle distance in metres. */
        fun distanceM(a: Fix, b: Fix): Double {
            val r = 6_371_000.0
            val p1 = Math.toRadians(a.lat)
            val p2 = Math.toRadians(b.lat)
            val dLat = p2 - p1
            val dLng = Math.toRadians(b.lng - a.lng)
            val h = sin(dLat / 2) * sin(dLat / 2) + cos(p1) * cos(p2) * sin(dLng / 2) * sin(dLng / 2)
            return 2 * r * asin(sqrt(h))
        }
    }
}

/** A stretch of fast movement (above [Track.FAST_KMH]), from the fix before it began to the last fast fix. */
class Run(var start: Fix, var end: Fix, var distM: Double, var secs: Double, var n: Int) {
    val kmh: Double get() = if (secs > 0) distM / secs * 3.6 else 0.0

    fun toJson(): JSONObject = JSONObject()
        .put("start", start.toJson()).put("end", end.toJson())
        .put("distM", distM).put("secs", secs).put("n", n)

    companion object {
        fun from(o: JSONObject?): Run? {
            if (o == null) return null
            val s = Fix.from(o.optJSONObject("start")) ?: return null
            val e = Fix.from(o.optJSONObject("end")) ?: return null
            return Run(s, e, o.optDouble("distM", 0.0), o.optDouble("secs", 0.0), o.optInt("n", 1))
        }
    }
}

/**
 * Path statistics built from location fixes: distance, max speed, the last fix and the fast runs.
 * Pure Kotlin so the rules are easy to reason about; persisted as JSON inside [OpenMovement].
 */
class Track(
    var distanceM: Double = 0.0,
    var maxKmh: Double = 0.0,
    var fixes: Int = 0,
    var last: Fix? = null,
    var lastMovingMs: Long = 0,
    var streak: Int = 0,
    var cur: Run? = null,
    var best: Run? = null,
    var gapS: Double = 0.0,
    var gapM: Double = 0.0,
) {
    /**
     * Adds a fix. Returns false when it was ignored (poor accuracy, out of order, or an implied
     * speed above 60 km/h, which is a GPS jump). [repKmh] is the reported speed when the fix has one.
     */
    fun add(f: Fix, repKmh: Double?): Boolean {
        if (f.acc > MAX_ACC_M) return false
        val p = last
        if (p == null) {
            last = f
            fixes = 1
            return true
        }
        val dt = (f.tMs - p.tMs) / 1000.0
        if (dt < 1.0) return false
        val d = Fix.distanceM(p, f)
        val implied = d / dt * 3.6
        if (implied > MAX_KMH) return false
        if (d >= MIN_STEP_M) distanceM += d
        // Reported speed is often 0 on some phones, so the implied speed is the floor.
        val speed = maxOf(implied, if (repKmh != null && repKmh in 0.0..MAX_KMH) repKmh else 0.0)
        maxKmh = maxOf(maxKmh, minOf(speed, MAX_KMH))
        if (speed >= MOVING_KMH) lastMovingMs = f.tMs
        val fast = speed > FAST_KMH && dt <= MAX_FAST_DT_S
        if (fast) {
            streak += 1
            val r = cur
            if (r == null) {
                cur = Run(p, f, d, dt, 1)
            } else {
                r.end = f
                r.distM += d + gapM
                r.secs += dt + gapS
                r.n += 1
            }
            gapS = 0.0
            gapM = 0.0
        } else {
            streak = 0
            if (cur != null) {
                gapS += dt
                gapM += d
                if (gapS >= GAP_TOLERANCE_S) closeRun()
            }
        }
        last = f
        fixes += 1
        return true
    }

    private fun closeRun() {
        val r = cur ?: return
        val b = best
        if (b == null || r.secs > b.secs) best = r
        cur = null
        gapS = 0.0
        gapM = 0.0
    }

    /** The longest fast run so far, open or closed. */
    fun bestRun(): Run? {
        val c = cur
        val b = best
        return when {
            c == null -> b
            b == null -> c
            else -> if (c.secs >= b.secs) c else b
        }
    }

    /** A fresh track that carries on from [run] (used when the idle sampler opens a movement). */
    fun startFrom(run: Run, maxSeen: Double): Track {
        val t = Track(distanceM = run.distM, maxKmh = maxSeen, fixes = run.n + 1, last = run.end, lastMovingMs = run.end.tMs, streak = run.n)
        t.cur = run
        return t
    }

    fun toJson(): JSONObject {
        val o = JSONObject()
            .put("d", distanceM).put("max", maxKmh).put("n", fixes)
            .put("mv", lastMovingMs).put("st", streak).put("gs", gapS).put("gm", gapM)
        last?.let { o.put("last", it.toJson()) }
        cur?.let { o.put("cur", it.toJson()) }
        best?.let { o.put("best", it.toJson()) }
        return o
    }

    companion object {
        const val MAX_ACC_M = 50f
        const val MAX_KMH = 60.0
        const val FAST_KMH = 8.0
        const val MOVING_KMH = 2.0
        const val MIN_STEP_M = 5.0
        const val MAX_FAST_DT_S = 180.0
        const val GAP_TOLERANCE_S = 90.0

        fun from(o: JSONObject?): Track {
            if (o == null) return Track()
            return Track(
                distanceM = o.optDouble("d", 0.0),
                maxKmh = o.optDouble("max", 0.0),
                fixes = o.optInt("n", 0),
                last = Fix.from(o.optJSONObject("last")),
                lastMovingMs = o.optLong("mv", 0),
                streak = o.optInt("st", 0),
                cur = Run.from(o.optJSONObject("cur")),
                best = Run.from(o.optJSONObject("best")),
                gapS = o.optDouble("gs", 0.0),
                gapM = o.optDouble("gm", 0.0),
            )
        }
    }
}
