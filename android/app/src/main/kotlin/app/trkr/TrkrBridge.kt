package app.trkr

import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import android.webkit.WebView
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
            .put("batteryUnrestricted", batteryUnrestricted())
            .put("version", BuildConfig.VERSION_NAME)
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

    private fun batteryUnrestricted(): Boolean =
        (activity.getSystemService(android.content.Context.POWER_SERVICE) as android.os.PowerManager)
            .isIgnoringBatteryOptimizations(activity.packageName)
}
