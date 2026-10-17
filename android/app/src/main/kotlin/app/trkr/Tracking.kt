package app.trkr

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.location.Location
import android.os.SystemClock
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.google.android.gms.tasks.CancellationTokenSource
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull
import java.util.concurrent.TimeUnit
import kotlin.math.abs

/** One-shot location helpers: a fresh high accuracy fix, else a recent cached one, else nothing. */
object Fixes {
    fun ageMs(l: Location): Long =
        ((SystemClock.elapsedRealtimeNanos() - l.elapsedRealtimeNanos) / 1_000_000).coerceAtLeast(0)

    fun toFix(l: Location) = Fix(l.latitude, l.longitude, l.time, l.accuracy)

    /**
     * `getCurrentLocation(PRIORITY_HIGH_ACCURACY)` with a [timeoutMs] cancellation token. When it gives
     * nothing, `lastLocation` is used only if it is younger than [maxAgeMs]. A stale fix is never
     * returned: no location is better than the wrong one.
     */
    suspend fun best(ctx: Context, timeoutMs: Long, maxAgeMs: Long): Location? {
        if (!Detection.hasLocationPermission(ctx)) return null
        val client = LocationServices.getFusedLocationProviderClient(ctx.applicationContext)
        val cts = CancellationTokenSource()
        val fresh = try {
            withTimeoutOrNull(timeoutMs) {
                client.getCurrentLocation(Priority.PRIORITY_HIGH_ACCURACY, cts.token).awaitResult()
            }
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            null
        } finally {
            cts.cancel()
        }
        if (fresh != null && ageMs(fresh) <= maxAgeMs) return fresh
        return try {
            withTimeoutOrNull(1_000) { client.lastLocation.awaitResult() }?.takeIf { ageMs(it) <= maxAgeMs }
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            null
        }
    }
}

/**
 * Location sampling for activity detection. One PendingIntent, two request profiles:
 *  - "segment": a walk, run or ride is open. High accuracy, 30 s, 20 m displacement. Accumulates the path.
 *  - "idle": nothing is open. Balanced power, 60 s, 50 m displacement (a phone lying still produces no
 *    updates). Two consecutive fixes above 8 km/h open a movement without waiting for Activity Recognition.
 *  - "off": detection disabled, no sign-in, no background location, or a segment open for over 3 hours.
 * Fixes are batched by Play services (max delay 90 s and 3 min), which also helps delivery in the background.
 */
object Tracking {
    private const val SEGMENT_INTERVAL_MS = 30_000L
    private const val SEGMENT_MAX_DELAY_MS = 90_000L
    private const val SEGMENT_DISTANCE_M = 20f
    private const val IDLE_INTERVAL_MS = 60_000L
    private const val IDLE_MAX_DELAY_MS = 180_000L
    private const val IDLE_DISTANCE_M = 50f
    private const val MAX_SEGMENT_SAMPLING_MS = 3 * 3600_000L
    private const val REREQUEST_MS = 15 * 60_000L
    private const val IDLE_RESET_MS = 10 * 60_000L
    const val SLOW_CLOSE_MS = 3 * 60_000L
    private const val MAX_OPEN_KMH = 45.0

    private val TRACKED = setOf("walk", "run", "ride")
    private val syncLock = Mutex()

    private fun pendingIntent(ctx: Context): PendingIntent {
        val intent = Intent(ctx, LocationReceiver::class.java).setAction("app.trkr.LOCATION")
        // Play services adds the result extras, so the PendingIntent must be mutable (Android 12+).
        return PendingIntent.getBroadcast(ctx, 1, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE)
    }

    fun desiredMode(ctx: Context, store: MovementStore, nowMs: Long): String {
        if (!AppSettings.current(ctx).detectionEnabled) return "off"
        if (Store(ctx).token == null) return "off"
        if (!Detection.hasLocationPermission(ctx) || !Detection.hasBackgroundLocation(ctx)) return "off"
        val open = store.open ?: return "idle"
        return if (open.type in TRACKED && nowMs - open.startMs < MAX_SEGMENT_SAMPLING_MS) "segment" else "off"
    }

    /**
     * Makes the active location request match the state. Cheap when nothing changed. [force]
     * re-requests anyway (boot, app update and the hourly worker: PendingIntent requests do not
     * survive a reboot or an update).
     */
    suspend fun sync(ctx: Context, force: Boolean = false): Unit = syncLock.withLock {
        val app = ctx.applicationContext
        val store = MovementStore(app)
        val now = System.currentTimeMillis()
        val mode = desiredMode(app, store, now)
        val same = mode == store.trackMode
        if (!force && same && (mode == "off" || now - store.trackRequestedMs < REREQUEST_MS)) return@withLock
        val client = LocationServices.getFusedLocationProviderClient(app)
        try {
            if (mode == "off") {
                client.removeLocationUpdates(pendingIntent(app)).awaitResult()
            } else {
                val req = if (mode == "segment") {
                    LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, SEGMENT_INTERVAL_MS)
                        .setMinUpdateIntervalMillis(SEGMENT_INTERVAL_MS / 2)
                        .setMinUpdateDistanceMeters(SEGMENT_DISTANCE_M)
                        .setMaxUpdateDelayMillis(SEGMENT_MAX_DELAY_MS)
                        .build()
                } else {
                    LocationRequest.Builder(Priority.PRIORITY_BALANCED_POWER_ACCURACY, IDLE_INTERVAL_MS)
                        .setMinUpdateIntervalMillis(IDLE_INTERVAL_MS / 2)
                        .setMinUpdateDistanceMeters(IDLE_DISTANCE_M)
                        .setMaxUpdateDelayMillis(IDLE_MAX_DELAY_MS)
                        .build()
                }
                client.requestLocationUpdates(req, pendingIntent(app)).awaitResult()
            }
            store.trackMode = mode
            store.trackRequestedMs = now
            store.trackError = null
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            store.trackError = e.message ?: e.javaClass.simpleName
            if (mode != "off") store.trackMode = "off"
        }
        Unit
    }

    /** A recent idle fix close to [atMs], used as the start place of an Activity Recognition movement. */
    fun fixNear(store: MovementStore, atMs: Long): Fix? {
        val f = store.idleTrack.last ?: return null
        return f.takeIf { abs(it.tMs - atMs) <= 2 * 60_000L && it.acc <= Track.MAX_ACC_M }
    }

    /** Applies fixes in time order under the detection lock, then re-evaluates the sampling mode. */
    suspend fun onLocations(ctx: Context, locs: List<Location>) {
        val app = ctx.applicationContext
        var latest = 0L
        var gpsOpen = false
        Detection.lock.withLock {
            val store = MovementStore(app)
            val detecting = AppSettings.current(app).detectionEnabled
            for (l in locs.sortedBy { it.time }) {
                val fix = Fixes.toFix(l)
                val rep = if (l.hasSpeed()) l.speed * 3.6 else null
                val open = store.open
                // Location history takes every fix (the queue applies its own accuracy and setting checks).
                LocationQueue.add(app, l, if (open != null && open.type in TRACKED) "moving" else "idle")
                if (!detecting) continue
                latest = maxOf(latest, fix.tMs)
                if (open != null) {
                    if (open.type !in TRACKED) continue
                    if (open.track.add(fix, rep)) {
                        val seeded = if (open.startLoc == null && abs(fix.tMs - open.startMs) <= 2 * 60_000L) {
                            // The worker's fresh fix has not landed yet: the first fix near the start will do.
                            open.copy(startLoc = fix.loc())
                        } else {
                            open
                        }
                        store.open = seeded
                    }
                } else {
                    idle(store, fix, rep)
                }
            }
            val open = if (detecting) store.open else null
            if (open != null && open.source == "gps" && !open.confirmed) {
                gpsOpen = true
                if (latest - open.track.lastMovingMs >= SLOW_CLOSE_MS) {
                    Detection.closeOpen(app, store, open, open.track.lastMovingMs)
                    gpsOpen = false
                }
            }
        }
        if (gpsOpen) scheduleCheck(app)
        sync(app)
    }

    private fun idle(store: MovementStore, fix: Fix, rep: Double?) {
        var t = store.idleTrack
        val last = t.last
        if (last != null && fix.tMs - last.tMs > IDLE_RESET_MS) t = Track()
        if (!t.add(fix, rep)) {
            store.idleTrack = t
            return
        }
        if (t.cur == null) {
            // Not in a fast stretch: nothing worth remembering but the last fix.
            t.best = null
            t.distanceM = 0.0
            t.maxKmh = 0.0
        }
        val run = t.cur
        if (t.streak >= 2 && run != null && run.kmh <= MAX_OPEN_KMH) {
            // Sustained speed with nothing open: Activity Recognition is late. Open it ourselves.
            store.open = OpenMovement(
                type = "ride",
                startMs = run.start.tMs,
                startLoc = run.start.loc(),
                source = "gps",
                confirmed = false,
                track = Track().startFrom(run, t.maxKmh),
            )
            store.idleTrack = Track(last = fix, fixes = 1)
        } else {
            store.idleTrack = t
        }
    }

    /** Evaluates the 3 minute slow rule for a gps-opened movement at [nowMs]. Caller holds the detection lock. */
    fun closeIfSlow(ctx: Context, store: MovementStore, nowMs: Long): Boolean {
        val open = store.open ?: return false
        if (open.source != "gps" || open.confirmed) return false
        if (nowMs - open.track.lastMovingMs < SLOW_CLOSE_MS) return false
        Detection.closeOpen(ctx, store, open, open.track.lastMovingMs)
        return true
    }

    /**
     * With the displacement filter a stopped phone sends no fixes, so a gps-opened movement needs a
     * timer to notice it ended. At most one check is queued per 90 s.
     */
    fun scheduleCheck(ctx: Context, delayMs: Long = SLOW_CLOSE_MS + 5_000, replace: Boolean = true) {
        val store = MovementStore(ctx)
        val now = System.currentTimeMillis()
        if (replace) {
            if (now - store.trackCheckAtMs < 90_000) return
            store.trackCheckAtMs = now
        }
        val req = OneTimeWorkRequestBuilder<TrackCheckWorker>().setInitialDelay(delayMs, TimeUnit.MILLISECONDS).build()
        WorkManager.getInstance(ctx.applicationContext).enqueueUniqueWork(
            "trkr-track-check",
            if (replace) ExistingWorkPolicy.REPLACE else ExistingWorkPolicy.APPEND_OR_REPLACE,
            req,
        )
    }
}

/** Receives batched location fixes from Play services. */
class LocationReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (!LocationResult.hasResult(intent)) return
        val locs = LocationResult.extractResult(intent)?.locations?.filterNotNull() ?: return
        if (locs.isEmpty()) return
        val pending = goAsync()
        val app = context.applicationContext
        Hc.scope.launch {
            try {
                withTimeoutOrNull(9_000) { Tracking.onLocations(app, locs) }
            } catch (_: Exception) {
                // The next batch carries on.
            } finally {
                pending.finish()
            }
        }
    }
}

/** Notices that a gps-opened movement ended (no fixes arrive while the phone is still). */
class TrackCheckWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {
    override suspend fun doWork(): Result {
        val app = applicationContext
        var again: Long? = null
        Detection.lock.withLock {
            val store = MovementStore(app)
            val open = store.open
            if (open != null && open.source == "gps" && !open.confirmed) {
                val now = System.currentTimeMillis()
                if (!Tracking.closeIfSlow(app, store, now)) {
                    again = (Tracking.SLOW_CLOSE_MS - (now - open.track.lastMovingMs)).coerceAtLeast(30_000L) + 5_000
                }
            }
        }
        again?.let { Tracking.scheduleCheck(app, it, replace = false) }
        Tracking.sync(app)
        return Result.success()
    }
}

/**
 * Fills in what the broadcast receiver could not wait for: the fresh start place of an open movement,
 * and the end place and Health Connect steps of closed segments (they wait in the queue, marked
 * "xPending", until this has run).
 */
class SegmentWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {
    override suspend fun doWork(): Result {
        val app = applicationContext
        val store = MovementStore(app)
        coroutineScope {
            val jobs = ArrayList<kotlinx.coroutines.Deferred<Unit>>()
            jobs.add(async { fillStart(app, store) })
            for (seg in store.queue().filter { it.optBoolean("xPending") }) jobs.add(async { finalize(app, store, seg) })
            jobs.awaitAll()
        }
        return Result.success()
    }

    private suspend fun fillStart(app: Context, store: MovementStore) {
        val o = store.open ?: return
        if (!o.startLocPending) return
        val loc = if (o.type in setOf("walk", "run", "ride") && o.startLoc == null) {
            Fixes.best(app, 20_000, 2 * 60_000L)?.also { LocationQueue.add(app, it, "moving") }
        } else {
            null
        }
        Detection.lock.withLock {
            store.updateOpen { cur ->
                if (cur.startMs != o.startMs) return@updateOpen null
                val fix = loc?.let { Fixes.toFix(it) }
                if (fix != null && cur.track.last == null) {
                    cur.track.last = fix
                    cur.track.fixes = 1
                }
                cur.copy(startLoc = cur.startLoc ?: fix?.loc(), startLocPending = false)
            }
        }
    }

    private suspend fun finalize(app: Context, store: MovementStore, seg: org.json.JSONObject) {
        val id = seg.optString("id")
        val type = seg.optString("type")
        val startMs = SegmentRules.ms(seg, "start")
        val endMs = SegmentRules.ms(seg, "end")
        val now = System.currentTimeMillis()
        var endLoc: org.json.JSONObject? = null
        var steps: Long? = null
        if (type != "vehicle") {
            val lastFix = Fix.from(seg.optJSONObject("xLast"))
            endLoc = if (lastFix != null && abs(lastFix.tMs - endMs) <= 2 * 60_000L && lastFix.acc <= Track.MAX_ACC_M) {
                lastFix.loc()
            } else if (now - endMs < 5 * 60_000L) {
                Fixes.best(app, 20_000, 2 * 60_000L)?.also { LocationQueue.add(app, it, "moving") }?.let { Fixes.toFix(it).loc() }
            } else {
                null
            }
            if (type == "walk" || type == "run") steps = Detection.steps(app, startMs, endMs, 10_000)
        }
        val finalEndLoc = endLoc
        val finalSteps = steps
        Detection.lock.withLock {
            store.updateSegment(id) { s ->
                if (finalEndLoc != null) s.put("endLoc", finalEndLoc)
                // Missing or zero steps mean "unknown" on this phone, never a measured zero.
                if (finalSteps != null && finalSteps > 0) s.put("steps", finalSteps)
                val conf = when {
                    finalSteps != null && finalSteps > 0 -> 85
                    s.has("distanceM") -> 80
                    else -> 70
                }
                s.put("confidence", conf)
                s.remove("xPending")
                s
            }
        }
    }
}
