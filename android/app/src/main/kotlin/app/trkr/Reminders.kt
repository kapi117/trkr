package app.trkr

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.Data
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalTime
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.ZonedDateTime
import java.util.concurrent.TimeUnit

/** One reminder from `GET /api/app/reminders`, see docs/ANDROID.md. */
data class Reminder(
    val id: String,
    val title: String,
    val body: String,
    val repeat: String,
    val time: LocalTime?,
    val weekdays: Set<DayOfWeek>,
    val at: Instant?,
    val trackerKey: String?,
    val active: Boolean,
)

/**
 * Fetches reminders, caches them and keeps one exact alarm per reminder (its next occurrence in the
 * server-provided time zone). Alarms are re-armed after they fire, on boot, on app update, on sync and on app start.
 */
object ReminderScheduler {
    private const val ACTION_FIRE = "app.trkr.REMINDER_FIRE"
    const val ACTION_SNOOZED = "app.trkr.REMINDER_SNOOZED"
    private const val SNOOZE_MINUTES = 15L

    private fun prefs(ctx: Context) = ctx.applicationContext.getSharedPreferences("trkr_reminders", Context.MODE_PRIVATE)

    private fun alarms(ctx: Context) = ctx.applicationContext.getSystemService(Context.ALARM_SERVICE) as AlarmManager

    // Cache

    private fun cachedRoot(ctx: Context): JSONObject? =
        prefs(ctx).getString("json", null)?.let { try { JSONObject(it) } catch (_: Exception) { null } }

    private fun zoneOf(root: JSONObject?): ZoneId =
        try { ZoneId.of(root?.optString("tz").orEmpty()) } catch (_: Exception) { ZoneId.systemDefault() }

    private fun parseTime(s: String?): LocalTime? {
        val parts = s?.trim()?.split(":") ?: return null
        val h = parts.getOrNull(0)?.toIntOrNull() ?: return null
        val m = parts.getOrNull(1)?.toIntOrNull() ?: return null
        return if (h in 0..23 && m in 0..59) LocalTime.of(h, m) else null
    }

    private fun parseInstant(s: String?, zone: ZoneId): Instant? {
        if (s.isNullOrBlank()) return null
        return try {
            OffsetDateTime.parse(s).toInstant()
        } catch (_: Exception) {
            try {
                java.time.LocalDateTime.parse(s).atZone(zone).toInstant()
            } catch (_: Exception) {
                null
            }
        }
    }

    private fun parse(root: JSONObject?): List<Reminder> {
        root ?: return emptyList()
        val zone = zoneOf(root)
        val arr = root.optJSONArray("reminders") ?: return emptyList()
        val out = ArrayList<Reminder>()
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            val id = o.optString("id").takeIf { it.isNotBlank() } ?: continue
            val days = HashSet<DayOfWeek>()
            o.optJSONArray("weekdays")?.let { w ->
                for (j in 0 until w.length()) w.optInt(j).takeIf { it in 1..7 }?.let { days.add(DayOfWeek.of(it)) }
            }
            out.add(
                Reminder(
                    id = id,
                    title = o.optString("title"),
                    body = o.optString("body").takeIf { !o.isNull("body") }.orEmpty(),
                    repeat = o.optString("repeat", "daily"),
                    time = parseTime(o.optString("time").takeIf { !o.isNull("time") }),
                    weekdays = days,
                    at = parseInstant(o.optString("at").takeIf { !o.isNull("at") }, zone),
                    trackerKey = o.optString("trackerKey").takeIf { !o.isNull("trackerKey") && it.isNotBlank() },
                    active = o.optBoolean("active", true),
                ),
            )
        }
        return out
    }

    fun cached(ctx: Context): List<Reminder> = parse(cachedRoot(ctx))

    fun cachedReminder(ctx: Context, id: String): Reminder? = cached(ctx).firstOrNull { it.id == id }

    /** Next fire time strictly after [now], or null (once in the past, daily without a valid time). */
    fun nextOccurrence(r: Reminder, now: ZonedDateTime): ZonedDateTime? {
        if (!r.active) return null
        val zone = now.zone
        if (r.repeat == "once") {
            val at = r.at ?: return null
            return at.atZone(zone).takeIf { it.isAfter(now) }
        }
        val time = r.time ?: return null
        val today = now.toLocalDate()
        for (d in 0L..7L) {
            val date = today.plusDays(d)
            if (r.weekdays.isNotEmpty() && date.dayOfWeek !in r.weekdays) continue
            val candidate = ZonedDateTime.of(date, time, zone)
            if (candidate.isAfter(now)) return candidate
        }
        return null
    }

    // Alarms

    fun exactAllowed(ctx: Context): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms(ctx).canScheduleExactAlarms()

    private fun requestCode(key: String) = key.hashCode()

    private fun fireIntent(ctx: Context, id: String): Intent =
        Intent(ctx, ReminderReceiver::class.java)
            .setAction(ACTION_FIRE)
            .setData(Uri.parse("trkr://reminder/${Uri.encode(id)}"))
            .putExtra("id", id)

    private fun snoozeIntent(ctx: Context, id: String): Intent =
        Intent(ctx, ReminderReceiver::class.java)
            .setAction(ACTION_SNOOZED)
            .setData(Uri.parse("trkr://snooze/${Uri.encode(id)}"))

    private fun pending(ctx: Context, key: String, i: Intent): PendingIntent =
        PendingIntent.getBroadcast(ctx, requestCode(key), i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    private fun setAlarm(ctx: Context, atMillis: Long, pi: PendingIntent) {
        val am = alarms(ctx)
        if (exactAllowed(ctx)) {
            try {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, atMillis, pi)
                return
            } catch (_: SecurityException) {
                // Permission was revoked between the check and the call: fall through to inexact.
            }
        }
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, atMillis, pi)
    }

    private fun armed(ctx: Context): MutableSet<String> =
        HashSet(prefs(ctx).getStringSet("armed", emptySet()) ?: emptySet())

    private fun saveArmed(ctx: Context, ids: Set<String>) {
        prefs(ctx).edit().putStringSet("armed", ids).apply()
    }

    private fun cancelAlarm(ctx: Context, id: String) {
        val pi = pending(ctx, id, fireIntent(ctx, id))
        alarms(ctx).cancel(pi)
        pi.cancel()
    }

    /** Arms [r] for its next occurrence after [now] (or cancels it). Returns whether an alarm is set. */
    private fun arm(ctx: Context, r: Reminder, now: ZonedDateTime): Boolean {
        val next = nextOccurrence(r, now)
        if (next == null) {
            cancelAlarm(ctx, r.id)
            return false
        }
        val i = fireIntent(ctx, r.id).putExtra("at", next.toInstant().toEpochMilli())
        setAlarm(ctx, next.toInstant().toEpochMilli(), pending(ctx, r.id, i))
        return true
    }

    /** Arms every cached reminder and cancels alarms of reminders that disappeared or are inactive. */
    fun scheduleAll(ctx: Context) {
        val app = ctx.applicationContext
        val root = cachedRoot(app)
        val zone = zoneOf(root)
        val now = ZonedDateTime.now(zone)
        val reminders = parse(root)
        val previous = armed(app)
        val now2 = HashSet<String>()
        for (r in reminders) if (arm(app, r, now)) now2.add(r.id)
        for (id in previous) if (id !in now2) cancelAlarm(app, id)
        saveArmed(app, now2)
    }

    /** Signed out: forget the cache and cancel every alarm. */
    fun clear(ctx: Context) {
        val app = ctx.applicationContext
        for (id in armed(app)) cancelAlarm(app, id)
        prefs(app).edit().clear().apply()
    }

    /** After an alarm fired at [firedAt]: arm the next occurrence of that one reminder. */
    fun rearm(ctx: Context, id: String, firedAtMillis: Long) {
        val app = ctx.applicationContext
        val root = cachedRoot(app)
        val zone = zoneOf(root)
        val now = maxOf(ZonedDateTime.now(zone), Instant.ofEpochMilli(firedAtMillis).atZone(zone))
        val r = parse(root).firstOrNull { it.id == id }
        val set = armed(app)
        if (r != null && arm(app, r, now)) set.add(id) else {
            cancelAlarm(app, id)
            set.remove(id)
        }
        saveArmed(app, set)
    }

    /** One-shot alarm that re-posts the notification without asking the server again. */
    fun snooze(ctx: Context, id: String, title: String, body: String, trackerKey: String?) {
        val app = ctx.applicationContext
        val i = snoozeIntent(app, id)
            .putExtra("id", id)
            .putExtra("title", title)
            .putExtra("body", body)
            .putExtra("trackerKey", trackerKey)
        val at = System.currentTimeMillis() + TimeUnit.MINUTES.toMillis(SNOOZE_MINUTES)
        setAlarm(app, at, pending(app, "snooze:$id", i))
    }

    // Fetch

    private fun fetch(token: String): JSONObject? = try {
        Http.client.newCall(Http.request("/api/app/reminders", token).get().build()).execute().use { res ->
            if (!res.isSuccessful) return null
            val o = Http.unwrap(JSONObject(res.body?.string().orEmpty()), "reminders")
            if (o.optJSONArray("reminders") == null) null else o
        }
    } catch (_: Exception) {
        null
    }

    /** Fetches and caches the reminders (the cache stays on failure), then arms the alarms. */
    suspend fun refresh(ctx: Context) {
        val app = ctx.applicationContext
        val token = Store(app).token
        if (token != null) {
            val fresh = withContext(Dispatchers.IO) { fetch(token) }
            if (fresh != null) prefs(app).edit().putString("json", fresh.toString()).apply()
        }
        scheduleAll(app)
    }

    /** For status(): number of reminders with an upcoming alarm, the earliest one, and whether alarms are exact. */
    fun summary(ctx: Context): JSONObject {
        val root = cachedRoot(ctx)
        val now = ZonedDateTime.now(zoneOf(root))
        val upcoming = parse(root).mapNotNull { nextOccurrence(it, now) }
        return JSONObject()
            .put("count", upcoming.size)
            .put("nextAt", upcoming.minOrNull()?.toInstant()?.toString() ?: JSONObject.NULL)
            .put("exactAllowed", exactAllowed(ctx))
    }
}

/**
 * The alarm: asks the server whether to fire (5 s), then posts the notification. Offline or on any error it fires from
 * the cache. The same receiver re-posts a snoozed reminder without a check.
 */
class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val app = context.applicationContext
        val id = intent.getStringExtra("id") ?: return
        val pending = goAsync()

        if (intent.action == ReminderScheduler.ACTION_SNOOZED) {
            try {
                Notifier.reminder(
                    app, id,
                    intent.getStringExtra("title").orEmpty(),
                    intent.getStringExtra("body").orEmpty(),
                    intent.getStringExtra("trackerKey"),
                )
            } finally {
                pending.finish()
            }
            return
        }

        val firedAt = intent.getLongExtra("at", System.currentTimeMillis())
        Hc.scope.launch {
            try {
                // Daily reminders must survive whatever happens below.
                try {
                    ReminderScheduler.rearm(app, id, firedAt)
                } catch (_: Exception) {
                }
                withTimeoutOrNull(8_000) { handle(app, id) }
            } catch (_: Exception) {
            } finally {
                pending.finish()
            }
        }
    }

    private fun handle(app: Context, id: String) {
        val cached = ReminderScheduler.cachedReminder(app, id)
        var title = cached?.title
        var body = cached?.body.orEmpty()
        var trackerKey = cached?.trackerKey

        val token = Store(app).token
        if (token != null) {
            try {
                val client = Http.client.newBuilder().callTimeout(5, TimeUnit.SECONDS).build()
                val req = Http.request("/api/app/reminders/${Uri.encode(id)}/check", token)
                    .post(ByteArray(0).toRequestBody(null)).build()
                client.newCall(req).execute().use { res ->
                    if (res.isSuccessful) {
                        val o = Http.unwrap(JSONObject(res.body?.string().orEmpty()), "fire")
                        if (o.has("fire") && !o.optBoolean("fire", true)) return
                        o.optString("title").takeIf { it.isNotBlank() }?.let { title = it }
                        if (o.has("body")) body = o.optString("body").takeIf { !o.isNull("body") }.orEmpty()
                        if (o.has("trackerKey")) {
                            trackerKey = o.optString("trackerKey").takeIf { !o.isNull("trackerKey") && it.isNotBlank() }
                        }
                    }
                }
            } catch (_: Exception) {
                // Network error, timeout or a bad body: fire with the cached text.
            }
        }
        val t = title ?: return
        Notifier.reminder(app, id, t, body, trackerKey)
    }
}

/** The Done and Snooze buttons of a reminder notification. */
class ReminderActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val app = context.applicationContext
        val id = intent.getStringExtra("id") ?: return
        val title = intent.getStringExtra("title").orEmpty()
        val body = intent.getStringExtra("body").orEmpty()
        val trackerKey = intent.getStringExtra("trackerKey")
        when (intent.action) {
            Notifier.ACTION_REMINDER_DONE -> {
                if (trackerKey.isNullOrBlank()) return
                Notifier.reminderStatus(app, id, "Logging", title)
                val req = OneTimeWorkRequestBuilder<ReminderDoneWorker>()
                    .setInputData(
                        Data.Builder().putString("id", id).putString("title", title).putString("trackerKey", trackerKey).build(),
                    )
                    .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                    .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 15, TimeUnit.SECONDS)
                    .build()
                WorkManager.getInstance(app).enqueueUniqueWork("trkr-reminder-done-$id", ExistingWorkPolicy.KEEP, req)
            }
            Notifier.ACTION_REMINDER_SNOOZE -> {
                ReminderScheduler.snooze(app, id, title, body, trackerKey)
                Notifier.cancelReminder(app, id)
            }
        }
    }
}

/** POST /api/v1/tools/log_entry {"tracker": key, "source": "phone"}, then "Logged". */
class ReminderDoneWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {
    override suspend fun doWork(): Result {
        val ctx = applicationContext
        val id = inputData.getString("id") ?: return Result.success()
        val title = inputData.getString("title").orEmpty()
        val key = inputData.getString("trackerKey") ?: return Result.success()
        val token = Store(ctx).token
        if (token == null) {
            Notifier.reminderStatus(ctx, id, "Couldn't log", "Connect this phone to trkr first.")
            return Result.success()
        }
        return try {
            val body = JSONObject().put("tracker", key).put("source", "phone").toString()
                .toRequestBody("application/json".toMediaType())
            val req = Http.request("/api/v1/tools/log_entry", token).post(body).build()
            withContextIo { Http.client.newCall(req).execute() }.use { res ->
                when {
                    res.isSuccessful -> {
                        Notifier.reminderStatus(ctx, id, "Logged", title)
                        Result.success()
                    }
                    res.code >= 500 && runAttemptCount < 4 -> Result.retry()
                    else -> {
                        Notifier.reminderStatus(ctx, id, "Couldn't log", "Log it in the app instead.")
                        Result.success()
                    }
                }
            }
        } catch (e: CancellationException) {
            throw e
        } catch (_: IOException) {
            if (runAttemptCount < 4) {
                Result.retry()
            } else {
                Notifier.reminderStatus(ctx, id, "Couldn't log", "No connection. Log it in the app.")
                Result.success()
            }
        }
    }

    private suspend fun <T> withContextIo(block: () -> T): T = withContext(Dispatchers.IO) { block() }
}
