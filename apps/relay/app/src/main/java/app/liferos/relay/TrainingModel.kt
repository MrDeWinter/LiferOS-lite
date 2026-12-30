package app.liferos.relay

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.time.Instant
import java.time.LocalDate
import java.util.UUID

/** What the Train view and a workout's screen show. */
data class TrainingUi(
    val data: TrainingData? = null,
    val loading: Boolean = false,
    val trouble: Trouble? = null,
    val library: Library.State = Library.State.Missing,
    /** The workout being done on this phone. */
    val session: Session? = null,
    val workoutOpen: Boolean = false,
    /** Adding an exercise ("add") or swapping the one on screen ("swap"), with what's typed to find one. */
    val sheet: String? = null,
    val search: String = "",
    val saving: Boolean = false,
    /** A finished workout, as LiferOS took it (or waiting on this phone). */
    val result: WorkoutResult? = null,
    /** Health Connect lets workouts go to it. */
    val healthWrite: Boolean = false,
    val screenOn: Boolean = false,
    val restSound: Boolean = true,
    /** The plate calculator, open at a weight (kg). */
    val platesAt: Double? = null,
    /** A past workout being changed on this phone. */
    val editing: EditDraft? = null,
    /** The Train view shows Progress (the week's muscles, bests over time, bodyweight). */
    val progressOpen: Boolean = false,
    /** A routine being built or changed on this phone. */
    val routine: RoutineDraft? = null,
    /** A routine change, order, starter plan or setting going to LiferOS. */
    val planBusy: Boolean = false,
    /** One of the person's own exercises being made or changed on this phone. */
    val own: OwnDraft? = null,
)

/**
 * A past workout being changed (its sets, exercises, title and notes; its day and times stay as they were), sent as
 * `workout-edit` with the copy it started from (`base`), so a change made on the computer meanwhile isn't written over.
 */
data class EditDraft(
    val id: String,
    val title: String,
    val notes: String,
    val exercises: List<RecentExercise>,
    val base: String,
    val saving: Boolean = false,
    val problem: String? = null,
)

/** What the Train view and a workout's screen can do. */
interface TrainingActions {
    fun refreshTraining()
    fun downloadLibrary()
    /** A routine (null: an empty workout to add exercises to). */
    fun startWorkout(routineId: String?)
    fun openWorkout(open: Boolean)
    fun showExercise(index: Int)
    fun adjust(field: String, by: Int)
    fun doneSet()
    fun undoSet()
    fun skipRest()
    fun moreRest(seconds: Int)
    fun trainSheet(kind: String?)
    fun trainSearch(text: String)
    fun addExercise(ref: String)
    fun swapExercise(ref: String)
    fun removeExercise(index: Int)
    /** Finishes the workout; how hard it felt (1–10, or null) gives its effort without a heart-rate strap. */
    fun finishWorkout(felt: Int? = null)
    fun discardWorkout()
    fun closeResult()
    fun screenOn(on: Boolean)
    fun restSound(on: Boolean)
    /** A cardio stretch (a run in another app): its clock starts, and it rings at the time goal. */
    fun startCardio()
    /** It ends: its time, with the distance and steps Health Connect has for it. */
    fun stopCardio()
    /** Health Connect asked again for the stretch (the other app may still have been saving it). */
    fun readCardio()
    /** The workout just finished was finished by mistake: it carries on, and LiferOS lets it go until it's finished again. */
    fun keepGoing()
    /** A recent workout deleted (with its XP, and its copy in Health Connect). */
    fun deleteWorkout(id: String)
    /** The Train view's Train or Progress. */
    fun showProgress(on: Boolean)
    /** Building a routine here: a new one (null) or one of the person's, changed, saved, deleted, put in order. */
    fun openRoutine(id: String?)
    fun closeRoutine()
    fun editRoutine(change: (RoutineDraft) -> RoutineDraft)
    fun saveRoutine()
    fun deleteRoutine(id: String)
    fun orderRoutines(ids: List<String>)
    /** An agent's suggested routine or change: taken up, or passed on ("Not now"). */
    fun acceptSuggestion(id: String)
    fun dismissSuggestion(id: String)
    /** The change an agent made to a routine itself, taken back. */
    fun undoRoutine(id: String)
    /** A starter plan's routines added after the person's own. */
    fun addStarter(planId: String)
    /** The plan's settings, kept in LiferOS for every device: on set days or in turn, kg or lb, rest between sets. */
    fun setTraining(schedule: String?, unit: String?, restSeconds: Int?)
    /** The person's own exercises: a new one (null) or one of theirs, changed, saved, deleted. */
    fun openOwn(id: String?)
    fun closeOwn()
    fun editOwn(change: (OwnDraft) -> OwnDraft)
    fun saveOwn()
    fun deleteOwn(id: String)
    /** The equipment the person has (null: a full gym). */
    fun setEquipment(have: List<String>?)
    /** The plate calculator at a weight (kg; null: the weight on the steppers, or 60 kg), or closed. */
    fun showPlates(kg: Double?)
    fun closePlates()
    /** The bar and the gym's plates (kg), kept in LiferOS for every device; null puts back the usual. */
    fun setPlates(barKg: Double?, platesKg: List<Double>?)
    /** Changing a recent workout: open it, change it, save it (or let it be). */
    fun openEdit(id: String)
    fun closeEdit()
    fun editTitle(text: String)
    fun editNotes(text: String)
    fun editAdjust(exercise: Int, set: Int, field: String, by: Int)
    fun editAddSet(exercise: Int)
    fun editRemoveSet(exercise: Int, set: Int)
    fun editRemoveExercise(exercise: Int)
    fun saveEdit()
}

/**
 * Training on the phone: the plan from LiferOS (kept for the gym with no signal),
 * this phone's own copy of RepDB (Library.kt), and the workout itself, done here whatever the signal: every change
 * kept in the store at once (Store.session), the notification and the rest's ring by WorkoutService, and the finished
 * workout sent to LiferOS, or kept in Outbox until it can be (its id is the phone's own, so it's saved once).
 */
class TrainingModel(
    private val context: Context,
    private val store: Store,
    private val scope: CoroutineScope,
    private val forgotten: (Forgotten) -> Unit,
) : TrainingActions {
    var ui by mutableStateOf(TrainingUi(data = store.training, session = store.session, screenOn = store.trainingScreenOn, restSound = store.restSound))
        private set

    init {
        scope.launch { Library.state.collect { ui = ui.copy(library = it) } }
        scope.launch(Dispatchers.IO) { Library.open(context) }
        // Rest rang, or was skipped from the notification: the screen follows.
        RestBeat.listen { scope.launch(Dispatchers.Main) { ui = ui.copy(session = store.session) } }
        // A workout that was running when the app closed carries on.
        if (store.session != null) WorkoutService.update(context)
    }

    private fun now() = System.currentTimeMillis()

    override fun refreshTraining() {
        if (!store.linked || ui.loading) return
        ui = ui.copy(loading = true)
        scope.launch(Dispatchers.IO) {
            val healthWrite = runCatching { Health.canWriteWorkouts(Health.granted(context)) }.getOrDefault(false)
            val result = runCatching {
                runCatching { Outbox.flush(store) }.onFailure { if (it is Forgotten) throw it }
                Link.ask(store, "temple", "training")?.optJSONObject("training")
            }
            withContext(Dispatchers.Main) {
                result.fold(
                    { json ->
                        if (json != null) {
                            store.keepTraining(json, now())
                            ui = ui.copy(data = trainingOf(json, now()))
                        }
                        ui = ui.copy(loading = false, trouble = null, healthWrite = healthWrite)
                    },
                    { e ->
                        if (e is Forgotten) forgotten(e)
                        ui = ui.copy(loading = false, trouble = troubleOf(store, e), healthWrite = healthWrite)
                    },
                )
            }
        }
    }

    /** Training as LiferOS just answered it with something else (an activity saved, gear changed): kept and shown. */
    fun takeTraining(json: JSONObject?) {
        if (json == null) {
            refreshTraining()
            return
        }
        store.keepTraining(json, now())
        ui = ui.copy(data = trainingOf(json, now()), trouble = null)
    }

    override fun downloadLibrary() {
        val release = ui.data?.repdb ?: return
        scope.launch(Dispatchers.IO) { Library.download(context, release) }
    }

    // ---- The workout ----------------------------------------------------------------------------------------------

    private fun keep(session: Session?) {
        store.session = session
        ui = ui.copy(session = session)
        WorkoutService.update(context)
    }

    /** An exercise as the workout has it: its name and kind from this phone's library, the person's own, or the plan. */
    private fun exerciseOf(ref: String, plan: PlanExercise?, planned: List<PlanSet>, rest: Int): SessionExercise {
        val data = ui.data
        val lib = Library.find(ref)
        val own = data?.own?.firstOrNull { it.ref == ref }
        val name = lib?.name ?: own?.name ?: plan?.name ?: words(ref.substringAfter(':'))
        val category = lib?.category ?: own?.category ?: plan?.category ?: "strength"
        val measure = lib?.measure ?: own?.measure ?: plan?.measure ?: "reps"
        val sets = planned.ifEmpty { defaultSets(measure, category) }
        // LiferOS's next target for a routine's exercise, and why (only for the plan's own sets, not a swap's).
        val suggested = plan?.let { data?.suggest?.get(it.id) }?.takeIf { planned === plan.sets }
        return SessionExercise(
            ref, name, category, measure, lib?.unilateral ?: own?.unilateral ?: false, rest, plan?.group, sets, emptyList(),
            Training.draftFor(0, sets, data?.last?.get(ref), emptyList(), measure, suggested?.sets.orEmpty()),
            suggested?.sets.orEmpty(), suggested?.reason,
        )
    }

    private fun defaultSets(measure: String, category: String): List<PlanSet> = when (measure) {
        "time" -> List(3) { PlanSet("work", seconds = if (category == "cardio") 600 else 30) }
        "distance" -> listOf(PlanSet("work", metres = 1000))
        else -> List(3) { PlanSet("work", reps = 8, repsTop = 12) }
    }

    override fun startWorkout(routineId: String?) {
        if (ui.session != null) {
            ui = ui.copy(workoutOpen = true)
            return
        }
        val data = ui.data
        val routine = data?.routines?.firstOrNull { it.id == routineId }
        val exercises = routine?.exercises?.map { exerciseOf(it.ref, it, it.sets, it.restSeconds) } ?: emptyList()
        // The last one's heart readings go now (it can't be taken up again once a new one starts).
        store.lastFinished?.let { TrackFile.delete(store, it.id) }
        keep(Session(Session.newId(), routine?.id, routine?.title ?: "Workout", now(), exercises, 0))
        ui = ui.copy(workoutOpen = true, result = null, sheet = if (exercises.isEmpty()) "add" else null, search = "")
    }

    override fun openWorkout(open: Boolean) {
        ui = ui.copy(workoutOpen = open && ui.session != null, sheet = null)
    }

    override fun showExercise(index: Int) {
        val s = ui.session ?: return
        if (index in s.exercises.indices) keep(s.copy(current = index))
    }

    private fun change(index: Int, update: (SessionExercise) -> SessionExercise) {
        val s = ui.session ?: return
        val e = s.exercises.getOrNull(index) ?: return
        keep(s.copy(exercises = s.exercises.toMutableList().also { it[index] = update(e) }))
    }

    override fun adjust(field: String, by: Int) {
        val s = ui.session ?: return
        val unit = ui.data?.unit ?: "kg"
        change(s.current) { e ->
            val d = e.draft
            e.copy(
                draft = when (field) {
                    "weight" -> d.copy(weightKg = ((d.weightKg ?: 0.0) + by * Training.stepKg(unit)).coerceAtLeast(0.0).let { Math.round(it * 100) / 100.0 }.takeIf { it > 0 })
                    "reps" -> d.copy(reps = ((d.reps ?: 0) + by).coerceIn(0, 200))
                    "seconds" -> d.copy(seconds = ((d.seconds ?: 0) + by * (if ((d.seconds ?: 0) >= 600) 60 else if ((d.seconds ?: 0) >= 120) 30 else 5)).coerceIn(5, 6 * 3600))
                    "metres" -> d.copy(metres = ((d.metres ?: 0) + by * (if ((d.metres ?: 0) >= 1000) 100 else 50)).coerceIn(10, 500_000))
                    "kind" -> d.copy(kind = when (d.kind) { "work" -> "warmup"; "warmup" -> "drop"; else -> "work" })
                    else -> d
                },
            )
        }
    }

    /**
     * Ticks the set on the steppers. In a superset (exercises sharing a group, one after another), the next exercise
     * of it comes straight away and rest comes after the round; otherwise rest starts. An exercise with all its sets
     * done hands over to the next one that isn't.
     */
    override fun doneSet() {
        val s = ui.session ?: return
        val i = s.current
        val e = s.exercises.getOrNull(i) ?: return
        val set = e.draft.copy(at = now())
        val done = e.done + set
        val after = e.copy(done = done, draft = Training.draftFor(done.size, e.planned, ui.data?.last?.get(e.ref), done, e.measure, e.suggested).let { if (it.weightKg == null && set.weightKg != null) it.copy(weightKg = set.weightKg) else it })
        val exercises = s.exercises.toMutableList().also { it[i] = after }
        // The superset this exercise is in: its members in order.
        val group = e.group?.let { g -> exercises.indices.filter { exercises[it].group == g } } ?: emptyList()
        val nextInRound = group.dropWhile { it != i }.drop(1).firstOrNull { !exercises[it].finished }
        val next = when {
            nextInRound != null -> nextInRound
            group.isNotEmpty() -> group.firstOrNull { !exercises[it].finished } ?: firstUnfinished(exercises, i)
            !after.finished -> i
            else -> firstUnfinished(exercises, i)
        }
        // No rest after cardio (a run is its own thing); its Health Connect note goes with the stretch.
        val rest = if (nextInRound != null || e.category == "cardio") 0 else e.restSeconds
        keep(s.copy(exercises = exercises, current = next, restUntil = if (rest > 0) now() + rest * 1000L else null, restTotal = rest, restRang = false, cardioFrom = null, cardioTo = null, cardioFound = null))
    }

    private fun firstUnfinished(list: List<SessionExercise>, from: Int): Int =
        (list.indices.drop(from + 1) + list.indices.take(from + 1)).firstOrNull { !list[it].finished } ?: from

    /** Takes back the set ticked last (whichever exercise it was), its values back on the steppers. */
    override fun undoSet() {
        val s = ui.session ?: return
        val (index, _) = s.exercises.withIndex().flatMap { (i, e) -> e.done.map { i to it.at } }.maxByOrNull { it.second } ?: return
        val e = s.exercises[index]
        val last = e.done.last()
        val exercises = s.exercises.toMutableList().also { it[index] = e.copy(done = e.done.dropLast(1), draft = last.copy(at = 0)) }
        keep(s.copy(exercises = exercises, current = index, restUntil = null, restTotal = 0, restRang = false))
    }

    override fun skipRest() {
        val s = ui.session ?: return
        keep(s.copy(restUntil = null, restTotal = 0, restRang = false))
    }

    override fun moreRest(seconds: Int) {
        val s = ui.session ?: return
        val base = s.restUntil?.takeIf { it > now() } ?: now()
        keep(s.copy(restUntil = base + seconds * 1000L, restTotal = s.restTotal + seconds, restRang = false))
    }

    override fun trainSheet(kind: String?) {
        ui = ui.copy(sheet = kind, search = "")
    }

    override fun trainSearch(text: String) {
        ui = ui.copy(search = text)
    }

    override fun addExercise(ref: String) {
        // Adding to a routine being built here: the computer's starting sets for it.
        val routine = ui.routine
        if (routine != null && ui.sheet == "routine-add") {
            ui = ui.copy(routine = Routines.add(routine, ref, ui.data).copy(problem = null), sheet = null, search = "")
            return
        }
        // Adding to a past workout being changed: one set to start from (its steppers are on the change screen).
        val editing = ui.editing
        if (editing != null && ui.sheet == "edit-add") {
            val lib = Library.find(ref)
            val own = ui.data?.own?.firstOrNull { it.ref == ref }
            val measure = lib?.measure ?: own?.measure ?: "reps"
            val category = lib?.category ?: own?.category ?: "strength"
            val set = when (measure) {
                "time" -> DoneSet("work", seconds = if (category == "cardio") 600 else 30)
                "distance" -> DoneSet("work", metres = 1000)
                else -> DoneSet("work", reps = 8, weightKg = ui.data?.last?.get(ref)?.sets?.lastOrNull()?.weightKg)
            }
            ui = ui.copy(editing = editing.copy(exercises = editing.exercises + RecentExercise(ref, lib?.name ?: own?.name ?: words(ref.substringAfter(':')), category, listOf(set))), sheet = null, search = "")
            return
        }
        val s = ui.session ?: return
        val e = exerciseOf(ref, null, emptyList(), ui.data?.restSeconds ?: 120)
        keep(s.copy(exercises = s.exercises + e, current = s.exercises.size))
        ui = ui.copy(sheet = null, search = "")
    }

    /** Another exercise in place of the one on screen (a machine is taken): in its place, or after it once sets are done. */
    override fun swapExercise(ref: String) {
        val s = ui.session ?: return
        val i = s.current
        val old = s.exercises.getOrNull(i) ?: return
        val left = old.planned.drop(old.done.size).ifEmpty { old.planned }
        val fresh = exerciseOf(ref, null, left, old.restSeconds).copy(group = old.group)
        val exercises = s.exercises.toMutableList()
        if (old.done.isEmpty()) exercises[i] = fresh else exercises.add(i + 1, fresh)
        keep(s.copy(exercises = exercises, current = if (old.done.isEmpty()) i else i + 1))
        ui = ui.copy(sheet = null, search = "")
    }

    override fun removeExercise(index: Int) {
        val s = ui.session ?: return
        if (s.exercises.getOrNull(index)?.done?.isNotEmpty() != false) return
        val exercises = s.exercises.filterIndexed { i, _ -> i != index }
        keep(s.copy(exercises = exercises, current = s.current.coerceAtMost((exercises.size - 1).coerceAtLeast(0))))
    }

    /** Ends the workout: to LiferOS (or waiting on this phone), to Health Connect when it may, and what it came to. */
    override fun finishWorkout(felt: Int?) {
        val s = ui.session ?: return
        if (s.exercises.all { it.done.isEmpty() }) {
            discardWorkout()
            return
        }
        val ended = now()
        val workout = s.workout(ended, LocalDate.now().toString())
        // Its clock and heart: LiferOS works out the time, heart, zones, calories and effort from these, as
        // for a run; its XP stays its sets' (src/lib/training/xp.ts).
        val beats = TrackFile.read(store, s.id).filter { it.hr != null }
        val seconds = ((ended - s.startedAt) / 1000).coerceAtLeast(1)
        workout.put(
            "activity",
            JSONObject().put("sport", "strength").put("indoor", true).put("distanceM", 0).put("movingS", seconds).put("elapsedS", seconds).put("timerS", seconds).put("splits", org.json.JSONArray()).put("splitUnit", "km").apply {
                felt?.let { put("felt", it) }
                if (beats.size >= 2) put("sensors", org.json.JSONArray().put("strap"))
            },
        )
        val args = JSONObject().put("workout", workout)
        if (beats.size >= 2) args.put("files", org.json.JSONArray().put(JSONObject().put("name", "track.json").put("type", "application/json").put("data", android.util.Base64.encodeToString(heartTrack(s.id, s.startedAt, beats).toString().toByteArray(Charsets.UTF_8), android.util.Base64.NO_WRAP))))
        val minutes = ((ended - s.startedAt) / 60_000).toInt()
        val sets = s.setsDone
        val volume = s.exercises.sumOf { e -> e.done.filter { it.kind != "warmup" }.sumOf { (it.weightKg ?: 0.0) * (it.reps ?: 0) } }.toInt()
        // Off the screen at once; it's saved (or waits) in the background. Kept a while, in case it was finished by mistake.
        store.lastFinished = s
        keep(null)
        ui = ui.copy(saving = true, result = WorkoutResult(s.title, minutes, sets, volume, null, emptyList(), waiting = false))
        scope.launch(Dispatchers.IO) {
            runCatching { Health.writeWorkout(context, s.id, s.title, Instant.ofEpochMilli(s.startedAt), Instant.ofEpochMilli(ended), beats.map { s.startedAt + Math.round(it.t * 1000) to it.hr!! }) }
            val sent = runCatching { Outbox.send(store, "temple", "workout-save", args) }
            withContext(Dispatchers.Main) {
                sent.fold(
                    { answer ->
                        answer?.optJSONObject("training")?.let { store.keepTraining(it, now()); ui = ui.copy(data = trainingOf(it, now())) }
                        val records = answer?.optJSONArray("records")?.let { a -> (0 until a.length()).mapNotNull { a.optJSONObject(it) }.map { r -> "${r.optString("name")}, ${Training.shown(r.optDouble("weightKg"), ui.data?.unit ?: "kg")} × ${r.optInt("reps")}" } } ?: emptyList()
                        ui = ui.copy(saving = false, result = ui.result?.copy(xp = answer?.optInt("xp"), records = records, waiting = answer == null))
                    },
                    { e ->
                        if (e is Forgotten) forgotten(e)
                        // Refused (not just unreachable): kept on this phone all the same, so nothing done is lost, and said in words.
                        runCatching { Outbox.hold(store, "temple", "workout-save", args) }
                        ui = ui.copy(saving = false, trouble = troubleOf(store, e), result = ui.result?.copy(waiting = true))
                    },
                )
            }
        }
    }

    // ---- Cardio in another app ----------------------------------------------------------------------------------------

    override fun startCardio() {
        val s = ui.session ?: return
        keep(s.copy(cardioSince = now(), cardioRang = false, cardioFound = null, restUntil = null, restTotal = 0, restRang = false))
    }

    override fun stopCardio() {
        val s = ui.session ?: return
        val since = s.cardioSince ?: return
        val end = now()
        val seconds = ((end - since) / 1000).toInt().coerceAtLeast(1)
        change(s.current) { e -> e.copy(draft = e.draft.copy(seconds = seconds, metres = null, steps = null)) }
        keep(ui.session!!.copy(cardioSince = null, cardioRang = false, cardioFrom = since, cardioTo = end, cardioFound = "Asking Health Connect…"))
        readCardio()
    }

    /**
     * Health Connect for the last stretch (a minute's margin each side: the other app's own start and stop are a moment
     * apart from these), into the steppers: its distance and steps, or that it has none yet.
     */
    override fun readCardio() {
        val s = ui.session ?: return
        val from = s.cardioFrom ?: return
        val to = s.cardioTo ?: return
        scope.launch(Dispatchers.IO) {
            val granted = runCatching { Health.granted(context) }.getOrDefault(emptySet())
            val kinds = Health.kindsOf(granted)
            val (metres, steps) = if ("distance" in kinds || "steps" in kinds) Health.activity(context, Instant.ofEpochMilli(from - 60_000), Instant.ofEpochMilli(to + 60_000)) else (null to null)
            withContext(Dispatchers.Main) {
                val now = ui.session ?: return@withContext
                val stepsWords = steps?.takeIf { it > 0 }?.let { " · " + "%,d".format(it) + " steps" } ?: ""
                val found = when {
                    kinds.isEmpty() -> "Health Connect isn’t connected, so put in the distance yourself."
                    metres == null || metres < 10 -> "No distance in Health Connect for this yet: your running app may still be saving it. Read again in a moment, or put it in yourself."
                    else -> "From Health Connect: " + Training.metresWords(metres.toInt()) + stepsWords
                }
                change(now.current) { e -> e.copy(draft = e.draft.copy(metres = metres?.takeIf { it >= 10 }?.toInt() ?: e.draft.metres, steps = steps?.toInt()?.takeIf { it > 0 } ?: e.draft.steps)) }
                keep(ui.session!!.copy(cardioFound = found))
            }
        }
    }

    // ---- Undoing --------------------------------------------------------------------------------------------------

    override fun keepGoing() {
        val last = store.lastFinished ?: return
        if (ui.session != null) return
        store.lastFinished = null
        keep(last.copy(restUntil = null, restTotal = 0, restRang = false))
        ui = ui.copy(result = null, workoutOpen = true, saving = false)
        takeBack(last.id)
    }

    override fun deleteWorkout(id: String) {
        ui = ui.copy(data = ui.data?.let { d -> d.copy(recent = d.recent.filter { it.id != id }) })
        takeBack(id)
    }

    /** A workout out of LiferOS (or off this phone's waiting list, if it never went) and out of Health Connect. */
    private fun takeBack(id: String) {
        scope.launch(Dispatchers.IO) {
            runCatching { Health.deleteWorkout(context, id) }
            val waited = Outbox.dropWorkout(store, id)
            val answer = if (waited) null else runCatching { Outbox.send(store, "temple", "workout-delete", JSONObject().put("id", id)) }.getOrNull()
            withContext(Dispatchers.Main) {
                answer?.optJSONObject("training")?.let { store.keepTraining(it, now()); ui = ui.copy(data = trainingOf(it, now())) }
            }
        }
    }

    override fun discardWorkout() {
        ui.session?.let { TrackFile.delete(store, it.id) }
        keep(null)
        ui = ui.copy(workoutOpen = false, sheet = null)
    }

    override fun closeResult() {
        ui = ui.copy(result = null, workoutOpen = false)
        refreshTraining()
    }

    override fun screenOn(on: Boolean) {
        store.trainingScreenOn = on
        ui = ui.copy(screenOn = on)
    }

    override fun restSound(on: Boolean) {
        store.restSound = on
        ui = ui.copy(restSound = on)
    }

    override fun showProgress(on: Boolean) {
        ui = ui.copy(progressOpen = on)
    }

    // ---- Routines built on the phone ---------------------------------------------------------------------------------

    override fun openRoutine(id: String?) {
        val r = id?.let { want -> ui.data?.routines?.firstOrNull { it.id == want } }
        if (id != null && r == null) return
        ui = ui.copy(routine = Routines.draftOf(r), sheet = if (r == null) "routine-add" else null, search = "")
    }

    override fun closeRoutine() {
        ui = ui.copy(routine = null, sheet = null)
    }

    override fun editRoutine(change: (RoutineDraft) -> RoutineDraft) {
        ui.routine?.let { ui = ui.copy(routine = change(it).copy(problem = null)) }
    }

    /**
     * Sends a change to the plan to LiferOS (the computer, or this phone's own LiferOS on the website when the computer
     * can't be reached), shown here at once (`local`). When neither can be reached it waits on this phone (Outbox) and
     * goes as soon as one answers, as workouts do; a refusal says why.
     */
    private fun askPlan(op: String, args: JSONObject, local: ((TrainingData) -> TrainingData)? = null, onDone: (ok: Boolean, problem: String?) -> Unit = { _, _ -> }) {
        local?.let { change -> ui = ui.copy(data = ui.data?.let(change)) }
        ui = ui.copy(planBusy = true)
        scope.launch(Dispatchers.IO) {
            val answer = runCatching { Outbox.send(store, "temple", op, args) }
            withContext(Dispatchers.Main) {
                answer.fold(
                    { json ->
                        if (json == null) {
                            ui = ui.copy(planBusy = false, trouble = Trouble("Your change waits on this phone and goes to LiferOS as soon as it can be reached.", Trouble.Kind.Unreachable))
                        } else {
                            json.optJSONObject("training")?.let { store.keepTraining(it, now()); ui = ui.copy(data = trainingOf(it, now())) }
                            ui = ui.copy(planBusy = false, trouble = null)
                        }
                        onDone(true, null)
                    },
                    { e ->
                        if (e is Forgotten) forgotten(e)
                        val trouble = troubleOf(store, e)
                        ui = ui.copy(planBusy = false, trouble = if (ui.routine == null && ui.own == null) trouble else ui.trouble)
                        onDone(false, e.message ?: trouble.text)
                    },
                )
            }
        }
    }

    override fun saveRoutine() {
        val d = ui.routine ?: return
        if (d.title.isBlank()) {
            ui = ui.copy(routine = d.copy(problem = "Give it a name first."))
            return
        }
        ui = ui.copy(routine = d.copy(saving = true, problem = null))
        val shown = PlanRoutine(d.id, d.title.trim(), d.days.sorted(), d.notes.trim().ifBlank { null }, d.exercises, d.hash)
        val local: (TrainingData) -> TrainingData = { data -> data.copy(routines = if (data.routines.any { it.id == d.id }) data.routines.map { if (it.id == d.id) shown else it } else data.routines + shown) }
        askPlan("routine-save", JSONObject().put("routine", d.json()).put("hash", d.hash), local) { ok, problem ->
            ui = ui.copy(routine = if (ok) null else ui.routine?.copy(saving = false, problem = problem))
        }
    }

    override fun deleteRoutine(id: String) {
        askPlan("routine-delete", JSONObject().put("id", id), { data -> data.copy(routines = data.routines.filter { it.id != id }) }) { ok, problem ->
            ui = if (ok) ui.copy(routine = null) else ui.copy(routine = ui.routine?.copy(problem = problem))
        }
    }

    override fun orderRoutines(ids: List<String>) {
        // Shown at once; LiferOS's answer brings the order it kept.
        askPlan("routine-order", JSONObject().put("ids", org.json.JSONArray(ids)), { d -> d.copy(routines = ids.mapNotNull { id -> d.routines.firstOrNull { it.id == id } }) })
    }

    // An agent's suggestion: it leaves the list at once (LiferOS's answer brings the plan as it is then); safe to send twice.
    override fun acceptSuggestion(id: String) {
        askPlan("routine-accept", JSONObject().put("id", id), { d -> d.copy(suggestions = d.suggestions.filter { it.id != id }) })
    }

    override fun dismissSuggestion(id: String) {
        askPlan("routine-dismiss", JSONObject().put("id", id), { d -> d.copy(suggestions = d.suggestions.filter { it.id != id }) })
    }

    override fun undoRoutine(id: String) {
        askPlan("routine-undo", JSONObject().put("id", id), { d -> d.copy(routines = d.routines.map { if (it.id == id) it.copy(changedBy = null) else it }) })
    }

    override fun addStarter(planId: String) {
        askPlan("routine-starter", JSONObject().put("plan", planId).put("opId", UUID.randomUUID().toString().replace("-", "").take(16)))
    }

    override fun setTraining(schedule: String?, unit: String?, restSeconds: Int?) {
        askPlan(
            "training-set",
            JSONObject().apply {
                schedule?.let { put("schedule", it) }
                unit?.let { put("unit", it) }
                restSeconds?.let { put("restSeconds", it) }
            },
            { d -> d.copy(schedule = schedule ?: d.schedule, unit = unit ?: d.unit, restSeconds = restSeconds ?: d.restSeconds) },
        )
    }

    // ---- The person's own exercises and equipment ----------------------------------------------------------------

    override fun openOwn(id: String?) {
        val o = id?.let { want -> ui.data?.own?.firstOrNull { it.id == want } }
        if (id != null && o == null) return
        ui = ui.copy(own = OwnDraft.of(o))
    }

    override fun closeOwn() {
        ui = ui.copy(own = null)
    }

    override fun editOwn(change: (OwnDraft) -> OwnDraft) {
        ui.own?.let { ui = ui.copy(own = change(it).copy(problem = null)) }
    }

    override fun saveOwn() {
        val d = ui.own ?: return
        if (d.title.isBlank()) return run { ui = ui.copy(own = d.copy(problem = "Give it a name first.")) }
        if (d.link.isNotBlank() && !Regex("^https://\\S{3,}$", RegexOption.IGNORE_CASE).matches(d.link.trim())) return run { ui = ui.copy(own = d.copy(problem = "A link needs to be a web address starting with https://.")) }
        ui = ui.copy(own = d.copy(saving = true, problem = null))
        val shown = d.shown(ui.data)
        askPlan("exercise-save", JSONObject().put("exercise", d.json()), { data -> data.copy(own = if (data.own.any { it.id == d.id }) data.own.map { if (it.id == d.id) shown else it } else data.own + shown) }) { ok, problem ->
            ui = ui.copy(own = if (ok) null else ui.own?.copy(saving = false, problem = problem))
        }
    }

    override fun deleteOwn(id: String) {
        askPlan("exercise-delete", JSONObject().put("id", id), { data -> data.copy(own = data.own.filter { it.id != id }) }) { ok, problem ->
            ui = if (ok) ui.copy(own = null) else ui.copy(own = ui.own?.copy(problem = problem))
        }
    }

    override fun setEquipment(have: List<String>?) {
        askPlan("training-set", JSONObject().put("have", have?.let { org.json.JSONArray(it) } ?: JSONObject.NULL), { d -> d.copy(have = have) })
    }

    // ---- The plate calculator -------------------------------------------------------------------------------------

    override fun showPlates(kg: Double?) {
        val current = ui.session?.let { it.exercises.getOrNull(it.current)?.draft?.weightKg }
        ui = ui.copy(platesAt = kg ?: current ?: if (ui.data?.unit == "lb") 135 / 2.2046226218 else 60.0)
    }

    override fun closePlates() {
        ui = ui.copy(platesAt = null)
    }

    /** Kept in LiferOS (the person's training settings), so the computer and every phone use the same. */
    override fun setPlates(barKg: Double?, platesKg: List<Double>?) {
        val before = ui.data?.plates ?: return
        val reset = barKg == null && platesKg == null
        val args = JSONObject().apply {
            if (reset) {
                put("barKg", JSONObject.NULL)
                put("platesKg", JSONObject.NULL)
            } else {
                barKg?.let { put("barKg", it) }
                platesKg?.let { put("platesKg", org.json.JSONArray(it)) }
            }
        }
        // Shown at once (a reset shows when LiferOS answers with the usual bar and plates).
        askPlan("training-set", args, if (reset) null else { d -> d.copy(plates = before.copy(barKg = barKg ?: before.barKg, platesKg = platesKg ?: before.platesKg, own = true)) })
    }

    // ---- Changing a past workout ------------------------------------------------------------------------------------

    override fun openEdit(id: String) {
        val w = ui.data?.recent?.firstOrNull { it.id == id } ?: return
        if (w.exercises.isEmpty()) return
        ui = ui.copy(editing = EditDraft(w.id, w.title, w.notes.orEmpty(), w.exercises, w.updatedAt))
    }

    override fun closeEdit() {
        ui = ui.copy(editing = null, sheet = null)
    }

    private fun editChange(update: (EditDraft) -> EditDraft) {
        ui.editing?.let { ui = ui.copy(editing = update(it).copy(problem = null)) }
    }

    private fun editSets(exercise: Int, update: (List<DoneSet>) -> List<DoneSet>) = editChange { d ->
        d.copy(exercises = d.exercises.mapIndexed { i, e -> if (i == exercise) e.copy(sets = update(e.sets)) else e })
    }

    override fun editTitle(text: String) = editChange { it.copy(title = text.take(80)) }
    override fun editNotes(text: String) = editChange { it.copy(notes = text.take(2000)) }

    override fun editAdjust(exercise: Int, set: Int, field: String, by: Int) {
        val unit = ui.data?.unit ?: "kg"
        editSets(exercise) { sets ->
            sets.mapIndexed { k, d ->
                if (k != set) d else when (field) {
                    "weight" -> d.copy(weightKg = ((d.weightKg ?: 0.0) + by * Training.stepKg(unit)).coerceAtLeast(0.0).let { Math.round(it * 100) / 100.0 }.takeIf { it > 0 })
                    "reps" -> d.copy(reps = ((d.reps ?: 0) + by).coerceIn(0, 200))
                    "seconds" -> d.copy(seconds = ((d.seconds ?: 0) + by * (if ((d.seconds ?: 0) >= 600) 60 else if ((d.seconds ?: 0) >= 120) 30 else 5)).coerceIn(5, 6 * 3600))
                    "metres" -> d.copy(metres = ((d.metres ?: 0) + by * (if ((d.metres ?: 0) >= 1000) 100 else 50)).coerceIn(10, 500_000))
                    "kind" -> d.copy(kind = when (d.kind) { "work" -> "warmup"; "warmup" -> "drop"; else -> "work" })
                    else -> d
                }
            }
        }
    }

    override fun editAddSet(exercise: Int) = editSets(exercise) { sets -> sets + (sets.lastOrNull()?.copy(at = 0) ?: DoneSet("work", reps = 8)) }
    override fun editRemoveSet(exercise: Int, set: Int) = editSets(exercise) { sets -> sets.filterIndexed { k, _ -> k != set } }
    override fun editRemoveExercise(exercise: Int) = editChange { d -> d.copy(exercises = d.exercises.filterIndexed { i, _ -> i != exercise }) }

    /** To LiferOS (or waiting on this phone), written over only if it's still the copy this started from. */
    override fun saveEdit() {
        val d = ui.editing ?: return
        val exercises = d.exercises.filter { it.sets.isNotEmpty() }
        if (exercises.isEmpty()) {
            ui = ui.copy(editing = d.copy(problem = "A workout needs at least one set. To take it out of LiferOS, delete it instead."))
            return
        }
        val workout = JSONObject()
            .put("id", d.id)
            .put("title", d.title.trim().ifBlank { "Workout" })
            .put("notes", d.notes.trim())
            .put(
                "exercises",
                org.json.JSONArray(
                    exercises.map { e ->
                        JSONObject().put("exercise", e.ref).put("name", e.name).put("sets", org.json.JSONArray(e.sets.map { it.json() })).apply {
                            e.category?.let { put("category", it) }
                            Library.find(e.ref)?.let { lib ->
                                if (lib.primary.isNotEmpty()) put("primary", org.json.JSONArray(lib.primary.take(8)))
                                if (lib.secondary.isNotEmpty()) put("secondary", org.json.JSONArray(lib.secondary.take(8)))
                                lib.met?.let { put("met", it) }
                            }
                        }
                    },
                ),
            )
        ui = ui.copy(editing = d.copy(saving = true, problem = null))
        scope.launch(Dispatchers.IO) {
            val sent = runCatching { Outbox.send(store, "temple", "workout-edit", JSONObject().put("workout", workout).put("baseUpdatedAt", d.base)) }
            withContext(Dispatchers.Main) {
                sent.fold(
                    { answer ->
                        // Shown as changed at once; LiferOS's answer brings its own copy (null: it waits on this phone).
                        ui = ui.copy(data = ui.data?.let { data -> data.copy(recent = data.recent.map { if (it.id == d.id) it.copy(title = d.title.trim().ifBlank { "Workout" }, notes = d.notes.trim(), exercises = exercises, sets = exercises.sumOf { e -> e.sets.count { s -> s.kind != "warmup" } }) else it }) })
                        answer?.optJSONObject("training")?.let { store.keepTraining(it, now()); ui = ui.copy(data = trainingOf(it, now())) }
                        ui = ui.copy(editing = null, trouble = if (answer == null) Trouble("Your change waits on this phone and goes to LiferOS as soon as it can.", Trouble.Kind.Unreachable) else null)
                    },
                    { e ->
                        if (e is Forgotten) forgotten(e)
                        ui = ui.copy(editing = d.copy(saving = false, problem = e.message ?: "That change couldn’t be saved."))
                    },
                )
            }
        }
    }
}

/**
 * A strength session's heart as LiferOS's track (src/lib/training/track.ts): indoors, the times and the strap's
 * readings only, each a whole number written as its change from the one before.
 */
fun heartTrack(id: String, startedAt: Long, beats: List<RecPoint>): JSONObject = JSONObject()
    .put("v", 1)
    .put("id", id)
    .put("start", Instant.ofEpochMilli(startedAt).toString())
    .put("n", beats.size)
    .put("t", Polyline.ints(beats.map { Math.round(it.t * 10) }))
    .put("hr", Polyline.ints(beats.map { (it.hr ?: -1).toLong() }))
    .put("from", JSONObject().put("hr", "strap"))
