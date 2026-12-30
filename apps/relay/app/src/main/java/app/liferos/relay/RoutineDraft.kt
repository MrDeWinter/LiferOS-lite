package app.liferos.relay

import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/**
 * A routine being built or changed on the phone: the same routine the computer's
 * routine editor makes (src/components/temple/RoutineDialog.tsx), with the same defaults and rules: every work set of
 * an exercise alike (warm-ups apart), reps or a range to grow into, a weight to start from (none: last time's), a time
 * and/or distance goal for cardio, seconds for a hold, metres for distance, rest after each set, supersets with the
 * next exercise, and how it moves on next time. Saved whole to LiferOS (`temple/routine-save`), written over only if
 * it's still the routine this phone read (`hash`).
 */
data class RoutineDraft(
    val id: String,
    val isNew: Boolean,
    val title: String,
    val days: List<Int>,
    val notes: String,
    val exercises: List<PlanExercise>,
    val hash: String,
    val saving: Boolean = false,
    val problem: String? = null,
) {
    fun json(): JSONObject = JSONObject()
        .put("id", id)
        .put("title", title.trim().ifBlank { "Routine" })
        .put("days", JSONArray(days.sorted()))
        .put("notes", notes.trim())
        .put(
            "exercises",
            JSONArray(
                exercises.map { e ->
                    JSONObject().put("id", e.id).put("exercise", e.ref).put("sets", JSONArray(e.sets.map { it.json() })).put("restSeconds", e.restSeconds).put("progression", e.progression).apply {
                        e.group?.let { put("group", it) }
                        e.stepKg?.let { put("stepKg", it) }
                        e.notes?.let { put("notes", it) }
                    }
                },
            ),
        )
}

object Routines {
    /** Rest choices, as the computer's. */
    val REST = listOf(0, 30, 60, 90, 120, 150, 180, 240, 300)
    /** How an exercise moves on next time, in the computer's words. */
    val PROGRESSIONS = listOf("double" to "Reps, then weight", "linear" to "More weight each time", "none" to "Keep it as it is")

    private fun shortId() = UUID.randomUUID().toString().replace("-", "").take(10)
    fun newId() = "routine-phone-" + shortId()

    fun draftOf(r: PlanRoutine?): RoutineDraft = if (r == null) RoutineDraft(newId(), true, "", emptyList(), "", emptyList(), "")
    else RoutineDraft(r.id, false, r.title, r.days, r.notes.orEmpty(), r.exercises, r.hash)

    /** What an exercise is counted in, from this phone's library or the person's own. */
    fun measureOf(ref: String, data: TrainingData?): Pair<String, String> {
        val lib = Library.find(ref)
        val own = data?.own?.firstOrNull { it.ref == ref }
        return (lib?.measure ?: own?.measure ?: "reps") to (lib?.category ?: own?.category ?: "strength")
    }

    /** The computer's starting sets: a cardio stretch of 30 minutes, three 30 s holds, 1,000 m, or 3 × 8–12. */
    fun defaultSets(measure: String, category: String): List<PlanSet> = when {
        category == "cardio" -> listOf(PlanSet("work", seconds = 30 * 60))
        measure == "time" -> List(3) { PlanSet("work", seconds = 30) }
        measure == "distance" -> listOf(PlanSet("work", metres = 1000))
        else -> List(3) { PlanSet("work", reps = 8, repsTop = 12) }
    }

    fun add(d: RoutineDraft, ref: String, data: TrainingData?): RoutineDraft {
        val (measure, category) = measureOf(ref, data)
        val name = Library.find(ref)?.name ?: data?.own?.firstOrNull { it.ref == ref }?.name ?: words(ref.substringAfter(':'))
        val reps = measure == "reps" && category != "cardio"
        val e = PlanExercise(shortId(), ref, name, category, measure, defaultSets(measure, category), data?.restSeconds?.takeIf { it > 0 } ?: 120, null, if (reps) "double" else "none", if (reps) 2.5 else null, null)
        return d.copy(exercises = d.exercises + e)
    }

    fun move(d: RoutineDraft, i: Int, by: Int): RoutineDraft {
        val j = i + by
        if (i !in d.exercises.indices || j !in d.exercises.indices) return d
        val list = d.exercises.toMutableList()
        val e = list.removeAt(i)
        list.add(j, e)
        return d.copy(exercises = list)
    }

    fun remove(d: RoutineDraft, i: Int) = d.copy(exercises = d.exercises.filterIndexed { k, _ -> k != i })

    /** Joins an exercise with the next one as a superset, or takes it out of one (as the computer does). */
    fun superset(d: RoutineDraft, i: Int): RoutineDraft {
        val list = d.exercises.toMutableList()
        val here = list.getOrNull(i) ?: return d
        val after = list.getOrNull(i + 1) ?: return d
        if (here.group != null && here.group == after.group) {
            list[i + 1] = after.copy(group = null)
            if (list.getOrNull(i - 1)?.group != here.group) list[i] = here.copy(group = null)
        } else {
            val group = here.group ?: "ss-${shortId()}"
            list[i] = here.copy(group = group)
            list[i + 1] = after.copy(group = group)
        }
        return d.copy(exercises = list)
    }

    fun change(d: RoutineDraft, i: Int, update: (PlanExercise) -> PlanExercise) = d.copy(exercises = d.exercises.mapIndexed { k, e -> if (k == i) update(e) else e })

    /** Every work set alike: `count` of them, the first's values changed by `patch` (warm-ups and drop sets kept). */
    fun work(e: PlanExercise, count: Int? = null, patch: (PlanSet) -> PlanSet = { it }): PlanExercise {
        val work = e.sets.filter { it.kind == "work" }
        val sample = patch(work.firstOrNull() ?: e.sets.firstOrNull()?.copy(kind = "work") ?: PlanSet("work", reps = 8))
        val n = (count ?: work.size).coerceIn(1, 12)
        return e.copy(sets = e.sets.filter { it.kind == "warmup" } + List(n) { sample } + e.sets.filter { it.kind == "drop" })
    }

    fun warmups(e: PlanExercise, n: Int): PlanExercise {
        val sample = e.sets.firstOrNull { it.kind == "work" }
        return e.copy(sets = List(n.coerceIn(0, 5)) { PlanSet("warmup", reps = maxOf(5, sample?.reps ?: 8)) } + e.sets.filter { it.kind != "warmup" })
    }
}

/**
 * One of the person's own exercises being made or changed on the phone, as the computer's own-exercise dialog does it
 * (RoutineDialog.tsx OwnExerciseDialog): its name, kind, what it's counted in, body part, main muscle, equipment, one
 * side at a time, notes and a link. Saved to LiferOS (`temple/exercise-save`, `exercise-phone-<id>` when new).
 */
data class OwnDraft(
    val id: String,
    val isNew: Boolean,
    val title: String,
    val category: String,
    val measure: String,
    val bodyPart: String?,
    val muscle: String?,
    val equipment: String?,
    val unilateral: Boolean,
    val notes: String,
    val link: String,
    val saving: Boolean = false,
    val problem: String? = null,
) {
    fun json(): JSONObject = JSONObject()
        .put("id", id)
        .put("title", title.trim())
        .put("category", category)
        .put("measure", measure)
        .put("primary", JSONArray(listOfNotNull(muscle)))
        .put("unilateral", unilateral)
        .apply {
            bodyPart?.let { put("bodyPart", it) }
            equipment?.let { put("equipment", it) }
            if (notes.isNotBlank()) put("notes", notes.trim())
            if (link.isNotBlank()) put("link", link.trim())
        }

    /** How it shows here until LiferOS answers. */
    fun shown(data: TrainingData?) = OwnExercise(
        "own:$id", title.trim(), category, measure, listOfNotNull(muscle?.let { data?.muscle(it) ?: words(it) }), equipment?.let { data?.equipmentName(it) }.orEmpty(), unilateral, notes.trim().ifBlank { null }, link.trim().ifBlank { null },
        id = id, primary = listOfNotNull(muscle), equipmentId = equipment, bodyPart = bodyPart,
    )

    companion object {
        /** The kinds and measures, in the computer's words. */
        val MEASURES = listOf("reps" to "Reps and weight", "time" to "Time", "distance" to "Distance")

        fun of(o: OwnExercise?): OwnDraft = if (o == null) OwnDraft("exercise-phone-" + UUID.randomUUID().toString().replace("-", "").take(12), true, "", "strength", "reps", null, null, null, false, "", "")
        else OwnDraft(o.id, false, o.name, o.category, o.measure, o.bodyPart, o.primary.firstOrNull(), o.equipmentId, o.unilateral, o.notes.orEmpty(), o.link.orEmpty())
    }
}
