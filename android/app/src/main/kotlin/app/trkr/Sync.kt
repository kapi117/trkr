package app.trkr

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import java.util.concurrent.TimeUnit

/** WorkManager scheduling for [SyncWorker]. */
object Sync {
    private const val PERIODIC = "trkr-sync-periodic"
    private const val NOW = "trkr-sync-now"

    private val constraints = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

    /**
     * Keeps the periodic worker alive. The interval comes from the remote settings (15..360 min);
     * the existing work is replaced (UPDATE) only when the interval changed, else left alone (KEEP).
     */
    fun schedulePeriodic(ctx: Context) {
        val app = ctx.applicationContext
        val minutes = AppSettings.current(app).syncIntervalMinutes.coerceIn(15, 360)
        val changed = minutes != AppSettings.scheduledInterval(app)
        val req = PeriodicWorkRequestBuilder<SyncWorker>(minutes.toLong(), TimeUnit.MINUTES)
            .setConstraints(constraints)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 5, TimeUnit.MINUTES)
            .build()
        val policy = if (changed) ExistingPeriodicWorkPolicy.UPDATE else ExistingPeriodicWorkPolicy.KEEP
        WorkManager.getInstance(app).enqueueUniquePeriodicWork(PERIODIC, policy, req)
        if (changed) AppSettings.setScheduledInterval(app, minutes)
    }

    fun syncNow(ctx: Context) {
        val req = OneTimeWorkRequestBuilder<SyncWorker>()
            .setConstraints(constraints)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
            .build()
        WorkManager.getInstance(ctx).enqueueUniqueWork(NOW, ExistingWorkPolicy.KEEP, req)
    }

    /**
     * App opened or resumed: queue the Health Connect and movement sync so the data is fresh, at most
     * every 10 minutes (the hourly worker keeps running independently).
     */
    fun syncOnOpen(ctx: Context) {
        val app = ctx.applicationContext
        if (Store(app).token == null) return
        val prefs = app.getSharedPreferences("trkr_settings", Context.MODE_PRIVATE)
        val now = System.currentTimeMillis()
        if (now - prefs.getLong("lastOpenSyncMs", 0) < 10 * 60_000L) return
        prefs.edit().putLong("lastOpenSyncMs", now).apply()
        syncNow(app)
    }

    fun cancelAll(ctx: Context) {
        WorkManager.getInstance(ctx).cancelUniqueWork(PERIODIC)
        WorkManager.getInstance(ctx).cancelUniqueWork(NOW)
    }
}
