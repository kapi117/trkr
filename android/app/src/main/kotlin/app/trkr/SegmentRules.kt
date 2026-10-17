package app.trkr

import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant

/**
 * Rules applied to queued segments right before upload: classify by GPS speed, then merge segments
 * of the same final type that are less than 3 minutes apart. Keys starting with "x" are local
 * bookkeeping and never leave the phone (see [strip]).
 */
object SegmentRules {
    /** Server rule (src/lib/tools/movement.ts): walk or run at this average speed or more is a ride. */
    const val RIDE_KMH = 11.0
    const val CADENCE_MAX = 60.0
    const val MERGE_GAP_MS = 3 * 60_000L
    const val SETTLE_MS = 3 * 60_000L
    private const val MAX_HOLD_MS = 30 * 60_000L
    /** Default length of a fast stretch that turns a walk into a trimmed ride; follows the remote minRideMinutes. */
    const val MIN_RUN_S = 180.0

    class Prepared(val ready: List<JSONObject>, val nextCheckMs: Long?)

    fun ms(seg: JSONObject, key: String): Long = try {
        Instant.parse(seg.optString(key)).toEpochMilli()
    } catch (_: Exception) {
        0L
    }

    private fun iso(ms: Long) = Instant.ofEpochMilli(ms).toString()

    fun durationMs(seg: JSONObject): Long = ms(seg, "end") - ms(seg, "start")

    /** Average speed in km/h from distanceM over the duration, or null without a distance. */
    fun avgKmh(seg: JSONObject): Double? {
        val dur = durationMs(seg) / 1000.0
        if (dur <= 0 || !seg.has("distanceM")) return null
        return seg.optDouble("distanceM") / dur * 3.6
    }

    /**
     * Returns a copy with the final type. Mirrors the server (walk or run, average speed >= 11 km/h,
     * fewer than 60 steps a minute or steps unknown becomes a ride). Beyond the server it also looks at
     * the fastest GPS stretch inside the segment: when Activity Recognition stretched a walk over a
     * ride (the average is dragged down by the walking before and after), the segment becomes a ride
     * trimmed to that stretch, with its start and end places.
     */
    fun classify(seg: JSONObject, minRunS: Double = MIN_RUN_S): JSONObject {
        val out = JSONObject(seg.toString())
        val type = seg.optString("type")
        if (type != "walk" && type != "run") return out
        val durS = durationMs(seg) / 1000.0
        if (durS <= 0) return out
        val cadence = if (seg.has("steps")) seg.optDouble("steps") / (durS / 60.0) else null
        val calm = cadence == null || cadence < CADENCE_MAX
        if (!calm) return out
        val avg = avgKmh(seg)
        if (avg != null && avg >= RIDE_KMH) {
            out.put("type", "ride")
            return out
        }
        val run = Run.from(seg.optJSONObject("xRun")) ?: return out
        if (run.secs >= minRunS && run.kmh >= RIDE_KMH) {
            out.put("type", "ride")
            out.put("start", iso(run.start.tMs))
            out.put("end", iso(run.end.tMs))
            out.put("startLoc", run.start.loc())
            out.put("endLoc", run.end.loc())
            out.put("distanceM", Math.round(run.distM))
            out.remove("steps")
        }
        return out
    }

    /** Removes the local-only keys. */
    fun strip(seg: JSONObject): JSONObject {
        val out = JSONObject(seg.toString())
        val drop = out.keys().asSequence().filter { it.startsWith("x") }.toList()
        drop.forEach { out.remove(it) }
        return out
    }

    /** What status() shows for a segment. [seg] should already be classified. */
    fun summary(seg: JSONObject, uploaded: Boolean, note: String?): JSONObject {
        val o = JSONObject()
            .put("id", seg.optString("id"))
            .put("type", seg.optString("type"))
            .put("start", seg.optString("start"))
            .put("end", seg.optString("end"))
            .put("distanceM", if (seg.has("distanceM")) seg.optDouble("distanceM") else JSONObject.NULL)
            .put("avgSpeedKmh", avgKmh(seg)?.let { Math.round(it * 10) / 10.0 } ?: JSONObject.NULL)
            .put("steps", if (seg.has("steps")) seg.optLong("steps") else JSONObject.NULL)
            .put("uploaded", uploaded)
        if (note != null) o.put("note", note)
        return o
    }

    /** Milliseconds until [seg] may be uploaded (merge partners can still arrive), or null when it is free to go. */
    private fun holdFor(seg: JSONObject, nowMs: Long, open: OpenMovement?, minRunS: Double): Long? {
        val end = ms(seg, "end")
        if (nowMs - end >= MAX_HOLD_MS) return null
        if (nowMs - end < SETTLE_MS) return end + SETTLE_MS - nowMs + 2_000
        if (seg.optBoolean("xPending")) return 60_000
        if (open != null && open.startMs - end < MERGE_GAP_MS) {
            // Hold only while the open movement can still merge: same final type, or short enough to be
            // absorbed. Otherwise a ride that ends with a walk to the door would wait for that walk.
            val sameType = open.type == classify(seg, minRunS).optString("type")
            if (sameType || nowMs - open.startMs < MERGE_GAP_MS) return 90_000
        }
        return null
    }

    /**
     * Classifies and merges the queue. Segments are released in time order: once one is held back
     * (too young, still waiting for its end place and steps, or a movement just started after it),
     * everything after it waits too.
     */
    fun prepare(queue: List<JSONObject>, nowMs: Long, open: OpenMovement?, minRunS: Double = MIN_RUN_S): Prepared {
        val sorted = queue.sortedBy { ms(it, "start") }
        val ready = ArrayList<JSONObject>()
        var next: Long? = null
        for (seg in sorted) {
            val hold = holdFor(seg, nowMs, open, minRunS)
            if (hold != null) {
                next = hold
                break
            }
            ready.add(classify(seg, minRunS))
        }
        return Prepared(merge(ready), next)
    }

    /**
     * Merges neighbours of the same type less than 3 minutes apart. A short segment of another type
     * (under 3 minutes) between two of the same type is absorbed: a ride stopped at a red light.
     * Each result carries "xIds", the ids of everything it replaces.
     */
    fun merge(list: List<JSONObject>): List<JSONObject> {
        val out = ArrayList<JSONObject>()
        var i = 0
        while (i < list.size) {
            val group = arrayListOf(list[i])
            val type = list[i].optString("type")
            var k = i + 1
            while (k < list.size) {
                val last = group.last()
                val a = list[k]
                val gap = ms(a, "start") - ms(last, "end")
                if (a.optString("type") == type && gap < MERGE_GAP_MS) {
                    group.add(a)
                    k += 1
                } else if (k + 1 < list.size && gap < MERGE_GAP_MS && durationMs(a) < MERGE_GAP_MS &&
                    list[k + 1].optString("type") == type &&
                    ms(list[k + 1], "start") - ms(a, "end") < MERGE_GAP_MS
                ) {
                    group.add(a)
                    group.add(list[k + 1])
                    k += 2
                } else {
                    break
                }
            }
            out.add(combine(group))
            i = k
        }
        return out
    }

    private fun combine(group: List<JSONObject>): JSONObject {
        val first = group.first()
        val last = group.last()
        val out = JSONObject(first.toString())
        out.put("xIds", JSONArray(group.map { it.optString("id") }))
        if (group.size == 1) return out
        out.put("end", last.optString("end"))
        if (last.has("endLoc")) out.put("endLoc", last.get("endLoc")) else out.remove("endLoc")
        val steps = group.filter { it.has("steps") }.sumOf { it.optLong("steps") }
        if (group.any { it.has("steps") } && steps > 0) out.put("steps", steps) else out.remove("steps")
        if (group.any { it.has("distanceM") }) out.put("distanceM", Math.round(group.sumOf { it.optDouble("distanceM", 0.0) }))
        val maxSpeed = group.filter { it.has("maxSpeedKmh") }.maxOfOrNull { it.optDouble("maxSpeedKmh") }
        if (maxSpeed != null) out.put("maxSpeedKmh", maxSpeed)
        out.put("confidence", group.maxOf { it.optInt("confidence", 70) })
        return out
    }

    /** The ids a prepared segment replaces. */
    fun ids(seg: JSONObject): List<String> {
        val a = seg.optJSONArray("xIds") ?: return listOf(seg.optString("id"))
        return (0 until a.length()).map { a.optString(it) }
    }
}

/** The fast-stretch length that makes a trimmed ride: the remote minimum ride length (at least 60 s). */
fun minRunSeconds(s: AppSettingsData): Double = (s.minRideMinutes * 60.0).coerceAtLeast(60.0)
