package app.liferos.relay

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID
import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * A run, walk, hike or ride recorded on this phone: what it is and how far it got
 * (Recording, kept in the store at every change), its points (written to a file of their own as they come, one line
 * each, so closing the app, a crash or a flat battery loses nothing), the numbers shown while it goes (LiveStats), and
 * the track LiferOS keeps, written the way src/lib/training/track.ts reads it (each stream whole numbers, each as its
 * change from the one before, in encoded-polyline characters). LiferOS works the activity out again from the track;
 * these are the phone's own numbers until it answers.
 */

object Sports {
    /** Runs, walks, hikes and rides: GPS, a route and distance. */
    val ALL = listOf("run", "walk", "hike", "ride")

    /**
     * On the clock alone (track.ts TIMED_SPORTS): the time, the heart and how
     * it felt, recorded without GPS. Strength is on the clock too, but it's the set-by-set workout (WorkoutScreen).
     */
    val TIMED = listOf("intervals", "yoga", "swim", "sport", "cardio", "other")

    /** On the clock (strength or one of TIMED): no GPS, no distance, no pace. */
    fun timed(sport: String) = sport == "strength" || sport in TIMED

    fun name(sport: String) = when (sport) {
        "walk" -> "Walk"
        "hike" -> "Hike"
        "ride" -> "Ride"
        "strength" -> "Strength"
        "intervals" -> "Intervals"
        "yoga" -> "Yoga"
        "swim" -> "Swim"
        "sport" -> "Sport"
        "cardio" -> "Cardio machine"
        "other" -> "Workout"
        else -> "Run"
    }

    /** "Runs", "Yoga sessions" (activity.ts SPORT_WORDS). */
    fun plural(sport: String) = when (sport) {
        "strength" -> "Strength sessions"
        "intervals" -> "Interval sessions"
        "yoga" -> "Yoga sessions"
        "swim" -> "Swims"
        "sport" -> "Sport"
        "cardio" -> "Cardio machine sessions"
        "other" -> "Other workouts"
        else -> name(sport) + "s"
    }

    /** What each is for, in the person's words (activity.ts TIMED_HINTS). */
    fun hint(sport: String) = when (sport) {
        "strength" -> "Weights or bodyweight, set by set, with rest between."
        "intervals" -> "HIIT, circuits, bootcamp, a class: the clock, rounds and your heart."
        "yoga" -> "Yoga, Pilates or stretching: the clock and your heart."
        "swim" -> "Laps in a pool or open water: the clock and rounds."
        "sport" -> "Ball games, rackets, martial arts, climbing, dancing: the clock and your heart."
        "cardio" -> "Rower, cross-trainer, stairs, ski machine: the clock and your heart."
        "other" -> "Anything else that gets you moving: the clock and your heart."
        "ride" -> "With GPS, your sensors and the map, or indoors on a trainer."
        else -> "With GPS, your sensors and the map, or indoors on a treadmill."
    }

    /** The word in a title ("Morning yoga", "Evening strength training"). */
    fun titleWord(sport: String) = when (sport) {
        "strength" -> "strength training"
        "cardio" -> "cardio"
        "other" -> "workout"
        else -> name(sport).lowercase()
    }

    /** Moving: at least this speed over about five seconds (m/s), as track.ts MOVING_SPEED; on the clock, always. */
    fun movingSpeed(sport: String) = when (sport) {
        "walk" -> 0.4
        "hike" -> 0.3
        "ride" -> 1.2
        else -> if (timed(sport)) 0.0 else 0.9
    }

    /** Auto-pause: stopped when slower than this for a few seconds (m/s); going again above `movingSpeed`. Never on the clock. */
    fun stoppedSpeed(sport: String) = when (sport) {
        "walk", "hike" -> 0.25
        "ride" -> 0.8
        else -> if (timed(sport)) -1.0 else 0.5
    }
}

/** One point: seconds from the start, where (outdoors), altitude, and the sensors' readings (null: none). */
data class RecPoint(
    val t: Double,
    val lat: Double? = null,
    val lng: Double? = null,
    val alt: Double? = null,
    val hr: Int? = null,
    val cad: Int? = null,
    val pw: Int? = null,
    /** Indoors: metres from a footpod or bike sensor. */
    val d: Double? = null,
    /** GPS's altitude at the same moment (to set the barometer's height at the end), metres above sea level. */
    val gpsAlt: Double? = null,
) {
    fun line(): String = listOf(fmt(t, 1), fmt(lat, 7), fmt(lng, 7), fmt(alt, 2), hr?.toString().orEmpty(), cad?.toString().orEmpty(), pw?.toString().orEmpty(), fmt(d, 1), fmt(gpsAlt, 1)).joinToString(",")

    companion object {
        private fun fmt(v: Double?, digits: Int) = if (v == null || v.isNaN()) "" else String.format(java.util.Locale.ROOT, "%.${digits}f", v)

        fun of(line: String): RecPoint? {
            val f = line.split(',')
            if (f.size < 8) return null
            val t = f[0].toDoubleOrNull() ?: return null
            return RecPoint(t, f[1].toDoubleOrNull(), f[2].toDoubleOrNull(), f[3].toDoubleOrNull(), f[4].toIntOrNull(), f[5].toIntOrNull(), f[6].toIntOrNull(), f[7].toDoubleOrNull(), f.getOrNull(8)?.toDoubleOrNull())
        }
    }
}

/**
 * The activity being recorded. `state`: ready (finding GPS before Start), going, paused (by hand), stopped (auto-paused:
 * standing still), finished (waiting for how it felt and Save).
 */
data class Recording(
    /** workout-phone-<random>: the phone's own id, so LiferOS saves it once however often it's sent. */
    val id: String,
    val sport: String,
    val indoor: Boolean,
    val state: String,
    /** When Start was pressed (ms); 0 while ready. */
    val startedAt: Long = 0,
    val finishedAt: Long = 0,
    /** Paused by hand or by itself, seconds from the start; the open one has no end yet. */
    val pauses: List<Pair<Double, Double?>> = emptyList(),
    val laps: List<Double> = emptyList(),
    val autoPause: Boolean = true,
    /** The phone's barometer gave the altitude. */
    val barometer: Boolean = false,
    /** What recorded it, as LiferOS names them (gps, barometer, steps, strap, footpod, bike, meter). */
    val sensors: Set<String> = emptySet(),
    /** The step counter at Start, for the steps it took. */
    val stepsAtStart: Long? = null,
    val steps: Long? = null,
    /** A routine's cardio exercise this was started from (its workout's set gets the distance and time). */
    val routineId: String? = null,
) {
    val started get() = startedAt > 0
    val going get() = state == "going"
    val pausedNow get() = state == "paused" || state == "stopped"

    fun json(): JSONObject = JSONObject()
        .put("id", id).put("sport", sport).put("indoor", indoor).put("state", state).put("startedAt", startedAt).put("finishedAt", finishedAt)
        .put("pauses", JSONArray(pauses.map { (a, b) -> JSONArray().put(a).put(b ?: JSONObject.NULL) }))
        .put("laps", JSONArray(laps)).put("autoPause", autoPause).put("barometer", barometer).put("sensors", JSONArray(sensors.toList()))
        .put("stepsAtStart", stepsAtStart ?: JSONObject.NULL).put("steps", steps ?: JSONObject.NULL).put("routineId", routineId ?: JSONObject.NULL)

    /** Seconds on the timer (pauses taken out) at a moment (ms). */
    fun timerAt(now: Long): Double {
        if (!started) return 0.0
        val end = if (finishedAt > 0) finishedAt else now
        val total = (end - startedAt) / 1000.0
        val paused = pauses.sumOf { (a, b) -> ((b ?: total) - a).coerceAtLeast(0.0) }
        return (total - paused).coerceAtLeast(0.0)
    }

    companion object {
        fun newId() = "workout-phone-" + UUID.randomUUID().toString().replace("-", "").take(20)

        fun of(o: JSONObject) = Recording(
            o.optString("id"), o.optString("sport", "run"), o.optBoolean("indoor"), o.optString("state", "ready"), o.optLong("startedAt"), o.optLong("finishedAt"),
            o.optJSONArray("pauses")?.let { a -> (0 until a.length()).mapNotNull { i -> a.optJSONArray(i)?.let { p -> p.optDouble(0) to (if (p.isNull(1)) null else p.optDouble(1)) } } } ?: emptyList(),
            o.optJSONArray("laps")?.let { a -> (0 until a.length()).map { a.optDouble(it) } } ?: emptyList(),
            o.optBoolean("autoPause", true), o.optBoolean("barometer"),
            o.optJSONArray("sensors")?.let { a -> (0 until a.length()).map { a.optString(it) }.toSet() } ?: emptySet(),
            if (o.isNull("stepsAtStart") || !o.has("stepsAtStart")) null else o.optLong("stepsAtStart"),
            if (o.isNull("steps") || !o.has("steps")) null else o.optLong("steps"),
            o.optString("routineId").takeIf { it.isNotBlank() && it != "null" },
        )
    }
}

/** The points' own file (files/activity/<id>.csv), written a line at a time. */
object TrackFile {
    fun of(store: Store, id: String) = File(store.activityDir, "$id.csv")

    @Synchronized
    fun append(store: Store, id: String, p: RecPoint) {
        runCatching { of(store, id).appendText(p.line() + "\n") }
    }

    fun read(store: Store, id: String): List<RecPoint> = runCatching { of(store, id).readLines().mapNotNull(RecPoint::of) }.getOrDefault(emptyList())

    fun delete(store: Store, id: String) {
        runCatching { of(store, id).delete() }
    }
}

/** Encoded polyline numbers, exactly as track.ts writes and reads them (exact arithmetic, any size). */
object Polyline {
    private fun signed(sb: StringBuilder, change: Long) {
        var z = if (change < 0) -2 * change - 1 else 2 * change
        while (z >= 32) {
            sb.append((32 + z % 32 + 63).toInt().toChar())
            z /= 32
        }
        sb.append((z + 63).toInt().toChar())
    }

    /** Whole numbers, each as its change from the one before. */
    fun ints(values: List<Long>): String {
        val sb = StringBuilder(values.size * 2)
        var before = 0L
        for (v in values) {
            signed(sb, v - before)
            before = v
        }
        return sb.toString()
    }

    /** A route as map apps write it (5 decimals, latitude and longitude interleaved). */
    fun route(points: List<Pair<Double, Double>>): String {
        val sb = StringBuilder()
        var lat = 0L
        var lng = 0L
        for ((a, b) in points) {
            val la = Math.round(a * 1e5)
            val lo = Math.round(b * 1e5)
            signed(sb, la - lat)
            signed(sb, lo - lng)
            lat = la
            lng = lo
        }
        return sb.toString()
    }

    fun decodeRoute(text: String): List<Pair<Double, Double>> {
        val values = mutableListOf<Long>()
        var i = 0
        while (i < text.length) {
            var z = 0L
            var scale = 1L
            var b: Int
            do {
                if (i >= text.length) break
                b = text[i++].code - 63
                z += (b % 32) * scale
                scale *= 32
            } while (b >= 32)
            values += if (z % 2 == 1L) -(z + 1) / 2 else z / 2
        }
        val out = mutableListOf<Pair<Double, Double>>()
        var lat = 0L
        var lng = 0L
        var k = 0
        while (k + 1 < values.size) {
            lat += values[k]
            lng += values[k + 1]
            out += lat / 1e5 to lng / 1e5
            k += 2
        }
        return out
    }
}

object Geo {
    const val R = 6_371_008.8
    private fun rad(d: Double) = d * Math.PI / 180

    fun metres(aLat: Double, aLng: Double, bLat: Double, bLng: Double): Double {
        val dLat = rad(bLat - aLat)
        val dLng = rad(bLng - aLng)
        val h = sin(dLat / 2) * sin(dLat / 2) + cos(rad(aLat)) * cos(rad(bLat)) * sin(dLng / 2) * sin(dLng / 2)
        return 2 * R * asin(min(1.0, sqrt(h)))
    }
}

/** A split as the phone counted it while going (LiferOS's are worked out again from the track). */
data class LiveSplit(val n: Int, val metres: Double, val seconds: Double)

/**
 * The numbers while it goes, from each point as it comes: distance (smoothed over five fixes and counted in steps of
 * 5 m, as track.ts does), the timer, moving time, pace now (the last 30 seconds) and on average, splits, climbing,
 * and the sensors' latest. Kept in memory; rebuilt from the points' file when the app starts again mid-activity.
 */
class LiveStats(private val sport: String, private val splitM: Double, private val barometer: Boolean) {
    var distance = 0.0
        private set
    var timer = 0.0
        private set
    var moving = 0.0
        private set
    var ascent = 0.0
        private set
    val splits = mutableListOf<LiveSplit>()
    /** The route so far, thinned for the map (about one point every 10 m). */
    val route = mutableListOf<Pair<Double, Double>>()
    var last: RecPoint? = null
        private set

    // Five fixes for smoothing (the middle one is placed when two more have come).
    private val window = ArrayDeque<RecPoint>()
    private var anchor: Pair<Double, Double>? = null
    private var anchorDist = 0.0
    // (timer, distance) over the last half minute, for pace now and moving.
    private val recent = ArrayDeque<Pair<Double, Double>>()
    private var splitFrom = 0.0
    private var splitTimer = 0.0
    // Altitude: smoothed over ten seconds, counted once past its noise.
    private val alts = ArrayDeque<Pair<Double, Double>>()
    private var altRef: Double? = null

    /** A pause ended (or the app started again): the next point doesn't add distance from the one before. */
    fun breakSegment() {
        window.clear()
        anchor = null
        recent.clear()
        last = null
    }

    /** A point, with the timer (pauses taken out) at it. Answers a split that was just finished, if one was. */
    fun add(p: RecPoint, timerNow: Double): LiveSplit? {
        val before = last
        val dt = if (before != null) (timerNow - timer).coerceIn(0.0, 30.0) else 0.0
        timer = timerNow
        last = p
        if (p.lat != null && p.lng != null) {
            window.addLast(p)
            if (window.size > 5) window.removeFirst()
            if (window.size >= 3) place(window.elementAt(window.size - 3))
        } else if (p.d != null) {
            distance = max(distance, p.d)
        }
        recent.addLast(timer to distance)
        while (recent.size > 2 && timer - recent.first().first > 30) recent.removeFirst()
        if (dt > 0 && speedOver(5.0) >= Sports.movingSpeed(sport)) moving += dt
        p.alt?.let { climb(p.t, it) }
        // A split: the distance passed the next whole km or mile.
        val next = (splits.size + 1) * splitM
        if (distance >= next) {
            val s = LiveSplit(splits.size + 1, next - splitFrom, timer - splitTimer)
            splits += s
            splitFrom = next
            splitTimer = timer
            return s
        }
        return null
    }

    private fun place(p: RecPoint) {
        // The middle point of the window, smoothed 1 2 3 2 1 over what's there.
        val weights = listOf(1.0, 2.0, 3.0, 2.0, 1.0)
        val items = window.toList()
        val at = items.indexOf(p)
        var w = 0.0
        var la = 0.0
        var lo = 0.0
        for (k in -2..2) {
            val q = items.getOrNull(at + k) ?: continue
            w += weights[k + 2]
            la += weights[k + 2] * q.lat!!
            lo += weights[k + 2] * q.lng!!
        }
        val here = (la / w) to (lo / w)
        val from = anchor
        if (from == null) {
            anchor = here
            anchorDist = distance
            route += here
            return
        }
        val away = Geo.metres(from.first, from.second, here.first, here.second)
        distance = max(distance, anchorDist + away)
        if (away >= 5) {
            anchor = here
            anchorDist = distance
            val lastDrawn = route.lastOrNull()
            if (lastDrawn == null || Geo.metres(lastDrawn.first, lastDrawn.second, here.first, here.second) >= 10) route += here
        }
    }

    private fun climb(t: Double, alt: Double) {
        alts.addLast(t to alt)
        while (alts.size > 1 && t - alts.first().first > 10) alts.removeFirst()
        val smooth = alts.sumOf { it.second } / alts.size
        val noise = if (barometer) 1.5 else 5.0
        val ref = altRef
        if (ref == null) altRef = smooth
        else if (smooth - ref >= noise) {
            ascent += smooth - ref
            altRef = smooth
        } else if (ref - smooth >= noise) altRef = smooth
    }

    /** Metres a second over the last `seconds` of the timer. */
    fun speedOver(seconds: Double): Double {
        val end = recent.lastOrNull() ?: return 0.0
        val start = recent.lastOrNull { end.first - it.first >= seconds } ?: recent.first()
        val dt = end.first - start.first
        return if (dt > 0) (end.second - start.second) / dt else 0.0
    }

    /** Seconds a km (or mile) over the last 30 seconds, or null while standing. */
    fun paceNow(): Double? {
        val v = speedOver(30.0)
        return if (v >= Sports.movingSpeed(sport)) splitM / v else null
    }

    fun paceAverage(): Double? = if (distance >= 50 && moving > 0) moving / distance * splitM else null

    companion object {
        /** The numbers so far, from the points' file (the app or the service started again mid-activity). */
        fun replay(store: Store, r: Recording, unit: String): LiveStats {
            val s = LiveStats(r.sport, Moves.unitM(unit), r.barometer)
            if (!r.started) return s
            // Seconds paused up to a moment from the start.
            fun pausedUpTo(t: Double) = r.pauses.sumOf { (a, b) -> (minOf(b ?: t, t) - a).coerceAtLeast(0.0) }
            var pausedBefore = 0.0
            for (p in TrackFile.read(store, r.id)) {
                // A pause between this point and the one before: the distance isn't carried across it.
                val paused = pausedUpTo(p.t)
                if (paused > pausedBefore) s.breakSegment()
                pausedBefore = paused
                s.add(p, p.t - paused)
            }
            return s
        }
    }
}

/** Words for the phone's screens (the computer's are src/lib/training/activity.ts's). */
object Moves {
    const val MILE = 1609.344
    fun unitM(unit: String) = if (unit == "mi") MILE else 1000.0

    /** "5.24", with "km" or "mi" apart (the numbers are large on the recording screen). */
    fun distanceNumber(metres: Double, unit: String): String = String.format(java.util.Locale.UK, "%.2f", metres / unitM(unit))

    fun distanceWords(metres: Double, unit: String): String = when {
        unit == "km" && metres < 1000 -> "${metres.roundToInt()} m"
        // Shoes and years: whole km or miles past a hundred.
        metres / unitM(unit) >= 100 -> "${"%,d".format((metres / unitM(unit)).roundToInt())} $unit"
        else -> "${distanceNumber(metres, unit)} $unit"
    }

    /** "1:02:15", "31:04". */
    fun clock(seconds: Double): String {
        val s = seconds.roundToInt().coerceAtLeast(0)
        val h = s / 3600
        val m = (s % 3600) / 60
        val r = s % 60
        return if (h > 0) "$h:${"%02d".format(m)}:${"%02d".format(r)}" else "$m:${"%02d".format(r)}"
    }

    /** "5:42" for seconds a km or mile, "—" when there's nothing to go on. */
    fun pace(secondsPerUnit: Double?): String {
        if (secondsPerUnit == null || secondsPerUnit.isNaN() || secondsPerUnit <= 0 || secondsPerUnit > 5999) return "—"
        val s = secondsPerUnit.roundToInt()
        return "${s / 60}:${"%02d".format(s % 60)}"
    }

    /** km/h or mph from seconds a km or mile. */
    fun speed(secondsPerUnit: Double?): String = if (secondsPerUnit == null || secondsPerUnit <= 0) "—" else String.format(java.util.Locale.UK, "%.1f", 3600 / secondsPerUnit)

    fun speedUnit(unit: String) = if (unit == "mi") "mph" else "km/h"

    /** How hard it felt, in words (activity.ts FELT_WORDS). */
    fun felt(n: Int) = when (n) {
        1 -> "Very easy"
        2, 3 -> "Easy"
        4, 5, 6 -> "Moderate"
        7, 8 -> "Hard"
        9 -> "Very hard"
        else -> "All out"
    }

    /** "Morning run" (activity.ts activityTitle). */
    fun title(sport: String, startedAt: Long, indoor: Boolean): String {
        val h = java.util.Calendar.getInstance().apply { timeInMillis = startedAt }.get(java.util.Calendar.HOUR_OF_DAY)
        val part = when {
            h < 5 -> "Night"
            h < 12 -> "Morning"
            h < 14 -> "Lunchtime"
            h < 18 -> "Afternoon"
            h < 22 -> "Evening"
            else -> "Night"
        }
        val what = if (Sports.timed(sport)) Sports.titleWord(sport) else if (indoor) when (sport) {
            "ride" -> "indoor ride"
            "run" -> "treadmill run"
            else -> "indoor ${Sports.name(sport).lowercase()}"
        } else Sports.name(sport).lowercase()
        return "$part $what"
    }
}

/**
 * The track as LiferOS keeps it (track.ts Track), from the points' file: the barometer's altitude set to GPS's height
 * above the sea (their usual difference), a missing reading as -1.
 */
fun trackJson(r: Recording, points: List<RecPoint>, from: JSONObject): JSONObject {
    val outdoors = !r.indoor && points.isNotEmpty() && points.all { it.lat != null && it.lng != null }
    // The barometer measures changes well and the height above the sea poorly: GPS's height sets it.
    val offset = if (r.barometer) {
        val diffs = points.mapNotNull { p -> if (p.gpsAlt != null && p.alt != null) p.gpsAlt - p.alt else null }.sorted()
        if (diffs.isNotEmpty()) diffs[diffs.size / 2] else 0.0
    } else 0.0
    var lastAlt: Double? = points.firstOrNull { it.alt != null }?.alt
    var lastD = 0.0
    val json = JSONObject()
        .put("v", 1)
        .put("id", r.id)
        .put("start", java.time.Instant.ofEpochMilli(r.startedAt).toString())
        .put("n", points.size)
        .put("t", Polyline.ints(points.map { Math.round(it.t * 10) }))
    if (outdoors) {
        json.put("lat", Polyline.ints(points.map { Math.round(it.lat!! * 1e6) }))
        json.put("lng", Polyline.ints(points.map { Math.round(it.lng!! * 1e6) }))
    }
    if (lastAlt != null) json.put("alt", Polyline.ints(points.map { p -> p.alt?.let { lastAlt = it }; Math.round(((lastAlt ?: 0.0) + offset) * 10) }))
    fun sensor(key: String, read: (RecPoint) -> Int?) {
        if (points.any { read(it) != null }) json.put(key, Polyline.ints(points.map { (read(it) ?: -1).toLong() }))
    }
    sensor("hr") { it.hr }
    sensor("cad") { it.cad }
    sensor("pw") { it.pw }
    if (!outdoors && points.any { it.d != null }) json.put("d", Polyline.ints(points.map { p -> p.d?.let { lastD = it }; Math.round(lastD * 10) }))
    val pauses = r.pauses.mapNotNull { (a, b) -> b?.let { JSONArray().put(Math.round(a * 10) / 10.0).put(Math.round(it * 10) / 10.0) } }
    if (pauses.isNotEmpty()) json.put("pauses", JSONArray(pauses))
    if (r.laps.isNotEmpty()) json.put("laps", JSONArray(r.laps.map { Math.round(it * 10) / 10.0 }))
    if (from.length() > 0) json.put("from", from)
    return json
}
