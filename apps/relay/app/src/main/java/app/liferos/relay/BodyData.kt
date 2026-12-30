package app.liferos.relay

import org.json.JSONArray
import org.json.JSONObject

/**
 * The Temple's Body tab as LiferOS on the computer works it out (src/lib/temple/body.ts, BodyView): Energy with why,
 * today against the person's own normal, last night, workouts and the last 30 days, from what this phone sent from
 * Health Connect. Anything missing reads as nothing, so an older or newer LiferOS never breaks the screen.
 */

data class EnergyReason(val text: String, val effect: String)

data class EnergyView(
    val morning: Int?,
    val now: Int?,
    val label: String,
    val reasons: List<EnergyReason>,
    /** Minutes after midnight to Energy, from waking to now. */
    val curve: List<Pair<Int, Int>>,
    val missing: List<String>,
    val wokeAt: Int?,
)

data class BodyToday(
    val steps: Long?,
    val stepsNormal: Long?,
    val distanceM: Long?,
    val floors: Long?,
    val activeKcal: Long?,
    val totalKcal: Long?,
    val exerciseMin: Long?,
    val restingHr: Long?,
    val restingNormal: Long?,
    val hrv: Double?,
    val hrvNormal: Long?,
    val avgHr: Long?,
    val weightKg: Double?,
    val weightChange: Double?,
    val bodyFatPct: Double?,
    val waterMl: Long?,
    val kcalEaten: Long?,
    val proteinG: Long?,
    val spo2: Double?,
    val respiratoryRate: Double?,
    val vo2max: Double?,
)

data class BodySleep(val day: String, val asleepMin: Int, val inBedMin: Int, val bedtime: Int, val wake: Int, val usualBedtime: Int?, val deepMin: Int?, val lightMin: Int?, val remMin: Int?, val awakeMin: Int?)

data class BodyWorkout(val day: String, val label: String, val minutes: Int, val manual: Boolean, val xp: Int, val vigorous: Int = 0, val start: String = "")

/** The person's body as they gave it (or Health Connect's newer weight), and what follows: BMI, rest, the effort bonus. */
data class BodyYou(
    val heightCm: Double?,
    val weightKg: Double?,
    /** "you", "health", or null. */
    val weightFrom: String?,
    val sex: String?,
    val birthYear: Int?,
    val bmi: Double?,
    val bmiWords: String?,
    val restingKcal: Int?,
    val effort: Double,
    val maxHr: Int?,
    val missing: List<String>,
)

data class BodyCalories(val total: Int?, val resting: Int?, val active: Int?, val activeEstimated: Boolean, val totalEstimated: Boolean)

data class BodyDayView(val day: String, val steps: Long?, val asleepMin: Int?, val restingHr: Long?, val energy: Int?, val workoutMin: Int?, val weightKg: Double?)

data class BodyPhone(val name: String, val at: String, val granted: List<String>, val background: Boolean)

data class BodyData(
    val day: String,
    val connected: Boolean,
    val phone: BodyPhone?,
    val energy: EnergyView,
    val today: BodyToday,
    val sleep: BodySleep?,
    val workouts: List<BodyWorkout>,
    val weekMinutes: Int,
    val lastWeekMinutes: Int,
    val xpToday: Int,
    val days: List<BodyDayView>,
    val fetchedAt: Long,
    val you: BodyYou? = null,
    val calories: BodyCalories? = null,
)

private fun JSONObject.long(name: String): Long? = if (has(name) && !isNull(name)) optLong(name) else null
private fun JSONObject.int(name: String): Int? = if (has(name) && !isNull(name)) optInt(name) else null
private fun JSONObject.double(name: String): Double? = if (has(name) && !isNull(name)) optDouble(name).takeIf { !it.isNaN() } else null
private inline fun <T> JSONArray?.each(read: (JSONObject) -> T?): List<T> = if (this == null) emptyList() else List(length()) { i -> optJSONObject(i)?.let(read) }.filterNotNull()

fun bodyOf(json: JSONObject, fetchedAt: Long): BodyData {
    val e = json.optJSONObject("energy") ?: JSONObject()
    val t = json.optJSONObject("today") ?: JSONObject()
    val week = json.optJSONObject("week") ?: JSONObject()
    val missing = e.optJSONArray("missing")
    return BodyData(
        day = json.optString("day"),
        connected = json.optBoolean("connected"),
        phone = json.optJSONObject("phone")?.let { p ->
            val granted = p.optJSONArray("granted")
            BodyPhone(p.optString("name"), p.optString("at"), List(granted?.length() ?: 0) { granted!!.optString(it) }, p.optBoolean("background"))
        },
        energy = EnergyView(
            morning = e.int("morning"),
            now = e.int("now"),
            label = e.optString("label"),
            reasons = e.optJSONArray("reasons").each { EnergyReason(it.optString("text"), it.optString("effect", "even")) },
            curve = e.optJSONArray("curve").each { it.optInt("minute") to it.optInt("value") },
            missing = List(missing?.length() ?: 0) { missing!!.optString(it) },
            wokeAt = e.int("wokeAt"),
        ),
        today = BodyToday(
            t.long("steps"), t.long("stepsNormal"), t.long("distanceM"), t.long("floors"), t.long("activeKcal"), t.long("totalKcal"), t.long("exerciseMin"),
            t.long("restingHr"), t.long("restingNormal"), t.double("hrv"), t.long("hrvNormal"), t.long("avgHr"), t.double("weightKg"), t.double("weightChange"),
            t.double("bodyFatPct"), t.long("waterMl"), t.long("kcalEaten"), t.long("proteinG"), t.double("spo2"), t.double("respiratoryRate"), t.double("vo2max"),
        ),
        sleep = json.optJSONObject("sleep")?.let { s ->
            BodySleep(s.optString("day"), s.optInt("asleepMin"), s.optInt("inBedMin"), s.optInt("bedtime"), s.optInt("wake"), s.int("usualBedtime"), s.int("deepMin"), s.int("lightMin"), s.int("remMin"), s.int("awakeMin"))
        },
        workouts = json.optJSONArray("workouts").each { BodyWorkout(it.optString("day"), it.optString("label"), it.optInt("minutes"), it.optBoolean("manual"), it.optInt("xp"), it.optInt("vigorous"), it.optString("start")) },
        you = json.optJSONObject("you")?.let { y ->
            val missing = y.optJSONArray("missing")
            BodyYou(
                y.double("heightCm"), y.double("weightKg"), y.optString("weightFrom").takeIf { it.isNotBlank() && it != "null" }, y.optString("sex").takeIf { it.isNotBlank() },
                y.int("birthYear"), y.double("bmi"), y.optString("bmiWords").takeIf { it.isNotBlank() && it != "null" }, y.int("restingKcal"), y.optDouble("effort", 1.0), y.int("maxHr"),
                List(missing?.length() ?: 0) { missing!!.optString(it) },
            )
        },
        calories = json.optJSONObject("calories")?.let { c -> BodyCalories(c.int("total"), c.int("resting"), c.int("active"), c.optBoolean("activeEstimated"), c.optBoolean("totalEstimated")) },
        weekMinutes = week.optInt("minutes"),
        lastWeekMinutes = week.optInt("lastWeek"),
        xpToday = json.optInt("xpToday"),
        days = json.optJSONArray("days").each { d -> BodyDayView(d.optString("day"), d.long("steps"), d.int("asleepMin"), d.long("restingHr"), d.int("energy"), d.int("workoutMin"), d.double("weightKg")) },
        fetchedAt = fetchedAt,
    )
}

/** "7 h 25 min", "45 min" (body.ts hoursAndMinutes). */
fun hoursAndMinutes(minutes: Int): String {
    val m = minutes.coerceAtLeast(0)
    if (m < 60) return "$m min"
    return "${m / 60} h" + if (m % 60 != 0) " %02d min".format(m % 60) else ""
}

/** A clock time (minutes after midnight) in the phone's own way of writing times. */
fun clockOf(minutes: Int, context: android.content.Context): String {
    val cal = java.util.Calendar.getInstance().apply {
        set(java.util.Calendar.HOUR_OF_DAY, (minutes / 60) % 24)
        set(java.util.Calendar.MINUTE, minutes % 60)
    }
    return android.text.format.DateFormat.getTimeFormat(context).format(cal.time)
}
