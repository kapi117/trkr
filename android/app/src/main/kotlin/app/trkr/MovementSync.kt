package app.trkr

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import kotlinx.coroutines.CancellationException
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit

/** Uploads the movement queue to POST /api/ingest/movement (docs/ANDROID.md). */
object MovementSync {
    private const val WORK = "trkr-movement-upload"
    private const val BATCH = 50

    /** [delayMs] holds the upload back so a segment right after the last one can still be merged into it. */
    fun enqueueUpload(ctx: Context, delayMs: Long = 0) {
        val req = OneTimeWorkRequestBuilder<MovementWorker>()
            .setInitialDelay(delayMs, TimeUnit.MILLISECONDS)
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
            .build()
        WorkManager.getInstance(ctx.applicationContext).enqueueUniqueWork(WORK, ExistingWorkPolicy.APPEND_OR_REPLACE, req)
    }

    /**
     * Classifies and merges the queue (see [SegmentRules]), then sends it in batches and removes each
     * batch only after an HTTP 2xx. Segments that are too young, still waiting for their end place, or
     * followed by a movement that may merge with them stay queued. Returns the delay after which
     * another run is useful, or null. Throws [TokenRejectedException] on 401 and [IOException] on
     * network or 5xx errors.
     */
    fun flush(ctx: Context): Long? {
        val store = Store(ctx)
        val token = store.token ?: return null
        val movement = MovementStore(ctx)
        val settings = AppSettings.current(ctx)
        val notify = settings.notifyDetected
        val prepared = SegmentRules.prepare(movement.queue(), System.currentTimeMillis(), movement.open, minRunSeconds(settings))
        // Segments shorter than the remote minimums would be dropped by the server anyway.
        val (keep, tooShort) = prepared.ready.partition { wantedByRules(it, settings) }
        for (seg in tooShort) {
            movement.addHistory(SegmentRules.summary(seg, false, "below the minimum length"))
            movement.remove(SegmentRules.ids(seg))
        }
        for (batch in keep.chunked(BATCH)) {
            try {
                val body = post(token, store.deviceId, batch.map { SegmentRules.strip(it) })
                markSent(movement, batch)
                if (notify) announce(ctx, body)
            } catch (e: ServerException) {
                // A rejected batch must not block the rest: retry its segments one by one.
                if (e.code in listOf(400, 413, 422) && batch.size > 1) {
                    for (one in batch) {
                        try {
                            val body = post(token, store.deviceId, listOf(SegmentRules.strip(one)))
                            markSent(movement, listOf(one))
                            if (notify) announce(ctx, body)
                        } catch (_: ServerException) {
                            // Stays queued and ages out after 14 days.
                        }
                    }
                } else if (e.code in 400..499 && e.code != 408 && e.code != 429) {
                    // Stays queued, try the next batch.
                } else {
                    throw e
                }
            }
        }
        return prepared.nextCheckMs
    }

    private fun markSent(movement: MovementStore, sent: List<JSONObject>) {
        for (seg in sent) movement.addHistory(SegmentRules.summary(seg, true, null))
        movement.remove(sent.flatMap { SegmentRules.ids(it) })
    }

    private fun wantedByRules(seg: JSONObject, s: AppSettingsData): Boolean {
        val min = when (seg.optString("type")) {
            "walk" -> s.minWalkMinutes
            "ride" -> s.minRideMinutes
            else -> return true
        }
        return try {
            val ms = java.time.Instant.parse(seg.optString("end")).toEpochMilli() -
                java.time.Instant.parse(seg.optString("start")).toEpochMilli()
            ms >= min * 60_000L
        } catch (_: Exception) {
            true
        }
    }

    /** One notification per newly inserted item of the movement response. */
    private fun announce(ctx: Context, body: String) {
        try {
            val items = Http.unwrap(JSONObject(body), "items").optJSONArray("items") ?: return
            for (i in 0 until items.length()) {
                val it = items.optJSONObject(i) ?: continue
                val id = it.opt("activityId")?.toString()?.takeIf { v -> v.isNotBlank() && v != "null" } ?: continue
                Notifier.detected(ctx, id, it.optString("title", "Activity"), it.optInt("minutes"))
            }
        } catch (_: Exception) {
            // A notification must never fail the upload.
        }
    }

    /** Returns the response body. */
    private fun post(token: String, deviceId: String, segments: List<JSONObject>): String {
        val body = JSONObject().put("deviceId", deviceId).put("segments", JSONArray(segments)).toString()
        val conn = URL(BuildConfig.BASE_URL + "/api/ingest/movement").openConnection() as HttpURLConnection
        try {
            conn.requestMethod = "POST"
            conn.connectTimeout = 20_000
            conn.readTimeout = 40_000
            conn.doOutput = true
            conn.setRequestProperty("Authorization", "Bearer $token")
            conn.setRequestProperty("Content-Type", "application/json")
            conn.setRequestProperty("Accept", "application/json")
            conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            val code = conn.responseCode
            if (code == 401) throw TokenRejectedException()
            if (code !in 200..299) {
                val msg = (conn.errorStream ?: conn.inputStream)?.bufferedReader()?.use { it.readText() }.orEmpty()
                throw ServerException(code, "Server answered $code ${msg.take(160)}".trim())
            }
            return conn.inputStream.bufferedReader().use { it.readText() }
        } finally {
            conn.disconnect()
        }
    }
}

class MovementWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {
    override suspend fun doWork(): Result {
        val ctx = applicationContext
        if (Store(ctx).token == null) return Result.success()
        return try {
            // Minimum lengths come from the remote settings: do not judge a segment on a stale copy.
            try {
                AppSettings.refreshIfStale(ctx)
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
            }
            MovementSync.flush(ctx)?.let { MovementSync.enqueueUpload(ctx, it) }
            Result.success()
        } catch (e: CancellationException) {
            throw e
        } catch (_: TokenRejectedException) {
            Result.success()
        } catch (_: IOException) {
            if (runAttemptCount < 5) Result.retry() else Result.success()
        } catch (_: Exception) {
            Result.success()
        }
    }
}
