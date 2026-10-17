package app.trkr

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.SystemClock
import android.app.PendingIntent
import androidx.core.content.ContextCompat
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.time.TimeRangeFilter
import com.google.android.gms.location.ActivityRecognition
import com.google.android.gms.location.ActivityTransition
import com.google.android.gms.location.ActivityTransitionEvent
import com.google.android.gms.location.ActivityTransitionRequest
import com.google.android.gms.location.DetectedActivity
import com.google.android.gms.tasks.Task
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject
import java.time.Instant
import java.util.UUID
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

suspend fun <T> Task<T>.awaitResult(): T = suspendCancellableCoroutine { c ->
    addOnSuccessListener { c.resume(it) }
    addOnFailureListener { c.resumeWithException(it) }
    addOnCanceledListener { c.cancel() }
}

/** Activity Recognition transitions: registration and turning events into queued movement segments. */
object Detection {
    private const val STALE_MS = 6 * 3600_000L
    /** Upper bound of the local floor: shorter movements are noise even when the remote minimums allow them. */
    private const val MIN_SEGMENT_CAP_MS = 2 * 60_000L
    private const val QUEUE_MAX_AGE_MS = 14 * 24 * 3600_000L
    private const val STEPS_TIMEOUT_MS = 2_000L

    internal val lock = Mutex()

    private val ACTIVITIES = listOf(
        DetectedActivity.WALKING,
        DetectedActivity.RUNNING,
        DetectedActivity.ON_BICYCLE,
        DetectedActivity.IN_VEHICLE,
    )

    private fun typeName(activity: Int): String? = when (activity) {
        DetectedActivity.WALKING -> "walk"
        DetectedActivity.RUNNING -> "run"
        DetectedActivity.ON_BICYCLE -> "ride"
        DetectedActivity.IN_VEHICLE -> "vehicle"
        else -> null
    }

    fun hasActivityPermission(ctx: Context): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.Q ||
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACTIVITY_RECOGNITION) == PackageManager.PERMISSION_GRANTED

    fun hasLocationPermission(ctx: Context): Boolean =
        ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED

    /** "Allow all the time". Before Android 10 foreground location is enough. */
    fun hasBackgroundLocation(ctx: Context): Boolean =
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            hasLocationPermission(ctx)
        } else {
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED
        }

    private fun pendingIntent(ctx: Context): PendingIntent {
        val intent = Intent(ctx, TransitionReceiver::class.java).setAction("app.trkr.TRANSITION")
        // Play services fills in the result extras, so the PendingIntent must be mutable (Android 12+).
        return PendingIntent.getBroadcast(ctx, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE)
    }

    /** (Re)registers for transitions. Safe to call often. Returns whether Play services accepted it. */
    suspend fun register(ctx: Context, forceSampling: Boolean = false): Boolean {
        val app = ctx.applicationContext
        val store = MovementStore(app)
        if (!AppSettings.current(app).detectionEnabled) {
            // Turned off remotely: make sure nothing stays registered.
            if (store.registered) unregister(app)
            Tracking.sync(app, forceSampling)
            return false
        }
        // Location sampling does not need the Activity Recognition permission.
        Tracking.sync(app, forceSampling)
        if (!hasActivityPermission(app)) {
            store.registered = false
            store.registerError = "Physical activity permission is missing."
            return false
        }
        return try {
            val transitions = ACTIVITIES.flatMap { a ->
                listOf(ActivityTransition.ACTIVITY_TRANSITION_ENTER, ActivityTransition.ACTIVITY_TRANSITION_EXIT).map { t ->
                    ActivityTransition.Builder().setActivityType(a).setActivityTransition(t).build()
                }
            }
            ActivityRecognition.getClient(app)
                .requestActivityTransitionUpdates(ActivityTransitionRequest(transitions), pendingIntent(app))
                .awaitResult()
            store.registered = true
            store.registerError = null
            expireStale(store)
            true
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            store.registered = false
            store.registerError = e.message ?: e.javaClass.simpleName
            false
        }
    }

    /** Stops transition updates (detection turned off in the remote settings). */
    suspend fun unregister(ctx: Context) {
        val app = ctx.applicationContext
        val store = MovementStore(app)
        try {
            ActivityRecognition.getClient(app).removeActivityTransitionUpdates(pendingIntent(app)).awaitResult()
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            // Already gone or Play services busy; the flag below keeps register() from undoing it.
        }
        store.registered = false
        store.registerError = "Detection is turned off in app settings."
        store.open = null
        Tracking.sync(app)
    }

    private fun expireStale(store: MovementStore, nowMs: Long = System.currentTimeMillis()) {
        val open = store.open
        if (open != null && nowMs - open.startMs > STALE_MS) store.open = null
        store.dropOlderThan(nowMs - QUEUE_MAX_AGE_MS)
    }

    /**
     * Applies transition events in order. Persists after every step so a killed receiver loses little.
     * Nothing here waits for a location: fresh start and end places come from [SegmentWorker].
     */
    suspend fun handle(ctx: Context, events: List<ActivityTransitionEvent>) {
        val app = ctx.applicationContext
        lock.withLock {
            val store = MovementStore(app)
            if (!AppSettings.current(app).detectionEnabled) return@withLock
            var needWorker = false
            for (e in events.sortedBy { it.elapsedRealTimeNanos }) {
                val type = typeName(e.activityType) ?: continue
                val ageMs = ((SystemClock.elapsedRealtimeNanos() - e.elapsedRealTimeNanos) / 1_000_000).coerceAtLeast(0)
                val at = System.currentTimeMillis() - ageMs
                if (type == "vehicle") store.lastVehicleMs = at
                expireStale(store, at)
                val open = store.open
                if (e.transitionType == ActivityTransition.ACTIVITY_TRANSITION_ENTER) {
                    if (open != null && open.source == "gps" && !open.confirmed) {
                        // The location sampler opened this one first: Activity Recognition now names it.
                        store.open = open.copy(type = type, confirmed = true)
                        continue
                    }
                    if (open != null && open.type == type) continue
                    if (open != null) {
                        closeOpen(app, store, open, at)
                        needWorker = true
                    }
                    val near = Tracking.fixNear(store, at)
                    val wantsFix = near == null && type != "vehicle"
                    store.open = OpenMovement(type, at, near?.loc(), startLocPending = wantsFix)
                    if (wantsFix) needWorker = true
                } else if (open != null && open.type == type && open.confirmed) {
                    if (closeOpen(app, store, open, at)) needWorker = true
                }
            }
            if (needWorker) enqueueFinalize(app)
        }
        Tracking.sync(app)
    }

    /** Queues [SegmentWorker]: start place of the open movement, end place and steps of closed segments. */
    internal fun enqueueFinalize(ctx: Context) {
        val req = OneTimeWorkRequestBuilder<SegmentWorker>().build()
        WorkManager.getInstance(ctx.applicationContext)
            .enqueueUniqueWork("trkr-segment-finalize", ExistingWorkPolicy.APPEND_OR_REPLACE, req)
    }

    /** A gps-opened movement Activity Recognition never named: a ride or run by its speed, else nothing. */
    private fun gpsType(open: OpenMovement, endMs: Long, store: MovementStore): String? {
        val durS = (endMs - open.startMs) / 1000.0
        if (durS <= 0) return null
        // Activity Recognition saw a vehicle around then: a bus or a car, not a ride.
        if (store.lastVehicleMs >= open.startMs - 5 * 60_000L) return null
        val avg = open.track.distanceM / durS * 3.6
        return when {
            avg > 35 -> null
            avg >= SegmentRules.RIDE_KMH -> "ride"
            avg >= 8 -> "run"
            else -> null
        }
    }

    /**
     * The local floor for a closed movement follows the remote minimums (the smaller of walk and
     * ride, a run has no setting) but never exceeds 2 minutes: longer ones may still merge or be
     * trimmed into a qualifying segment, and upload applies the exact minimum per final type.
     */
    internal fun minSegmentMs(ctx: Context): Long {
        val s = AppSettings.current(ctx)
        return (minOf(s.minWalkMinutes, s.minRideMinutes) * 60_000L).coerceIn(60_000L, MIN_SEGMENT_CAP_MS)
    }

    /**
     * Closes [open] at [endMs] into the queue, marked pending until [SegmentWorker] has added the end
     * place and steps. Returns true when a segment was queued. Caller holds [lock].
     */
    internal fun closeOpen(ctx: Context, store: MovementStore, open: OpenMovement, endMs: Long): Boolean {
        if (endMs - open.startMs < minSegmentMs(ctx)) {
            // Too short to ever become an activity.
            store.open = null
            return false
        }
        var type = open.type
        if (open.source == "gps" && !open.confirmed) {
            type = gpsType(open, endMs, store) ?: run {
                store.open = null
                return false
            }
        }
        val t = open.track
        val seg = JSONObject()
            .put("id", UUID.randomUUID().toString())
            .put("type", type)
            .put("start", Instant.ofEpochMilli(open.startMs).toString())
            .put("end", Instant.ofEpochMilli(endMs).toString())
        if (open.startLoc != null) seg.put("startLoc", open.startLoc)
        if (t.fixes >= 2) {
            seg.put("distanceM", Math.round(t.distanceM))
            seg.put("maxSpeedKmh", Math.round(t.maxKmh * 10) / 10.0)
        }
        seg.put("confidence", if (t.fixes >= 2) 80 else 70)
        // Local only (stripped before upload): fastest stretch, last fix, waiting for the worker.
        t.bestRun()?.let { seg.put("xRun", it.toJson()) }
        t.last?.let { seg.put("xLast", it.toJson()) }
        seg.put("xPending", true)
        store.enqueue(seg)
        // The upload waits a few minutes so a segment right after this one can still be merged.
        MovementSync.enqueueUpload(ctx, SegmentRules.SETTLE_MS + 5_000)
        enqueueFinalize(ctx)
        return true
    }

    /** Health Connect step total over the window, or null without permission or on failure. */
    internal suspend fun steps(ctx: Context, startMs: Long, endMs: Long, timeoutMs: Long = STEPS_TIMEOUT_MS): Long? {
        if (!Hc.available(ctx)) return null
        return try {
            withTimeoutOrNull(timeoutMs) {
                val client = Hc.client(ctx)
                if (Hc.readPermission(StepsRecord::class) !in client.permissionController.getGrantedPermissions()) return@withTimeoutOrNull null
                val r = client.aggregate(
                    AggregateRequest(
                        setOf(StepsRecord.COUNT_TOTAL),
                        TimeRangeFilter.between(Instant.ofEpochMilli(startMs), Instant.ofEpochMilli(endMs)),
                    ),
                )
                r[StepsRecord.COUNT_TOTAL]
            }
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            null
        }
    }
}
