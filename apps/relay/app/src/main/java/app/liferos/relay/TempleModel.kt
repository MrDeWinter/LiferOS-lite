package app.liferos.relay

import android.content.Context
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

enum class TempleTab { Overview, Body, Food, Train, Journal, Goals }

/** The Body tab: what LiferOS worked out from this phone's health data, and how Health Connect stands on this phone. */
data class BodyUi(
    val data: BodyData? = null,
    val loading: Boolean = false,
    val trouble: Trouble? = null,
    val health: Health.Availability = Health.Availability.Ready,
    /** The kinds Health Connect lets LiferCompanion read (none: not connected). */
    val kinds: List<String> = emptyList(),
    val background: Boolean = false,
    /** Health Connect was asked and the person allowed nothing. */
    val declined: Boolean = false,
    /** Read from Health Connect and sent, just now. */
    val sentAt: Long = 0,
)

enum class SaveState { Idle, Saving, Saved, Waiting }

/** What the Temple tab shows. */
data class TempleUi(
    val data: TempleData? = null,
    val loading: Boolean = false,
    val trouble: Trouble? = null,
    /** What's being changed right now (a habit's, quest's or step's id). */
    val busy: String? = null,
    val tab: TempleTab = TempleTab.Overview,
    /** The attribute whose parts are shown. */
    val open: String? = null,
    /** Habits and things to avoid for today (0) or yesterday (1). */
    val habitsDay: Int = 0,
    /** Changes waiting on this phone for LiferOS. */
    val waiting: Int = 0,
    /** Said once: something that waited couldn't go in the end. */
    val note: String? = null,
    val ritualOpen: Boolean = false,
    /** The last ritual's minutes reached LiferOS (true), wait on the phone (false), or haven't gone yet (null). */
    val ritualSent: Boolean? = null,
    val readingOpen: Boolean = false,
    /** The last reading session reached LiferOS (true), waits on the phone (false), or hasn't gone yet (null). */
    val readingSent: Boolean? = null,
    /** Reading the apps in front as the session ends. */
    val readingEnding: Boolean = false,
    /** Why the last reading session didn't reach LiferOS, in words (shown on the Reading screen, with Send again). */
    val readingProblem: String? = null,
    /** It waits because LiferOS on the computer is older than this phone (it goes once the computer is updated). */
    val readingWaitsForUpdate: Boolean = false,
    /** Reading added by hand afterwards. */
    val readingByHand: ByHandUi = ByHandUi(),
    /** Learning apps (Duolingo and others), counted by themselves. */
    val learning: LearningUi = LearningUi(),
)

/** The Learning sheet: open, being read, what it shows; `today` is today's minutes for the Today strip. */
data class LearningUi(val open: Boolean = false, val loading: Boolean = false, val view: LearningView? = null, val today: Int? = null)

/** Adding reading time by hand: the form is open, it's being sent, what it counted (and whether it reached LiferOS), or why not. */
data class ByHandUi(val open: Boolean = false, val adding: Boolean = false, val minutes: Int? = null, val sent: Boolean? = null, val problem: String? = null, val waitsForUpdate: Boolean = false)

/** The journal's page as the phone has it: LiferOS's day, and what's being written here. */
data class JournalUi(
    val day: String? = null,
    val data: JournalData? = null,
    val draft: String = "",
    /** The fingerprint of the text LiferOS has, as far as the phone knows (TempleData.kt textHash). */
    val baseHash: String = "",
    /** Words typed here since the last save (pastes aren't counted, as on the computer). */
    val typed: Int = 0,
    val save: SaveState = SaveState.Idle,
    val loading: Boolean = false,
    /** The phone's text, when the page changed on the computer meanwhile (`data` is the computer's). */
    val conflict: String? = null,
    val trouble: Trouble? = null,
    /** A review being filled in: "morning" or "evening". */
    val sheet: String? = null,
)

/** What the Temple tab can do. */
interface TempleActions {
    fun refreshTemple()
    fun tab(tab: TempleTab)
    fun openAttribute(key: String)
    fun habitsDay(day: Int)
    fun habit(id: String, done: Boolean)
    fun vice(id: String, mark: Char)
    fun claim(id: String)
    fun undo(id: String)
    /** A quest an agent suggested: taken up, or passed on. */
    fun answerSuggestion(id: String, accept: Boolean)
    fun step(goal: String, step: String, done: Boolean)
    fun journalDay(day: String)
    fun write(text: String)
    fun keepMine()
    fun useComputers()
    fun sheet(kind: String?)
    fun saveMorning(morning: Morning)
    fun saveEvening(evening: Evening)
    fun openRitual(open: Boolean)
    fun startRitual(title: String, style: String, minutes: Int, pattern: String, interval: Int, sound: Boolean)
    fun pauseRitual()
    fun resumeRitual()
    fun endRitual()
    fun feelRitual(feel: String)
    fun openReading(open: Boolean) {}
    /** `where`: "phone" or "other" (an e-reader, a paper book). */
    fun startReading(title: String, where: String) {}
    fun pauseReading() {}
    fun resumeReading() {}
    fun endReading() {}
    /** The finished session to LiferOS again (it didn't go). */
    fun sendReading() {}
    /** An app seen in a session counts as reading, or doesn't (kept on this phone for every session). */
    fun labelReadingApp(pkg: String, reading: Boolean) {}
    /** The form for reading added by hand (the timer was forgotten), open or closed. */
    fun openByHand(open: Boolean) {}
    /** Reading added by hand: a start (milliseconds) and minutes, on trust. */
    fun addReading(title: String, startedAt: Long, minutes: Int) {}
    /** Android's Usage access page, to allow LiferCompanion to see which app is in front during a session. */
    fun allowUsageAccess() {}
    /** The Learning sheet (learning apps such as Duolingo), open or closed; opening reads Android's usage record again. */
    fun openLearning(open: Boolean) {}
    /** An app counts as learning, or doesn't (kept on this phone); today's and yesterday's time go again. */
    fun labelLearningApp(pkg: String, learning: Boolean) {}
    fun turnOnLock()
    fun dismissLockHint()
    fun refreshBody()
    /** Asks Health Connect for everything LiferCompanion may read. */
    fun connectHealth()
    /** Health Connect's own page for what LiferCompanion may read. */
    fun manageHealth()
    fun installHealth()
    /** Height, weight, sex and birth year (null takes one out; a weight left untouched keeps Health Connect's). */
    fun saveBody(heightCm: Double?, weightKg: Double?, sex: String?, birthYear: Int?, weightTyped: Boolean)
}

/** Why LiferOS couldn't be asked, in plain words. */
fun troubleOf(store: Store, e: Throwable): Trouble = when (e) {
    is Refused -> Trouble(e.message ?: "LiferOS couldn’t do that.", if (e.code == "closed") Trouble.Kind.Closed else if (e.code == "off") Trouble.Kind.Off else Trouble.Kind.Other)
    is Unreachable -> Trouble(
        if (store.knowsTailscale) "Can’t reach LiferOS. Is your computer on, with Tailscale on there and here?" else "Can’t reach LiferOS. Away from home, Tailscale gets your phone there.",
        Trouble.Kind.Unreachable,
    )
    else -> Trouble(e.message ?: "LiferOS didn’t answer as expected.", Trouble.Kind.Other)
}

/**
 * The Temple tab's state and what it does, asking LiferOS's window through Link (and Outbox for what may wait):
 * changes show at once and are put back if LiferOS refuses them; the journal saves a moment after the person stops
 * typing; the ritual runs on the phone (Ritual.kt) and goes to LiferOS when it ends.
 */
class TempleModel(
    private val context: Context,
    private val store: Store,
    private val scope: CoroutineScope,
    private val forgotten: (Forgotten) -> Unit,
    private val lockRequest: () -> Unit,
    /** Health Connect's own question (MainActivity holds its contract). */
    private val healthRequest: (Set<String>) -> Unit = {},
) : TempleActions {
    var ui by mutableStateOf(TempleUi(data = store.temple, waiting = Outbox.waiting(store)))
        private set
    var journal by mutableStateOf(JournalUi())
        private set
    var body by mutableStateOf(BodyUi(data = store.body))
        private set
    private var saving: Job? = null

    /** Something changed in the Temple here: Today asks again when it's next on screen. */
    var todayStale = false
        private set

    fun todayAsked() {
        todayStale = false
    }

    private fun now() = System.currentTimeMillis()

    /** Runs `work` off the main thread; its answer (or its trouble) back on it. */
    private fun ask(work: () -> JSONObject?, done: (JSONObject?) -> Unit, failed: (Throwable) -> Unit) {
        scope.launch(Dispatchers.IO) {
            val result = runCatching(work)
            withContext(Dispatchers.Main) {
                result.fold(done) { e ->
                    if (e is Forgotten) forgotten(e) else failed(e)
                }
            }
        }
    }

    private fun waitingNow() = ui.copy(waiting = Outbox.waiting(store), note = store.outboxProblem?.also { store.outboxProblem = null } ?: ui.note)

    private fun took(answer: JSONObject?) {
        val temple = answer?.optJSONObject("temple")
        if (temple != null) {
            val at = now()
            store.keepTemple(temple, at)
            ui = ui.copy(data = templeOf(temple, at), busy = null, trouble = null, loading = false)
            todayStale = true
        } else {
            ui = ui.copy(busy = null, loading = false)
        }
        ui = waitingNow()
    }

    override fun refreshTemple() {
        if (!store.linked || ui.loading) return
        ui = ui.copy(loading = true)
        ask(
            {
                runCatching { Outbox.flush(store) }.onFailure { if (it is Forgotten) throw it }
                // Health Connect's newest (at most every 5 minutes while the app is open), so today's XP from the body keeps up.
                if (System.currentTimeMillis() - store.healthSyncedAt > 5 * 60_000) {
                    runCatching { kotlinx.coroutines.runBlocking { Health.sync(context, store) } }.onFailure { if (it is Forgotten) throw it }
                }
                // Learning apps' newest (at most every 2 minutes while the app is open), before the overview counts it.
                runCatching { Learning.round(context, store, force = System.currentTimeMillis() - store.learningSentAt > 2 * 60_000) }.onFailure { if (it is Forgotten) throw it }
                Link.ask(store, "temple", "overview")
            },
            {
                took(it)
                learningToday()
            },
            {
                ui = waitingNow().copy(loading = false, trouble = troubleOf(store, it))
                learningToday()
            },
        )
    }

    /** Today's learning minutes as last counted (the Today strip). */
    private fun learningToday() {
        val prints = store.learningPrints
        val day = Learning.dayOf(0)
        ui = ui.copy(learning = ui.learning.copy(today = if (PhoneUsage.allowed(context)) prints.optInt(day, 0) else null))
    }

    // ---- Learning apps --------------------------------------------------------------------------------

    override fun openLearning(open: Boolean) {
        ui = ui.copy(learning = ui.learning.copy(open = open))
        if (open) loadLearning(send = false)
    }

    override fun labelLearningApp(pkg: String, learning: Boolean) {
        store.learningLabels = store.learningLabels + (pkg to learning)
        // Shown at once, then counted again and sent.
        ui.learning.view?.let { v ->
            val all = (v.counted + v.others).map { if (it.pkg == pkg) it.copy(learning = learning) else it }
            ui = ui.copy(learning = ui.learning.copy(view = v.copy(counted = all.filter { it.learning }.sortedByDescending { it.weekMs }, others = all.filter { !it.learning }.sortedByDescending { it.weekMs })))
        }
        loadLearning(send = true)
    }

    /** Reads Android's usage record for the sheet (off the main thread), sending today's and yesterday's first when asked. */
    private fun loadLearning(send: Boolean) {
        ui = ui.copy(learning = ui.learning.copy(loading = true))
        scope.launch(Dispatchers.IO) {
            val sent = if (send) runCatching { Learning.round(context, store, force = true) } else Result.success(null)
            val view = runCatching { Learning.view(context, store) }.getOrNull()
            withContext(Dispatchers.Main) {
                val e = sent.exceptionOrNull()
                if (e is Forgotten) return@withContext forgotten(e)
                ui = ui.copy(learning = ui.learning.copy(loading = false, view = view ?: ui.learning.view, today = view?.takeIf { it.allowed }?.minutes))
                sent.getOrNull()?.let { took(it) } ?: run { ui = waitingNow() }
            }
        }
    }

    override fun tab(tab: TempleTab) {
        ui = ui.copy(tab = tab)
        if (tab == TempleTab.Journal && journal.data == null && !journal.loading) journalDay(ui.data?.day ?: "")
        if (tab == TempleTab.Body) refreshBody()
    }

    // ---- The body (Health Connect) ------------------------------------------------------------------

    /**
     * Reads Health Connect and sends what changed (the first time a month), then shows what LiferOS worked out of it.
     * Not connected, it still asks LiferOS (another phone may send). Away from LiferOS it shows what it said last.
     */
    override fun refreshBody() {
        if (!store.linked || body.loading) return
        body = body.copy(loading = true)
        scope.launch(Dispatchers.IO) {
            val availability = Health.availability(context)
            val granted = if (availability == Health.Availability.Ready) Health.granted(context) else emptySet()
            val kinds = Health.kindsOf(granted)
            val result = runCatching {
                val synced = if (kinds.isNotEmpty()) Health.sync(context, store) else null
                synced ?: Link.ask(store, "temple", "health")?.optJSONObject("body")?.also { store.keepBody(it, now()) }
            }
            withContext(Dispatchers.Main) {
                body = body.copy(health = availability, kinds = kinds, background = Health.background(granted))
                result.fold(
                    { json ->
                        body = body.copy(loading = false, trouble = null, data = json?.let { bodyOf(it, now()) } ?: body.data, sentAt = if (kinds.isNotEmpty()) now() else body.sentAt)
                        todayStale = true
                    },
                    { e ->
                        if (e is Forgotten) forgotten(e)
                        body = body.copy(loading = false, trouble = troubleOf(store, e))
                    },
                )
            }
        }
    }

    override fun connectHealth() {
        scope.launch {
            val wanted = runCatching { withContext(Dispatchers.IO) { Health.wanted(context) } }.getOrNull() ?: return@launch
            healthRequest(wanted)
        }
    }

    /** Health Connect answered (MainActivity): what it allows now, and the month goes at once. */
    fun healthAnswered(granted: Set<String>) {
        val kinds = Health.kindsOf(granted)
        body = body.copy(kinds = kinds, background = Health.background(granted), declined = kinds.isEmpty())
        if (kinds.isNotEmpty()) refreshBody()
    }

    override fun saveBody(heightCm: Double?, weightKg: Double?, sex: String?, birthYear: Int?, weightTyped: Boolean) {
        val args = JSONObject()
            .put("heightCm", heightCm ?: JSONObject.NULL)
            .put("sex", sex ?: JSONObject.NULL)
            .put("birthYear", birthYear ?: JSONObject.NULL)
        if (weightTyped) args.put("weightKg", weightKg ?: JSONObject.NULL)
        body = body.copy(loading = true, trouble = null)
        ask({ Link.ask(store, "temple", "body-set", args) }, { answer ->
            answer?.optJSONObject("body")?.let { store.keepBody(it, now()); body = body.copy(data = bodyOf(it, now())) }
            body = body.copy(loading = false)
            todayStale = true
        }) { e -> body = body.copy(loading = false, trouble = troubleOf(store, e)) }
    }

    override fun manageHealth() = Health.manage(context)

    override fun installHealth() = Health.install(context)

    override fun openAttribute(key: String) {
        ui = ui.copy(open = if (ui.open == key) null else key)
    }

    override fun habitsDay(day: Int) {
        ui = ui.copy(habitsDay = day)
    }

    private fun yesterdayOf(day: String): String = runCatching { java.time.LocalDate.parse(day).minusDays(1).toString() }.getOrDefault(day)

    /** Shown changed at once; `change` asks LiferOS; put back as it was if it refuses. */
    private fun change(id: String, shown: TempleData?, op: String, args: JSONObject) {
        val before = ui.data
        ui = ui.copy(data = shown ?: before, busy = id, trouble = null)
        ask({ Link.ask(store, "temple", op, args) }, { took(it) }) { e -> ui = ui.copy(data = before, busy = null, trouble = troubleOf(store, e)) }
    }

    override fun habit(id: String, done: Boolean) {
        val data = ui.data ?: return
        val yesterday = ui.habitsDay == 1
        val shown = data.copy(habits = data.habits.map { if (it.id != id) it else if (yesterday) it.copy(yesterdayDone = done) else it.copy(todayDone = done) })
        change(id, shown, "habit-set", JSONObject().put("id", id).put("done", done).put("day", if (yesterday) yesterdayOf(data.day) else data.day))
    }

    override fun vice(id: String, mark: Char) {
        val data = ui.data ?: return
        val yesterday = ui.habitsDay == 1
        val shown = data.copy(vices = data.vices.map { if (it.id != id) it else if (yesterday) it.copy(yesterday = mark) else it.copy(today = mark) })
        change(id, shown, "vice", JSONObject().put("id", id).put("mark", mark.toString()).put("day", if (yesterday) yesterdayOf(data.day) else data.day))
    }

    override fun claim(id: String) {
        // The claim's own name, so one sent twice counts once.
        change(id, null, "quest-claim", JSONObject().put("id", id).put("at", java.time.Instant.ofEpochMilli(now()).toString()))
    }

    override fun undo(id: String) = change(id, null, "quest-undo", JSONObject().put("id", id))

    override fun answerSuggestion(id: String, accept: Boolean) {
        val data = ui.data ?: return
        // Answered twice (sent again), LiferOS answers it once: the second finds no suggestion.
        val shown = data.copy(quests = if (accept) data.quests.map { if (it.id == id) it.copy(suggestedBy = null, why = null) else it } else data.quests.filter { it.id != id })
        change(id, shown, if (accept) "quest-accept" else "quest-dismiss", JSONObject().put("id", id))
    }

    override fun step(goal: String, step: String, done: Boolean) {
        val data = ui.data ?: return
        val shown = data.copy(goals = data.goals.map { g -> if (g.id != goal) g else g.copy(steps = g.steps.map { if (it.id == step) it.copy(done = done) else it }) })
        change(step, shown, "goal-step", JSONObject().put("goal", goal).put("step", step).put("done", done))
    }

    // ---- The journal ---------------------------------------------------------------------------

    override fun journalDay(day: String) {
        saveNow()
        journal = journal.copy(day = day.ifBlank { null }, loading = true, trouble = null, sheet = null)
        ask(
            {
                runCatching { Outbox.flush(store) }.onFailure { if (it is Forgotten) throw it }
                Link.ask(store, "temple", "journal", JSONObject().apply { if (day.isNotBlank()) put("day", day) })
            },
            { answer -> opened(answer?.optJSONObject("journal")?.let(::journalOf)) },
        ) { e -> journal = journal.copy(loading = false, trouble = troubleOf(store, e)) }
    }

    private fun opened(data: JournalData?) {
        if (data == null) {
            journal = journal.copy(loading = false)
            return
        }
        // A page still waiting here is newer than LiferOS's; one that clashed with the computer's waits to be chosen.
        val waiting = Outbox.waitingPage(store, data.day)?.optString("text")
        val clash = store.journalConflict?.takeIf { it.optString("day") == data.day }?.optString("text")
        journal = JournalUi(
            day = data.day,
            data = data,
            draft = waiting ?: data.text,
            baseHash = textHash(waiting ?: data.text),
            save = if (waiting != null) SaveState.Waiting else SaveState.Idle,
            conflict = clash?.takeIf { it != data.text },
        )
        ui = waitingNow()
    }

    override fun write(text: String) {
        val j = journal
        if (j.data == null || text == j.draft) return
        val limited = text.take(j.data.maxChars)
        // Words typed: a change adding more than 60 words at once is a paste (the computer's page counts the same way).
        val added = countWords(limited) - countWords(j.draft)
        journal = j.copy(draft = limited, typed = j.typed + if (added in 1..60) added else 0, save = SaveState.Idle)
        saving?.cancel()
        saving = scope.launch {
            delay(1200)
            saveNow()
        }
    }

    /** Saves what's written, if anything changed (a moment after typing stops, and before leaving the day). */
    private fun saveNow() {
        val j = journal
        val data = j.data ?: return
        if (j.conflict != null || j.save == SaveState.Saving) return
        if (j.draft == data.text && j.typed == 0) return
        saving?.cancel()
        val text = j.draft
        val typed = j.typed
        val args = JSONObject().put("day", data.day).put("text", text).put("baseHash", j.baseHash).put("typed", typed)
        journal = j.copy(save = SaveState.Saving)
        ask(
            { Outbox.send(store, "temple", "journal-save", args) },
            { answer ->
                val now = journal
                when {
                    // Kept on the phone: LiferOS will have this text once it goes.
                    answer == null -> journal = now.copy(save = SaveState.Waiting, baseHash = textHash(text), typed = now.typed - typed)
                    answer.optBoolean("conflict") -> {
                        val theirs = journalOf(answer.getJSONObject("journal"))
                        journal = now.copy(data = theirs, conflict = now.draft, save = SaveState.Idle, typed = now.typed - typed)
                    }
                    else -> {
                        val saved = journalOf(answer.getJSONObject("journal"))
                        journal = now.copy(data = saved, baseHash = textHash(saved.text), typed = now.typed - typed, save = if (now.draft == text) SaveState.Saved else SaveState.Idle)
                        todayStale = true
                        if (now.draft != text) saveNow()
                    }
                }
                ui = waitingNow()
            },
        ) { e -> journal = journal.copy(save = SaveState.Idle, trouble = troubleOf(store, e)) }
    }

    override fun keepMine() {
        val j = journal
        val mine = j.conflict ?: return
        val data = j.data ?: return
        store.journalConflict = null
        // Written over the computer's, knowingly: it starts from the computer's text.
        journal = j.copy(draft = mine, baseHash = textHash(data.text), conflict = null)
        saveNow()
    }

    override fun useComputers() {
        val j = journal
        val data = j.data ?: return
        store.journalConflict = null
        journal = j.copy(draft = data.text, baseHash = textHash(data.text), conflict = null, typed = 0, save = SaveState.Idle)
    }

    override fun sheet(kind: String?) {
        journal = journal.copy(sheet = kind)
    }

    private fun review(kind: String, args: JSONObject, shown: JournalData) {
        journal = journal.copy(data = shown, sheet = null, trouble = null)
        ask(
            { Outbox.send(store, "temple", "review", args.put("day", shown.day).put("kind", kind)) },
            { answer ->
                answer?.optJSONObject("journal")?.let { j -> journal = journal.copy(data = journalOf(j)) }
                if (answer == null) journal = journal.copy(save = SaveState.Waiting)
                todayStale = true
                ui = waitingNow()
            },
        ) { e -> journal = journal.copy(trouble = troubleOf(store, e)) }
    }

    override fun saveMorning(morning: Morning) {
        val data = journal.data ?: return
        review("morning", JSONObject().put("morning", JSONObject().put("focus", morning.focus).put("tasks", JSONArray(morning.tasks.filter { it.isNotBlank() })).put("feel", morning.feel)), data.copy(morning = morning))
    }

    override fun saveEvening(evening: Evening) {
        val data = journal.data ?: return
        review(
            "evening",
            JSONObject().put("evening", JSONObject().put("done", JSONArray(evening.done)).put("wins", evening.wins).put("misses", evening.misses).put("grateful", evening.grateful).put("mood", evening.mood)),
            data.copy(evening = evening),
        )
    }

    // ---- The ritual --------------------------------------------------------------------------------

    override fun openRitual(open: Boolean) {
        val r = store.ritual
        // Closing a finished ritual puts it away; a running one keeps going (its pill shows on the tabs).
        if (!open && r?.finished == true) {
            RitualTimer.dismiss(context, store)
            ui = ui.copy(ritualOpen = false, ritualSent = null)
            return
        }
        ui = ui.copy(ritualOpen = open)
    }

    override fun startRitual(title: String, style: String, minutes: Int, pattern: String, interval: Int, sound: Boolean) {
        RitualTimer.start(context, store, title, style, minutes, pattern, interval, sound)
        ui = ui.copy(ritualOpen = true, ritualSent = null)
    }

    override fun pauseRitual() = RitualTimer.pause(context, store)

    override fun resumeRitual() = RitualTimer.resume(context, store)

    override fun endRitual() {
        RitualTimer.finish(store)
        RitualService.start(context)
        sendRitual()
    }

    override fun feelRitual(feel: String) {
        RitualTimer.feel(store, feel)
        sendRitual()
    }

    private fun sendRitual() {
        ask({ RitualTimer.send(store) }, { answer ->
            val r = store.ritual
            ui = ui.copy(ritualSent = if ((r?.minutesDone ?: 0) < Rituals.MIN_MINUTES) null else answer != null)
            if (answer != null) took(answer) else ui = waitingNow()
        }) { e -> ui = ui.copy(trouble = troubleOf(store, e)) }
    }

    // ---- Reading -------------------------------------------------------------------------------------

    override fun openReading(open: Boolean) {
        // Closing a finished session puts it away; a running one keeps going (its pill shows on the tabs).
        if (!open && store.reading?.finished == true) {
            // A session that counts and never reached LiferOS (it was refused, or never answered) isn't thrown away:
            // it waits on the phone and goes with the next round (a refusal for good is said there).
            val r = store.reading!!
            if (ui.readingSent != true && ReadingRules.minutes(r, store.readingLabels) > 0) Outbox.hold(store, "temple", "reading", r.record(store.readingLabels))
            ReadingTimer.dismiss(context, store)
            ui = ui.copy(readingOpen = false, readingSent = null, readingProblem = null, readingWaitsForUpdate = false, readingByHand = ByHandUi())
            ui = waitingNow()
            return
        }
        ui = ui.copy(readingOpen = open, readingByHand = ByHandUi())
    }

    override fun openByHand(open: Boolean) {
        ui = ui.copy(readingByHand = ByHandUi(open = open))
    }

    override fun addReading(title: String, startedAt: Long, minutes: Int) {
        if (ui.readingByHand.adding) return
        ui = ui.copy(readingByHand = ui.readingByHand.copy(adding = true, problem = null))
        ask({ ReadingTimer.addByHand(store, title, startedAt, minutes) }, { answer ->
            val counted = answer?.optJSONObject("reading")?.optInt("minutes") ?: minutes
            ui = ui.copy(readingByHand = ui.readingByHand.copy(adding = false, minutes = counted, sent = answer != null, waitsForUpdate = answer == null && Outbox.waitsForUpdate(store)))
            if (answer != null) took(answer) else ui = waitingNow()
        }) { e -> ui = ui.copy(readingByHand = ui.readingByHand.copy(adding = false, problem = troubleOf(store, e).text)) }
    }

    override fun startReading(title: String, where: String) {
        ReadingTimer.start(context, store, title, where)
        ui = ui.copy(readingOpen = true, readingSent = null, readingProblem = null, readingWaitsForUpdate = false)
    }

    override fun pauseReading() {
        ReadingTimer.pause(context, store)
        ui = ui.copy()
    }

    override fun resumeReading() {
        ReadingTimer.resume(context, store)
        ui = ui.copy()
    }

    override fun endReading() {
        if (store.reading?.finished != false) return
        ui = ui.copy(readingEnding = true)
        // Android's usage record is read off the main thread, then LiferOS is told.
        ask({
            ReadingTimer.finish(context, store)
            ReadingTimer.send(store)
        }, { answer -> readingAnswered(answer) }) { e -> readingFailed(e) }
    }

    override fun sendReading() {
        if (store.reading?.finished != true || ui.readingEnding) return
        ui = ui.copy(readingEnding = true, readingProblem = null)
        ask({ ReadingTimer.send(store) }, { answer -> readingAnswered(answer) }) { e -> readingFailed(e) }
    }

    override fun labelReadingApp(pkg: String, reading: Boolean) {
        store.readingLabels = store.readingLabels + (pkg to reading)
        ui = ui.copy(readingSent = null, readingProblem = null)
        ask({ ReadingTimer.send(store) }, { answer -> readingAnswered(answer) }) { e -> readingFailed(e) }
    }

    override fun allowUsageAccess() = PhoneUsage.openSettings(context)

    private fun readingAnswered(answer: JSONObject?) {
        ui = ui.copy(readingEnding = false, readingSent = answer != null, readingProblem = null, readingWaitsForUpdate = answer == null && Outbox.waitsForUpdate(store))
        if (answer != null) took(answer) else ui = waitingNow()
    }

    /** Said on the Reading screen itself (the Temple's own line is under it, out of sight). */
    private fun readingFailed(e: Throwable) {
        ui = ui.copy(readingEnding = false, readingSent = null, readingProblem = troubleOf(store, e).text)
    }

    // ---- Locking -----------------------------------------------------------------------------------

    override fun turnOnLock() = lockRequest()

    override fun dismissLockHint() {
        store.lockHintDismissed = true
        ui = ui.copy()
    }
}
