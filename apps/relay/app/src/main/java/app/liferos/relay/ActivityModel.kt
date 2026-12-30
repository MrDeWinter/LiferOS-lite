package app.liferos.relay

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.hardware.Sensor
import android.hardware.SensorManager
import android.os.Build
import android.util.Base64
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.util.UUID

/** What the activity screens show (the recording's own numbers come from Live.view). */
data class MovesUi(
    /** The recording screen is open (setting one up, or one going). */
    val open: Boolean = false,
    /** Setting up: the sport and whether it's indoors. */
    val sport: String = "walk",
    val indoor: Boolean = false,
    /** After Finish: how it felt, the gear, its title and notes, then Save. */
    val finishing: FinishDraft? = null,
    val saving: Boolean = false,
    /** An activity's page open (from LiferOS, or the phone's own numbers while it waits). */
    val page: ActivityPage? = null,
    val pageLoading: Boolean = false,
    val problem: String? = null,
    /** Shoes or a bike being added or changed. */
    val gear: GearDraft? = null,
    /** The Bluetooth sensors sheet, and what a search found. */
    val sensorsOpen: Boolean = false,
    val searching: Boolean = false,
    val found: List<PairedSensor> = emptyList(),
    val paired: List<PairedSensor> = emptyList(),
    val autoPause: Boolean = true,
    val spoken: Boolean = false,
    val buzz: Boolean = true,
    val screenOn: Boolean = false,
    /** Runs other apps save in Health Connect come to LiferOS too. */
    val fromHealth: Boolean = true,
    /** What this phone has: a barometer (altitude), a step sensor (cadence), and what the person allowed. */
    val barometer: Boolean = false,
    val stepSensor: Boolean = false,
    val canLocate: Boolean = false,
    val canCount: Boolean = false,
    val canBluetooth: Boolean = false,
    /** The weekly distance being set. */
    val goalOpen: Boolean = false,
    /** History: open, on which tab (totals, log, records, fitness, map), for one sport or all. */
    val historyOpen: Boolean = false,
    val historyTab: String = "totals",
    val history: MovesHistory? = null,
    val historySport: String? = null,
    val historyWeeks: Int = 8,
    val historyLoading: Boolean = false,
    val historyProblem: String? = null,
    /** The heatmap's lines, and whether LiferOS is still reading routes for it. */
    val heat: Heatmap? = null,
    val heatLoading: Boolean = false,
    /** Sharing being changed, and why it couldn't be. */
    val sharingBusy: Boolean = false,
    val sharingProblem: String? = null,
)

data class FinishDraft(val title: String, val felt: Int?, val gearId: String?, val notes: String)

data class GearDraft(val id: String, val title: String, val type: String, val brand: String, val model: String, val sports: List<String>, val isDefault: Boolean, val startKm: String, val replaceKm: String, val retired: Boolean, val notes: String, val isNew: Boolean, val problem: String? = null)

/** An activity's page (src/lib/training/activityView.ts ActivityView), as the phone draws it. */
data class ActivityPage(
    val id: String,
    val title: String,
    val day: String,
    val startedAt: String,
    val notes: String?,
    val sport: String,
    val unit: String,
    val s: JSONObject,
    val samples: List<Sample>,
    /** The route as (latitude, longitude), with each point's distance. */
    val route: List<Pair<Double, Double>>,
    val routeDist: List<Double>,
    val zones: List<Zone>,
    val bests: List<Best>,
    val gear: Pair<String, Double>?,
    /** The phone's own numbers: LiferOS hasn't worked it out yet (it waits on the phone). */
    val waiting: Boolean = false,
    val xp: Int? = null,
    val newBests: List<String> = emptyList(),
    val trackMissing: Boolean = false,
    /** What it learned from the world, in LiferOS's words: weather, surface, ways, the ground's height used. */
    val world: World? = null,
    /** A strength session's exercises with their sets in words, the sets done and the weight lifted. */
    val sets: List<Pair<String, String>> = emptyList(),
    val setsDone: Int = 0,
    val volume: String? = null,
) {
    data class World(val weather: String?, val surface: String?, val ways: String?, val ground: Boolean, val credit: String)
    data class Sample(val d: Double, val t: Double, val pace: Double?, val speed: Double?, val gap: Double?, val alt: Double?, val hr: Int?, val cad: Int?, val pw: Int?, val grade: Double?)
    data class Zone(val from: Int, val words: String, val seconds: Int)
    data class Best(val key: String, val label: String, val seconds: Double, val best: Boolean)
    data class Split(val n: Int, val m: Double, val s: Double, val moving: Double, val gap: Double?, val up: Int?, val down: Int?, val hr: Int?, val cad: Int?, val pw: Int?)

    fun num(key: String): Double? = if (s.has(key) && !s.isNull(key)) s.optDouble(key).takeIf { !it.isNaN() } else null
    val splits: List<Split>
        get() = s.optJSONArray("splits").let { a ->
            if (a == null) emptyList() else (0 until a.length()).mapNotNull { a.optJSONObject(it) }.map { x ->
                fun n(k: String) = if (x.has(k) && !x.isNull(k)) x.optDouble(k).takeIf { !it.isNaN() } else null
                Split(x.optInt("n"), x.optDouble("m"), x.optDouble("s"), x.optDouble("moving"), n("gap"), n("up")?.toInt(), n("down")?.toInt(), n("hr")?.toInt(), n("cad")?.toInt(), n("pw")?.toInt())
            }
        }
    val laps: List<Split>
        get() = s.optJSONArray("laps").let { a ->
            if (a == null) emptyList() else (0 until a.length()).mapNotNull { a.optJSONObject(it) }.map { x -> Split(x.optInt("n"), x.optDouble("m"), x.optDouble("s"), x.optDouble("moving"), null, null, null, x.optInt("hr").takeIf { it > 0 }, x.optInt("cad").takeIf { it > 0 }, null) }
        }
    val sensors: List<String> get() = s.optJSONArray("sensors")?.let { a -> (0 until a.length()).map { a.optString(it) } } ?: emptyList()

    companion object {
        fun of(o: JSONObject, waiting: Boolean = false, xp: Int? = null, newBests: List<String> = emptyList()): ActivityPage? {
            val s = o.optJSONObject("summary") ?: return null
            fun JSONObject.n(k: String) = if (has(k) && !isNull(k)) optDouble(k).takeIf { !it.isNaN() } else null
            val route = o.optJSONObject("route")
            val coords = route?.optJSONArray("coords")
            return ActivityPage(
                id = o.optString("id"),
                title = o.optString("title", "Activity"),
                day = o.optString("day"),
                startedAt = o.optString("startedAt"),
                notes = o.optString("notes").takeIf { o.has("notes") && it.isNotBlank() },
                sport = o.optString("sport", s.optString("sport", "run")),
                unit = if (o.optString("unit") == "mi") "mi" else "km",
                s = s,
                samples = o.optJSONArray("samples")?.let { a -> (0 until a.length()).mapNotNull { a.optJSONObject(it) }.map { x -> Sample(x.optDouble("d"), x.optDouble("t"), x.n("pace"), x.n("speed"), x.n("gap"), x.n("alt"), x.n("hr")?.toInt(), x.n("cad")?.toInt(), x.n("pw")?.toInt(), x.n("grade")) } } ?: emptyList(),
                route = coords?.let { a -> (0 until a.length()).mapNotNull { a.optJSONArray(it) }.map { p -> p.optDouble(1) to p.optDouble(0) } } ?: emptyList(),
                routeDist = route?.optJSONArray("dist")?.let { a -> (0 until a.length()).map { a.optDouble(it) } } ?: emptyList(),
                zones = o.optJSONArray("zones")?.let { a -> (0 until a.length()).mapNotNull { a.optJSONObject(it) }.map { z -> Zone(z.optInt("from"), z.optString("words"), z.optInt("seconds")) } } ?: emptyList(),
                bests = o.optJSONArray("bests")?.let { a -> (0 until a.length()).mapNotNull { a.optJSONObject(it) }.map { b -> Best(b.optString("key"), b.optString("label"), b.optDouble("seconds"), b.optBoolean("best")) } } ?: emptyList(),
                gear = o.optJSONObject("gear")?.let { g -> g.optString("title") to g.optDouble("metres") },
                waiting = waiting,
                xp = xp,
                newBests = newBests,
                trackMissing = o.optBoolean("trackMissing"),
                world = o.optJSONObject("world")?.let { w -> World(w.optString("weather").ifBlank { null }, w.optString("surface").ifBlank { null }, w.optString("ways").ifBlank { null }, w.optBoolean("ground"), w.optString("credit")) },
                sets = o.optJSONObject("strength")?.optJSONArray("exercises")?.let { a -> (0 until a.length()).mapNotNull { a.optJSONObject(it) }.map { e -> e.optString("name") to e.optString("sets") } } ?: emptyList(),
                setsDone = o.optJSONObject("strength")?.optInt("sets") ?: 0,
                volume = o.optJSONObject("strength")?.optString("lifted")?.ifBlank { null },
            )
        }
    }
}

/** What the activity screens can do. */
interface MoveActions {
    fun openRecorder(sport: String?)
    fun closeRecorder()
    fun chooseSport(sport: String)
    fun chooseIndoor(indoor: Boolean)
    fun startRecording()
    fun pauseRecording()
    fun resumeRecording()
    fun lap()
    fun finishRecording()
    /** Finished by mistake: it goes on (the time since Finish counts as a pause). */
    fun keepRecording()
    fun discardRecording()
    fun editFinish(change: (FinishDraft) -> FinishDraft)
    fun saveRecording()
    fun openActivity(id: String)
    fun closeActivity()
    fun refreshActivity()
    fun deleteActivity(id: String)
    fun openGear(id: String?)
    fun editGear(change: (GearDraft) -> GearDraft)
    fun saveGear()
    fun closeGear()
    fun deleteGear(id: String)
    fun openSensors(open: Boolean)
    fun searchSensors()
    fun pairSensor(s: PairedSensor)
    fun forgetSensor(address: String)
    fun moveSetting(key: String, on: Boolean)
    fun openGoal(open: Boolean)
    /** The weekly distance (km; null takes it away) and the sports it counts. */
    fun setWeekGoal(km: Double?, sports: List<String>)
    fun setDistanceUnit(unit: String)
    /** Android's own questions: location, the step sensor, notifications, Bluetooth. */
    fun askPermissions()
    /** History: totals, the log, records, fitness and the heatmap. */
    fun openHistory(open: Boolean)
    fun historyTab(tab: String)
    /** One sport's history, or all (null). */
    fun historySport(sport: String?)
    /** The log further back. */
    fun moreHistory()
    fun refreshHistory()
    /** Sharing: switched on or off, a zone added, resized or taken away (as `temple/sharing-set` takes it). */
    fun shareSet(change: JSONObject)
    /** A privacy zone round where the phone is now. */
    fun hideHere()
}

/**
 * Runs, walks, hikes and rides on the phone: setting one up and recording it (the
 * work is ActivityService's), then how it felt, the gear and Save: to LiferOS with its track (`temple/activity-save`,
 * the phone's own id, so it's saved once), waiting on the phone when LiferOS can't be reached (Outbox), and to Health
 * Connect. Its page comes back from LiferOS (worked out from the track there); until then the phone's own numbers.
 */
class ActivityModel(
    private val context: Context,
    private val store: Store,
    private val scope: CoroutineScope,
    private val forgotten: (Forgotten) -> Unit,
    /** Asks Android for permissions, then carries on. */
    private val ask: (Array<String>, () -> Unit) -> Unit,
    /** Training's plan is asked for again (an activity or gear changed it). */
    private val trainingChanged: (JSONObject?) -> Unit,
) : MoveActions {
    var ui by mutableStateOf(MovesUi())
        private set
    private var stopSearch: (() -> Unit)? = null

    init {
        val sm = context.getSystemService(SensorManager::class.java)
        ui = ui.copy(
            sport = store.lastSport,
            indoor = Sports.timed(store.lastSport),
            autoPause = store.autoPause,
            spoken = store.spokenSplits,
            buzz = store.splitBuzz,
            screenOn = store.moveScreenOn,
            fromHealth = store.healthActivities,
            paired = store.sensors,
            barometer = sm?.getDefaultSensor(Sensor.TYPE_PRESSURE) != null,
            stepSensor = sm?.getDefaultSensor(Sensor.TYPE_STEP_DETECTOR) != null,
        )
        permissionsChanged()
        // One that was recording when the app closed carries on; one finished but not saved waits for Save.
        store.recording?.let { r ->
            if (r.state == "finished") {
                ui = ui.copy(open = true, finishing = draftFor(r))
                // Finished but not saved when the app closed: its numbers again, from its points.
                if (Live.view.value.recording == null) {
                    val unit = store.training?.distanceUnit ?: "km"
                    val s = LiveStats.replay(store, r, unit)
                    Live.view.value = LiveView(recording = r, timer = r.timerAt(r.finishedAt), elapsed = (r.finishedAt - r.startedAt) / 1000.0, distance = s.distance, moving = s.moving, paceAvg = s.paceAverage(), ascent = s.ascent, route = s.route.toList(), splits = s.splits.toList(), steps = r.steps, unit = unit)
                }
            }
            else {
                ui = ui.copy(open = true, sport = r.sport, indoor = r.indoor)
                ActivityService.update(context)
            }
        }
    }

    private fun allowed(permission: String) = context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

    fun permissionsChanged() {
        ui = ui.copy(
            canLocate = allowed(Manifest.permission.ACCESS_FINE_LOCATION),
            canCount = Build.VERSION.SDK_INT < 29 || allowed(Manifest.permission.ACTIVITY_RECOGNITION),
            canBluetooth = Sensors.allowed(context),
        )
    }

    override fun askPermissions() = askThen {
        // Allowed now: GPS starts finding itself on the set-up screen (refused, nothing more is asked by itself).
        if (ui.open && store.recording?.started != true && allowed(Manifest.permission.ACCESS_FINE_LOCATION)) ready()
    }

    private fun askThen(then: () -> Unit) {
        val wanted = mutableListOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
        if (Build.VERSION.SDK_INT >= 29) wanted += Manifest.permission.ACTIVITY_RECOGNITION
        if (Build.VERSION.SDK_INT >= 33) wanted += Manifest.permission.POST_NOTIFICATIONS
        ask(wanted.toTypedArray()) {
            permissionsChanged()
            then()
        }
    }

    // ---- Recording ----------------------------------------------------------------------------------------------------

    override fun openRecorder(sport: String?) {
        if (store.recording != null) {
            ui = ui.copy(open = true)
            return
        }
        // Strength is the set-by-set workout, never this recorder.
        val s = (sport ?: store.lastSport).takeIf { it != "strength" } ?: "walk"
        ui = ui.copy(open = true, sport = s, indoor = indoorFor(s), problem = null)
        ready()
    }

    /** On the clock it's always indoors (no GPS); coming back from one, outdoors again. */
    private fun indoorFor(sport: String) = if (Sports.timed(sport)) true else if (Sports.timed(ui.sport)) false else ui.indoor

    /** Finding GPS while the person gets ready (the service starts at once, so Start begins with a fix). */
    private fun ready() {
        if (!ui.indoor && !allowed(Manifest.permission.ACCESS_FINE_LOCATION)) {
            askThen { if (allowed(Manifest.permission.ACCESS_FINE_LOCATION)) ready() }
            return
        }
        val r = store.recording
        if (r != null && r.started) return
        store.recording = Recording(r?.id ?: Recording.newId(), ui.sport, ui.indoor, "ready", autoPause = store.autoPause && !ui.indoor)
        ActivityService.update(context)
    }

    override fun closeRecorder() {
        val r = store.recording
        // Not started: nothing is kept and GPS stops.
        if (r != null && !r.started) {
            store.recording = null
            ActivityService.update(context)
        }
        ui = ui.copy(open = false)
    }

    override fun chooseSport(sport: String) {
        if (store.recording?.started == true) return
        store.lastSport = sport
        // The Train view's card picks strength too (it opens the set-by-set workout); the recorder never records it.
        if (sport == "strength") {
            ui = ui.copy(sport = sport)
            return
        }
        val indoor = indoorFor(sport)
        val moved = indoor != ui.indoor
        ui = ui.copy(sport = sport, indoor = indoor)
        // Indoors or out changed (a run to yoga): GPS starts or stops for the one being set up.
        if (moved && ui.open) ready() else store.recording?.let { store.recording = it.copy(sport = sport) }
    }

    override fun chooseIndoor(indoor: Boolean) {
        if (store.recording?.started == true) return
        ui = ui.copy(indoor = indoor)
        ready()
    }

    override fun startRecording() {
        if (!ui.indoor && !allowed(Manifest.permission.ACCESS_FINE_LOCATION)) {
            askPermissions()
            return
        }
        val r = store.recording ?: Recording(Recording.newId(), ui.sport, ui.indoor, "ready", autoPause = store.autoPause && !ui.indoor)
        if (r.started) return
        TrackFile.delete(store, r.id)
        store.recording = r.copy(sport = ui.sport, indoor = ui.indoor, state = "going", startedAt = System.currentTimeMillis(), autoPause = store.autoPause && !ui.indoor)
        store.lastSport = ui.sport
        ActivityService.update(context)
    }

    override fun pauseRecording() = ActivityService.send(context, ActivityService.PAUSE)

    override fun resumeRecording() = ActivityService.send(context, ActivityService.RESUME)

    override fun lap() = ActivityService.send(context, ActivityService.LAP)

    override fun finishRecording() {
        val r = store.recording ?: return
        if (!r.started) return
        val now = System.currentTimeMillis()
        val at = (now - r.startedAt) / 1000.0
        val steps = Live.view.value.steps
        val done = r.copy(state = "finished", finishedAt = now, pauses = r.pauses.map { (a, b) -> if (b == null) a to at else a to b }, steps = steps)
        store.recording = done
        ActivityService.update(context)
        ui = ui.copy(finishing = draftFor(done))
    }

    override fun keepRecording() {
        val r = store.recording ?: return
        if (r.state != "finished") return
        // The time since Finish is a pause; it goes on as it was.
        val at = (r.finishedAt - r.startedAt) / 1000.0
        val now = (System.currentTimeMillis() - r.startedAt) / 1000.0
        store.recording = r.copy(state = "going", finishedAt = 0, pauses = r.pauses + (at to now))
        ui = ui.copy(finishing = null)
        ActivityService.update(context)
    }

    override fun discardRecording() {
        val r = store.recording
        if (r != null) TrackFile.delete(store, r.id)
        store.recording = null
        ActivityService.update(context)
        ui = ui.copy(open = false, finishing = null, saving = false)
    }

    private fun draftFor(r: Recording): FinishDraft {
        val gear = store.training?.gear.orEmpty().filter { !it.retired && r.sport in it.sports }
        val chosen = gear.firstOrNull { it.isDefault } ?: gear.singleOrNull()
        return FinishDraft(Moves.title(r.sport, r.startedAt, r.indoor), null, chosen?.id, "")
    }

    override fun editFinish(change: (FinishDraft) -> FinishDraft) {
        ui.finishing?.let { ui = ui.copy(finishing = change(it)) }
    }

    /** The activity as the phone has it, for LiferOS (which works it out again from the track). */
    private fun workoutJson(r: Recording, d: FinishDraft, points: List<RecPoint>): JSONObject {
        val v = Live.view.value
        val zone = ZoneId.systemDefault()
        val elapsed = ((r.finishedAt - r.startedAt) / 1000.0).coerceAtLeast(1.0)
        val activity = JSONObject()
            .put("sport", r.sport)
            .put("distanceM", Math.round(v.distance * 10) / 10.0)
            .put("movingS", Math.round(v.moving).coerceAtLeast(if (points.isEmpty()) Math.round(r.timerAt(r.finishedAt)) else 0))
            .put("elapsedS", Math.round(elapsed))
            .put("timerS", Math.round(r.timerAt(r.finishedAt)))
            .put("splits", JSONArray())
            .put("splitUnit", v.unit)
            .put("sensors", JSONArray(r.sensors.toList()))
        if (r.indoor) activity.put("indoor", true)
        d.felt?.let { activity.put("felt", it) }
        d.gearId?.let { activity.put("gearId", it) }
        if (v.ascent >= 1) activity.put("ascentM", Math.round(v.ascent))
        return JSONObject()
            .put("id", r.id)
            .put("day", Instant.ofEpochMilli(r.startedAt).atZone(zone).toLocalDate().toString())
            .put("title", d.title.trim().ifBlank { Moves.title(r.sport, r.startedAt, r.indoor) })
            .put("startedAt", Instant.ofEpochMilli(r.startedAt).toString())
            .put("endedAt", Instant.ofEpochMilli(r.finishedAt).toString())
            .put("exercises", JSONArray())
            .put("activity", activity)
            .apply {
                if (d.notes.isNotBlank()) put("notes", d.notes.trim())
                r.routineId?.let { put("routineId", it) }
                r.steps?.takeIf { it > 0 }?.let { put("steps", it) }
            }
    }

    /** Where each stream came from, as track.ts names them. */
    private fun sourcesOf(r: Recording): JSONObject = JSONObject().apply {
        if ("strap" in r.sensors) put("hr", "strap")
        when {
            "footpod" in r.sensors -> put("cad", "footpod")
            "bike" in r.sensors -> put("cad", "bike")
            "steps" in r.sensors -> put("cad", "phone")
        }
        if ("meter" in r.sensors) put("pw", "meter") else if ("footpod" in r.sensors) put("pw", "footpod")
        if (r.barometer) put("alt", "barometer") else if (!r.indoor) put("alt", "gps")
        if (r.indoor && "footpod" in r.sensors) put("d", "footpod") else if (r.indoor && "bike" in r.sensors) put("d", "bike")
    }

    override fun saveRecording() {
        val r = store.recording ?: return
        val d = ui.finishing ?: return
        if (r.state != "finished" || ui.saving) return
        ui = ui.copy(saving = true, problem = null)
        scope.launch(Dispatchers.IO) {
            val points = TrackFile.read(store, r.id)
            val workout = workoutJson(r, d, points)
            val args = JSONObject().put("workout", workout)
            if (points.size >= 2) {
                val track = trackJson(r, points, sourcesOf(r)).toString()
                args.put("files", JSONArray().put(JSONObject().put("name", "track.json").put("type", "application/json").put("data", Base64.encodeToString(track.toByteArray(Charsets.UTF_8), Base64.NO_WRAP))))
            }
            runCatching { Health.writeActivity(context, r, workout.optString("title"), points, Live.view.value.distance) }
            val sent = runCatching { Outbox.send(store, "temple", "activity-save", args) }
            withContext(Dispatchers.Main) {
                sent.fold(
                    { answer ->
                        finishSaved(r, answer, workout, points)
                    },
                    { e ->
                        if (e is Forgotten) forgotten(e)
                        // Refused (not just unreachable): kept on this phone all the same, so nothing recorded is lost.
                        runCatching { Outbox.hold(store, "temple", "activity-save", args) }
                        finishSaved(r, null, workout, points, troubleOf(store, e).text)
                    },
                )
            }
        }
    }

    private fun finishSaved(r: Recording, answer: JSONObject?, workout: JSONObject, points: List<RecPoint>, problem: String? = null) {
        val bests = answer?.optJSONArray("bests")?.let { a -> (0 until a.length()).mapNotNull { a.optJSONObject(it) }.map { it.optString("label") } } ?: emptyList()
        val page = answer?.optJSONObject("activity")?.let { json ->
            store.keepActivityPage(r.id, json)
            ActivityPage.of(json, xp = answer.optInt("xp"), newBests = bests)
        } ?: localPage(r, workout, points)
        answer?.optJSONObject("training")?.let { trainingChanged(it) }
        // The points went with it (or wait in the outbox with it): the phone's own file is no longer needed.
        TrackFile.delete(store, r.id)
        store.recording = null
        ActivityService.update(context)
        ui = ui.copy(open = false, finishing = null, saving = false, page = page, problem = problem)
    }

    /** The phone's own page for an activity LiferOS hasn't taken yet: its numbers, splits and route. */
    private fun localPage(r: Recording, workout: JSONObject, points: List<RecPoint>): ActivityPage {
        val v = Live.view.value
        val summary = JSONObject(workout.getJSONObject("activity").toString())
        summary.put("splits", JSONArray(v.splits.map { JSONObject().put("n", it.n).put("m", it.metres).put("s", it.seconds).put("moving", it.seconds) }))
        val hrs = points.mapNotNull { it.hr }
        if (hrs.isNotEmpty()) summary.put("avgHr", hrs.average().toInt()).put("maxHr", hrs.max())
        val route = points.filter { it.lat != null && it.lng != null }.map { it.lat!! to it.lng!! }
        val step = (route.size / 1500).coerceAtLeast(1)
        return ActivityPage(
            id = r.id, title = workout.optString("title"), day = workout.optString("day"), startedAt = workout.optString("startedAt"), notes = workout.optString("notes").takeIf { it.isNotBlank() },
            sport = r.sport, unit = v.unit, s = summary, samples = emptyList(), route = route.filterIndexed { i, _ -> i % step == 0 }, routeDist = emptyList(), zones = emptyList(), bests = emptyList(), gear = null, waiting = true,
        )
    }

    // ---- An activity's page -----------------------------------------------------------------------------------------

    override fun openActivity(id: String) {
        val kept = store.activityPage(id)?.let { ActivityPage.of(it) }
        ui = ui.copy(page = kept ?: ui.page?.takeIf { it.id == id }, pageLoading = true, problem = null)
        if (kept == null && ui.page == null) {
            // Something to show at once: the list's own numbers.
            store.training?.recent?.firstOrNull { it.id == id }?.let { w ->
                val a = w.activity
                if (a != null) ui = ui.copy(page = ActivityPage(w.id, w.title, w.day, "", w.notes, a.sport, a.unit, JSONObject().put("distanceM", a.distanceM).put("movingS", a.movingS).put("elapsedS", a.elapsedS).apply { a.ascentM?.let { put("ascentM", it) }; a.avgHr?.let { put("avgHr", it) } }, emptyList(), a.preview?.let(Polyline::decodeRoute) ?: emptyList(), emptyList(), emptyList(), emptyList(), null))
            }
        }
        load(id)
    }

    private fun load(id: String) {
        scope.launch(Dispatchers.IO) {
            val answer = runCatching { Link.ask(store, "temple", "activity", JSONObject().put("id", id)) }
            withContext(Dispatchers.Main) {
                answer.fold(
                    { json ->
                        val page = json?.optJSONObject("activity")
                        if (page != null) store.keepActivityPage(id, page)
                        val shown = page?.let { ActivityPage.of(it) }
                        if (ui.page?.id == id || ui.page == null) ui = ui.copy(page = shown ?: ui.page, pageLoading = false)
                    },
                    { e ->
                        if (e is Forgotten) forgotten(e)
                        ui = ui.copy(pageLoading = false, problem = if (ui.page == null) troubleOf(store, e).text else null)
                    },
                )
            }
        }
    }

    override fun closeActivity() {
        ui = ui.copy(page = null, pageLoading = false, problem = null)
    }

    override fun refreshActivity() {
        ui.page?.let { load(it.id) }
    }

    override fun deleteActivity(id: String) {
        ui = ui.copy(page = null)
        scope.launch(Dispatchers.IO) {
            runCatching { Health.deleteWorkout(context, id) }
            val waited = Outbox.dropWorkout(store, id)
            val answer = if (waited) null else runCatching { Outbox.send(store, "temple", "workout-delete", JSONObject().put("id", id)) }.getOrNull()
            withContext(Dispatchers.Main) { trainingChanged(answer?.optJSONObject("training")) }
        }
    }

    // ---- History --------------------------------------------------------------------------------------------

    override fun openHistory(open: Boolean) {
        if (!open) {
            ui = ui.copy(historyOpen = false)
            return
        }
        // What LiferOS said last time, at once; then asked again.
        val kept = ui.history ?: store.movesHistory?.let { runCatching { MovesHistory.of(it) }.getOrNull() }
        ui = ui.copy(historyOpen = true, history = kept, historySport = null, historyWeeks = 8, historyProblem = null)
        loadHistory()
        if (ui.historyTab == "map") loadHeat()
    }

    override fun historyTab(tab: String) {
        ui = ui.copy(historyTab = tab)
        if (tab == "map") loadHeat()
    }

    override fun historySport(sport: String?) {
        ui = ui.copy(historySport = sport, historyWeeks = 8)
        loadHistory()
    }

    override fun moreHistory() {
        ui = ui.copy(historyWeeks = ui.historyWeeks + 8)
        loadHistory()
    }

    override fun refreshHistory() {
        loadHistory()
        if (ui.historyTab == "map") loadHeat()
    }

    // ---- Sharing ----------------------------------------------------------------------------------------------

    override fun shareSet(change: JSONObject) {
        ui = ui.copy(sharingBusy = true, sharingProblem = null)
        scope.launch(Dispatchers.IO) {
            val answer = runCatching { Link.ask(store, "temple", "sharing-set", change) }
            withContext(Dispatchers.Main) {
                answer.fold(
                    { json ->
                        ui = ui.copy(sharingBusy = false)
                        trainingChanged(json?.optJSONObject("training"))
                    },
                    { e ->
                        if (e is Forgotten) forgotten(e)
                        ui = ui.copy(sharingBusy = false, sharingProblem = troubleOf(store, e).text)
                    },
                )
            }
        }
    }

    @SuppressLint("MissingPermission")
    override fun hideHere() {
        if (!allowed(Manifest.permission.ACCESS_FINE_LOCATION) && !allowed(Manifest.permission.ACCESS_COARSE_LOCATION)) {
            askThen { if (allowed(Manifest.permission.ACCESS_FINE_LOCATION)) hideHere() }
            return
        }
        ui = ui.copy(sharingBusy = true, sharingProblem = null)
        val client = com.google.android.gms.location.LocationServices.getFusedLocationProviderClient(context)
        client.getCurrentLocation(com.google.android.gms.location.Priority.PRIORITY_HIGH_ACCURACY, null)
            .addOnSuccessListener { loc ->
                if (loc == null) ui = ui.copy(sharingBusy = false, sharingProblem = "The phone couldn’t tell where it is just now. Try again outside, or in a moment.")
                else shareSet(JSONObject().put("addHere", JSONObject().put("lat", loc.latitude).put("lng", loc.longitude)))
            }
            .addOnFailureListener { ui = ui.copy(sharingBusy = false, sharingProblem = "The phone couldn’t tell where it is just now.") }
    }

    private var historyAsk = 0

    private fun loadHistory() {
        val n = ++historyAsk
        val sport = ui.historySport
        val weeks = ui.historyWeeks
        ui = ui.copy(historyLoading = true)
        scope.launch(Dispatchers.IO) {
            val args = JSONObject().put("weeks", weeks).apply { if (sport != null) put("sport", sport) }
            val answer = runCatching { Link.ask(store, "temple", "activity-history", args) }
            val h = answer.getOrNull()?.optJSONObject("history")
            if (h != null && sport == null && weeks == 8) store.movesHistory = h
            val parsed = h?.let { runCatching { MovesHistory.of(it) }.getOrNull() }
            withContext(Dispatchers.Main) {
                if (n != historyAsk) return@withContext
                answer.fold(
                    { ui = ui.copy(history = parsed ?: ui.history, historyLoading = false, historyProblem = null) },
                    { e ->
                        if (e is Forgotten) forgotten(e)
                        ui = ui.copy(historyLoading = false, historyProblem = troubleOf(store, e).text)
                    },
                )
            }
        }
    }

    private var heatJob: Job? = null

    /** The heatmap's lines: kept ones at once, then LiferOS's, asked again every 3 s while it's still reading routes. */
    private fun loadHeat() {
        if (ui.heat == null) store.heatmap?.let { kept -> ui = ui.copy(heat = runCatching { Heatmap.of(kept) }.getOrNull()) }
        if (heatJob?.isActive == true) return
        ui = ui.copy(heatLoading = true)
        heatJob = scope.launch(Dispatchers.IO) {
            for (round in 0 until 60) {
                val answer = runCatching { Link.ask(store, "temple", "heatmap") }
                val h = answer.getOrNull()?.optJSONObject("heatmap")
                if (h != null) store.heatmap = h
                val parsed = h?.let { runCatching { Heatmap.of(it) }.getOrNull() }
                withContext(Dispatchers.Main) {
                    answer.exceptionOrNull()?.let { e ->
                        if (e is Forgotten) forgotten(e)
                        ui = ui.copy(heatLoading = false, historyProblem = troubleOf(store, e).text)
                    }
                    if (parsed != null) ui = ui.copy(heat = parsed, heatLoading = parsed.loading)
                }
                if (parsed == null || !parsed.loading || !ui.historyOpen || ui.historyTab != "map") break
                delay(3000)
            }
            withContext(Dispatchers.Main) { if (ui.heatLoading && ui.heat?.loading != true) ui = ui.copy(heatLoading = false) }
        }
    }

    // ---- Gear ---------------------------------------------------------------------------------------------------------

    override fun openGear(id: String?) {
        // Its distance month by month comes with the history.
        if (ui.history == null) {
            store.movesHistory?.let { kept -> ui = ui.copy(history = runCatching { MovesHistory.of(kept) }.getOrNull()) }
            if (id != null) loadHistory()
        }
        val g = id?.let { want -> store.training?.gear?.firstOrNull { it.id == want } }
        fun km(m: Double?) = m?.let { (it / 1000).let { k -> if (k % 1.0 == 0.0) k.toLong().toString() else String.format(java.util.Locale.UK, "%.1f", k) } } ?: ""
        ui = ui.copy(
            gear = if (g != null) GearDraft(g.id, g.title, g.type, g.brand.orEmpty(), g.model.orEmpty(), g.sports, g.isDefault, km(g.startM), km(g.replaceAtM), g.retired, g.notes.orEmpty(), false)
            else GearDraft("gear-phone-" + UUID.randomUUID().toString().replace("-", "").take(16), "", "shoes", "", "", listOf("run", "walk", "hike"), store.training?.gear?.none { !it.retired && it.type == "shoes" } != false, "", "700", false, "", true),
        )
    }

    override fun editGear(change: (GearDraft) -> GearDraft) {
        ui.gear?.let { ui = ui.copy(gear = change(it).copy(problem = null)) }
    }

    override fun closeGear() {
        ui = ui.copy(gear = null)
    }

    override fun saveGear() {
        val g = ui.gear ?: return
        if (g.title.isBlank()) {
            ui = ui.copy(gear = g.copy(problem = "Give it a name first."))
            return
        }
        val km = { text: String -> text.replace(',', '.').toDoubleOrNull()?.takeIf { it >= 0 } }
        val json = JSONObject().put("id", g.id).put("title", g.title.trim()).put("type", g.type).put("sports", JSONArray(g.sports)).put("isDefault", g.isDefault).put("retired", g.retired)
        if (g.brand.isNotBlank()) json.put("brand", g.brand.trim())
        if (g.model.isNotBlank()) json.put("model", g.model.trim())
        if (g.notes.isNotBlank()) json.put("notes", g.notes.trim())
        km(g.startKm)?.takeIf { it > 0 }?.let { json.put("startM", it * 1000) }
        km(g.replaceKm)?.takeIf { it > 0 }?.let { json.put("replaceAtM", it * 1000) }
        ui = ui.copy(gear = null)
        plan("gear-save", JSONObject().put("gear", json))
    }

    override fun deleteGear(id: String) {
        ui = ui.copy(gear = null)
        plan("gear-delete", JSONObject().put("id", id))
    }

    override fun openGoal(open: Boolean) {
        ui = ui.copy(goalOpen = open)
    }

    override fun setWeekGoal(km: Double?, sports: List<String>) {
        ui = ui.copy(goalOpen = false)
        plan("training-set", JSONObject().put("weekGoal", if (km == null) JSONObject.NULL else JSONObject().put("km", km).put("sports", JSONArray(sports))))
    }

    override fun setDistanceUnit(unit: String) = plan("training-set", JSONObject().put("distanceUnit", unit))

    /** A change to the plan's activities part, waiting on the phone when LiferOS can't be reached (as plan changes do). */
    private fun plan(op: String, args: JSONObject) {
        scope.launch(Dispatchers.IO) {
            val answer = runCatching { Outbox.send(store, "temple", op, args) }
            withContext(Dispatchers.Main) {
                answer.fold(
                    { json -> trainingChanged(json?.optJSONObject("training")) },
                    { e ->
                        if (e is Forgotten) forgotten(e)
                        ui = ui.copy(problem = troubleOf(store, e).text)
                    },
                )
            }
        }
    }

    // ---- Sensors and settings ---------------------------------------------------------------------------------------

    override fun openSensors(open: Boolean) {
        if (!open) {
            stopSearch?.invoke()
            stopSearch = null
        }
        ui = ui.copy(sensorsOpen = open, searching = false, found = emptyList())
    }

    override fun searchSensors() {
        if (!Sensors.allowed(context)) {
            ask(Sensors.wanted()) {
                permissionsChanged()
                if (Sensors.allowed(context)) searchSensors()
            }
            return
        }
        stopSearch?.invoke()
        ui = ui.copy(searching = true, found = emptyList())
        stopSearch = Sensors.scan(context) { s -> scope.launch(Dispatchers.Main) { if (ui.found.none { it.address == s.address }) ui = ui.copy(found = ui.found + s) } }
        // A search lasts 20 seconds (it uses the battery).
        scope.launch {
            kotlinx.coroutines.delay(20_000)
            stopSearch?.invoke()
            stopSearch = null
            ui = ui.copy(searching = false)
        }
    }

    override fun pairSensor(s: PairedSensor) {
        store.sensors = store.sensors.filter { it.address != s.address } + s
        ui = ui.copy(paired = store.sensors, found = ui.found.filter { it.address != s.address })
    }

    override fun forgetSensor(address: String) {
        store.sensors = store.sensors.filter { it.address != address }
        ui = ui.copy(paired = store.sensors)
    }

    override fun moveSetting(key: String, on: Boolean) {
        when (key) {
            "autoPause" -> store.autoPause = on
            "spoken" -> store.spokenSplits = on
            "buzz" -> store.splitBuzz = on
            "screenOn" -> store.moveScreenOn = on
            "health" -> store.healthActivities = on
        }
        ui = ui.copy(autoPause = store.autoPause, spoken = store.spokenSplits, buzz = store.splitBuzz, screenOn = store.moveScreenOn, fromHealth = store.healthActivities)
        store.recording?.let { r -> if (key == "autoPause" && !r.indoor) store.recording = r.copy(autoPause = on) }
    }
}
