package app.trkr

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicBoolean

data class UpdateInfo(
    val versionCode: Int,
    val versionName: String,
    val notes: String,
    val sha256: String,
    val sizeBytes: Long,
)

/** Whether MainActivity is visible, so the install confirmation can be shown right away. */
object AppState {
    @Volatile
    var foreground = false
}

/**
 * Self-update (docs/ANDROID.md): GET /api/app/latest, download /trkr.apk with the Bearer token,
 * verify sha256, install through a PackageInstaller session.
 */
object Updater {
    private const val CHECK_THROTTLE_MS = 30 * 60_000L
    private const val RETRY_SAME_VERSION_MS = 6 * 3_600_000L
    private const val STATE_FRESH_MS = 5 * 60_000L
    private val busy = AtomicBoolean(false)

    private fun prefs(ctx: Context) = ctx.applicationContext.getSharedPreferences("trkr_update", Context.MODE_PRIVATE)

    /** The newest build the server offered, when it is newer than this install. */
    fun available(ctx: Context): UpdateInfo? {
        val raw = prefs(ctx).getString("latest", null) ?: return null
        return try {
            val o = JSONObject(raw)
            UpdateInfo(
                o.getInt("versionCode"), o.getString("versionName"), o.optString("notes"),
                o.optString("sha256"), o.optLong("sizeBytes"),
            ).takeIf { it.versionCode > BuildConfig.VERSION_CODE }
        } catch (_: Exception) {
            null
        }
    }

    fun canInstall(ctx: Context): Boolean = ctx.packageManager.canRequestPackageInstalls()

    /** True while a download or install is in flight (stale states expire). */
    fun updating(ctx: Context): Boolean {
        val p = prefs(ctx)
        return p.getString("state", null) != null && System.currentTimeMillis() - p.getLong("stateAt", 0) < STATE_FRESH_MS
    }

    fun lastError(ctx: Context): String? = prefs(ctx).getString("error", null)

    internal fun setState(ctx: Context, state: String?, error: String? = null) {
        val e = prefs(ctx).edit()
        if (state == null) e.remove("state") else e.putString("state", state).putLong("stateAt", System.currentTimeMillis())
        if (error != null) e.putString("error", error) else if (state != null) e.remove("error")
        e.apply()
    }

    /** Blocking. Fetches the latest build info and caches it. Throws on network or server errors. */
    fun check(ctx: Context): UpdateInfo? {
        val app = ctx.applicationContext
        val token = Store(app).token ?: return null
        val info = Http.client.newCall(Http.request("/api/app/latest", token).get().build()).execute().use { res ->
            if (res.code == 401) throw TokenRejectedException()
            if (!res.isSuccessful) throw IOException("Update check answered ${res.code}")
            val o = Http.unwrap(JSONObject(res.body?.string().orEmpty()), "versionCode")
            UpdateInfo(
                o.getInt("versionCode"), o.getString("versionName"), o.optString("notes"),
                o.optString("sha256"), o.optLong("sizeBytes"),
            )
        }
        prefs(app).edit()
            .putString(
                "latest",
                JSONObject().put("versionCode", info.versionCode).put("versionName", info.versionName)
                    .put("notes", info.notes).put("sha256", info.sha256).put("sizeBytes", info.sizeBytes).toString(),
            )
            .putLong("checkedAt", System.currentTimeMillis())
            .apply()
        return info.takeIf { it.versionCode > BuildConfig.VERSION_CODE }
    }

    /**
     * App start and the periodic worker: when remote autoUpdate is on, look for a newer build and
     * install it. [throttled] limits checks to one per 30 minutes.
     */
    suspend fun autoUpdate(ctx: Context, throttled: Boolean) = withContext(Dispatchers.IO) {
        val app = ctx.applicationContext
        if (Store(app).token == null || !AppSettings.current(app).autoUpdate) return@withContext
        val p = prefs(app)
        if (throttled && System.currentTimeMillis() - p.getLong("checkedAt", 0) < CHECK_THROTTLE_MS) return@withContext
        val info = try {
            check(app)
        } catch (_: Exception) {
            null
        } ?: return@withContext
        // Do not hammer the same version: one automatic attempt per six hours.
        if (p.getInt("attemptCode", 0) == info.versionCode &&
            System.currentTimeMillis() - p.getLong("attemptAt", 0) < RETRY_SAME_VERSION_MS
        ) return@withContext
        downloadAndInstall(app, info)
    }

    /** Blocking. Returns true when the install session was committed. */
    fun downloadAndInstall(ctx: Context, info: UpdateInfo): Boolean {
        val app = ctx.applicationContext
        if (!busy.compareAndSet(false, true)) return false
        try {
            prefs(app).edit().putInt("attemptCode", info.versionCode).putLong("attemptAt", System.currentTimeMillis()).apply()
            if (!canInstall(app)) {
                setState(app, null, "Allow trkr to install unknown apps first.")
                if (!AppState.foreground) Notifier.updateNeedsPermission(app, info.versionName)
                return false
            }
            setState(app, "downloading")
            val file = download(app, info)
            setState(app, "installing")
            install(app, file, info)
            return true
        } catch (e: Exception) {
            setState(app, null, e.message ?: e.javaClass.simpleName)
            return false
        } finally {
            busy.set(false)
        }
    }

    private fun download(ctx: Context, info: UpdateInfo): File {
        val token = Store(ctx).token ?: throw IOException("Not connected")
        val dir = File(ctx.cacheDir, "update").apply { mkdirs() }
        dir.listFiles()?.forEach { it.delete() }
        val file = File(dir, "trkr-${info.versionCode}.apk")
        val digest = MessageDigest.getInstance("SHA-256")
        Http.client.newCall(Http.request("/trkr.apk", token).get().build()).execute().use { res ->
            if (res.code == 401) throw TokenRejectedException()
            if (!res.isSuccessful) throw IOException("Download answered ${res.code}")
            val body = res.body ?: throw IOException("Empty download")
            body.byteStream().use { input ->
                file.outputStream().use { out ->
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                        val n = input.read(buf)
                        if (n < 0) break
                        digest.update(buf, 0, n)
                        out.write(buf, 0, n)
                    }
                }
            }
        }
        val got = digest.digest().joinToString("") { "%02x".format(it) }
        if (!got.equals(info.sha256, ignoreCase = true)) {
            file.delete()
            throw IOException("Download failed the sha256 check")
        }
        return file
    }

    private fun install(ctx: Context, file: File, info: UpdateInfo) {
        val installer = ctx.packageManager.packageInstaller
        // Stale sessions of ours would pile up after failures.
        installer.mySessions.forEach { try { installer.abandonSession(it.sessionId) } catch (_: Exception) {} }
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(ctx.packageName)
            setSize(file.length())
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
            }
        }
        val id = installer.createSession(params)
        installer.openSession(id).use { session ->
            file.inputStream().use { input ->
                session.openWrite("trkr.apk", 0, file.length()).use { out ->
                    input.copyTo(out)
                    session.fsync(out)
                }
            }
            val intent = Intent(ctx, InstallReceiver::class.java)
                .setAction("app.trkr.INSTALL_STATUS")
                .putExtra("versionName", info.versionName)
            // Mutable: the system adds the status extras. Explicit component, so Android 14 accepts it.
            val pi = PendingIntent.getBroadcast(ctx, id, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE)
            session.commit(pi.intentSender)
        }
    }

    /** Removes downloaded APKs and the update notification once this build is current. */
    fun cleanupIfCurrent(ctx: Context) {
        val app = ctx.applicationContext
        if (available(app) == null) {
            File(app.cacheDir, "update").deleteRecursively()
            Notifier.cancelUpdate(app)
        }
    }
}

/** PackageInstaller status callback. */
class InstallReceiver : BroadcastReceiver() {
    @Suppress("DEPRECATION")
    override fun onReceive(context: Context, intent: Intent) {
        val app = context.applicationContext
        val name = intent.getStringExtra("versionName") ?: ""
        when (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                val confirm: Intent? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
                } else {
                    intent.getParcelableExtra(Intent.EXTRA_INTENT)
                }
                if (confirm == null) return
                Updater.setState(app, "confirm")
                if (AppState.foreground) {
                    try {
                        app.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                        return
                    } catch (_: Exception) {
                        // Fall through to the notification.
                    }
                }
                Notifier.updateReady(app, name, confirm)
            }
            PackageInstaller.STATUS_SUCCESS -> {
                Updater.setState(app, null)
                Notifier.cancelUpdate(app)
            }
            else -> {
                val msg = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "Install failed"
                Updater.setState(app, null, msg)
                Notifier.cancelUpdate(app)
            }
        }
    }
}
