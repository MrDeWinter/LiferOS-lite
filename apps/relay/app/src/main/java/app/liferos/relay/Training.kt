package app.liferos.relay

import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/**
 * Training as LiferOS on the computer tells it (src/lib/companion/training.ts: TrainingAnswer): the person's plan, the
 * last sets they did of each exercise, their recent workouts, the RepDB release to download for this phone's own
 * library (Library.kt), and LiferOS's plain names for RepDB's ids. Kept on the phone (Store.training) for the gym with
 * no signal. Anything missing reads as nothing, so another LiferOS version never breaks the screen.
 *
 * And the workout being done on this phone (Session): kept in the store as it changes, so closing the app or the
 * phone stopping it never loses a set, and sent to LiferOS when it's finished (the window's `workout-save`, waiting
 * in Outbox when LiferOS can't be reached; its id is made here, so one sent twice is saved once).
 */

data class PlanSet(val kind: String, val reps: Int? = null, val repsTop: Int? = null, val weightKg: Double? = null, val seconds: Int? = null, val metres: Int? = null, val rir: Int? = null)

data class PlanExercise(
    val id: String,
    val ref: String,
    val name: String?,
    val category: String?,
    val measure: String?,
    val sets: List<PlanSet>,
    val restSeconds: Int,
    val group: String?,
    val progression: String,
    val stepKg: Double?,
    val notes: String?,
)

/** `hash`: its fingerprint in LiferOS, sent back with a change made here (a routine changed elsewhere since isn't written over). */
data class PlanRoutine(val id: String, val title: String, val days: List<Int>, val notes: String?, val exercises: List<PlanExercise>, val hash: String = "", val changedBy: AgentChange? = null)

/** The last change an agent made to a routine itself (the person let it), and whether Undo can take it back. */
data class AgentChange(val by: String, val at: String, val why: String?, val undo: Boolean)

/**
 * A routine or a change to one that an agent suggested, waiting for the person's Accept or Not now: what it
 * changes in plain lines (or, for a new routine, its exercises), from LiferOS.
 */
data class RoutineSuggestion(val id: String, val title: String, val by: String, val why: String, val replacesId: String?, val replacesTitle: String?, val days: String?, val lines: List<String>)

/** A starter plan LiferOS offers (its routines are added whole). */
data class StarterPlan(val id: String, val title: String, val about: String, val schedule: String, val routines: List<String>)

/** The person's own exercise (`muscles` and `equipment` in words; `primary`, `equipmentId`, `bodyPart` as LiferOS keeps them, for changing it here). */
data class OwnExercise(
    val ref: String,
    val name: String,
    val category: String,
    val measure: String,
    val muscles: List<String>,
    val equipment: String,
    val unilateral: Boolean,
    val notes: String?,
    val link: String?,
    val id: String = ref.substringAfter(':'),
    val primary: List<String> = emptyList(),
    val equipmentId: String? = null,
    val bodyPart: String? = null,
)

/** A group of equipment (free weights, machines…) and its ids. */
data class EquipmentGroup(val id: String, val label: String, val items: List<String>)

data class LastSets(val day: String, val sets: List<PlanSet>)

/** A recent workout's exercise, whole (changing a past workout on this phone). */
data class RecentExercise(val ref: String, val name: String, val category: String?, val sets: List<DoneSet>)

data class RecentWorkout(
    val id: String,
    val day: String,
    val title: String,
    val minutes: Int,
    val sets: Int,
    val volumeKg: Int,
    val xp: Int,
    /** What a change sent from here says it started from (LiferOS writes over only that). */
    val updatedAt: String = "",
    val notes: String? = null,
    val exercises: List<RecentExercise> = emptyList(),
    /** Where it came from when it wasn't recorded here ("From Strong", "Recorded by Coach"). */
    val came: String? = null,
    /** A run, walk, hike or ride: what it came to (its page is asked for when it's opened). */
    val activity: RecentActivity? = null,
    /** When it started (ISO), for the time beside its day. */
    val startedAt: String = "",
)

/** What a list shows of a run, walk, hike or ride (src/lib/companion/training.ts PhoneActivity). */
data class RecentActivity(
    val sport: String,
    val indoor: Boolean,
    val distanceM: Double,
    val movingS: Double,
    val elapsedS: Double,
    val unit: String,
    val ascentM: Int?,
    val avgHr: Int?,
    val kcal: Int?,
    val felt: Int?,
    val effort: Int?,
    /** The route's small picture (an encoded polyline, 5 decimals). */
    val preview: String?,
    val track: Boolean,
    val gearId: String?,
)

/** Shoes or a bike, with the distance done and whether it's time to replace them. */
data class GearItem(
    val id: String,
    val title: String,
    val type: String,
    val brand: String?,
    val model: String?,
    val sports: List<String>,
    val isDefault: Boolean,
    val retired: Boolean,
    val metres: Double,
    val startM: Double?,
    val replaceAtM: Double?,
    val worn: Boolean,
    val notes: String?,
)

/** The person's weekly distance (null: none set) and this week's so far, from the sports it counts. */
data class WeekDistance(val goalKm: Double?, val sports: List<String>, val from: String, val metres: Double)

data class RepdbRelease(val release: String, val url: String, val sha256: String, val bytes: Long)

/** A routine exercise's next target and why (src/lib/training/progress.ts suggestNext), by its id in the routine. */
data class Suggested(val sets: List<PlanSet>, val reason: String, val kind: String, val basedOn: String)

/** The plate calculator's bar and the gym's plates (kg), and the plates there are to pick from. */
data class Plates(val barKg: Double, val platesKg: List<Double>, val choicesKg: List<Double>, val own: Boolean)

/** A muscle group's work sets this week against the guide (none, under, within, over). */
data class MuscleGroupView(val id: String, val label: String, val sets: Double, val mark: String, val words: String, val drawn: Boolean)

data class MuscleWeekView(val from: String, val to: String, val groups: List<MuscleGroupView>, val unknown: Int) {
    val sets: Map<String, Double> get() = groups.associate { it.id to it.sets }
}

data class BestPoint(val day: String, val max: Double, val kg: Double, val reps: Int)
data class BestSeries(val ref: String, val name: String, val sessions: Int, val points: List<BestPoint>)
data class WeightPoint(val day: String, val kg: Double, val typed: Boolean)

/** Progress as LiferOS works it out: the week's muscles, bests over time and bodyweight (the computer's numbers). */
data class TrainingProgress(
    val figure: String,
    val pictureId: String,
    val guideLow: Int,
    val guideHigh: Int,
    val week: MuscleWeekView,
    val lastWeek: MuscleWeekView,
    val bests: List<BestSeries>,
    val weight: List<WeightPoint>,
)

data class TrainingData(
    val day: String,
    val unit: String,
    val schedule: String,
    val restSeconds: Int,
    val routines: List<PlanRoutine>,
    val own: List<OwnExercise>,
    val nextId: String?,
    val doneToday: Boolean,
    val last: Map<String, LastSets>,
    val recent: List<RecentWorkout>,
    val repdb: RepdbRelease?,
    val muscles: Map<String, String>,
    val equipment: Map<String, String>,
    val parts: Map<String, String>,
    val kinds: Map<String, String>,
    val fetchedAt: Long,
    val suggest: Map<String, Suggested> = emptyMap(),
    val plates: Plates? = null,
    val progress: TrainingProgress? = null,
    val starters: List<StarterPlan> = emptyList(),
    /** The equipment the person has; null: a full gym. */
    val have: List<String>? = null,
    val equipmentGroups: List<EquipmentGroup> = emptyList(),
    /** Agents' suggestions waiting for the person (newest first). */
    val suggestions: List<RoutineSuggestion> = emptyList(),
    /** Runs, walks and rides in km or miles; the weekly distance; the person's own highest heart rate; their gear. */
    val distanceUnit: String = "km",
    val week: WeekDistance? = null,
    val maxHr: Int? = null,
    val gear: List<GearItem> = emptyList(),
    /** Sharing with the others in this LiferOS: what the person shares, their zones, who else, crossed paths. */
    val sharing: SharingData? = null,
) {
    val next: PlanRoutine? get() = routines.firstOrNull { it.id == nextId }
    fun muscle(id: String) = muscles[id] ?: words(id)
    fun equipmentName(id: String?) = if (id.isNullOrBlank()) "No equipment" else equipment[id] ?: words(id)
}

/** An id LiferOS has no word for: read as words ("lat_pulldown" → "Lat pulldown"). */
fun words(id: String): String = id.replace('_', ' ').replace('-', ' ').trim().replaceFirstChar { it.uppercase() }

private fun JSONObject.str(key: String): String? = optString(key).takeIf { has(key) && !isNull(key) && it.isNotBlank() }
private fun JSONObject.int(key: String): Int? = if (has(key) && !isNull(key)) optDouble(key).takeIf { !it.isNaN() }?.toInt() else null
private fun JSONObject.num(key: String): Double? = if (has(key) && !isNull(key)) optDouble(key).takeIf { !it.isNaN() } else null
private fun JSONObject.labels(key: String): Map<String, String> = optJSONObject(key)?.let { o -> o.keys().asSequence().associateWith { o.optString(it) } } ?: emptyMap()
private inline fun <T> JSONArray?.items(read: (JSONObject) -> T?): List<T> = if (this == null) emptyList() else (0 until length()).mapNotNull { optJSONObject(it)?.let(read) }

private fun JSONArray?.doubles(): List<Double> = if (this == null) emptyList() else (0 until length()).map { optDouble(it) }.filter { !it.isNaN() }

private fun weekOf(o: JSONObject?) = MuscleWeekView(
    o?.optString("from").orEmpty(),
    o?.optString("to").orEmpty(),
    o?.optJSONArray("groups").items { g -> MuscleGroupView(g.optString("id"), g.optString("label"), g.optDouble("sets", 0.0), g.optString("mark", "none"), g.optString("words"), g.optBoolean("drawn", true)) },
    o?.optInt("unknown") ?: 0,
)

fun planSetOf(o: JSONObject) =PlanSet(o.optString("kind", "work"), o.int("reps"), o.int("repsTop"), o.num("weightKg"), o.int("seconds"), o.int("metres"), o.int("rir"))

fun PlanSet.json(): JSONObject = JSONObject().put("kind", kind).apply {
    reps?.let { put("reps", it) }
    repsTop?.let { put("repsTop", it) }
    weightKg?.let { put("weightKg", it) }
    seconds?.let { put("seconds", it) }
    metres?.let { put("metres", it) }
    rir?.let { put("rir", it) }
}

fun trainingOf(answer: JSONObject, at: Long): TrainingData {
    val labels = answer.optJSONObject("labels") ?: JSONObject()
    val last = answer.optJSONObject("last")
    return TrainingData(
        day = answer.optString("day"),
        unit = if (answer.optString("unit") == "lb") "lb" else "kg",
        schedule = if (answer.optString("schedule") == "rotation") "rotation" else "weekly",
        restSeconds = answer.int("restSeconds") ?: 120,
        routines = answer.optJSONArray("routines").items { r ->
            PlanRoutine(
                id = r.optString("id"),
                title = r.optString("title", "Routine"),
                days = r.optJSONArray("days")?.let { d -> (0 until d.length()).map { d.optInt(it) } } ?: emptyList(),
                notes = r.str("notes"),
                hash = r.optString("hash"),
                changedBy = r.optJSONObject("changedBy")?.let { c -> AgentChange(c.optString("by", "An agent"), c.optString("at"), c.str("why"), c.optBoolean("undo")) },
                exercises = r.optJSONArray("exercises").items { e ->
                    PlanExercise(
                        id = e.optString("id"),
                        ref = e.optString("exercise"),
                        name = e.str("name"),
                        category = e.str("category"),
                        measure = e.str("measure"),
                        sets = e.optJSONArray("sets").items(::planSetOf),
                        restSeconds = e.int("restSeconds") ?: 120,
                        group = e.str("group"),
                        progression = e.optString("progression", "none"),
                        stepKg = e.num("stepKg"),
                        notes = e.str("notes"),
                    ).takeIf { it.ref.isNotBlank() }
                },
            ).takeIf { it.id.isNotBlank() }
        },
        own = answer.optJSONArray("own").items { o ->
            OwnExercise(
                o.optString("ref"), o.optString("name"), o.optString("category", "strength"), o.optString("measure", "reps"), o.optJSONArray("muscles")?.let { m -> (0 until m.length()).map { m.optString(it) } } ?: emptyList(), o.optString("equipment"), o.optBoolean("unilateral"), o.str("notes"), o.str("link"),
                id = o.str("id") ?: o.optString("ref").substringAfter(':'),
                primary = o.optJSONArray("primary")?.let { m -> (0 until m.length()).map { m.optString(it) } } ?: emptyList(),
                equipmentId = o.str("equipmentId"),
                bodyPart = o.str("bodyPart"),
            )
        },
        nextId = answer.optJSONObject("next")?.str("id"),
        doneToday = answer.optBoolean("doneToday"),
        last = last?.keys()?.asSequence()?.mapNotNull { ref -> last.optJSONObject(ref)?.let { ref to LastSets(it.optString("day"), it.optJSONArray("sets").items(::planSetOf)) } }?.toMap() ?: emptyMap(),
        recent = answer.optJSONArray("recent").items { w ->
            RecentWorkout(
                w.optString("id"), w.optString("day"), w.optString("title"), w.optInt("minutes"), w.optInt("sets"), w.optInt("volumeKg"), w.optInt("xp"),
                updatedAt = w.optString("updatedAt"),
                notes = w.str("notes"),
                came = w.str("came"),
                startedAt = w.optString("startedAt"),
                exercises = w.optJSONArray("exercises").items { e -> RecentExercise(e.optString("exercise"), e.optString("name", "Exercise"), e.str("category"), e.optJSONArray("sets").items(DoneSet::of)).takeIf { it.ref.isNotBlank() } },
                activity = w.optJSONObject("activity")?.let { a ->
                    RecentActivity(
                        a.optString("sport", "run"), a.optBoolean("indoor"), a.optDouble("distanceM", 0.0), a.optDouble("movingS", 0.0), a.optDouble("elapsedS", 0.0), if (a.optString("unit") == "mi") "mi" else "km",
                        a.int("ascentM"), a.int("avgHr"), a.int("kcal"), a.int("felt"), a.int("effort"), a.str("preview"), a.optBoolean("track"), a.str("gearId"),
                    )
                },
            )
        },
        distanceUnit = if (answer.optString("distanceUnit") == "mi") "mi" else "km",
        week = answer.optJSONObject("week")?.let { w ->
            val goal = answer.optJSONObject("weekGoal")
            WeekDistance(goal?.num("km"), w.optJSONArray("sports")?.let { a -> (0 until a.length()).map { a.optString(it) } } ?: listOf("run", "walk", "hike"), w.optString("from"), w.optDouble("metres", 0.0))
        },
        maxHr = answer.int("maxHr"),
        gear = answer.optJSONArray("gear").items { g ->
            GearItem(
                g.optString("id"), g.optString("title", "Shoes"), g.optString("type", "shoes"), g.str("brand"), g.str("model"),
                g.optJSONArray("sports")?.let { a -> (0 until a.length()).map { a.optString(it) } } ?: emptyList(),
                g.optBoolean("isDefault"), g.optBoolean("retired"), g.optDouble("metres", 0.0), g.num("startM"), g.num("replaceAtM"), g.optBoolean("worn"), g.str("notes"),
            ).takeIf { it.id.isNotBlank() }
        },
        sharing = answer.optJSONObject("sharing")?.let { s ->
            SharingData(
                online = s.optBoolean("online"),
                missing = s.optBoolean("missing"),
                crossed = s.optBoolean("crossed"),
                heatmap = s.optBoolean("heatmap"),
                zones = s.optJSONArray("zones").items { z -> SharingZone(z.optString("id"), z.optString("name", "A place"), z.optInt("radiusM", 400)).takeIf { it.id.isNotBlank() } },
                radii = s.optJSONArray("radii")?.let { a -> (0 until a.length()).map { a.optInt(it) } } ?: listOf(200, 400, 800, 1600),
                homeCount = s.optJSONObject("home")?.optInt("count"),
                others = s.optJSONArray("others").items { o -> SharingPerson(o.optString("name", "Someone"), o.optBoolean("crossed"), o.optBoolean("heatmap")) },
                crossings = s.optJSONArray("crossings").items { c -> CrossedPath(c.optLong("id"), c.optString("activityId"), c.optString("line")) },
                problem = s.str("problem"),
            )
        },
        suggest = answer.optJSONObject("suggest")?.let { o ->
            o.keys().asSequence().mapNotNull { id -> o.optJSONObject(id)?.let { s -> id to Suggested(s.optJSONArray("sets").items(::planSetOf), s.optString("reason"), s.optString("kind"), s.optString("basedOn")) } }.toMap()
        } ?: emptyMap(),
        suggestions = answer.optJSONArray("suggestions").items { s ->
            val replaces = s.optJSONObject("replaces")
            RoutineSuggestion(s.optString("id"), s.optString("title", "Routine"), s.optString("by", "An agent"), s.optString("why"), replaces?.str("id"), replaces?.str("title"), s.str("days"), s.optJSONArray("lines")?.let { a -> (0 until a.length()).map { a.optString(it) } } ?: emptyList()).takeIf { it.id.isNotBlank() }
        },
        have = if (answer.has("have") && !answer.isNull("have")) answer.optJSONArray("have")?.let { a -> (0 until a.length()).map { a.optString(it) } } else null,
        equipmentGroups = answer.optJSONArray("equipmentGroups").items { g -> EquipmentGroup(g.optString("id"), g.optString("label"), g.optJSONArray("items")?.let { a -> (0 until a.length()).map { a.optString(it) } } ?: emptyList()) },
        starters = answer.optJSONArray("starters").items { p -> StarterPlan(p.optString("id"), p.optString("title"), p.optString("about"), p.optString("schedule", "weekly"), p.optJSONArray("routines")?.let { a -> (0 until a.length()).map { a.optString(it) } } ?: emptyList()).takeIf { it.id.isNotBlank() } },
        plates = answer.optJSONObject("plates")?.let { p -> Plates(p.optDouble("barKg", 20.0), p.optJSONArray("platesKg").doubles(), p.optJSONArray("choicesKg").doubles(), p.optBoolean("own")) },
        progress = answer.optJSONObject("progress")?.let { p ->
            val guide = p.optJSONObject("guide")
            TrainingProgress(
                figure = if (p.optString("figure") == "female") "female" else "male",
                pictureId = p.optString("pictureId"),
                guideLow = guide?.optInt("low", 10) ?: 10,
                guideHigh = guide?.optInt("high", 20) ?: 20,
                week = weekOf(p.optJSONObject("week")),
                lastWeek = weekOf(p.optJSONObject("lastWeek")),
                bests = p.optJSONArray("bests").items { b -> BestSeries(b.optString("ref"), b.optString("name"), b.optInt("sessions"), b.optJSONArray("points").items { x -> BestPoint(x.optString("day"), x.optDouble("max"), x.optDouble("kg"), x.optInt("reps")) }) },
                weight = p.optJSONArray("weight").items { x -> WeightPoint(x.optString("day"), x.optDouble("kg"), x.optBoolean("typed")) },
            )
        },
        repdb = answer.optJSONObject("repdb")?.let { r -> RepdbRelease(r.optString("release"), r.optString("url"), r.optString("sha256").lowercase(), r.optLong("bytes")).takeIf { it.release.isNotBlank() && it.url.startsWith("https://") && it.sha256.length == 64 } },
        muscles = labels.labels("muscles"),
        equipment = labels.labels("equipment"),
        parts = labels.labels("parts"),
        kinds = labels.labels("kinds"),
        fetchedAt = at,
    )
}

// ---- The workout being done -------------------------------------------------------------------------------------

/** One set as done (or about to be: the session keeps what's on the steppers as `draft`). */
data class DoneSet(val kind: String, val reps: Int? = null, val weightKg: Double? = null, val seconds: Int? = null, val metres: Int? = null, val side: String? = null, val at: Long = 0, val steps: Int? = null) {
    fun json(): JSONObject = JSONObject().put("kind", kind).apply {
        reps?.let { put("reps", it) }
        weightKg?.let { put("weightKg", it) }
        seconds?.let { put("seconds", it) }
        metres?.let { put("metres", it) }
        side?.let { put("side", it) }
        steps?.let { put("steps", it) }
        if (at > 0) put("at", java.time.Instant.ofEpochMilli(at).toString())
    }

    companion object {
        /** From the session's own copy (`atMs`) or LiferOS's (`at`, ISO), so a changed workout keeps when each set was done. */
        fun of(o: JSONObject) = DoneSet(
            o.optString("kind", "work"), o.int("reps"), o.num("weightKg"), o.int("seconds"), o.int("metres"), o.str("side"),
            o.optLong("atMs").takeIf { it > 0 } ?: o.str("at")?.let { runCatching { java.time.Instant.parse(it).toEpochMilli() }.getOrNull() } ?: 0,
            o.int("steps"),
        )
    }
}

data class SessionExercise(
    val ref: String,
    val name: String,
    val category: String,
    /** reps, time or distance. */
    val measure: String,
    val unilateral: Boolean,
    val restSeconds: Int,
    val group: String?,
    /** What the routine planned (its sets), for "set 2 of 4" and what to fill in. */
    val planned: List<PlanSet>,
    val done: List<DoneSet>,
    /** What's on the steppers for the next set. */
    val draft: DoneSet,
    /** LiferOS's next target for it (the routine's progression), and why, in plain words. */
    val suggested: List<PlanSet> = emptyList(),
    val why: String? = null,
) {
    val workDone: Int get() = done.count { it.kind != "warmup" }
    val plannedSets: Int get() = planned.size.coerceAtLeast(1)
    val finished: Boolean get() = done.size >= plannedSets

    fun json(): JSONObject = JSONObject()
        .put("ref", ref).put("name", name).put("category", category).put("measure", measure).put("unilateral", unilateral)
        .put("restSeconds", restSeconds).put("group", group ?: JSONObject.NULL)
        .put("planned", JSONArray(planned.map { it.json() }))
        .put("done", JSONArray(done.map { it.json().put("atMs", it.at) }))
        .put("draft", draft.json())
        .put("suggested", JSONArray(suggested.map { it.json() }))
        .put("why", why ?: JSONObject.NULL)

    companion object {
        fun of(o: JSONObject) = SessionExercise(
            o.optString("ref"), o.optString("name"), o.optString("category", "strength"), o.optString("measure", "reps"), o.optBoolean("unilateral"),
            o.optInt("restSeconds", 120), o.str("group"),
            o.optJSONArray("planned").items(::planSetOf), o.optJSONArray("done").items(DoneSet::of), o.optJSONObject("draft")?.let(DoneSet::of) ?: DoneSet("work"),
            o.optJSONArray("suggested").items(::planSetOf), o.str("why"),
        )
    }
}

data class Session(
    /** workout-phone-<random>: the phone's own id, so LiferOS saves it once however often it's sent. */
    val id: String,
    val routineId: String?,
    val title: String,
    val startedAt: Long,
    val exercises: List<SessionExercise>,
    /** The exercise on screen. */
    val current: Int,
    /** Resting until (ms), and after which exercise. */
    val restUntil: Long? = null,
    val restTotal: Int = 0,
    /** Rest's over and the person hasn't moved on yet (the notification said so). */
    val restRang: Boolean = false,
    /** A cardio stretch going since (ms): timed here, done in another app (a running app) if the person likes. */
    val cardioSince: Long? = null,
    /** Its time goal was reached (it rang). */
    val cardioRang: Boolean = false,
    /** The last stretch's start and end, to read Health Connect for it again. */
    val cardioFrom: Long? = null,
    val cardioTo: Long? = null,
    /** What Health Connect had for that stretch, in words (or that it had nothing yet). */
    val cardioFound: String? = null,
) {
    val setsDone: Int get() = exercises.sumOf { it.workDone }

    fun json(): JSONObject = JSONObject()
        .put("id", id).put("routineId", routineId ?: JSONObject.NULL).put("title", title).put("startedAt", startedAt)
        .put("exercises", JSONArray(exercises.map { it.json() })).put("current", current)
        .put("restUntil", restUntil ?: JSONObject.NULL).put("restTotal", restTotal).put("restRang", restRang)
        .put("cardioSince", cardioSince ?: JSONObject.NULL).put("cardioRang", cardioRang).put("cardioFrom", cardioFrom ?: JSONObject.NULL).put("cardioTo", cardioTo ?: JSONObject.NULL).put("cardioFound", cardioFound ?: JSONObject.NULL)

    /** The finished workout as LiferOS saves it (src/lib/training/workout.ts). */
    fun workout(endedAt: Long, day: String): JSONObject = JSONObject()
        .put("id", id)
        .put("day", day)
        .put("title", title)
        .put("startedAt", java.time.Instant.ofEpochMilli(startedAt).toString())
        .put("endedAt", java.time.Instant.ofEpochMilli(endedAt).toString())
        .apply { routineId?.let { put("routineId", it) } }
        .put(
            "exercises",
            JSONArray(
                exercises.filter { it.done.isNotEmpty() }.map { e ->
                    JSONObject().put("exercise", e.ref).put("name", e.name).put("category", e.category).put("sets", JSONArray(e.done.map { it.json() })).apply {
                        e.group?.let { put("group", it) }
                        // The muscles it works and its MET, as this phone's library has them (LiferOS's weekly muscle map and calories).
                        Library.find(e.ref)?.let { lib ->
                            if (lib.primary.isNotEmpty()) put("primary", JSONArray(lib.primary.take(8)))
                            if (lib.secondary.isNotEmpty()) put("secondary", JSONArray(lib.secondary.take(8)))
                            lib.met?.let { put("met", it) }
                        }
                    }
                },
            ),
        )

    companion object {
        fun of(o: JSONObject) = Session(
            o.optString("id"), o.str("routineId"), o.optString("title", "Workout"), o.optLong("startedAt"),
            o.optJSONArray("exercises").items(SessionExercise::of), o.optInt("current"),
            if (o.isNull("restUntil")) null else o.optLong("restUntil").takeIf { it > 0 }, o.optInt("restTotal"), o.optBoolean("restRang"),
            if (o.isNull("cardioSince")) null else o.optLong("cardioSince").takeIf { it > 0 }, o.optBoolean("cardioRang"),
            if (o.isNull("cardioFrom")) null else o.optLong("cardioFrom").takeIf { it > 0 }, if (o.isNull("cardioTo")) null else o.optLong("cardioTo").takeIf { it > 0 }, o.str("cardioFound"),
        )

        fun newId() = "workout-phone-" + UUID.randomUUID().toString().replace("-", "").take(20)
    }
}

/** What a workout came to, once LiferOS took it (or that it waits on this phone). */
data class WorkoutResult(val title: String, val minutes: Int, val sets: Int, val volumeKg: Int, val xp: Int?, val records: List<String>, val waiting: Boolean)

object Training {
    /** The weight steps on the steppers: 2.5 kg, or 5 lb. */
    fun stepKg(unit: String) = if (unit == "lb") 5 / 2.2046226218 else 2.5

    fun shown(kg: Double, unit: String): String {
        val n = if (unit == "lb") Math.round(kg * 2.2046226218 * 2) / 2.0 else Math.round(kg * 4) / 4.0
        return (if (n % 1.0 == 0.0) n.toLong().toString() else n.toString()) + " " + unit
    }

    /** A set in a few words: "60 kg × 8", "45 s", "1,000 m", "× 12". */
    fun setWords(s: DoneSet, unit: String): String = when {
        s.seconds != null || s.metres != null -> listOfNotNull(s.seconds?.let(::secondsWords), s.metres?.let(::metresWords), s.steps?.let { "${"%,d".format(it)} steps" }).joinToString(" · ")
        s.weightKg != null && s.weightKg > 0 -> "${shown(s.weightKg, unit)} × ${s.reps ?: 0}"
        else -> "× ${s.reps ?: 0}"
    }

    fun planWords(s: PlanSet, unit: String): String = when {
        s.seconds != null || s.metres != null -> listOfNotNull(s.seconds?.let(::secondsWords), s.metres?.let(::metresWords)).joinToString(" · ")
        s.reps != null && s.repsTop != null -> "${s.reps}–${s.repsTop} reps"
        s.reps != null -> "${s.reps} reps"
        else -> "as many as you can"
    }.let { if (s.weightKg != null && s.weightKg > 0) "$it at ${shown(s.weightKg, unit)}" else it }

    fun metresWords(metres: Int): String {
        if (metres < 1000) return "$metres m"
        val km = Math.round(metres / 100.0) / 10.0
        return (if (km % 1.0 == 0.0) km.toLong().toString() else km.toString()) + " km"
    }

    fun secondsWords(seconds: Int): String = if (seconds < 60) "$seconds s" else if (seconds % 60 == 0) "${seconds / 60} min" else "${seconds / 60} min ${seconds % 60} s"

    /**
     * The steppers for the next set: LiferOS's next target for it (the routine's progression: more weight, a rep more,
     * or a lighter session, each with its reason), else the same set last time (its weight and reps, so progress is
     * from where the person was), else the routine's plan (the bottom of its range, its weight), else what was just done.
     */
    fun draftFor(index: Int, planned: List<PlanSet>, last: LastSets?, done: List<DoneSet>, measure: String, suggested: List<PlanSet> = emptyList()): DoneSet {
        val plan = planned.getOrNull(index) ?: planned.lastOrNull()
        val kind = plan?.kind ?: "work"
        val nth = planned.take(index).count { it.kind == kind }
        val target = suggested.filter { it.kind == kind }.let { same -> same.getOrNull(nth) ?: same.lastOrNull() }
        val before = last?.sets?.filter { it.kind == kind }?.let { same -> same.getOrNull(nth) ?: same.lastOrNull() }
        val previous = done.lastOrNull { it.kind == kind } ?: done.lastOrNull()
        return when (measure) {
            "time" -> DoneSet(kind, seconds = target?.seconds ?: before?.seconds ?: plan?.seconds ?: previous?.seconds ?: 30)
            "distance" -> DoneSet(kind, metres = before?.metres ?: plan?.metres ?: previous?.metres ?: 1000)
            else -> DoneSet(kind, reps = target?.reps ?: before?.reps ?: plan?.reps ?: previous?.reps ?: 10, weightKg = target?.weightKg ?: before?.weightKg ?: plan?.weightKg ?: previous?.weightKg)
        }
    }

    /** Plates on each side of the bar for a weight (the heaviest that fit first; the nearest under it when not exact). */
    data class PlateLoad(val side: List<Double>, val madeKg: Double, val exact: Boolean, val belowBar: Boolean)

    fun plates(totalKg: Double, barKg: Double, platesKg: List<Double>): PlateLoad {
        if (totalKg < barKg - 0.01) return PlateLoad(emptyList(), barKg, false, true)
        var left = (totalKg - barKg) / 2
        val side = mutableListOf<Double>()
        for (p in platesKg.sortedDescending()) {
            while (left >= p - 0.005 && side.size < 40) {
                side += p
                left -= p
            }
        }
        val made = Math.round((barKg + side.sum() * 2) * 1000) / 1000.0
        return PlateLoad(side, made, Math.abs(made - totalKg) < 0.02, false)
    }

    /** A plate's size in the person's unit: "20", "2.5", "1.25". */
    fun plateText(kg: Double, unit: String): String {
        val n = if (unit == "lb") Math.round(kg * 2.2046226218 * 100) / 100.0 else Math.round(kg * 100) / 100.0
        return if (n % 1.0 == 0.0) n.toLong().toString() else n.toString()
    }

    /** The same in words: "Each side: 20 + 2.5 kg.", or the nearest the plates can make. */
    fun plateWords(kg: Double, gym: Plates, unit: String): Pair<PlateLoad, String> {
        val load = plates(kg, gym.barKg, gym.platesKg)
        val line = when {
            load.belowBar -> "That’s less than the bar (${shown(gym.barKg, unit)})."
            load.side.isEmpty() -> "The bar alone (${shown(gym.barKg, unit)})."
            else -> "Each side: ${load.side.joinToString(" + ") { plateText(it, unit) }} $unit." + if (load.exact) "" else " That makes ${shown(load.madeKg, unit)}, the nearest your plates can make."
        }
        return load to line
    }
}
