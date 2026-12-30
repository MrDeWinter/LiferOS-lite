package app.liferos.relay

import org.json.JSONArray
import org.json.JSONObject

/**
 * Runs, walks, hikes and rides over time on the phone, as the window answers
 * `temple/activity-history` (src/lib/companion/training.ts historyView, from src/lib/training/history.ts): totals by
 * week, month and year, the training log, best times and the biggest days, fitness, fatigue and form, heart-rate
 * zones by week and each piece of gear month by month. And the heatmap's lines (`temple/heatmap`). The phone keeps the
 * last answers for when LiferOS can't be reached.
 */

data class PeriodTotal(val from: String, val to: String, val count: Int, val days: Int, val metres: Double, val movingS: Double, val ascentM: Double, val effort: Double, val kcal: Double)

data class LogAct(val id: String, val title: String, val sport: String, val metres: Double, val movingS: Double)
data class LogDay(val day: String, val acts: List<LogAct>)
data class LogWeek(val from: String, val total: PeriodTotal, val days: List<LogDay>)

data class BestTime(val id: String, val day: String, val title: String, val seconds: Double)
data class BestRecord(val key: String, val label: String, val metres: Double, val runs: Int, val best: BestTime?, val thisYear: BestTime?, val top: List<BestTime>, val progression: List<BestTime>)

data class Biggest(val id: String, val day: String, val title: String, val value: Double)
data class SportBiggest(val sport: String, val count: Int, val metres: Double, val movingS: Double, val longest: Biggest?, val longestTime: Biggest?, val mostClimb: Biggest?, val fastest: Biggest?)

data class FitnessDay(val day: String, val load: Double, val fitness: Double, val fatigue: Double, val form: Double)
data class FitnessNow(val fitness: Double, val fatigue: Double, val form: Double, val label: String, val words: String)

data class ZoneWeek(val from: String, val seconds: List<Double>, val noHeart: Double)
data class GearMonths(val id: String, val months: List<Pair<String, Double>>, val total: Double, val wornOn: String?)

data class MovesHistory(
    val unit: String,
    /** The sport it's for (null: all of them), and the sports done. */
    val sport: String?,
    val sports: List<String>,
    val first: String?,
    val weeks: List<PeriodTotal>,
    val months: List<PeriodTotal>,
    val years: List<PeriodTotal>,
    val thisWeek: PeriodTotal?,
    val lastWeek: PeriodTotal?,
    val thisMonth: PeriodTotal?,
    val thisYear: PeriodTotal?,
    val allTime: PeriodTotal?,
    val log: List<LogWeek>,
    /** The log goes further back than it shows. */
    val more: Boolean,
    val records: List<BestRecord>,
    val biggest: List<SportBiggest>,
    val fitness: List<FitnessDay>,
    val now: FitnessNow?,
    val zoneWords: List<String>,
    val zoneEdges: List<Int>?,
    val zones: List<ZoneWeek>,
    val gear: List<GearMonths>,
) {
    companion object {
        private fun JSONObject.n(k: String) = if (has(k) && !isNull(k)) optDouble(k).takeIf { !it.isNaN() } else null
        private fun JSONArray?.objects(): List<JSONObject> = if (this == null) emptyList() else (0 until length()).mapNotNull { optJSONObject(it) }
        private fun total(o: JSONObject?): PeriodTotal? = o?.let { PeriodTotal(it.optString("from"), it.optString("to"), it.optInt("count"), it.optInt("days"), it.optDouble("metres", 0.0), it.optDouble("movingS", 0.0), it.optDouble("ascentM", 0.0), it.optDouble("effort", 0.0), it.optDouble("kcal", 0.0)) }
        private fun best(o: JSONObject?): BestTime? = o?.let { BestTime(it.optString("id"), it.optString("day"), it.optString("title"), it.optDouble("seconds")) }
        private fun biggest(o: JSONObject?, key: String): Biggest? = o?.let { Biggest(it.optString("id"), it.optString("day"), it.optString("title"), it.optDouble(key)) }

        fun of(h: JSONObject): MovesHistory {
            val totals = h.optJSONObject("totals")
            val tiles = h.optJSONObject("tiles")
            val fitness = h.optJSONObject("fitness")
            val zones = h.optJSONObject("zones")
            return MovesHistory(
                unit = if (h.optString("unit") == "mi") "mi" else "km",
                sport = h.optString("sport").takeIf { h.has("sport") && !h.isNull("sport") && it.isNotBlank() },
                sports = h.optJSONArray("sports")?.let { a -> (0 until a.length()).map { a.optString(it) } } ?: emptyList(),
                first = h.optString("first").takeIf { h.has("first") && !h.isNull("first") },
                weeks = totals?.optJSONArray("week").objects().mapNotNull(::total),
                months = totals?.optJSONArray("month").objects().mapNotNull(::total),
                years = totals?.optJSONArray("year").objects().mapNotNull(::total),
                thisWeek = total(tiles?.optJSONObject("week")),
                lastWeek = total(tiles?.optJSONObject("lastWeek")),
                thisMonth = total(tiles?.optJSONObject("month")),
                thisYear = total(tiles?.optJSONObject("year")),
                allTime = total(tiles?.optJSONObject("all")),
                log = h.optJSONArray("log").objects().map { w ->
                    LogWeek(
                        w.optString("from"),
                        total(w.optJSONObject("total")) ?: PeriodTotal(w.optString("from"), "", 0, 0, 0.0, 0.0, 0.0, 0.0, 0.0),
                        w.optJSONArray("days").objects().map { d -> LogDay(d.optString("day"), d.optJSONArray("acts").objects().map { a -> LogAct(a.optString("id"), a.optString("title"), a.optString("sport"), a.optDouble("metres", 0.0), a.optDouble("movingS", 0.0)) }) },
                    )
                },
                more = h.optBoolean("more"),
                records = h.optJSONArray("records").objects().map { r ->
                    BestRecord(r.optString("key"), r.optString("label"), r.optDouble("metres"), r.optInt("runs"), best(r.optJSONObject("best")), best(r.optJSONObject("thisYear")), r.optJSONArray("top").objects().mapNotNull(::best), r.optJSONArray("progression").objects().mapNotNull(::best))
                },
                biggest = h.optJSONArray("biggest").objects().map { s ->
                    SportBiggest(s.optString("sport"), s.optInt("count"), s.optDouble("metres", 0.0), s.optDouble("movingS", 0.0), biggest(s.optJSONObject("longest"), "metres"), biggest(s.optJSONObject("longestTime"), "seconds"), biggest(s.optJSONObject("mostClimb"), "metres"), biggest(s.optJSONObject("fastest"), "speed"))
                },
                fitness = fitness?.optJSONArray("days").objects().map { d -> FitnessDay(d.optString("day"), d.optDouble("load", 0.0), d.optDouble("fitness", 0.0), d.optDouble("fatigue", 0.0), d.optDouble("form", 0.0)) },
                now = fitness?.optJSONObject("now")?.let { n -> FitnessNow(n.optDouble("fitness"), n.optDouble("fatigue"), n.optDouble("form"), n.optString("label"), n.optString("words")) },
                zoneWords = zones?.optJSONArray("words")?.let { a -> (0 until a.length()).map { a.optString(it) } } ?: listOf("Easy", "Steady", "Moderate", "Hard", "Maximum"),
                zoneEdges = zones?.optJSONArray("edges")?.let { a -> (0 until a.length()).map { a.optInt(it) } },
                zones = zones?.optJSONArray("weeks").objects().map { w -> ZoneWeek(w.optString("from"), w.optJSONArray("seconds")?.let { a -> (0 until a.length()).map { a.optDouble(it, 0.0) } } ?: emptyList(), w.optDouble("noHeart", 0.0)) },
                gear = h.optJSONArray("gear").objects().map { g -> GearMonths(g.optString("id"), g.optJSONArray("months").objects().map { m -> m.optString("month") to m.optDouble("metres", 0.0) }, g.optDouble("total", 0.0), g.optString("wornOn").takeIf { g.has("wornOn") && !g.isNull("wornOn") }) },
            )
        }
    }
}

/** A heatmap line: the route as a polyline (5 decimals), its sport and day. */
data class HeatLine(val id: String, val sport: String, val day: String, val line: String) {
    /** (latitude, longitude) points. */
    val points: List<Pair<Double, Double>> by lazy { Polyline.decodeRoute(line) }
}

/** The others who share the heatmap: their stretches outside their privacy zones, and their names. */
data class Heatmap(val lines: List<HeatLine>, val wanted: Int, val done: Int, val loading: Boolean, val shared: List<HeatLine> = emptyList(), val sharers: List<String> = emptyList()) {
    companion object {
        fun of(h: JSONObject): Heatmap = Heatmap(
            lines = h.optJSONArray("lines")?.let { a -> (0 until a.length()).mapNotNull { a.optJSONObject(it) }.map { l -> HeatLine(l.optString("id"), l.optString("sport"), l.optString("day"), l.optString("line")) }.filter { it.line.isNotEmpty() } } ?: emptyList(),
            wanted = h.optInt("wanted"),
            done = h.optInt("done"),
            loading = h.optBoolean("loading"),
            shared = h.optJSONArray("shared")?.let { a ->
                (0 until a.length()).mapNotNull { a.optJSONObject(it) }.flatMap { s ->
                    val lines = s.optJSONArray("lines")
                    (0 until (lines?.length() ?: 0)).map { k -> HeatLine("shared", s.optString("sport"), s.optString("day"), lines!!.optString(k)) }
                }.filter { it.line.isNotEmpty() }
            } ?: emptyList(),
            sharers = h.optJSONArray("sharers")?.let { a -> (0 until a.length()).map { a.optString(it) } } ?: emptyList(),
        )
    }
}

/** The last history answer (all sports) and heatmap, kept for when LiferOS can't be reached. */
var Store.movesHistory: JSONObject?
    get() = prefs.getString("moveHistory", null)?.let { runCatching { JSONObject(it) }.getOrNull() }
    set(value) = prefs.edit().apply { if (value == null) remove("moveHistory") else putString("moveHistory", value.toString()) }.apply()

var Store.heatmap: JSONObject?
    get() = java.io.File(activityDir, "heatmap.json").takeIf { it.exists() }?.let { f -> runCatching { JSONObject(f.readText()) }.getOrNull() }
    set(value) {
        val f = java.io.File(activityDir, "heatmap.json")
        if (value == null) f.delete() else runCatching { f.writeText(value.toString()) }
    }

/** Sharing with the others in this LiferOS, as the window says it (src/lib/companion/training.ts sharingView). */
data class SharingZone(val id: String, val name: String, val radiusM: Int)
data class SharingPerson(val name: String, val crossed: Boolean, val heatmap: Boolean)
data class CrossedPath(val id: Long, val activityId: String, val line: String)
data class SharingData(
    val online: Boolean,
    val missing: Boolean,
    val crossed: Boolean,
    val heatmap: Boolean,
    val zones: List<SharingZone>,
    val radii: List<Int>,
    /** A place most activities start or end at, to hide (how many), when one was found and isn't hidden yet. */
    val homeCount: Int?,
    val others: List<SharingPerson>,
    val crossings: List<CrossedPath>,
    val problem: String?,
)
