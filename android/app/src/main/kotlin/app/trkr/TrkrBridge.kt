package app.trkr

import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import android.webkit.WebView
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit

/**
 * `window.TrkrAndroid`. Every call re-checks that the WebView is currently on the trkr origin.
 * JavaBridge threads must not touch the WebView directly, so the URL is read on the main thread.
 */
class TrkrBridge(
    private val activity: MainActivity,
    private val webView: WebView,
) {
    private val main = Handler(Looper.getMainLooper())
    private val trustedHost: String = android.net.Uri.parse(BuildConfig.BASE_URL).host!!

    private fun trusted(): Boolean {
        val task = FutureTask { android.net.Uri.parse(webView.url ?: "") }
        main.post(task)
        return try {
            val uri = task.get(2, TimeUnit.SECONDS)
            uri.scheme == "https" && uri.host == trustedHost
        } catch (_: Exception) {
            false
        }
    }

    @JavascriptInterface
    fun setToken(token: String?) {
        if (!trusted()) return
        val store = Store(activity)
        store.token = token
        if (token.isNullOrBlank()) {
            Sync.cancelAll(activity)
            ReminderScheduler.clear(activity)
            LocationQueue.clear(activity)
        } else {
            Sync.schedulePeriodic(activity)
        }
    }

    @JavascriptInterface
    fun status(): String {
        if (!trusted()) return "{}"
        val store = Store(activity)
        val available = Hc.available(activity)
        // The cache is synchronous; kick a refresh so the next poll is current.
        activity.refreshGrantedAsync()
        val granted = store.grantedCache
        val movement = MovementStore(activity)
        val activityGranted = Detection.hasActivityPermission(activity)
        val syncing = store.syncingSince.let { it > 0 && System.currentTimeMillis() - it < 10 * 60_000 }
        return JSONObject()
            .put("connected", store.token != null)
            .put("hcAvailable", available)
            .put("permissionsGranted", available && granted.containsAll(Hc.READ_PERMISSIONS))
            .put("backgroundGranted", available && Hc.BACKGROUND in granted)
            .put("historyGranted", available && Hc.HISTORY in granted)
            .put("lastSyncAt", store.lastSyncAt ?: JSONObject.NULL)
            .put("lastResult", store.lastResult ?: JSONObject.NULL)
            .put("syncing", syncing)
            .put("activityGranted", activityGranted)
            .put("locationGranted", Detection.hasLocationPermission(activity))
            .put("backgroundLocationGranted", Detection.hasBackgroundLocation(activity))
            .put("detecting", activityGranted && movement.registered)
            .put("queuedSegments", movement.queuedCount())
            .put(
                "lastSegment",
                movement.lastType?.let { JSONObject().put("type", it).put("end", movement.lastEnd ?: JSONObject.NULL) }
                    ?: JSONObject.NULL,
            )
            .put("detection", detectionDebug(movement))
            .put("batteryUnrestricted", batteryUnrestricted())
            .put("version", BuildConfig.VERSION_NAME)
            .put(
                "updateAvailable",
                Updater.available(activity)?.let { JSONObject().put("versionName", it.versionName).put("notes", it.notes) }
                    ?: JSONObject.NULL,
            )
            .put("canInstallPackages", Updater.canInstall(activity))
            .put("updating", Updater.updating(activity))
            .put("updateError", Updater.lastError(activity) ?: JSONObject.NULL)
            .put("notificationsGranted", Notifier.canNotify(activity))
            .put("settings", AppSettings.current(activity).toJson())
            .put("reminders", ReminderScheduler.summary(activity))
            .put(
                "locationHistory",
                JSONObject()
                    .put("enabled", AppSettings.current(activity).locationHistory)
                    .put("queued", LocationQueue.count(activity))
                    .put("lastUploadAt", LocationQueue.lastUploadAt(activity) ?: JSONObject.NULL),
            )
            .toString()
    }

    @JavascriptInterface
    fun syncNow() {
        if (!trusted()) return
        if (Store(activity).token == null) return
        Sync.syncNow(activity)
    }

    @JavascriptInterface
    fun openHealthPermissions() {
        if (!trusted()) return
        main.post { activity.requestHealthPermissions() }
    }

    @JavascriptInterface
    fun openActivityPermissions() {
        if (!trusted()) return
        main.post { activity.startActivityPermissionFlow() }
    }

    @JavascriptInterface
    fun openBatterySettings() {
        if (!trusted()) return
        main.post { activity.openBatterySettings() }
    }

    /** Re-fetches the reminders and re-arms their alarms (the assistant calls this after changing one). */
    @JavascriptInterface
    fun refreshReminders() {
        if (!trusted()) return
        if (Store(activity).token == null) return
        val app = activity.applicationContext
        Hc.scope.launch {
            try {
                ReminderScheduler.refresh(app)
            } catch (_: Exception) {
            }
        }
    }

    /** Asks the server for a newer build; the result shows up in status().updateAvailable. */
    @JavascriptInterface
    fun checkForUpdate() {
        if (!trusted()) return
        if (Store(activity).token == null) return
        Hc.scope.launch {
            try {
                Updater.check(activity.applicationContext)
            } catch (_: Exception) {
                // Offline or server error: status() keeps whatever was cached.
            }
        }
    }

    /** Downloads, verifies and installs the available update. Guides to the unknown-sources setting first if needed. */
    @JavascriptInterface
    fun installUpdate() {
        if (!trusted()) return
        val info = Updater.available(activity) ?: return
        if (!Updater.canInstall(activity)) {
            main.post { activity.openInstallPermission() }
            return
        }
        if (Updater.updating(activity)) return
        Hc.scope.launch { Updater.downloadAndInstall(activity.applicationContext, info) }
    }

    /** Android 13+ notification permission prompt, or the system notification settings when it cannot be shown. */
    @JavascriptInterface
    fun openNotificationPermission() {
        if (!trusted()) return
        main.post { activity.requestNotifications() }
    }

    /** "light" or "dark": the web app's resolved theme. Colours the status and navigation bars. */
    @JavascriptInterface
    fun setTheme(mode: String?) {
        if (!trusted()) return
        val m = when (mode?.trim()?.lowercase()) {
            "dark" -> "dark"
            "light" -> "light"
            else -> return
        }
        main.post { activity.setThemeMode(m) }
    }

    /** Debug view for Settings: the last 5 segments (queued ones included) and the location sampler state. */
    private fun detectionDebug(movement: MovementStore): JSONObject =
        JSONObject()
            .put("lastSegments", org.json.JSONArray(movement.recentSegments(5)))
            .put("samplingMode", movement.trackMode)
            .put("samplingError", movement.trackError ?: JSONObject.NULL)

    private fun batteryUnrestricted(): Boolean =
        (activity.getSystemService(android.content.Context.POWER_SERVICE) as android.os.PowerManager)
            .isIgnoringBatteryOptimizations(activity.packageName)
}
