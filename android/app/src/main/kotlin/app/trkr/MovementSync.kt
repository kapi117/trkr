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

    fun enqueueUpload(ctx: Context) {
        val req = OneTimeWorkRequestBuilder<MovementWorker>()
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
            .build()
        WorkManager.getInstance(ctx.applicationContext).enqueueUniqueWork(WORK, ExistingWorkPolicy.APPEND_OR_REPLACE, req)
    }

    /**
     * Sends queued segments in batches and removes each batch only after an HTTP 2xx.
     * Throws [TokenRejectedException] on 401 and [IOException] on network or 5xx errors.
     */
    fun flush(ctx: Context) {
        val store = Store(ctx)
        val token = store.token ?: return
        val movement = MovementStore(ctx)
        val queue = movement.queue()
        for (batch in queue.chunked(BATCH)) {
            try {
                post(token, store.deviceId, batch)
                movement.remove(batch.map { it.optString("id") })
            } catch (e: ServerException) {
                // A rejected batch must not block the rest: retry its segments one by one.
                if (e.code in listOf(400, 413, 422) && batch.size > 1) {
                    for (one in batch) {
                        try {
                            post(token, store.deviceId, listOf(one))
                            movement.remove(listOf(one.optString("id")))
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
    }

    private fun post(token: String, deviceId: String, segments: List<JSONObject>) {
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
            conn.inputStream.close()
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
            MovementSync.flush(ctx)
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
