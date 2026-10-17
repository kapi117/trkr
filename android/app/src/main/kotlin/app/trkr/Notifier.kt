package app.trkr

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.Data
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.TimeUnit

/** Notification channels and the notifications trkr posts (detected activity, updates). */
object Notifier {
    const val CH_DETECTED = "detected"
    const val CH_UPDATES = "updates"
    const val CH_REMINDERS = "reminders"
    const val CH_ASSISTANT = "assistant"
    const val ACTION_REMINDER_DONE = "app.trkr.REMINDER_DONE"
    const val ACTION_REMINDER_SNOOZE = "app.trkr.REMINDER_SNOOZE"
    const val ID_UPDATE = 9001
    const val ID_ASSISTANT_FOREGROUND = 9002
    const val EXTRA_OPEN_PATH = "openPath"
    const val EXTRA_VOICE = "voice"

    fun ensureChannels(ctx: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = ctx.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(
            NotificationChannel(CH_DETECTED, "Detected activity", NotificationManager.IMPORTANCE_DEFAULT).apply {
                description = "Walks, runs and rides trkr noticed and logged for you."
            },
        )
        nm.createNotificationChannel(
            NotificationChannel(CH_UPDATES, "Updates", NotificationManager.IMPORTANCE_DEFAULT).apply {
                description = "A new trkr version is ready to install."
            },
        )
        nm.createNotificationChannel(
            NotificationChannel(CH_REMINDERS, "Reminders", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "Reminders you set in trkr."
            },
        )
        nm.createNotificationChannel(
            NotificationChannel(CH_ASSISTANT, "Assistant", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "Answers to what you said to the home-screen widget."
            },
        )
    }

    /** Android 13+ runtime permission (always true before). */
    fun hasPermission(ctx: Context): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    /** Permission held and notifications not switched off in system settings. */
    fun canNotify(ctx: Context): Boolean = hasPermission(ctx) && NotificationManagerCompat.from(ctx).areNotificationsEnabled()

    private fun post(ctx: Context, id: Int, n: android.app.Notification) {
        if (!canNotify(ctx)) return
        try {
            ensureChannels(ctx)
            @Suppress("MissingPermission")
            NotificationManagerCompat.from(ctx).notify(id, n)
        } catch (_: SecurityException) {
        }
    }

    /** Opens MainActivity at [path] on the trkr origin. */
    private fun openIntent(ctx: Context, path: String, requestCode: Int): PendingIntent {
        val i = Intent(ctx, MainActivity::class.java)
            .putExtra(EXTRA_OPEN_PATH, path)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        return PendingIntent.getActivity(ctx, requestCode, i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    fun notificationId(activityId: String): Int = 10_000 + (activityId.hashCode() and 0x0fffffff)

    /** "<title>, <minutes> min, logged" with Undo and Open actions. */
    fun detected(ctx: Context, activityId: String, title: String, minutes: Int) {
        val id = notificationId(activityId)
        val undo = Intent(ctx, UndoReceiver::class.java)
            .setAction("app.trkr.UNDO")
            .putExtra("activityId", activityId)
            .putExtra("title", title)
        val undoPi = PendingIntent.getBroadcast(ctx, id, undo, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val open = openIntent(ctx, "/log", id)
        val n = NotificationCompat.Builder(ctx, CH_DETECTED)
            .setSmallIcon(R.drawable.ic_stat_trkr)
            .setContentTitle("$title, $minutes min, logged")
            .setContentIntent(open)
            .setAutoCancel(true)
            .addAction(0, "Undo", undoPi)
            .addAction(0, "Open", open)
            .build()
        post(ctx, id, n)
    }

    /** Replaces a detected-activity notification with a plain status line (no actions). */
    fun detectedStatus(ctx: Context, activityId: String, headline: String, detail: String) {
        val n = NotificationCompat.Builder(ctx, CH_DETECTED)
            .setSmallIcon(R.drawable.ic_stat_trkr)
            .setContentTitle(headline)
            .setContentText(detail)
            .setContentIntent(openIntent(ctx, "/log", notificationId(activityId)))
            .setAutoCancel(true)
            .setOnlyAlertOnce(true)
            .setTimeoutAfter(TimeUnit.HOURS.toMillis(6))
            .build()
        post(ctx, notificationId(activityId), n)
    }

    /** Android still wants a tap on the install confirmation. */
    fun updateReady(ctx: Context, versionName: String, confirm: Intent) {
        val pi = PendingIntent.getActivity(ctx, ID_UPDATE, confirm, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val n = NotificationCompat.Builder(ctx, CH_UPDATES)
            .setSmallIcon(R.drawable.ic_stat_trkr)
            .setContentTitle("trkr $versionName ready, tap to update")
            .setContentIntent(pi)
            .setAutoCancel(true)
            .setOnlyAlertOnce(true)
            .build()
        post(ctx, ID_UPDATE, n)
    }

    /** "Install unknown apps" is off for trkr: point the user to that setting. */
    fun updateNeedsPermission(ctx: Context, versionName: String) {
        val pi = PendingIntent.getActivity(
            ctx, ID_UPDATE, installPermissionIntent(ctx).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val n = NotificationCompat.Builder(ctx, CH_UPDATES)
            .setSmallIcon(R.drawable.ic_stat_trkr)
            .setContentTitle("trkr $versionName is available")
            .setContentText("Tap to allow trkr to install updates.")
            .setContentIntent(pi)
            .setAutoCancel(true)
            .setOnlyAlertOnce(true)
            .build()
        post(ctx, ID_UPDATE, n)
    }

    fun reminderNotificationId(reminderId: String): Int = 20_000 + (reminderId.hashCode() and 0x0fffffff)

    /** Opens MainActivity as it is, without navigating. */
    private fun launchIntent(ctx: Context, requestCode: Int): PendingIntent {
        val i = Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        return PendingIntent.getActivity(ctx, requestCode, i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    private fun reminderAction(ctx: Context, action: String, id: String, title: String, body: String, trackerKey: String?): PendingIntent {
        val i = Intent(ctx, ReminderActionReceiver::class.java)
            .setAction(action)
            .putExtra("id", id)
            .putExtra("title", title)
            .putExtra("body", body)
            .putExtra("trackerKey", trackerKey)
        return PendingIntent.getBroadcast(
            ctx, reminderNotificationId(id), i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    /** A reminder: tap opens the app; Done (only with a tracker) logs an entry; Snooze re-posts in 15 minutes. */
    fun reminder(ctx: Context, reminderId: String, title: String, body: String, trackerKey: String?) {
        val nid = reminderNotificationId(reminderId)
        val b = NotificationCompat.Builder(ctx, CH_REMINDERS)
            .setSmallIcon(R.drawable.ic_stat_trkr)
            .setContentTitle(title)
            .setContentIntent(launchIntent(ctx, nid))
            .setAutoCancel(true)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
        if (body.isNotBlank()) b.setContentText(body).setStyle(NotificationCompat.BigTextStyle().bigText(body))
        if (!trackerKey.isNullOrBlank()) {
            b.addAction(0, "Done", reminderAction(ctx, ACTION_REMINDER_DONE, reminderId, title, body, trackerKey))
        }
        b.addAction(0, "Snooze 15 min", reminderAction(ctx, ACTION_REMINDER_SNOOZE, reminderId, title, body, trackerKey))
        post(ctx, nid, b.build())
    }

    /** Replaces a reminder notification with a plain status line (no actions). */
    fun reminderStatus(ctx: Context, reminderId: String, headline: String, detail: String) {
        val nid = reminderNotificationId(reminderId)
        val n = NotificationCompat.Builder(ctx, CH_REMINDERS)
            .setSmallIcon(R.drawable.ic_stat_trkr)
            .setContentTitle(headline)
            .setContentText(detail)
            .setContentIntent(launchIntent(ctx, nid))
            .setAutoCancel(true)
            .setOnlyAlertOnce(true)
            .setTimeoutAfter(TimeUnit.HOURS.toMillis(2))
            .build()
        post(ctx, nid, n)
    }

    /** A notification id per spoken request, so two quick requests do not overwrite each other. */
    fun newAssistantId(): Int = 40_000 + ((System.currentTimeMillis() / 1000) % 100_000_000).toInt()

    /** The app at [path] (default: as it is), flagged as a task start so it works from a widget or notification. */
    private fun appIntent(ctx: Context, path: String?, voice: Boolean = false): Intent =
        Intent(ctx, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            .apply {
                if (path != null) putExtra(EXTRA_OPEN_PATH, path)
                if (voice) putExtra(EXTRA_VOICE, true)
            }

    /** The app with the chat input focused (the web app reads compose=1). */
    fun composeIntent(ctx: Context): Intent = appIntent(ctx, "/?compose=1")

    /** The app with the chat input focused and voice capture requested (the web app may read voice=1 later). */
    fun voiceIntent(ctx: Context): Intent = appIntent(ctx, "/?compose=1", voice = true)

    fun settingsIntent(ctx: Context): Intent = appIntent(ctx, "/settings")

    /** "Sending to trkr..." with an indeterminate bar; the reply replaces it (same id). */
    fun assistantPendingNotification(ctx: Context): android.app.Notification {
        ensureChannels(ctx)
        return NotificationCompat.Builder(ctx, CH_ASSISTANT)
            .setSmallIcon(R.drawable.ic_stat_trkr)
            .setContentTitle("Sending to trkr...")
            .setOngoing(true)
            .setSilent(true)
            .setOnlyAlertOnce(true)
            .setProgress(0, 0, true)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .build()
    }

    fun assistantPending(ctx: Context, id: Int) = post(ctx, id, assistantPendingNotification(ctx))

    /** The assistant's answer (BigTextStyle) with an Open action. [heard] is what was said. */
    fun assistantReply(ctx: Context, id: Int, reply: String, heard: String, openPath: String? = null) {
        val open = PendingIntent.getActivity(
            ctx, id, appIntent(ctx, openPath), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val n = NotificationCompat.Builder(ctx, CH_ASSISTANT)
            .setSmallIcon(R.drawable.ic_stat_trkr)
            .setContentTitle("trkr")
            .setContentText(reply)
            .setSubText(heard.take(60))
            .setStyle(NotificationCompat.BigTextStyle().bigText(reply))
            .setContentIntent(open)
            .setAutoCancel(true)
            .addAction(0, "Open", open)
            .setTimeoutAfter(TimeUnit.HOURS.toMillis(12))
            .build()
        post(ctx, id, n)
    }

    fun cancelReminder(ctx: Context, reminderId: String) {
        NotificationManagerCompat.from(ctx).cancel(reminderNotificationId(reminderId))
    }

    fun cancelUpdate(ctx: Context) {
        NotificationManagerCompat.from(ctx).cancel(ID_UPDATE)
    }

    fun installPermissionIntent(ctx: Context): Intent =
        Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${ctx.packageName}"))

    fun notificationSettingsIntent(ctx: Context): Intent =
        Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, ctx.packageName)

    /** Whether the runtime permission prompt was shown before (a second denial is permanent). */
    fun askedPermission(ctx: Context): Boolean =
        ctx.getSharedPreferences("trkr_settings", Context.MODE_PRIVATE).getBoolean("notifAsked", false)

    fun setAskedPermission(ctx: Context) {
        ctx.getSharedPreferences("trkr_settings", Context.MODE_PRIVATE).edit().putBoolean("notifAsked", true).apply()
    }
}

/** The Undo action: hands the delete to a Worker so it survives being offline. */
class UndoReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val activityId = intent.getStringExtra("activityId") ?: return
        val title = intent.getStringExtra("title").orEmpty()
        val app = context.applicationContext
        Notifier.detectedStatus(app, activityId, "Removing", title)
        val req = OneTimeWorkRequestBuilder<UndoWorker>()
            .setInputData(Data.Builder().putString("activityId", activityId).putString("title", title).build())
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 15, TimeUnit.SECONDS)
            .build()
        WorkManager.getInstance(app).enqueueUniqueWork("trkr-undo-$activityId", ExistingWorkPolicy.KEEP, req)
    }
}

/** POST /api/v1/tools/delete_activity {id} with the Bearer token. */
class UndoWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {
    override suspend fun doWork(): Result {
        val ctx = applicationContext
        val activityId = inputData.getString("activityId") ?: return Result.success()
        val title = inputData.getString("title").orEmpty()
        val token = Store(ctx).token
        if (token == null) {
            Notifier.detectedStatus(ctx, activityId, "Couldn't remove", "Connect this phone to trkr first.")
            return Result.success()
        }
        return try {
            val body = JSONObject().put("id", activityId).toString().toRequestBody("application/json".toMediaType())
            val req = Http.request("/api/v1/tools/delete_activity", token).post(body).build()
            Http.client.newCall(req).execute().use { res ->
                when {
                    res.isSuccessful -> {
                        Notifier.detectedStatus(ctx, activityId, "Removed", title)
                        Result.success()
                    }
                    res.code >= 500 && runAttemptCount < 4 -> Result.retry()
                    else -> {
                        Notifier.detectedStatus(ctx, activityId, "Couldn't remove", "Delete it from the log instead.")
                        Result.success()
                    }
                }
            }
        } catch (_: IOException) {
            if (runAttemptCount < 4) {
                Result.retry()
            } else {
                Notifier.detectedStatus(ctx, activityId, "Couldn't remove", "No connection. Delete it from the log.")
                Result.success()
            }
        }
    }
}
