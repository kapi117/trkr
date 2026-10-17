package app.trkr

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.google.android.gms.location.ActivityTransitionResult
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

/** Receives Activity Recognition transitions. Location and Health Connect work runs under goAsync(). */
class TransitionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (!ActivityTransitionResult.hasResult(intent)) return
        val events = ActivityTransitionResult.extractResult(intent)?.transitionEvents ?: return
        val pending = goAsync()
        val app = context.applicationContext
        Hc.scope.launch {
            try {
                // Broadcasts get about ten seconds; Detection persists after every step.
                withTimeoutOrNull(9_000) { Detection.handle(app, events) }
            } catch (_: Exception) {
                // Nothing to recover here; the next event or sync run carries on.
            } finally {
                pending.finish()
            }
        }
    }
}

/** Boot and app update forget transition registrations, so register again and resume syncing. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action
        if (action != Intent.ACTION_BOOT_COMPLETED && action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        val pending = goAsync()
        val app = context.applicationContext
        Hc.scope.launch {
            try {
                if (Store(app).token != null) {
                    Sync.schedulePeriodic(app)
                    if (MovementStore(app).queuedCount() > 0) MovementSync.enqueueUpload(app)
                }
                if (action == Intent.ACTION_MY_PACKAGE_REPLACED) Updater.cleanupIfCurrent(app)
                // Alarms are gone after boot and update: arm from the cache first (no network needed).
                ReminderScheduler.scheduleAll(app)
                withTimeoutOrNull(9_000) {
                    coroutineScope {
                        launch { Detection.register(app, forceSampling = true) }
                        launch { ReminderScheduler.refresh(app) }
                    }
                }
            } catch (_: Exception) {
            } finally {
                pending.finish()
            }
        }
    }
}
