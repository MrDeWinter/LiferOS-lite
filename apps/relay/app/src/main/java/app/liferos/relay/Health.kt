package app.liferos.relay

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.util.Log
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.HealthConnectFeatures
import androidx.health.connect.client.aggregate.AggregateMetric
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord
import androidx.health.connect.client.records.BodyFatRecord
import androidx.health.connect.client.records.DistanceRecord
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.FloorsClimbedRecord
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.HeartRateVariabilityRmssdRecord
import androidx.health.connect.client.records.HeightRecord
import androidx.health.connect.client.records.HydrationRecord
import androidx.health.connect.client.records.NutritionRecord
import androidx.health.connect.client.records.OxygenSaturationRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.RespiratoryRateRecord
import androidx.health.connect.client.records.RestingHeartRateRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.TotalCaloriesBurnedRecord
import androidx.health.connect.client.records.Vo2MaxRecord
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.records.metadata.Metadata
import androidx.health.connect.client.request.AggregateGroupByDurationRequest
import androidx.health.connect.client.request.AggregateGroupByPeriodRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import org.json.JSONArray
import org.json.JSONObject
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.Period
import java.time.ZoneId
import kotlin.reflect.KClass

/**
 * Health Connect on this phone, for the Temple: steps, workouts, sleep, heart, body, water and food, read a day at a
 * time and sent to the person's LiferOS window (temple/health-sync, src/lib/temple/health.ts has what it is and the
 * XP rules). The first time it brings the last 30 days (for the person's own normal and the charts), then the last
 * few days, and only the days that changed since they last went. Health Connect asks the person which kinds it may
 * read; whatever it may read comes in, and a kind with no data yet (sleep without a watch) simply comes in later.
 * The hour by hour of today and yesterday goes too, for Energy through the day; LiferOS keeps that on the computer.
 */
object Health {
    private const val TAG = "LiferHealth"
    /** How often the connection's own round reads Health Connect again (when it may read in the background). */
    private const val ROUND_MS = 30 * 60_000L
    private const val FIRST_DAYS = 30L
    private const val LATER_DAYS = 3L

    /** What may be read, as LiferOS names it (health.ts HEALTH_KINDS), and Health Connect's record for it. */
    val KINDS: List<Pair<String, KClass<out Record>>> = listOf(
        "steps" to StepsRecord::class,
        "distance" to DistanceRecord::class,
        "floors" to FloorsClimbedRecord::class,
        "activeKcal" to ActiveCaloriesBurnedRecord::class,
        "totalKcal" to TotalCaloriesBurnedRecord::class,
        "exercise" to ExerciseSessionRecord::class,
        "sleep" to SleepSessionRecord::class,
        "restingHr" to RestingHeartRateRecord::class,
        "heartRate" to HeartRateRecord::class,
        "hrv" to HeartRateVariabilityRmssdRecord::class,
        "weight" to WeightRecord::class,
        "height" to HeightRecord::class,
        "bodyFat" to BodyFatRecord::class,
        "water" to HydrationRecord::class,
        "nutrition" to NutritionRecord::class,
        "spo2" to OxygenSaturationRecord::class,
        "respiratoryRate" to RespiratoryRateRecord::class,
        "vo2max" to Vo2MaxRecord::class,
    )

    enum class Availability { Ready, NotInstalled, NeedsUpdate }

    fun availability(context: Context): Availability = when (HealthConnectClient.getSdkStatus(context)) {
        HealthConnectClient.SDK_AVAILABLE -> Availability.Ready
        HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> Availability.NeedsUpdate
        else -> Availability.NotInstalled
    }

    fun client(context: Context) = HealthConnectClient.getOrCreate(context)

    private fun readPermission(kind: KClass<out Record>) = HealthPermission.getReadPermission(kind)

    /** Everything LiferCompanion asks Health Connect for: every kind, and reading in the background and further back when the phone has them. */
    suspend fun wanted(context: Context): Set<String> {
        val all = KINDS.map { readPermission(it.second) }.toMutableSet()
        // Workouts recorded with LiferCompanion go to Health Connect too.
        all += HealthPermission.getWritePermission(ExerciseSessionRecord::class)
        // Meals logged in the food log go there too, as nutrition.
        all += HealthPermission.getWritePermission(NutritionRecord::class)
        // Runs, walks and rides recorded here: the session with its route, its distance and a strap's heart rate.
        all += HealthPermission.PERMISSION_WRITE_EXERCISE_ROUTE
        all += HealthPermission.getWritePermission(DistanceRecord::class)
        all += HealthPermission.getWritePermission(HeartRateRecord::class)
        // Runs, walks and rides other apps saved: their routes and a watch's readings (HealthActivities).
        all += HealthActivities.wanted()
        val features = client(context).features
        if (features.getFeatureStatus(HealthConnectFeatures.FEATURE_READ_HEALTH_DATA_IN_BACKGROUND) == HealthConnectFeatures.FEATURE_STATUS_AVAILABLE) all += HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND
        if (features.getFeatureStatus(HealthConnectFeatures.FEATURE_READ_HEALTH_DATA_HISTORY) == HealthConnectFeatures.FEATURE_STATUS_AVAILABLE) all += HealthPermission.PERMISSION_READ_HEALTH_DATA_HISTORY
        return all
    }

    /** What Health Connect lets it read now. */
    suspend fun granted(context: Context): Set<String> =
        if (availability(context) != Availability.Ready) emptySet() else runCatching { client(context).permissionController.getGrantedPermissions() }.getOrDefault(emptySet())

    fun kindsOf(granted: Set<String>): List<String> = KINDS.filter { readPermission(it.second) in granted }.map { it.first }

    fun background(granted: Set<String>) = HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND in granted

    /**
     * The distance (metres) and steps Health Connect has between two times, from every app that writes them (a running
     * app like Zombies, Run!, the phone's own steps), deduplicated by Health Connect itself. Null where it has none yet.
     */
    suspend fun activity(context: Context, from: Instant, to: Instant): Pair<Double?, Long?> = runCatching {
        val result = client(context).aggregate(androidx.health.connect.client.request.AggregateRequest(setOf(androidx.health.connect.client.records.DistanceRecord.DISTANCE_TOTAL, androidx.health.connect.client.records.StepsRecord.COUNT_TOTAL), TimeRangeFilter.between(from, to)))
        result[androidx.health.connect.client.records.DistanceRecord.DISTANCE_TOTAL]?.inMeters to result[androidx.health.connect.client.records.StepsRecord.COUNT_TOTAL]
    }.getOrDefault(null to null)

    /** Takes a workout written here back out of Health Connect (it was finished by mistake, or deleted), an activity's distance and heart rate with it. */
    suspend fun deleteWorkout(context: Context, id: String) = runCatching {
        val granted = granted(context)
        if (canWriteWorkouts(granted)) client(context).deleteRecords(ExerciseSessionRecord::class, recordIdsList = emptyList(), clientRecordIdsList = listOf(id))
        if (HealthPermission.getWritePermission(DistanceRecord::class) in granted) runCatching { client(context).deleteRecords(DistanceRecord::class, recordIdsList = emptyList(), clientRecordIdsList = listOf(id)) }
        if (HealthPermission.getWritePermission(HeartRateRecord::class) in granted) runCatching { client(context).deleteRecords(HeartRateRecord::class, recordIdsList = emptyList(), clientRecordIdsList = listOf(id, "$id-heart")) }
    }

    /**
     * A run, walk, hike or ride recorded here (Recording.kt), into Health Connect: the session, with its route where
     * Health Connect may have it and its laps; its distance; and the heart rate a strap gave (a watch's is its own
     * already). Each record's id is the activity's, so writing it again replaces it, and LiferOS counts it once
     * (Health Connect's copy overlapping a recorded workout earns nothing more). Answers whether the session went.
     */
    suspend fun writeActivity(context: Context, r: Recording, title: String, points: List<RecPoint>, metres: Double): Boolean = runCatching {
        val granted = granted(context)
        if (!canWriteWorkouts(granted) || !r.started) return false
        val zone = ZoneId.systemDefault()
        val start = Instant.ofEpochMilli(r.startedAt)
        val end = Instant.ofEpochMilli(if (r.finishedAt > r.startedAt) r.finishedAt else System.currentTimeMillis())
        val at = { p: RecPoint -> start.plusMillis(Math.round(p.t * 1000)) }
        val inside = points.filter { val i = at(it); !i.isBefore(start) && !i.isAfter(end) }
        val type = when (r.sport) {
            "walk" -> ExerciseSessionRecord.EXERCISE_TYPE_WALKING
            "hike" -> ExerciseSessionRecord.EXERCISE_TYPE_HIKING
            "ride" -> if (r.indoor) ExerciseSessionRecord.EXERCISE_TYPE_BIKING_STATIONARY else ExerciseSessionRecord.EXERCISE_TYPE_BIKING
            // On the clock.
            "intervals" -> ExerciseSessionRecord.EXERCISE_TYPE_HIGH_INTENSITY_INTERVAL_TRAINING
            "yoga" -> ExerciseSessionRecord.EXERCISE_TYPE_YOGA
            "swim" -> ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_POOL
            "sport", "cardio", "other" -> ExerciseSessionRecord.EXERCISE_TYPE_OTHER_WORKOUT
            else -> if (r.indoor) ExerciseSessionRecord.EXERCISE_TYPE_RUNNING_TREADMILL else ExerciseSessionRecord.EXERCISE_TYPE_RUNNING
        }
        val device = androidx.health.connect.client.records.metadata.Device(type = androidx.health.connect.client.records.metadata.Device.TYPE_PHONE)
        val meta = { Metadata.activelyRecorded(device, r.id, System.currentTimeMillis()) }
        val route = if (!r.indoor && HealthPermission.PERMISSION_WRITE_EXERCISE_ROUTE in granted) {
            inside.filter { it.lat != null && it.lng != null }.map { p ->
                androidx.health.connect.client.records.ExerciseRoute.Location(at(p), p.lat!!, p.lng!!, null, null, p.alt?.let { androidx.health.connect.client.units.Length.meters(it) })
            }.takeIf { it.size >= 2 }?.let { androidx.health.connect.client.records.ExerciseRoute(it) }
        } else null
        val edges = listOf(0.0) + r.laps + listOf((end.toEpochMilli() - r.startedAt) / 1000.0)
        val laps = if (r.laps.isEmpty()) emptyList() else edges.zipWithNext().filter { (a, b) -> b > a }.map { (a, b) -> androidx.health.connect.client.records.ExerciseLap(start.plusMillis(Math.round(a * 1000)), start.plusMillis(Math.round(b * 1000)), null) }
        val records = mutableListOf<Record>(
            ExerciseSessionRecord(
                startTime = start, startZoneOffset = zone.rules.getOffset(start), endTime = end, endZoneOffset = zone.rules.getOffset(end),
                metadata = meta(), exerciseType = type, title = title.take(100), notes = null, segments = emptyList(), laps = laps, exerciseRoute = route,
            ),
        )
        if (metres >= 1 && HealthPermission.getWritePermission(DistanceRecord::class) in granted) {
            records += DistanceRecord(start, zone.rules.getOffset(start), end, zone.rules.getOffset(end), androidx.health.connect.client.units.Length.meters(metres), meta())
        }
        val beats = inside.filter { it.hr != null }.map { HeartRateRecord.Sample(at(it), it.hr!!.toLong()) }
        if (beats.isNotEmpty() && "strap" in r.sensors && HealthPermission.getWritePermission(HeartRateRecord::class) in granted) {
            records += HeartRateRecord(start, zone.rules.getOffset(start), end, zone.rules.getOffset(end), beats, meta())
        }
        client(context).insertRecords(records)
        true
    }.onFailure { Log.w(TAG, "The activity didn't go to Health Connect", it) }.getOrDefault(false)

    /** Whether workouts recorded here may go to Health Connect. */
    fun canWriteWorkouts(granted: Set<String>) = HealthPermission.getWritePermission(ExerciseSessionRecord::class) in granted

    /**
     * A workout recorded here, as a strength-training session in Health Connect (its id is the workout's, so writing it
     * again replaces it). LiferOS counts it once: Health Connect's copy overlapping a recorded workout earns nothing
     * more (src/lib/training/xp.ts recordedHere). Answers whether it was written.
     */
    suspend fun writeWorkout(context: Context, id: String, title: String, start: Instant, end: Instant, beats: List<Pair<Long, Int>> = emptyList()): Boolean = runCatching {
        val granted = granted(context)
        if (!canWriteWorkouts(granted)) return false
        val zone = ZoneId.systemDefault()
        // A paired strap's heart rate with it, as a run's goes, when Health Connect lets it be written.
        val heart = beats.filter { (at, _) -> at >= start.toEpochMilli() && at <= end.toEpochMilli() }.map { (at, bpm) -> HeartRateRecord.Sample(Instant.ofEpochMilli(at), bpm.toLong()) }
        val withHeart: List<Record> = if (heart.isNotEmpty() && HealthPermission.getWritePermission(HeartRateRecord::class) in granted) listOf(HeartRateRecord(start, zone.rules.getOffset(start), end, zone.rules.getOffset(end), heart, Metadata.manualEntry(clientRecordId = "$id-heart"))) else emptyList()
        client(context).insertRecords(
            withHeart + listOf(
                ExerciseSessionRecord(
                    startTime = start,
                    startZoneOffset = zone.rules.getOffset(start),
                    endTime = end,
                    endZoneOffset = zone.rules.getOffset(end),
                    exerciseType = ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING,
                    title = title,
                    metadata = Metadata.manualEntry(clientRecordId = id),
                ),
            ),
        )
        true
    }.getOrDefault(false)

    /** Whether meals logged here may go to Health Connect. */
    fun canWriteMeals(granted: Set<String>) = HealthPermission.getWritePermission(NutritionRecord::class) in granted

    /**
     * A meal from the food log, as nutrition in Health Connect (its id is the meal's, and each write has a newer version,
     * so a meal changed later replaces its copy). Answers whether it was written.
     */
    suspend fun writeMeal(context: Context, meal: MealView): Boolean = runCatching {
        if (!canWriteMeals(granted(context))) return false
        val zone = ZoneId.systemDefault()
        val at = Instant.ofEpochMilli(meal.at)
        val end = at.plusSeconds(60)
        val t = meal.totals
        client(context).insertRecords(
            listOf(
                NutritionRecord(
                    startTime = at,
                    startZoneOffset = zone.rules.getOffset(at),
                    endTime = end,
                    endZoneOffset = zone.rules.getOffset(end),
                    name = meal.title.take(100),
                    mealType = when (meal.slot) {
                        "breakfast" -> androidx.health.connect.client.records.MealType.MEAL_TYPE_BREAKFAST
                        "lunch" -> androidx.health.connect.client.records.MealType.MEAL_TYPE_LUNCH
                        "dinner" -> androidx.health.connect.client.records.MealType.MEAL_TYPE_DINNER
                        else -> androidx.health.connect.client.records.MealType.MEAL_TYPE_SNACK
                    },
                    energy = androidx.health.connect.client.units.Energy.kilocalories(t.kcal.toDouble()),
                    protein = androidx.health.connect.client.units.Mass.grams(t.protein.toDouble()),
                    totalCarbohydrate = androidx.health.connect.client.units.Mass.grams(t.carbs.toDouble()),
                    totalFat = androidx.health.connect.client.units.Mass.grams(t.fat.toDouble()),
                    dietaryFiber = if (t.fibre > 0) androidx.health.connect.client.units.Mass.grams(t.fibre.toDouble()) else null,
                    metadata = Metadata.manualEntry(clientRecordId = meal.id, clientRecordVersion = System.currentTimeMillis()),
                ),
            ),
        )
        true
    }.getOrDefault(false)

    /** Takes a meal written here back out of Health Connect (deleted from the food log). */
    suspend fun deleteMeal(context: Context, id: String) = runCatching {
        if (canWriteMeals(granted(context))) client(context).deleteRecords(NutritionRecord::class, recordIdsList = emptyList(), clientRecordIdsList = listOf(id))
    }

    /** Health Connect's own page for LiferCompanion's access (or Health Connect itself, on an older phone). */
    fun manage(context: Context) {
        val intents = listOf(
            Intent(HealthConnectClient.ACTION_HEALTH_CONNECT_SETTINGS),
            Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=com.google.android.apps.healthdata")),
        )
        for (i in intents) if (runCatching { context.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }.isSuccess) return
    }

    /** Health Connect from the Play Store (Android 13 and older need it as an app). */
    fun install(context: Context) {
        runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=com.google.android.apps.healthdata&url=healthconnect%3A%2F%2Fonboarding")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    }

    // ---- Reading ------------------------------------------------------------------------------------------------------

    suspend fun <T : Record> readAll(context: Context, type: KClass<T>, from: Instant, to: Instant): List<T> {
        val out = mutableListOf<T>()
        var token: String? = null
        do {
            val page = client(context).readRecords(ReadRecordsRequest(type, TimeRangeFilter.between(from, to), pageToken = token))
            out += page.records
            token = page.pageToken
        } while (!token.isNullOrEmpty() && out.size < 20_000)
        return out
    }

    /** One aggregate, day by day; a kind it may not read (or that fails) gives nothing. */
    private suspend fun <T : Any> daily(context: Context, metric: AggregateMetric<T>, from: LocalDate, to: LocalDate): Map<LocalDate, T> = runCatching {
        client(context)
            .aggregateGroupByPeriod(AggregateGroupByPeriodRequest(setOf(metric), TimeRangeFilter.between(from.atStartOfDay(), to.plusDays(1).atStartOfDay()), Period.ofDays(1)))
            .mapNotNull { g -> g.result[metric]?.let { g.startTime.toLocalDate() to it } }
            .toMap()
    }.onFailure { Log.w(TAG, "Couldn't read $metric", it) }.getOrDefault(emptyMap())

    private suspend fun <T : Any> hourly(context: Context, metric: AggregateMetric<T>, day: LocalDate, zone: ZoneId): Map<Int, T> = runCatching {
        val start = day.atStartOfDay(zone).toInstant()
        val end = minOf(day.plusDays(1).atStartOfDay(zone).toInstant(), Instant.now())
        if (!end.isAfter(start)) return emptyMap()
        client(context)
            .aggregateGroupByDuration(AggregateGroupByDurationRequest(setOf(metric), TimeRangeFilter.between(start, end), Duration.ofHours(1)))
            .mapNotNull { g -> g.result[metric]?.let { g.startTime.atZone(zone).hour to it } }
            .toMap()
    }.getOrDefault(emptyMap())

    private val ASLEEP = setOf(SleepSessionRecord.STAGE_TYPE_SLEEPING, SleepSessionRecord.STAGE_TYPE_LIGHT, SleepSessionRecord.STAGE_TYPE_DEEP, SleepSessionRecord.STAGE_TYPE_REM)
    private val AWAKE = setOf(SleepSessionRecord.STAGE_TYPE_AWAKE, SleepSessionRecord.STAGE_TYPE_AWAKE_IN_BED, SleepSessionRecord.STAGE_TYPE_OUT_OF_BED)

    private fun minutes(from: Instant, to: Instant) = Duration.between(from, to).toMinutes().coerceAtLeast(0)

    /** A night as LiferOS keeps it: asleep (the sleep stages, or the whole night when the device doesn't tell them apart), and each stage. */
    private fun night(s: SleepSessionRecord): JSONObject {
        val inBed = minutes(s.startTime, s.endTime)
        val by = s.stages.groupBy { it.stage }.mapValues { (_, list) -> list.sumOf { minutes(it.startTime, it.endTime) } }
        val asleepStages = by.filterKeys { it in ASLEEP }.values.sum()
        val awake = by.filterKeys { it in AWAKE }.values.sum()
        val asleep = if (asleepStages > 0) asleepStages else (inBed - awake).coerceAtLeast(0)
        return JSONObject()
            .put("start", s.startTime.toString())
            .put("end", s.endTime.toString())
            .put("asleepMin", asleep)
            .put("inBedMin", inBed)
            .apply {
                by[SleepSessionRecord.STAGE_TYPE_DEEP]?.let { put("deepMin", it) }
                by[SleepSessionRecord.STAGE_TYPE_LIGHT]?.let { put("lightMin", it) }
                by[SleepSessionRecord.STAGE_TYPE_REM]?.let { put("remMin", it) }
                if (awake > 0) put("awakeMin", awake)
            }
    }

    /**
     * Minutes at each heart rate in a stretch of time, in 5-bpm steps ("120" is 120 to 124): each reading lasts until the
     * next, two minutes at most (a gap is the watch not reading, not the heart).
     */
    private suspend fun heartRates(context: Context, from: Instant, to: Instant): JSONObject {
        val samples = runCatching { readAll(context, HeartRateRecord::class, from, to) }.getOrDefault(emptyList())
            .flatMap { it.samples }
            .filter { !it.time.isBefore(from) && !it.time.isAfter(to) }
            .sortedBy { it.time }
        val minutes = sortedMapOf<Long, Double>()
        samples.forEachIndexed { i, s ->
            val next = samples.getOrNull(i + 1)?.time ?: minOf(to, s.time.plusSeconds(60))
            val seconds = Duration.between(s.time, next).seconds.coerceIn(0, 120)
            val step = s.beatsPerMinute / 5 * 5
            minutes[step] = (minutes[step] ?: 0.0) + seconds / 60.0
        }
        return JSONObject().apply { minutes.forEach { (bpm, m) -> if (m >= 0.1) put(bpm.toString(), Math.round(m * 10) / 10.0) } }
    }

    /** Steps in a stretch of time, deduplicated across apps by Health Connect (0 when it can't tell). */
    private suspend fun stepsBetween(context: Context, from: Instant, to: Instant): Long = runCatching {
        client(context).aggregate(androidx.health.connect.client.request.AggregateRequest(setOf(StepsRecord.COUNT_TOTAL), TimeRangeFilter.between(from, to)))[StepsRecord.COUNT_TOTAL] ?: 0L
    }.getOrDefault(0L)

    /** A workout's words ("Run"), for the kinds people do most; the rest as "Workout" or its own title. */
    private fun workoutName(type: Int): Pair<String, String> = when (type) {
        ExerciseSessionRecord.EXERCISE_TYPE_RUNNING -> "running" to "Run"
        ExerciseSessionRecord.EXERCISE_TYPE_RUNNING_TREADMILL -> "running" to "Treadmill run"
        ExerciseSessionRecord.EXERCISE_TYPE_WALKING -> "walking" to "Walk"
        ExerciseSessionRecord.EXERCISE_TYPE_HIKING -> "hiking" to "Hike"
        ExerciseSessionRecord.EXERCISE_TYPE_BIKING -> "biking" to "Ride"
        ExerciseSessionRecord.EXERCISE_TYPE_BIKING_STATIONARY -> "biking" to "Indoor ride"
        ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_POOL -> "swimming" to "Swim"
        ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_OPEN_WATER -> "swimming" to "Open-water swim"
        ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING -> "strength_training" to "Strength training"
        ExerciseSessionRecord.EXERCISE_TYPE_WEIGHTLIFTING -> "strength_training" to "Weightlifting"
        ExerciseSessionRecord.EXERCISE_TYPE_YOGA -> "yoga" to "Yoga"
        ExerciseSessionRecord.EXERCISE_TYPE_PILATES -> "pilates" to "Pilates"
        ExerciseSessionRecord.EXERCISE_TYPE_ROWING_MACHINE -> "rowing" to "Rowing"
        ExerciseSessionRecord.EXERCISE_TYPE_ELLIPTICAL -> "elliptical" to "Cross-trainer"
        ExerciseSessionRecord.EXERCISE_TYPE_HIGH_INTENSITY_INTERVAL_TRAINING -> "hiit" to "Interval training"
        ExerciseSessionRecord.EXERCISE_TYPE_STAIR_CLIMBING -> "stairs" to "Stair climbing"
        ExerciseSessionRecord.EXERCISE_TYPE_DANCING -> "dancing" to "Dancing"
        ExerciseSessionRecord.EXERCISE_TYPE_TENNIS -> "tennis" to "Tennis"
        ExerciseSessionRecord.EXERCISE_TYPE_SOCCER -> "football" to "Football"
        ExerciseSessionRecord.EXERCISE_TYPE_BASKETBALL -> "basketball" to "Basketball"
        ExerciseSessionRecord.EXERCISE_TYPE_GOLF -> "golf" to "Golf"
        ExerciseSessionRecord.EXERCISE_TYPE_MARTIAL_ARTS -> "martial_arts" to "Martial arts"
        ExerciseSessionRecord.EXERCISE_TYPE_ROCK_CLIMBING -> "climbing" to "Climbing"
        ExerciseSessionRecord.EXERCISE_TYPE_SKIING -> "skiing" to "Skiing"
        ExerciseSessionRecord.EXERCISE_TYPE_STRETCHING -> "stretching" to "Stretching"
        ExerciseSessionRecord.EXERCISE_TYPE_BOXING -> "boxing" to "Boxing"
        else -> "workout" to "Workout"
    }

    /**
     * The person's days, from `days` ago to today, as LiferOS takes them (health.ts HealthDay). The same workout or
     * night from two apps (a watch and the phone) counts once: the longer one wins.
     */
    suspend fun readDays(context: Context, granted: Set<String>, days: Long): List<JSONObject> {
        val zone = ZoneId.systemDefault()
        val today = LocalDate.now(zone)
        val from = today.minusDays(days - 1)
        val may = { kind: String -> KINDS.first { it.first == kind }.second.let { readPermission(it) in granted } }
        val out = (0 until days).associate { from.plusDays(it) to JSONObject().put("day", from.plusDays(it).toString()) }.toMutableMap()
        fun put(on: LocalDate, key: String, value: Any) {
            out[on]?.put(key, value)
        }
        val start = from.atStartOfDay(zone).toInstant()
        val now = Instant.now()

        if (may("steps")) daily(context, StepsRecord.COUNT_TOTAL, from, today).forEach { (d, v) -> put(d, "steps", v) }
        if (may("distance")) daily(context, DistanceRecord.DISTANCE_TOTAL, from, today).forEach { (d, v) -> put(d, "distanceM", Math.round(v.inMeters)) }
        if (may("floors")) daily(context, FloorsClimbedRecord.FLOORS_CLIMBED_TOTAL, from, today).forEach { (d, v) -> put(d, "floors", Math.round(v)) }
        if (may("activeKcal")) daily(context, ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL, from, today).forEach { (d, v) -> put(d, "activeKcal", Math.round(v.inKilocalories)) }
        if (may("totalKcal")) daily(context, TotalCaloriesBurnedRecord.ENERGY_TOTAL, from, today).forEach { (d, v) -> put(d, "totalKcal", Math.round(v.inKilocalories)) }
        if (may("exercise")) daily(context, ExerciseSessionRecord.EXERCISE_DURATION_TOTAL, from, today).forEach { (d, v) -> put(d, "exerciseMin", v.toMinutes()) }
        if (may("restingHr")) daily(context, RestingHeartRateRecord.BPM_AVG, from, today).forEach { (d, v) -> put(d, "restingHr", v) }
        if (may("heartRate")) {
            daily(context, HeartRateRecord.BPM_AVG, from, today).forEach { (d, v) -> put(d, "avgHr", v) }
            daily(context, HeartRateRecord.BPM_MIN, from, today).forEach { (d, v) -> put(d, "minHr", v) }
            daily(context, HeartRateRecord.BPM_MAX, from, today).forEach { (d, v) -> put(d, "maxHr", v) }
        }
        if (may("weight")) daily(context, WeightRecord.WEIGHT_AVG, from, today).forEach { (d, v) -> put(d, "weightKg", Math.round(v.inKilograms * 10) / 10.0) }
        if (may("water")) daily(context, HydrationRecord.VOLUME_TOTAL, from, today).forEach { (d, v) -> put(d, "waterMl", Math.round(v.inMilliliters)) }
        if (may("nutrition")) {
            daily(context, NutritionRecord.ENERGY_TOTAL, from, today).forEach { (d, v) -> put(d, "kcalEaten", Math.round(v.inKilocalories)) }
            daily(context, NutritionRecord.PROTEIN_TOTAL, from, today).forEach { (d, v) -> put(d, "proteinG", Math.round(v.inGrams)) }
        }

        // Nights: each to the morning it ended; the longest on a morning is the night (another app's copy, or a nap, isn't).
        val nights = if (may("sleep")) runCatching { readAll(context, SleepSessionRecord::class, start.minus(Duration.ofHours(18)), now) }.getOrDefault(emptyList()) else emptyList()
        val mainNight = nights.groupBy { it.endTime.atZone(zone).toLocalDate() }.mapValues { (_, list) -> list.maxBy { Duration.between(it.startTime, it.endTime) } }
        mainNight.forEach { (d, s) -> put(d, "sleep", night(s)) }

        // Heart-rate variability: the night's readings when there are any, else the day's.
        if (may("hrv")) {
            val readings = runCatching { readAll(context, HeartRateVariabilityRmssdRecord::class, start.minus(Duration.ofHours(18)), now) }.getOrDefault(emptyList())
            for (d in out.keys) {
                val night = mainNight[d]
                val inNight = night?.let { n -> readings.filter { !it.time.isBefore(n.startTime) && !it.time.isAfter(n.endTime) } }.orEmpty()
                val list = inNight.ifEmpty { readings.filter { it.time.atZone(zone).toLocalDate() == d } }
                if (list.isNotEmpty()) put(d, "hrv", Math.round(list.map { it.heartRateVariabilityMillis }.average() * 10) / 10.0)
            }
        }

        // The last reading of a day, for what's measured now and then.
        suspend fun <T : Record> latest(kind: String, type: KClass<T>, time: (T) -> Instant, value: (T) -> Double, key: String, digits: Int = 1) {
            if (!may(kind)) return
            val list = runCatching { readAll(context, type, start, now) }.getOrDefault(emptyList())
            list.groupBy { time(it).atZone(zone).toLocalDate() }.forEach { (d, l) ->
                val f = Math.pow(10.0, digits.toDouble())
                put(d, key, Math.round(value(l.maxBy(time)) * f) / f)
            }
        }
        latest("bodyFat", BodyFatRecord::class, { it.time }, { it.percentage.value }, "bodyFatPct")
        latest("spo2", OxygenSaturationRecord::class, { it.time }, { it.percentage.value }, "spo2")
        latest("respiratoryRate", RespiratoryRateRecord::class, { it.time }, { it.rate }, "respiratoryRate")
        latest("vo2max", Vo2MaxRecord::class, { it.time }, { it.vo2MillilitersPerMinuteKilogram }, "vo2max")
        latest("height", HeightRecord::class, { it.time }, { it.height.inMeters * 100 }, "heightCm")

        // Workouts: each with Health Connect's id; one overlapping a longer one by more than half is that one again.
        if (may("exercise")) {
            val sessions = runCatching { readAll(context, ExerciseSessionRecord::class, start, now) }.getOrDefault(emptyList())
            val kept = mutableListOf<ExerciseSessionRecord>()
            for (s in sessions.sortedByDescending { Duration.between(it.startTime, it.endTime) }) {
                val length = Duration.between(s.startTime, s.endTime).toMillis().coerceAtLeast(1)
                val same = kept.any { k ->
                    val overlap = Duration.between(maxOf(k.startTime, s.startTime), minOf(k.endTime, s.endTime)).toMillis()
                    overlap > length / 2
                }
                if (!same) kept += s
            }
            // Its heart rate, as minutes at each 5-bpm step, for effort by heart rate (LiferOS knows the person's age and rest).
            val zones = if (may("heartRate")) kept.associateWith { s -> heartRates(context, s.startTime, s.endTime) } else emptyMap()
            // Its steps (Health Connect's own count for its time), which it counts instead of the day's steps (health.ts).
            val steps = if (may("steps")) kept.associateWith { s -> stepsBetween(context, s.startTime, s.endTime) } else emptyMap()
            kept.groupBy { it.startTime.atZone(zone).toLocalDate() }.forEach { (d, list) ->
                put(d, "workouts", JSONArray(list.sortedBy { it.startTime }.map { s ->
                    val (type, label) = workoutName(s.exerciseType)
                    JSONObject()
                        .put("id", s.metadata.id.ifBlank { "${s.startTime.toEpochMilli()}" })
                        .put("type", type)
                        .put("label", s.title?.takeIf { it.isNotBlank() && label == "Workout" } ?: label)
                        .put("start", s.startTime.toString())
                        .put("end", s.endTime.toString())
                        .put("minutes", minutes(s.startTime, s.endTime))
                        .apply { if (s.metadata.recordingMethod == Metadata.RECORDING_METHOD_MANUAL_ENTRY) put("manual", true) }
                        .apply { zones[s]?.takeIf { it.length() > 0 }?.let { put("hr", it) } }
                        .apply { steps[s]?.takeIf { it > 0 }?.let { put("steps", it) } }
                }))
            }
        }

        // Today's and yesterday's hours, for Energy through the day.
        for (d in listOf(today, today.minusDays(1)).filter { it in out }) {
            val steps = if (may("steps")) hourly(context, StepsRecord.COUNT_TOTAL, d, zone) else emptyMap()
            val kcal = if (may("activeKcal")) hourly(context, ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL, d, zone) else emptyMap()
            if (steps.isEmpty() && kcal.isEmpty()) continue
            put(d, "hourly", JSONObject().put("steps", JSONArray(List(24) { steps[it] ?: 0L })).put("activeKcal", JSONArray(List(24) { Math.round(kcal[it]?.inKilocalories ?: 0.0) })))
        }

        val readAt = now.toString()
        return out.values.filter { it.length() > 1 }.map { it.put("readAt", readAt) }
    }

    // ---- Sending ------------------------------------------------------------------------------------------------------

    /** A day's fingerprint without when it was read, so a day that didn't change doesn't go again. */
    private fun fingerprint(day: JSONObject): String = textHash(JSONObject(day.toString()).apply { remove("readAt") }.toString())

    /**
     * Reads Health Connect and sends LiferOS what changed (the first time a month, then the last few days). Answers
     * LiferOS's Body view (and keeps it for the Temple to show away from LiferOS), or null when there's nothing to
     * send or it may read nothing. Throws when LiferOS can't be reached; the days are read again next time.
     */
    suspend fun sync(context: Context, store: Store, everything: Boolean = false): JSONObject? {
        if (availability(context) != Availability.Ready) return null
        val granted = granted(context)
        val kinds = kindsOf(granted)
        if (kinds.isEmpty()) return null
        val first = !store.healthSent
        val days = readDays(context, granted, if (first || everything) FIRST_DAYS else LATER_DAYS)
        val known = store.healthPrints
        val changed = days.filter { known.optString(it.getString("day")) != fingerprint(it) }
        val answer = Link.ask(
            store,
            "temple",
            "health-sync",
            JSONObject().put("days", JSONArray(changed)).put("granted", JSONArray(kinds)).put("background", background(granted)),
        )
        // Gone: remembered by its fingerprint (the last 40 days).
        val prints = JSONObject()
        val keep = LocalDate.now().minusDays(40).toString()
        known.keys().forEach { k -> if (k >= keep) prints.put(k, known.getString(k)) }
        changed.forEach { prints.put(it.getString("day"), fingerprint(it)) }
        store.healthPrints = prints
        store.healthSent = true
        store.healthSyncedAt = System.currentTimeMillis()
        answer?.optJSONObject("body")?.let { store.keepBody(it, System.currentTimeMillis()) }
        // Runs, walks and rides other apps saved there since last time, to LiferOS too (each once).
        runCatching { HealthActivities.send(context, store, granted) }.onFailure { if (it is Forgotten) throw it; Log.w(TAG, "Health's activities didn't go", it) }
        return answer?.optJSONObject("body")
    }

    /**
     * The connection's own round (RelayService): every half hour, when Health Connect lets it read in the background
     * (otherwise it reads when the person opens the app).
     */
    suspend fun round(context: Context, store: Store) {
        if (System.currentTimeMillis() - store.healthSyncedAt < ROUND_MS) return
        if (availability(context) != Availability.Ready) return
        val granted = granted(context)
        if (kindsOf(granted).isEmpty() || !background(granted)) return
        runCatching { sync(context, store) }.onFailure { if (it is Forgotten) throw it; Log.w(TAG, "Health didn't go", it) }
    }

    /** What the phone tells LiferOS about Health Connect (Settings → Phone shows it). */
    suspend fun report(context: Context): Pair<Boolean, Boolean> {
        val granted = granted(context)
        return (kindsOf(granted).isNotEmpty()) to background(granted)
    }
}
