package app.trkr

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.Data
import androidx.work.ExistingWorkPolicy
import androidx.work.ForegroundInfo
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException
import java.net.ConnectException
import java.net.UnknownHostException
import java.util.concurrent.TimeUnit

/** One spoken assistant turn: POST /api/assistant/quick, answer shown as a notification. */
object Assistant {
    /** Shows "Sending to trkr..." right away and queues the request as expedited work. */
    fun send(ctx: Context, text: String) {
        val id = Notifier.newAssistantId()
        Notifier.assistantPending(ctx, id)
        val req = OneTimeWorkRequestBuilder<AssistantWorker>()
            .setInputData(Data.Builder().putString("text", text).putInt("nid", id).build())
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 10, TimeUnit.SECONDS)
            .setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
            .build()
        WorkManager.getInstance(ctx).enqueueUniqueWork("trkr-assistant-$id", ExistingWorkPolicy.KEEP, req)
    }
}

class AssistantWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {
    private val nid get() = inputData.getInt("nid", 0)

    /** Only used on Android 11 and older, where expedited work runs as a foreground service. */
    override suspend fun getForegroundInfo(): ForegroundInfo =
        ForegroundInfo(Notifier.ID_ASSISTANT_FOREGROUND, Notifier.assistantPendingNotification(applicationContext))

    override suspend fun doWork(): Result {
        val ctx = applicationContext
        val text = inputData.getString("text") ?: return Result.success()
        val token = Store(ctx).token
        if (token == null) {
            Notifier.assistantReply(ctx, nid, "Connect this phone to trkr first.", text, openPath = "/settings")
            return Result.success()
        }
        return try {
            val json = JSONObject().put("text", text)
            // Where the phone is, so "here" and "how far to the office" work: fresh fix (5 s), else a
            // cached one under 5 minutes old, else no location at all.
            val fix = try {
                Fixes.best(ctx, 5_000, 5 * 60_000L)
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                null
            }
            if (fix != null) {
                json.put(
                    "location",
                    JSONObject()
                        .put("lat", Math.round(fix.latitude * 100_000) / 100_000.0)
                        .put("lng", Math.round(fix.longitude * 100_000) / 100_000.0)
                        .put("accuracyM", Math.round(fix.accuracy)),
                )
            }
            val body = json.toString().toRequestBody("application/json".toMediaType())
            val req = Http.request("/api/assistant/quick", token).post(body).build()
            withContext(Dispatchers.IO) { Http.client.newCall(req).execute() }.use { res ->
                val raw = res.body?.string().orEmpty()
                val resJson = try { JSONObject(raw) } catch (_: Exception) { null }
                val reply = resJson?.optString("reply")?.trim().orEmpty()
                when {
                    res.code == 401 -> {
                        Notifier.assistantReply(ctx, nid, "trkr signed this phone out. Connect it again in Settings.", text, openPath = "/settings")
                        Result.success()
                    }
                    reply.isNotEmpty() -> {
                        Notifier.assistantReply(ctx, nid, reply, text)
                        Result.success()
                    }
                    else -> {
                        Notifier.assistantReply(ctx, nid, "Could not reach the assistant. Nothing was saved.", text)
                        Result.success()
                    }
                }
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: IOException) {
            // Only retry when the request never left the phone: a read timeout may have been acted on.
            val neverSent = e is UnknownHostException || e is ConnectException
            if (neverSent && runAttemptCount < 3) {
                Result.retry()
            } else {
                Notifier.assistantReply(ctx, nid, "No connection or no answer. Nothing was confirmed, check the app.", text)
                Result.success()
            }
        }
    }
}
