package app.liferos.relay

import android.content.Context
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord
import androidx.health.connect.client.records.CyclingPedalingCadenceRecord
import androidx.health.connect.client.records.DistanceRecord
import androidx.health.connect.client.records.ExerciseRouteResult
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.PowerRecord
import androidx.health.connect.client.records.StepsCadenceRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.time.TimeRangeFilter
import org.json.JSONArray
import org.json.JSONObject
import java.time.Duration
import java.time.Instant
import java.time.ZoneId

/**
 * Runs, walks, hikes and rides other apps saved in Health Connect: a watch's app, a
 * running app, Garmin's. Each goes to LiferOS once (`temple/activity-save`, its id made from Health Connect's, through
 * the Outbox), with its route where the person let LiferCompanion read routes, and the watch's heart rate, cadence and
 * power as readings by time. When it's an activity LiferOS already has (one recorded on this phone, with the watch
 * worn), LiferOS puts the watch's readings into that one instead. LiferCompanion's own sessions are never sent back.
 */
object HealthActivities {
    /** The first time, the last month; after that, from the last look (two days' margin: watches sync late). */
    private const val FIRST_DAYS = 30L
    private const val MARGIN_DAYS = 2L

    /**
     * Reading routes "always" (Android 15's Health Connect): the library LiferCompanion is built with has no name for it
     * yet, so it's asked by its own. Where it isn't granted (or there's no such permission), a route comes only once the
     * person allowed it for that session, and otherwise the session comes without it.
     */
    const val READ_ROUTES = "android.permission.health.READ_EXERCISE_ROUTES"

    /** What it reads besides Health Connect's other kinds: routes, and a watch's power and cadence. */
    fun wanted(): Set<String> = setOfNotNull(
        // Only where the phone's Health Connect has it (Android 15 and later): elsewhere routes come session by session.
        if (android.os.Build.VERSION.SDK_INT >= 35) READ_ROUTES else null,
        HealthPermission.getReadPermission(PowerRecord::class),
        HealthPermission.getReadPermission(StepsCadenceRecord::class),
        HealthPermission.getReadPermission(CyclingPedalingCadenceRecord::class),
    )

    /** A session's sport and whether it was indoors; null for anything else (a swim, yoga). */
    fun sportOf(type: Int): Pair<String, Boolean>? = when (type) {
        ExerciseSessionRecord.EXERCISE_TYPE_RUNNING -> "run" to false
        ExerciseSessionRecord.EXERCISE_TYPE_RUNNING_TREADMILL -> "run" to true
        ExerciseSessionRecord.EXERCISE_TYPE_WALKING -> "walk" to false
        ExerciseSessionRecord.EXERCISE_TYPE_HIKING -> "hike" to false
        ExerciseSessionRecord.EXERCISE_TYPE_BIKING -> "ride" to false
        ExerciseSessionRecord.EXERCISE_TYPE_BIKING_STATIONARY -> "ride" to true
        else -> null
    }

    data class RoutePoint(val t: Double, val lat: Double, val lng: Double, val alt: Double?)

    /** A session as LiferCompanion read it: times in seconds from its start. */
    data class Session(
        val id: String,
        val start: Instant,
        val end: Instant,
        val sport: String,
        val indoor: Boolean,
        val title: String?,
        val app: String,
        val route: List<RoutePoint> = emptyList(),
        val hr: List<Pair<Double, Int>> = emptyList(),
        val cad: List<Pair<Double, Int>> = emptyList(),
        val pw: List<Pair<Double, Int>> = emptyList(),
        val distanceM: Double? = null,
        val steps: Long? = null,
        val kcal: Double? = null,
        val activeS: Double? = null,
    )

    /** LiferOS's id for a Health Connect session: the same session, the same id. */
    fun idOf(sessionId: String) = "workout-hc-" + textHash(sessionId) + textHash("$sessionId|health")

    private fun file(name: String, json: JSONObject) = JSONObject().put("name", name).put("type", "application/json").put("data", java.util.Base64.getEncoder().encodeToString(json.toString().toByteArray()))

    /** Its route as LiferOS's track (track.ts): times, positions and heights as whole-number changes. */
    fun trackOf(s: Session, id: String): JSONObject {
        val json = JSONObject()
            .put("v", 1)
            .put("id", id)
            .put("start", s.start.toString())
            .put("n", s.route.size)
            .put("t", Polyline.ints(s.route.map { Math.round(it.t * 10) }))
            .put("lat", Polyline.ints(s.route.map { Math.round(it.lat * 1e6) }))
            .put("lng", Polyline.ints(s.route.map { Math.round(it.lng * 1e6) }))
        if (s.route.any { it.alt != null }) {
            var last = s.route.first { it.alt != null }.alt!!
            json.put("alt", Polyline.ints(s.route.map { p -> p.alt?.let { last = it }; Math.round(last * 10) }))
            json.put("from", JSONObject().put("alt", "file"))
        }
        return json
    }

    /** The watch's readings by time (LiferOS lays them on the route, or on the activity it already has). */
    fun samplesOf(s: Session): JSONObject? {
        if (s.hr.isEmpty() && s.cad.isEmpty() && s.pw.isEmpty()) return null
        val json = JSONObject().put("start", s.start.toString())
        fun put(key: String, list: List<Pair<Double, Int>>) {
            if (list.isNotEmpty()) json.put(key, JSONArray(list.map { (t, v) -> JSONArray().put(Math.round(t * 10) / 10.0).put(v) }))
        }
        put("hr", s.hr)
        put("cad", s.cad)
        put("pw", s.pw)
        return json
    }

    /** What goes to LiferOS for a session: the workout with what Health Connect says it came to, and its files. */
    fun payload(s: Session, now: Instant, unit: String, zone: ZoneId): JSONObject {
        val id = idOf(s.id)
        val elapsed = Duration.between(s.start, s.end).toMillis() / 1000.0
        val moving = (s.activeS ?: elapsed).coerceIn(0.0, elapsed)
        val routed = s.route.size >= 2 && !s.indoor
        val activity = JSONObject()
            .put("sport", s.sport)
            .put("distanceM", s.distanceM ?: 0.0)
            .put("movingS", moving)
            .put("elapsedS", elapsed)
            .put("timerS", moving)
            .put("splits", JSONArray())
            .put("splitUnit", unit)
            .put("sensors", JSONArray(listOfNotNull("health", if (routed) "gps" else null, if (s.hr.isNotEmpty()) "watch" else null)))
        if (s.indoor) activity.put("indoor", true)
        if (s.hr.isNotEmpty()) {
            activity.put("avgHr", Math.round(s.hr.map { it.second }.average()).toInt())
            activity.put("maxHr", s.hr.maxOf { it.second })
        }
        s.kcal?.takeIf { it > 0 }?.let { activity.put("kcal", Math.round(it)) }
        val workout = JSONObject()
            .put("id", id)
            .put("day", s.start.atZone(zone).toLocalDate().toString())
            .put("title", s.title?.takeIf { it.isNotBlank() } ?: Moves.title(s.sport, s.start.toEpochMilli(), s.indoor))
            .put("startedAt", s.start.toString())
            .put("endedAt", s.end.toString())
            .put("exercises", JSONArray())
            .put("notes", "From ${s.app} through Health Connect.")
            .put("imported", JSONObject().put("from", "health").put("at", now.toString()))
            .put("activity", activity)
        s.steps?.takeIf { it > 0 }?.let { workout.put("steps", it) }
        val files = JSONArray()
        if (routed) files.put(file("track.json", trackOf(s, id)))
        samplesOf(s)?.let { files.put(file("samples.json", it)) }
        return JSONObject().put("workout", workout).put("files", files)
    }

    /** A session read whole: its route (where allowed), the readings in its time, and Health Connect's totals. */
    private suspend fun read(context: Context, s: ExerciseSessionRecord, granted: Set<String>): Session? {
        val (sport, indoor) = sportOf(s.exerciseType) ?: return null
        val c = Health.client(context)
        val start = s.startTime
        val end = s.endTime
        fun t(i: Instant) = Duration.between(start, i).toMillis() / 1000.0
        fun may(perm: String) = perm in granted
        val route = if (!indoor) runCatching {
            when (val r = c.readRecord(ExerciseSessionRecord::class, s.metadata.id).record.exerciseRouteResult) {
                is ExerciseRouteResult.Data -> r.exerciseRoute.route.map { RoutePoint(t(it.time), it.latitude, it.longitude, it.altitude?.inMeters) }.sortedBy { it.t }
                // Asked for one session at a time (ConsentRequired) or none: it comes without its route.
                else -> emptyList()
            }
        }.getOrDefault(emptyList()) else emptyList()
        val inside = { i: Instant -> !i.isBefore(start) && !i.isAfter(end) }
        val hr = if (may(HealthPermission.getReadPermission(HeartRateRecord::class))) runCatching { Health.readAll(context, HeartRateRecord::class, start, end).flatMap { it.samples }.filter { inside(it.time) }.map { t(it.time) to it.beatsPerMinute.toInt() }.sortedBy { it.first } }.getOrDefault(emptyList()) else emptyList()
        val cad = if (sport == "ride") {
            if (may(HealthPermission.getReadPermission(CyclingPedalingCadenceRecord::class))) runCatching { Health.readAll(context, CyclingPedalingCadenceRecord::class, start, end).flatMap { it.samples }.filter { inside(it.time) }.map { t(it.time) to it.revolutionsPerMinute.toInt() } }.getOrDefault(emptyList()) else emptyList()
        } else {
            if (may(HealthPermission.getReadPermission(StepsCadenceRecord::class))) runCatching { Health.readAll(context, StepsCadenceRecord::class, start, end).flatMap { it.samples }.filter { inside(it.time) }.map { t(it.time) to it.rate.toInt() } }.getOrDefault(emptyList()) else emptyList()
        }
        val pw = if (may(HealthPermission.getReadPermission(PowerRecord::class))) runCatching { Health.readAll(context, PowerRecord::class, start, end).flatMap { it.samples }.filter { inside(it.time) }.map { t(it.time) to it.power.inWatts.toInt() } }.getOrDefault(emptyList()) else emptyList()
        val totals = runCatching { c.aggregate(AggregateRequest(setOf(DistanceRecord.DISTANCE_TOTAL, StepsRecord.COUNT_TOTAL, ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL, ExerciseSessionRecord.EXERCISE_DURATION_TOTAL), TimeRangeFilter.between(start, end))) }.getOrNull()
        val app = runCatching { context.packageManager.getApplicationLabel(context.packageManager.getApplicationInfo(s.metadata.dataOrigin.packageName, 0)).toString() }.getOrDefault("another app")
        return Session(
            id = s.metadata.id,
            start = start,
            end = end,
            sport = sport,
            indoor = indoor,
            title = s.title,
            app = app,
            route = route,
            hr = hr,
            cad = cad.sortedBy { it.first },
            pw = pw.sortedBy { it.first },
            distanceM = totals?.get(DistanceRecord.DISTANCE_TOTAL)?.inMeters,
            steps = totals?.get(StepsRecord.COUNT_TOTAL),
            kcal = totals?.get(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL)?.inKilocalories,
            activeS = totals?.get(ExerciseSessionRecord.EXERCISE_DURATION_TOTAL)?.toMillis()?.div(1000.0),
        )
    }

    /**
     * Sends the sessions other apps saved since the last look (each once). Runs with Health Connect's own sync (Body,
     * the Temple's refresh, the connection's round), so only when LiferOS answers or the Outbox can keep them.
     */
    suspend fun send(context: Context, store: Store, granted: Set<String>) {
        if (!store.healthActivities || HealthPermission.getReadPermission(ExerciseSessionRecord::class) !in granted) return
        val now = Instant.now()
        val from = maxOf(now.minus(Duration.ofDays(FIRST_DAYS)), Instant.ofEpochMilli(store.hcCheckedAt).minus(Duration.ofDays(MARGIN_DAYS)))
        val own = context.packageName
        val sent = store.hcSent.toSet()
        val sessions = Health.readAll(context, ExerciseSessionRecord::class, from, now)
            .filter { it.metadata.dataOrigin.packageName != own && sportOf(it.exerciseType) != null && it.metadata.id !in sent && it.endTime.isBefore(now) }
            .sortedBy { it.startTime }
        val unit = store.training?.distanceUnit ?: "km"
        val zone = ZoneId.systemDefault()
        for (s in sessions) {
            val session = read(context, s, granted) ?: continue
            // Answered, or kept to go later: either way it's on its way, once.
            Outbox.send(store, "temple", "activity-save", payload(session, now, unit, zone))
            store.hcSent = (store.hcSent + s.metadata.id).takeLast(400)
        }
        store.hcCheckedAt = now.toEpochMilli()
    }
}
