package app.trkr

import android.content.Context
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord
import androidx.health.connect.client.records.BodyFatRecord
import androidx.health.connect.client.records.DistanceRecord
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.FloorsClimbedRecord
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.HeartRateVariabilityRmssdRecord
import androidx.health.connect.client.records.NutritionRecord
import androidx.health.connect.client.records.OxygenSaturationRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.RestingHeartRateRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.TotalCaloriesBurnedRecord
import androidx.health.connect.client.records.WeightRecord
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlin.reflect.KClass

/** Health Connect helpers: which types we use, permissions, availability. */
object Hc {
    /** For fire-and-forget refreshes from bridge threads. */
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    /** Types sent as raw records. Each gets its own changes token. */
    val RECORD_TYPES: List<KClass<out Record>> = listOf(
        ExerciseSessionRecord::class,
        SleepSessionRecord::class,
        RestingHeartRateRecord::class,
        HeartRateVariabilityRmssdRecord::class,
        WeightRecord::class,
        BodyFatRecord::class,
        OxygenSaturationRecord::class,
        NutritionRecord::class,
    )

    /** Types only read through aggregates. */
    private val AGGREGATE_TYPES: List<KClass<out Record>> = listOf(
        StepsRecord::class,
        DistanceRecord::class,
        ActiveCaloriesBurnedRecord::class,
        TotalCaloriesBurnedRecord::class,
        FloorsClimbedRecord::class,
        HeartRateRecord::class,
    )

    val READ_PERMISSIONS: Set<String> =
        (RECORD_TYPES + AGGREGATE_TYPES).map { HealthPermission.getReadPermission(it) }.toSet()

    const val BACKGROUND = HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND
    const val HISTORY = HealthPermission.PERMISSION_READ_HEALTH_DATA_HISTORY

    val ALL_PERMISSIONS: Set<String> = READ_PERMISSIONS + BACKGROUND + HISTORY

    fun readPermission(type: KClass<out Record>): String = HealthPermission.getReadPermission(type)

    fun available(ctx: Context): Boolean =
        HealthConnectClient.getSdkStatus(ctx) == HealthConnectClient.SDK_AVAILABLE

    fun client(ctx: Context): HealthConnectClient = HealthConnectClient.getOrCreate(ctx)

    /** Reads the granted set from Health Connect and caches it for the synchronous bridge. */
    suspend fun refreshGranted(ctx: Context): Set<String> {
        val store = Store(ctx)
        if (!available(ctx)) {
            store.grantedCache = emptySet()
            return emptySet()
        }
        return try {
            val granted = client(ctx).permissionController.getGrantedPermissions()
            store.grantedCache = granted
            granted
        } catch (_: Exception) {
            store.grantedCache
        }
    }
}
