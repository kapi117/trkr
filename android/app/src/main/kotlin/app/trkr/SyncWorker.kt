package app.trkr

import android.content.Context
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.changes.DeletionChange
import androidx.health.connect.client.changes.UpsertionChange
import androidx.health.connect.client.aggregate.AggregationResult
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
import androidx.health.connect.client.records.metadata.Metadata
import androidx.health.connect.client.request.AggregateGroupByPeriodRequest
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.request.ChangesTokenRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.Period
import java.time.ZoneId
import kotlin.math.round
import kotlin.reflect.KClass

class SyncWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {

    override suspend fun doWork(): Result = lock.withLock {
        val result = run()
        // Last, because a silent install can restart the app.
        try {
            Updater.autoUpdate(applicationContext, throttled = false)
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
        }
        result
    }

    private suspend fun run(): Result {
        val ctx = applicationContext
        val store = Store(ctx)
        val token = store.token ?: return Result.success()

        // Remote settings first: they decide detection, intervals, filters and notifications.
        try {
            AppSettings.refresh(ctx)
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
        }

        try {
            ReminderScheduler.refresh(ctx)
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
        }

        // Activity detection rides on the hourly run: register again (cheap) and flush queued segments.
        try {
            // Hourly: also re-request the location sampling (PendingIntent requests do not survive a reboot).
            Detection.register(ctx, forceSampling = true)
            // A segment still held for merging is picked up again after its hold.
            MovementSync.flush(ctx)?.let { MovementSync.enqueueUpload(ctx, it) }
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            // Movement problems must not fail the Health Connect sync; its own worker retries uploads.
        }

        // Location history: its own try, so a failure here or above does not block the other.
        try {
            LocationSync.flush(ctx)
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            // Points stay queued for the next run.
        }

        if (!Hc.available(ctx)) {
            store.recordResult("Health Connect is not available on this phone.", false)
            return Result.success()
        }
        val granted = Hc.refreshGranted(ctx)
        if (granted.none { it in Hc.READ_PERMISSIONS }) {
            store.recordResult("Health Connect permissions are missing. Allow them from Settings.", false)
            return Result.success()
        }

        store.syncingSince = System.currentTimeMillis()
        return try {
            val syncer = Syncer(store, Hc.client(ctx), granted, Uploader(token, store.deviceId))
            val summary = syncer.sync()
            store.recordResult(summary, true)
            Result.success()
        } catch (e: CancellationException) {
            throw e
        } catch (_: TokenRejectedException) {
            store.recordResult("Token rejected (401). Use Connect this phone in Settings again.", false)
            Result.success()
        } catch (e: SecurityException) {
            store.recordResult("Health Connect refused access: ${e.message}", false)
            Result.success()
        } catch (e: Exception) {
            val msg = "Sync failed: ${e.message ?: e.javaClass.simpleName}"
            store.recordResult(msg, false)
            if (e is IOException && runAttemptCount < 3) Result.retry() else Result.success()
        } finally {
            store.syncingSince = 0L
        }
    }

    companion object {
        private val lock = Mutex()
    }
}

/** One sync run: records (backfill or changes), then daily aggregates. */
private class Syncer(
    private val store: Store,
    private val client: HealthConnectClient,
    private val granted: Set<String>,
    private val uploader: Uploader,
) {
    private val zone: ZoneId = ZoneId.systemDefault()
    private val historyOk = Hc.HISTORY in granted
    private val backfillDays = if (historyOk) 180L else 30L
    private val sink = Sink(uploader)
    private val seenSessions = HashSet<String>()

    private fun has(type: KClass<out Record>) = Hc.readPermission(type) in granted

    suspend fun sync(): String {
        for (type in Hc.RECORD_TYPES.filter { has(it) }) {
            val name = type.simpleName!!.removeSuffix("Record")
            val saved = store.changesToken(name)
            if (saved == null) backfill(type, name, backfillDays) else incremental(type, name, saved)
        }
        if (has(ExerciseSessionRecord::class)) refreshRecentSessions()
        sink.flush()

        val daily = dailyAggregates()
        sink.sendDaily(daily)

        val parts = mutableListOf("${uploader.recordsSent} records", "${daily.size} days")
        if (uploader.deletedSent > 0) parts.add("${uploader.deletedSent} deleted")
        return "Synced " + parts.joinToString(", ") + "."
    }

    // Records

    private suspend fun backfill(type: KClass<out Record>, name: String, days: Long) {
        // Take the token first so nothing written during the read is missed.
        val next = client.getChangesToken(ChangesTokenRequest(setOf(type)))
        val end = Instant.now()
        readAll(type, end.minus(Duration.ofDays(days)), end)
        sink.flush()
        store.setChangesToken(name, next)
    }

    private suspend fun incremental(type: KClass<out Record>, name: String, saved: String) {
        var token = saved
        while (true) {
            val resp = client.getChanges(token)
            if (resp.changesTokenExpired) {
                store.setChangesToken(name, null)
                backfill(type, name, 30)
                return
            }
            for (change in resp.changes) {
                when (change) {
                    is UpsertionChange -> addRecord(change.record)
                    is DeletionChange -> sink.delete(name, change.recordId)
                    else -> Unit
                }
            }
            token = resp.nextChangesToken
            if (!resp.hasMore) break
        }
        sink.flush()
        store.setChangesToken(name, token)
    }

    /** Heart rate and calories often land after the session itself, so redo the last 3 days. */
    private suspend fun refreshRecentSessions() {
        val end = Instant.now()
        readAll(ExerciseSessionRecord::class, end.minus(Duration.ofDays(3)), end)
    }

    @Suppress("UNCHECKED_CAST")
    private suspend fun readAll(type: KClass<out Record>, start: Instant, end: Instant) {
        val t = type as KClass<Record>
        var pageToken: String? = null
        do {
            val resp = client.readRecords(
                ReadRecordsRequest(
                    recordType = t,
                    timeRangeFilter = TimeRangeFilter.between(start, end),
                    pageSize = 300,
                    pageToken = pageToken,
                ),
            )
            resp.records.forEach { addRecord(it) }
            pageToken = resp.pageToken?.takeIf { it.isNotEmpty() }
        } while (pageToken != null)
    }

    private suspend fun addRecord(r: Record) {
        if (r is ExerciseSessionRecord && !seenSessions.add(r.metadata.id)) return
        map(r)?.let { sink.add(it) }
    }

    private fun base(type: String, m: Metadata, start: Instant, end: Instant?, data: JSONObject): JSONObject =
        JSONObject()
            .put("type", type)
            .put("id", m.id)
            .put("origin", m.dataOrigin.packageName)
            .put("start", start.toString())
            .apply { if (end != null) put("end", end.toString()) }
            .put("data", data)

    private suspend fun map(r: Record): JSONObject? = when (r) {
        is ExerciseSessionRecord -> base("ExerciseSession", r.metadata, r.startTime, r.endTime, exerciseData(r))
        is SleepSessionRecord -> {
            val stages = JSONArray()
            r.stages.forEach {
                stages.put(
                    JSONObject().put("start", it.startTime.toString()).put("end", it.endTime.toString()).put("stage", it.stage),
                )
            }
            val d = JSONObject().put("stages", stages)
            r.title?.let { d.put("title", it) }
            r.notes?.let { d.put("notes", it) }
            base("SleepSession", r.metadata, r.startTime, r.endTime, d)
        }
        is RestingHeartRateRecord ->
            base("RestingHeartRate", r.metadata, r.time, null, JSONObject().put("bpm", r.beatsPerMinute))
        is HeartRateVariabilityRmssdRecord ->
            base("HeartRateVariabilityRmssd", r.metadata, r.time, null, JSONObject().put("rmssdMs", r.heartRateVariabilityMillis))
        is WeightRecord -> base("Weight", r.metadata, r.time, null, JSONObject().put("kg", r.weight.inKilograms))
        is BodyFatRecord -> base("BodyFat", r.metadata, r.time, null, JSONObject().put("percent", r.percentage.value))
        is OxygenSaturationRecord ->
            base("OxygenSaturation", r.metadata, r.time, null, JSONObject().put("percent", r.percentage.value))
        is NutritionRecord -> {
            val d = JSONObject()
            r.name?.let { d.put("name", it) }
            if (r.mealType != 0) d.put("mealType", r.mealType)
            r.energy?.let { d.put("energyKcal", it.inKilocalories) }
            r.protein?.let { d.put("proteinG", it.inGrams) }
            r.totalCarbohydrate?.let { d.put("carbsG", it.inGrams) }
            r.totalFat?.let { d.put("fatG", it.inGrams) }
            r.dietaryFiber?.let { d.put("fiberG", it.inGrams) }
            base("Nutrition", r.metadata, r.startTime, r.endTime, d)
        }
        else -> null
    }

    // Exercise sessions

    private suspend fun exerciseData(r: ExerciseSessionRecord): JSONObject {
        val d = JSONObject()
            .put("exerciseType", r.exerciseType)
            .put("exerciseTypeName", Names.exerciseType(r.exerciseType))
        r.title?.let { d.put("title", it) }
        r.notes?.let { d.put("notes", it) }

        val agg = sessionAggregate(r)
        if (agg != null) {
            val dist = agg[DistanceRecord.DISTANCE_TOTAL]?.inMeters
            if (dist != null && dist > 0 && r.exerciseType !in NO_DISTANCE) d.put("distanceM", round1(dist))
            agg[ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL]?.inKilocalories?.let { d.put("activeKcal", round1(it)) }
            agg[HeartRateRecord.BPM_AVG]?.let { d.put("avgHr", it) }
            agg[HeartRateRecord.BPM_MAX]?.let { d.put("maxHr", it) }
        }

        if (r.segments.isNotEmpty()) {
            val segs = JSONArray()
            r.segments.forEach {
                val s = JSONObject()
                    .put("start", it.startTime.toString())
                    .put("end", it.endTime.toString())
                    .put("segmentType", it.segmentType)
                    .put("segmentTypeName", Names.segmentType(it.segmentType))
                if (it.repetitions > 0) s.put("repetitions", it.repetitions)
                segs.put(s)
            }
            d.put("segments", segs)
        }
        return d
    }

    private suspend fun sessionAggregate(r: ExerciseSessionRecord): AggregationResult? {
        if (!r.startTime.isBefore(r.endTime)) return null
        val metrics = buildSet {
            if (has(DistanceRecord::class)) add(DistanceRecord.DISTANCE_TOTAL)
            if (has(ActiveCaloriesBurnedRecord::class)) add(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL)
            if (has(HeartRateRecord::class)) {
                add(HeartRateRecord.BPM_AVG)
                add(HeartRateRecord.BPM_MAX)
            }
        }
        if (metrics.isEmpty()) return null
        return try {
            client.aggregate(AggregateRequest(metrics, TimeRangeFilter.between(r.startTime, r.endTime)))
        } catch (_: SecurityException) {
            null
        }
    }

    // Daily aggregates

    private suspend fun dailyAggregates(): List<JSONObject> {
        val metrics = buildSet {
            if (has(StepsRecord::class)) add(StepsRecord.COUNT_TOTAL)
            if (has(DistanceRecord::class)) add(DistanceRecord.DISTANCE_TOTAL)
            if (has(ActiveCaloriesBurnedRecord::class)) add(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL)
            if (has(TotalCaloriesBurnedRecord::class)) add(TotalCaloriesBurnedRecord.ENERGY_TOTAL)
            if (has(FloorsClimbedRecord::class)) add(FloorsClimbedRecord.FLOORS_CLIMBED_TOTAL)
        }
        if (metrics.isEmpty()) return emptyList()

        val key = granted.filter { it in Hc.READ_PERMISSIONS }.sorted().joinToString(",") + "|h=$historyOk"
        val days = if (store.dailyBackfillKey == key) 3L else backfillDays
        val today = LocalDate.now(zone)
        var from = today.minusDays(days - 1)
        val until = today.plusDays(1)

        val rows = ArrayList<JSONObject>()
        while (from.isBefore(until)) {
            val to = minOf(from.plusDays(60), until)
            val groups = client.aggregateGroupByPeriod(
                AggregateGroupByPeriodRequest(
                    metrics = metrics,
                    timeRangeFilter = TimeRangeFilter.between(from.atStartOfDay(), to.atStartOfDay()),
                    timeRangeSlicer = Period.ofDays(1),
                ),
            )
            for (g in groups) {
                val row = JSONObject().put("date", g.startTime.toLocalDate().toString())
                var any = false
                g.result[StepsRecord.COUNT_TOTAL]?.let { row.put("steps", it); any = true }
                g.result[DistanceRecord.DISTANCE_TOTAL]?.let { row.put("distanceM", round1(it.inMeters)); any = true }
                g.result[ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL]?.let { row.put("activeKcal", round1(it.inKilocalories)); any = true }
                g.result[TotalCaloriesBurnedRecord.ENERGY_TOTAL]?.let { row.put("totalKcal", round1(it.inKilocalories)); any = true }
                g.result[FloorsClimbedRecord.FLOORS_CLIMBED_TOTAL]?.let { row.put("floors", round1(it)); any = true }
                if (any) rows.add(row)
            }
            from = to
        }
        store.dailyBackfillKey = key
        return rows
    }

    private fun round1(v: Double) = round(v * 10) / 10

    companion object {
        /** Distance from phone steps is noise during gym and similar sessions. */
        private val NO_DISTANCE = setOf(
            ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING,
            ExerciseSessionRecord.EXERCISE_TYPE_WEIGHTLIFTING,
            ExerciseSessionRecord.EXERCISE_TYPE_YOGA,
            ExerciseSessionRecord.EXERCISE_TYPE_PILATES,
            ExerciseSessionRecord.EXERCISE_TYPE_STRETCHING,
            ExerciseSessionRecord.EXERCISE_TYPE_CALISTHENICS,
            ExerciseSessionRecord.EXERCISE_TYPE_HIGH_INTENSITY_INTERVAL_TRAINING,
            ExerciseSessionRecord.EXERCISE_TYPE_ROCK_CLIMBING,
        )
    }
}
