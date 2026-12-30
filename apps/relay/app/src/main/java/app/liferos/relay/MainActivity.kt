package app.liferos.relay

import android.Manifest
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.DisposableEffect
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalView
import android.view.WindowManager
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import app.liferos.relay.ui.LiferTheme
import app.liferos.relay.ui.LockScreen
import app.liferos.relay.ui.PhoneScreen
import app.liferos.relay.ui.RitualPill
import app.liferos.relay.ui.WorkoutPill
import app.liferos.relay.ui.WorkoutScreen
import app.liferos.relay.ui.RitualScreen
import app.liferos.relay.ui.Tab
import app.liferos.relay.ui.TabBar
import app.liferos.relay.ui.TempleScreen
import app.liferos.relay.ui.TodayActions
import app.liferos.relay.ui.TodayScreen
import app.liferos.relay.ui.WelcomeScreen
import app.liferos.relay.ui.ChatScreen
import app.liferos.relay.ui.GamesScreen
import app.liferos.relay.ui.NoticesScreen
import app.liferos.relay.ui.WorkspaceParts
import app.liferos.relay.ui.WorkspaceScreen
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

/** Where pairing with LiferOS is. */
sealed interface Pairing {
    data object None : Pairing
    data object Busy : Pairing
    data object Done : Pairing
    data class Failed(val why: String) : Pairing
}

/** What LiferCompanion's own page shows: the connection, what it may do on this phone, and updates. */
data class ScreenState(
    val paired: Boolean,
    /** A LiferOS to work with: a paired computer, or the online account signed in on this phone (Store.linked). */
    val linked: Boolean,
    val personName: String?,
    val host: String?,
    val status: String?,
    val lastContact: Long,
    /** The last request reached LiferOS. */
    val connected: Boolean,
    /** How it reached LiferOS last: "home" or "tailscale". */
    val via: String?,
    /** LiferOS has given it a way through Tailscale. */
    val tailscale: Boolean,
    val people: Int,
    val texts: Boolean,
    /** Android lets it send texts in several parts (long ones, and ones with emoji). */
    val longTexts: Boolean,
    val calls: Boolean,
    val notifications: Boolean,
    val battery: Boolean,
    val overlay: Boolean,
    val openNotesByItself: Boolean,
    val askedTexts: Boolean,
    val pairing: Pairing,
    val samsung: Boolean,
    val version: String,
    /** A newer LiferCompanion from LiferOS, when there is one. */
    val update: UpdateOffer?,
    /** It asks for the fingerprint or screen lock when it opens; the phone has a screen lock to ask for. */
    val lockOn: Boolean = false,
    val lockAvailable: Boolean = false,
)

/** A newer LiferCompanion LiferOS hands out: which, and whether Android lets it install it yet (it asks once). */
data class UpdateOffer(val versionName: String, val canInstall: Boolean)

/** What LiferCompanion's own page can do. */
interface ScreenActions {
    fun allow()
    fun keepRunning()
    fun setOpenNotes(on: Boolean)
    fun openAppInfo()
    fun disconnect()
    fun update()
    fun updateInBrowser()
    fun setLock(on: Boolean)
}

/**
 * LiferCompanion's screens, a tab each: Today (what LiferOS on the computer says about your day) and the Temple
 * (TempleModel.kt), each asked again when it opens, every minute while it's open, and when pulled down; the ritual
 * over them while it's open; its own page behind your avatar (connecting to LiferOS: the setup page's "Open
 * LiferCompanion" link brings the code and key; what it may do on this phone; how the connection is going); and,
 * when the person wants it, a lock in front of everything.
 */
class MainActivity : ComponentActivity(), ScreenActions, TodayActions {
    private lateinit var store: Store
    private lateinit var temple: TempleModel
    private lateinit var training: TrainingModel
    /** Runs, walks, hikes and rides recorded here (ActivityModel, ActivityService). */
    private lateinit var moves: ActivityModel
    private lateinit var food: FoodModel
    private lateinit var workspace: WorkspaceModel
    private lateinit var crm: CrmModel
    private lateinit var worlds: WorldsModel
    private lateinit var mail: MailModel
    private lateinit var chat: ChatModel
    private lateinit var notices: NoticesModel
    private lateinit var games: GamesModel
    private var resumed = false
    private var ticks by mutableIntStateOf(0)
    private var pairing by mutableStateOf<Pairing>(Pairing.None)
    private var today by mutableStateOf(TodayUi())
    private var onPhonePage by mutableStateOf(false)
    /** The notifications screen (Today's bell, or a request's notification). */
    private var onNoticesPage by mutableStateOf(false)
    private var tab by mutableStateOf(Tab.Today)
    /** Locked until the person's fingerprint or screen lock opens it (when they want that). */
    private var locked by mutableStateOf(false)
    private var awaySince = 0L
    private var asking = false
    // Kept here: SharedPreferences only holds on to listeners weakly.
    private val listener = SharedPreferences.OnSharedPreferenceChangeListener { _, key ->
        ticks++
        // Something new in chat came with the connection: the Chat tab's badge is asked for again.
        if (key == ChatNotes.NEWS && ::chat.isInitialized) chat.refreshChat()
        // A request came or was answered: the bell, and the notifications screen when it's open, are asked for again.
        // A game invitation or a game that ended: the Games tab asks LiferOS again when it's open.
        if (key == GameNotes.NEWS && ::games.isInitialized && tab == Tab.Games && !locked) games.refreshGames()
        if (key == ApprovalNotes.NEWS && ::notices.isInitialized && !locked) {
            if (onNoticesPage) notices.refreshNotices()
            refresh()
        }
    }
    private val askPermissions = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        ticks++
        RelayService.start(this)
        RelayService.nudge()
    }
    /** Android's questions for recording an activity (location, the step sensor, Bluetooth), then what was waiting. */
    private var afterAsk: (() -> Unit)? = null
    private val askForMoves = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        ticks++
        afterAsk?.invoke()
        afterAsk = null
    }
    /** Health Connect's own question: which kinds LiferCompanion may read (the Temple's Body tab). */
    private val askHealth = registerForActivityResult(androidx.health.connect.client.PermissionController.createRequestPermissionResultContract()) { granted ->
        temple.healthAnswered(granted)
        // Writing workouts may be allowed now too.
        if (::training.isInitialized) training.refreshTraining()
        if (::food.isInitialized) food.refreshFood()
        RelayService.nudge()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        store = Store(this)
        store.prefs.registerOnSharedPreferenceChangeListener(listener)
        today = TodayUi(today = store.today)
        temple = TempleModel(this, store, lifecycleScope, ::forgotten, ::askToLock) { wanted -> runCatching { askHealth.launch(wanted) } }
        training = TrainingModel(this, store, lifecycleScope, ::forgotten)
        moves = ActivityModel(this, store, lifecycleScope, ::forgotten, { wanted, then -> afterAsk = then; runCatching { askForMoves.launch(wanted) } }) { json -> training.takeTraining(json) }
        food = FoodModel(this, store, lifecycleScope, ::forgotten)
        workspace = WorkspaceModel(this, store, lifecycleScope, ::forgotten)
        // The CRM's Email writes from Mail here; Mail's CRM tags open the record.
        crm = CrmModel(this, store, lifecycleScope, ::forgotten) { address, name, record -> writeEmail(address, name, record) }
        worlds = WorldsModel(this, store, lifecycleScope, ::forgotten)
        mail = MailModel(this, store, lifecycleScope, ::forgotten) { id -> openCrmRecord(id) }
        chat = ChatModel(this, store, lifecycleScope, ::forgotten)
        notices = NoticesModel(this, store, lifecycleScope, ::forgotten, ::openFromNotice) { closeNotices() }
        games = GamesModel(this, store, lifecycleScope, ::forgotten)
        locked = store.lockOn && store.linked
        secure()
        handle(intent)
        setContent {
            LiferTheme {
                val tick = ticks
                val state = remember(tick, pairing) { screenState() }
                val ritual = remember(tick) { store.ritual }
                val reading = remember(tick) { store.reading }
                val step by Updater.step.collectAsState()
                val ui = temple.ui
                val ws = workspace.ui
                val tr = training.ui
                val fd = food.ui
                val mv = moves.ui
                val live by Live.view.collectAsState()
                val recording = live.recording?.started == true
                BackHandler(enabled = onPhonePage || onNoticesPage || ui.ritualOpen || ui.readingOpen || tr.workoutOpen || tr.editing != null || tr.routine != null || tr.own != null || tr.platesAt != null || mv.open || mv.page != null || mv.historyOpen || mv.gear != null || mv.sensorsOpen || mv.goalOpen || (tab != Tab.Today && !locked)) {
                    when {
                        mv.gear != null -> moves.closeGear()
                        mv.sensorsOpen -> moves.openSensors(false)
                        mv.goalOpen -> moves.openGoal(false)
                        mv.page != null -> moves.closeActivity()
                        mv.historyOpen -> moves.openHistory(false)
                        mv.open -> moves.closeRecorder()
                        tab == Tab.Games && games.canGoBack -> games.back()
                        fd.draft != null -> food.closeDraft()
                        tr.sheet != null -> training.trainSheet(null)
                        tr.platesAt != null -> training.closePlates()
                        tr.editing != null -> training.closeEdit()
                        tr.own != null -> training.closeOwn()
                        tr.routine != null -> training.closeRoutine()
                        tr.workoutOpen && tr.result != null && tr.session == null -> training.closeResult()
                        tr.workoutOpen -> training.openWorkout(false)
                        ui.ritualOpen -> temple.openRitual(false)
                        ui.readingOpen -> temple.openReading(false)
                        onNoticesPage -> closeNotices()
                        onPhonePage -> onPhonePage = false
                        tab == Tab.Workspace && workspace.ui.section == WsSection.Crm && crm.canGoBack -> crm.crmBack()
                        tab == Tab.Workspace && workspace.ui.section == WsSection.Mail && mail.canGoBack -> mail.back()
                        tab == Tab.Workspace && workspace.ui.section == WsSection.Worlds && worlds.canGoBack -> worlds.worldsBack()
                        tab == Tab.Workspace && workspace.canGoBack -> workspace.back()
                        tab == Tab.Chat && chat.canGoBack -> chat.back()
                        else -> openTab(Tab.Today)
                    }
                }
                // The screen stays on while the breathing guide shows.
                val view = LocalView.current
                // And while a workout's screen shows, when the person asked for it.
                val keepOn = (ui.ritualOpen && ritual != null && !ritual.finished && !ritual.paused && ritual.pattern != "none") || (tr.workoutOpen && tr.session != null && tr.screenOn) || (mv.open && recording && mv.screenOn)
                DisposableEffect(keepOn) {
                    view.keepScreenOn = keepOn
                    onDispose { view.keepScreenOn = false }
                }
                Box(Modifier.fillMaxSize()) {
                    AnimatedContent(
                        targetState = when {
                            !state.linked -> "welcome"
                            onPhonePage -> "phone"
                            onNoticesPage -> "notices"
                            else -> "tabs"
                        },
                        transitionSpec = { fadeIn(tween(180)) togetherWith fadeOut(tween(120)) },
                        label = "screen",
                    ) { screen ->
                        when (screen) {
                            "welcome" -> WelcomeScreen(state)
                            "phone" -> PhoneScreen(state, step, this@MainActivity) { onPhonePage = false }
                            "notices" -> NoticesScreen(notices.ui, notices)
                            else -> Column(Modifier.fillMaxSize()) {
                                Box(Modifier.weight(1f)) {
                                    AnimatedContent(tab, transitionSpec = { fadeIn(tween(160)) togetherWith fadeOut(tween(100)) }, label = "tab") { shown ->
                                        when (shown) {
                                            Tab.Today -> TodayScreen(today, phoneLine(state), this@MainActivity)
                                            Tab.Workspace -> WorkspaceScreen(ws, workspace, WorkspaceParts(workspace.pictures, crm.ui, crm, mail.ui, mail, crm::appeared, mail::appeared, worlds.ui, worlds, worlds::appeared))
                                            Tab.Chat -> ChatScreen(chat.ui, chat)
                                            Tab.Temple -> TempleScreen(ui, temple.journal, today.today?.person, ritual, !store.lockOn && !store.lockHintDismissed && AppLock.available(this@MainActivity), temple, temple.body, tr, training, fd, food, food::thumbOf, moves = mv, moveActions = moves, recording = recording && live.recording?.state != "finished", reading = reading)
                                            Tab.Games -> GamesScreen(games.ui, games, games.played)
                                        }
                                    }
                                }
                                if (ritual != null && !ui.ritualOpen) RitualPill(ritual) { temple.openRitual(true) }
                                if (reading != null && !ui.readingOpen) app.liferos.relay.ui.ReadingPill(reading) { temple.openReading(true) }
                                tr.session?.let { s -> if (!tr.workoutOpen) WorkoutPill(s) { training.openWorkout(true) } }
                                if (recording && !mv.open) app.liferos.relay.ui.RecordingPill(live) { moves.openRecorder(null) }
                                TabBar(tab, chat.ui.home?.unread ?: 0, gamesNews = games.ui.home?.marks?.values?.any { it.news } == true, onTab = ::openTab)
                            }
                        }
                    }
                    if (ui.ritualOpen && state.linked) RitualScreen(ritual, ui.data?.rituals.orEmpty(), store.ritualSetup, ui.ritualSent, temple)
                    if (ui.readingOpen && state.linked) {
                        val labels = remember(tick) { store.readingLabels }
                        // Asked again on coming back from Android's Usage access page (onResume ticks).
                        val usageAllowed = remember(tick) { PhoneUsage.allowed(this@MainActivity) }
                        val apps = remember(reading, labels) { reading?.takeIf { it.finished }?.let { ReadingTimer.apps(this@MainActivity, it, labels) }.orEmpty() }
                        app.liferos.relay.ui.ReadingScreen(reading, apps, labels, usageAllowed, store.readingWhere, ui.readingSent, ui.readingEnding, temple, ui.readingByHand, ui.readingProblem, ui.readingWaitsForUpdate)
                    }
                    if (tr.workoutOpen && state.linked) WorkoutScreen(tr, training)
                    if (mv.open && state.linked) app.liferos.relay.ui.RecordScreen(mv, live, tr.data, moves)
                    // History under an activity's page (one opened from the log or a best comes back to it).
                    if (mv.historyOpen && state.linked) app.liferos.relay.ui.HistoryScreen(mv, moves)
                    mv.page?.let { page -> if (state.linked) app.liferos.relay.ui.ActivityPageScreen(mv, page, moves) }
                    if (tr.editing != null && state.linked) app.liferos.relay.ui.WorkoutEditScreen(tr, training)
                    if (tr.routine != null && state.linked) app.liferos.relay.ui.RoutineEditScreen(tr, training)
                    if (tr.own != null && state.linked) app.liferos.relay.ui.OwnExerciseScreen(tr, training)
                    if (locked && state.linked) LockScreen(::unlock)
                }
            }
        }
        // The tab on screen is asked for when LiferCompanion comes on screen, and every minute while it stays there.
        lifecycleScope.launch {
            repeatOnLifecycle(Lifecycle.State.RESUMED) {
                while (true) {
                    if (!locked) {
                        refreshTab()
                        // The Chat tab's badge stays current whichever tab is open.
                        if (tab != Tab.Chat) chat.refreshChat()
                    }
                    delay(60_000)
                }
            }
        }
    }

    private fun openTab(next: Tab) {
        if (next == tab) return
        tab = next
        chat.visible = resumed && next == Tab.Chat
        if (next == Tab.Chat) chat.appeared()
        if (next == Tab.Today && (temple.todayStale || today.today == null)) {
            temple.todayAsked()
            refresh()
        }
        if (next == Tab.Temple) temple.refreshTemple()
        if (next == Tab.Workspace) workspace.refreshWorkspace()
        if (next == Tab.Games) games.appeared()
    }

    /** The tab on screen, asked for again (in the Workspace, the part on screen too). */
    private fun refreshTab() = when (tab) {
        Tab.Today -> refresh()
        Tab.Workspace -> {
            workspace.refreshWorkspace()
            when (workspace.ui.section) {
                WsSection.Crm -> crm.refreshCrm()
                WsSection.Mail -> if (mail.ui.compose == null) mail.refreshMail() else Unit
                WsSection.Worlds -> worlds.refreshWorlds()
                else -> Unit
            }
        }
        Tab.Chat -> if (chat.ui.chat == null) chat.refreshChat() else Unit
        Tab.Temple -> if (temple.ui.tab == TempleTab.Train) training.refreshTraining() else if (temple.ui.tab == TempleTab.Food) food.refreshFood() else temple.refreshTemple()
        Tab.Games -> games.refreshGames()
    }

    /** Write an email from Mail here (the CRM's Email; it goes on the record's timeline). */
    private fun writeEmail(address: String, name: String, recordId: String?) {
        tab = Tab.Workspace
        workspace.section(WsSection.Mail)
        mail.writeTo(address, name, recordId)
    }

    /** A record in the CRM here (Mail's Lead and Contact tags). */
    private fun openCrmRecord(id: String) {
        tab = Tab.Workspace
        workspace.section(WsSection.Crm)
        mail.closeEmail()
        crm.openRecord(id)
    }

    // ---- Locking ---------------------------------------------------------------------------------

    /**
     * Hidden from the recent apps' pictures while the lock is on (Android 13 and later), but never
     * from the person's own screenshots: FLAG_SECURE blocked those too, and the owner wants them.
     */
    private fun secure() {
        window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        if (Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(!store.lockOn)
    }

    private fun unlock() {
        if (asking) return
        asking = true
        AppLock.ask(this, "Unlock LiferCompanion") { ok ->
            asking = false
            if (ok) {
                locked = false
                refreshTab()
            }
        }
    }

    /** Turning the lock on: the person shows it's them first, so they know it works. */
    private fun askToLock() = setLock(true)

    override fun setLock(on: Boolean) {
        if (!on) {
            store.lockOn = false
            secure()
            ticks++
            return
        }
        if (!AppLock.available(this)) return
        AppLock.ask(this, "Lock LiferCompanion") { ok ->
            if (ok) {
                store.lockOn = true
                secure()
            }
            ticks++
        }
    }

    override fun onStop() {
        awaySince = System.currentTimeMillis()
        super.onStop()
    }

    override fun onStart() {
        super.onStart()
        if (store.lockOn && store.linked && awaySince > 0 && System.currentTimeMillis() - awaySince > AppLock.AWAY_MS) locked = true
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handle(intent)
    }

    override fun onResume() {
        super.onResume()
        shown = true
        resumed = true
        chat.visible = tab == Tab.Chat
        ticks++
        if (locked) unlock()
        RelayService.start(this)
        // The phone's own LiferOS answers what lives in the online account (Link.ask): opened now, so the first question
        // doesn't wait for it to load. It closes again once unused while the computer answers (RelayService).
        if (store.website.isNotBlank()) OnlineRunner.start(this, store)
        // A phone with no computer gets newer LiferCompanions from the website (at most every six hours).
        if (!store.paired) lifecycleScope.launch(Dispatchers.IO) { WebsiteUpdates.check(applicationContext, store) }
        // Back from letting it install its updates (Android may have restarted it meanwhile): the update goes on.
        val asked = store.prefs.getLong(UPDATE_WHEN_ALLOWED, 0)
        if (asked > 0 && packageManager.canRequestPackageInstalls()) {
            store.prefs.edit().remove(UPDATE_WHEN_ALLOWED).apply()
            if (System.currentTimeMillis() - asked < 10 * 60_000) Updater.start(this)
        }
    }

    override fun onPause() {
        shown = false
        resumed = false
        chat.visible = false
        super.onPause()
    }

    override fun onDestroy() {
        store.prefs.unregisterOnSharedPreferenceChangeListener(listener)
        super.onDestroy()
    }

    private fun allowed(permission: String) = checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

    private fun screenState() = ScreenState(
        paired = store.paired,
        linked = store.linked,
        personName = store.personName,
        host = store.host,
        status = store.status,
        lastContact = store.lastContact,
        connected = store.reachable,
        via = store.host?.let { if (Store.isTailnet(it)) "tailscale" else "home" },
        tailscale = store.knowsTailscale,
        people = store.people.size,
        texts = allowed(Manifest.permission.READ_SMS) && allowed(Manifest.permission.SEND_SMS),
        longTexts = allowed(Manifest.permission.READ_PHONE_STATE),
        calls = allowed(Manifest.permission.READ_CALL_LOG),
        notifications = Build.VERSION.SDK_INT < 33 || allowed(Manifest.permission.POST_NOTIFICATIONS),
        battery = getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(packageName),
        overlay = Settings.canDrawOverlays(this),
        openNotesByItself = store.openNotesByItself,
        askedTexts = store.prefs.getBoolean("askedTexts", false),
        pairing = pairing,
        samsung = Build.MANUFACTURER.equals("samsung", ignoreCase = true),
        version = BuildConfig.VERSION_NAME,
        update = Updater.newer(store)?.let { UpdateOffer(it.optString("versionName"), packageManager.canRequestPackageInstalls()) },
        lockOn = store.lockOn,
        lockAvailable = AppLock.available(this),
    )

    /** Today's line about the phone: an update, something to allow, or texts and calls going to LiferOS. */
    private fun phoneLine(state: ScreenState): PhoneLine = when {
        state.update != null -> PhoneLine("A newer LiferCompanion is ready", "Version ${state.update.versionName}: tap to update", false)
        !state.texts || !state.calls -> PhoneLine("Texts and calls", "Allow them on this phone to bring them to LiferOS", false)
        state.connected -> PhoneLine("Texts and calls", if (state.via == "tailscale") "With people in your CRM · through Tailscale" else "With people in your CRM · on your Wi‑Fi", true)
        else -> PhoneLine("Texts and calls", "Kept here until LiferOS can be reached", false)
    }

    // ---- Today ---------------------------------------------------------------------------------

    private fun troubleOf(e: Throwable): Trouble = when (e) {
        is Refused -> Trouble(e.message ?: "LiferOS couldn’t do that.", if (e.code == "closed") Trouble.Kind.Closed else if (e.code == "off") Trouble.Kind.Off else Trouble.Kind.Other)
        is Unreachable -> Trouble(
            if (store.knowsTailscale) "Can’t reach LiferOS. Is your computer on, with Tailscale on there and here?" else "Can’t reach LiferOS. Away from home, Tailscale gets your phone there.",
            Trouble.Kind.Unreachable,
        )
        else -> Trouble(e.message ?: "LiferOS didn’t answer as expected.", Trouble.Kind.Other)
    }

    private fun forgotten(e: Forgotten) {
        store.forget()
        RelayService.stop(this)
        pairing = Pairing.Failed(e.message ?: "LiferOS doesn’t know this phone any more.")
        ticks++
    }

    override fun refresh() {
        if (!store.linked || today.loading) return
        today = today.copy(loading = true)
        lifecycleScope.launch(Dispatchers.IO) {
            // The photo LiferOS sent last (it sends it again only when it's another one).
            val mine = today.today?.person?.pictureId?.takeIf { Pictures.has(it) }.orEmpty()
            val asked = runCatching { Link.ask(store, "today", "summary", JSONObject().put("pictureId", mine)) }
            withContext(Dispatchers.Main) {
                asked.fold(
                    onSuccess = { answer -> took(answer) },
                    onFailure = { e ->
                        if (e is Forgotten) forgotten(e)
                        today = today.copy(loading = false, trouble = troubleOf(e))
                    },
                )
            }
        }
    }

    private fun took(answer: JSONObject?) {
        val at = System.currentTimeMillis()
        if (answer == null) {
            today = today.copy(loading = false, marking = null)
            return
        }
        // A new photo of the person: kept by its fingerprint, and out of what's kept as Today.
        answer.optJSONObject("person")?.let { p ->
            val picture = p.optString("picture")
            if (picture.isNotBlank()) Pictures.keep(p.optString("pictureId"), picture)
            p.remove("picture")
        }
        store.keepToday(answer, at)
        today = TodayUi(today = todayOf(answer, at))
    }

    override fun openBody() {
        onPhonePage = false
        tab = Tab.Temple
        temple.tab(TempleTab.Body)
    }

    override fun openFood() {
        onPhonePage = false
        tab = Tab.Temple
        temple.tab(TempleTab.Food)
    }

    override fun startTraining(routineId: String?) {
        onPhonePage = false
        tab = Tab.Temple
        temple.tab(TempleTab.Train)
        if (routineId != null) training.startWorkout(routineId)
    }

    override fun markHabit(id: String, done: Boolean) {
        val shown = today.today ?: return
        val temple = shown.temple ?: return
        // Shown at once; put back if LiferOS couldn't keep it.
        today = today.copy(today = shown.copy(temple = temple.copy(habits = temple.habits.map { if (it.id == id) it.copy(done = done) else it })), marking = id)
        lifecycleScope.launch(Dispatchers.IO) {
            val asked = runCatching { Link.ask(store, "temple", "habit", JSONObject().put("id", id).put("done", done).put("day", shown.day)) }
            withContext(Dispatchers.Main) {
                asked.fold(
                    onSuccess = { answer -> took(answer) },
                    onFailure = { e ->
                        if (e is Forgotten) forgotten(e)
                        today = today.copy(today = shown, marking = null, trouble = troubleOf(e))
                    },
                )
            }
        }
    }

    override fun openGames(tab: String) {
        onPhonePage = false
        openTab(Tab.Games)
        games.open(tab)
    }

    override fun openPhone() {
        onPhonePage = true
        ticks++
    }

    override fun openNotices() {
        onPhonePage = false
        onNoticesPage = true
        notices.refreshNotices()
    }

    /** Back to the tabs, with the bell asked for again (something may have been read or answered). */
    private fun closeNotices() {
        onNoticesPage = false
        refresh()
    }

    /** Opening a notification: its record in the CRM, or Mail. */
    private fun openFromNotice(opens: NoticeOpens) {
        onNoticesPage = false
        when (opens.kind) {
            "record" -> opens.id?.let(::openCrmRecord)
            "mail" -> {
                tab = Tab.Workspace
                workspace.section(WsSection.Mail)
                mail.refreshMail()
            }
            // Shoes or a bike to replace: the Temple's Train view, with the gear.
            "train" -> {
                tab = Tab.Temple
                temple.tab(TempleTab.Train)
                training.refreshTraining()
            }
        }
    }

    // ---- Connecting ----------------------------------------------------------------------------

    /** The pictures and files another app shared (one, or several). */
    @Suppress("DEPRECATION")
    private fun sharedStreams(intent: Intent?): List<Uri> {
        if (intent == null) return emptyList()
        return when (intent.action) {
            Intent.ACTION_SEND -> listOfNotNull(if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java) else intent.getParcelableExtra(Intent.EXTRA_STREAM))
            Intent.ACTION_SEND_MULTIPLE -> (if (Build.VERSION.SDK_INT >= 33) intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java) else intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM)).orEmpty()
            else -> emptyList()
        }
    }

    /** The setup page's "Open LiferCompanion": liferos-relay://pair?k=…&c=…&h=…&a=…&n=… */
    private fun handle(intent: Intent?) {
        // Pictures and files shared from another app: into the Workspace, on a new page or a card (or added to a page).
        val streams = sharedStreams(intent)
        if (streams.isNotEmpty()) {
            val shared = intent?.getStringExtra(Intent.EXTRA_TEXT).orEmpty().trim()
            val subject = intent?.getStringExtra(Intent.EXTRA_SUBJECT).orEmpty().trim()
            setIntent(Intent(this, MainActivity::class.java))
            if (!store.linked) return
            tab = Tab.Workspace
            onPhonePage = false
            workspace.section(if (workspace.ui.section == WsSection.Boards) WsSection.Boards else WsSection.Pages)
            workspace.refreshWorkspace()
            workspace.capture(Capture(text = shared, title = subject, kind = if (workspace.ui.section == WsSection.Boards) CaptureKind.Card else CaptureKind.Page, boardId = store.workspace?.boards?.firstOrNull()?.id))
            workspace.captureFiles(streams)
            return
        }
        // Shared from another app (Android's share sheet): put in the Workspace, as a page, an addition or a card.
        if (intent?.action == Intent.ACTION_SEND && intent.type?.startsWith("text/") == true) {
            val shared = intent.getStringExtra(Intent.EXTRA_TEXT).orEmpty().trim()
            val subject = intent.getStringExtra(Intent.EXTRA_SUBJECT).orEmpty().trim()
            setIntent(Intent(this, MainActivity::class.java))
            if (!store.linked || (shared.isEmpty() && subject.isEmpty())) return
            val link = Regex("https?://\\S+").find(shared)?.value
            tab = Tab.Workspace
            onPhonePage = false
            workspace.refreshWorkspace()
            workspace.capture(Capture(text = shared, title = subject, link = link, boardId = store.workspace?.boards?.firstOrNull()?.id))
            return
        }
        // A chat notification: that conversation, on the Chat tab.
        if (intent?.action == CHAT) {
            val with = ChatNotes.withOf(intent)
            setIntent(Intent(this, MainActivity::class.java))
            if (!store.linked || with == null) return
            tab = Tab.Chat
            onPhonePage = false
            chat.visible = resumed
            chat.open(with)
            return
        }
        // A game's notification: the Games tab, on that game.
        if (intent?.action == GAMES) {
            val which = intent.getStringExtra(GameNotes.TAB)
            setIntent(Intent(this, MainActivity::class.java))
            if (!store.linked) return
            onPhonePage = false
            onNoticesPage = false
            tab = Tab.Games
            games.open(which)
            return
        }
        // A request's notification: the notifications screen, with it on top.
        if (intent?.action == NOTICES) {
            setIntent(Intent(this, MainActivity::class.java))
            if (!store.linked) return
            openNotices()
            return
        }
        // A workout's notification: the workout.
        if (intent?.action == WORKOUT) {
            setIntent(Intent(this, MainActivity::class.java))
            tab = Tab.Temple
            onPhonePage = false
            temple.tab(TempleTab.Train)
            training.openWorkout(true)
            return
        }
        // A run, walk or ride's notification: its recording screen.
        if (intent?.action == ACTIVITY) {
            setIntent(Intent(this, MainActivity::class.java))
            tab = Tab.Temple
            onPhonePage = false
            temple.tab(TempleTab.Train)
            moves.openRecorder(null)
            return
        }
        // A reading session's notification: the session, on the Temple.
        if (intent?.action == READING) {
            setIntent(Intent(this, MainActivity::class.java))
            tab = Tab.Temple
            onPhonePage = false
            temple.openReading(true)
            return
        }
        // The ritual's notification: the ritual, on the Temple.
        if (intent?.action == RITUAL) {
            setIntent(Intent(this, MainActivity::class.java))
            tab = Tab.Temple
            onPhonePage = false
            temple.openRitual(true)
            return
        }
        // The update notification's Update, and "Finish updating".
        if (intent?.action == UPDATE || intent?.action == CONFIRM) {
            setIntent(Intent(this, MainActivity::class.java))
            if (intent.action == UPDATE) update() else Updater.showQuestion(this)
            return
        }
        val data = intent?.data ?: return
        // The website's "Open in LiferCompanion" (its Download page): liferos-relay://online?site=https://… sets which
        // website this phone signs in to, then its sign-in shows (a phone with no computer, 2026-12-11).
        if (data.scheme == "liferos-relay" && data.host == "online") {
            setIntent(Intent(this, MainActivity::class.java))
            val site = data.getQueryParameter("site")?.trim()?.trimEnd('/')
            if (site != null && Regex("^https://[A-Za-z0-9.-]+(:[0-9]+)?$").matches(site) && site != store.website) {
                store.website = site
                OnlineRunner.reload(this, store)
            }
            if (store.linked) onPhonePage = true
            return
        }
        if (data.scheme != "liferos-relay" || data.host != "pair") return
        // Once: turning the phone doesn't pair again.
        setIntent(Intent(this, MainActivity::class.java))
        val key = data.getQueryParameter("k")
        val code = data.getQueryParameter("c")
        val host = data.getQueryParameter("h")
        val others = data.getQueryParameter("a")?.split(',')?.map { it.trim() }?.filter { it.isNotEmpty() }.orEmpty()
        val name = data.getQueryParameter("n")
        if (key == null || code == null || host == null) {
            pairing = Pairing.Failed("This link has lost its code. Scan the code in LiferOS again.")
            return
        }
        pairing = Pairing.Busy
        lifecycleScope.launch(Dispatchers.IO) {
            val result = runCatching { Link.pair(store, host, others, code, key, name, deviceName()) }
            withContext(Dispatchers.Main) {
                pairing = result.fold({ Pairing.Done }, { Pairing.Failed(it.message ?: "LiferCompanion couldn’t connect to LiferOS.") })
                if (result.isSuccess) {
                    RelayService.start(this@MainActivity)
                    allow()
                    refresh()
                }
                ticks++
            }
        }
    }

    private fun deviceName(): String = Settings.Global.getString(contentResolver, Settings.Global.DEVICE_NAME)?.takeIf { it.isNotBlank() } ?: "${Build.MANUFACTURER} ${Build.MODEL}"

    override fun allow() {
        store.prefs.edit().putBoolean("askedTexts", true).apply()
        val wanted = mutableListOf(Manifest.permission.READ_SMS, Manifest.permission.SEND_SMS, Manifest.permission.READ_PHONE_STATE, Manifest.permission.READ_CALL_LOG)
        if (Build.VERSION.SDK_INT >= 33) wanted += Manifest.permission.POST_NOTIFICATIONS
        askPermissions.launch(wanted.filterNot(::allowed).toTypedArray())
    }

    override fun keepRunning() {
        runCatching { startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName"))) }
    }

    override fun setOpenNotes(on: Boolean) {
        store.openNotesByItself = on
        if (on && !Settings.canDrawOverlays(this)) {
            runCatching { startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName"))) }
        }
        ticks++
    }

    override fun openAppInfo() {
        startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null)))
    }

    override fun disconnect() {
        lifecycleScope.launch(Dispatchers.IO) {
            // LiferOS forgets this phone too, when it can be reached (otherwise it's taken off in LiferOS).
            runCatching { Link.call(store, "leave", readTimeoutMs = 10_000) }
            store.forget()
            RelayService.stop(this@MainActivity)
            withContext(Dispatchers.Main) {
                pairing = Pairing.None
                today = TodayUi()
                onPhonePage = false
                ticks++
            }
        }
    }

    override fun update() {
        if (!packageManager.canRequestPackageInstalls()) {
            // Android asks once whether LiferCompanion may install its updates; the update goes on when the person comes back.
            store.prefs.edit().putLong(UPDATE_WHEN_ALLOWED, System.currentTimeMillis()).apply()
            if (runCatching { startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:$packageName"))) }.isSuccess) return
            store.prefs.edit().remove(UPDATE_WHEN_ALLOWED).apply()
        }
        Updater.start(this)
    }

    /** The same update from the browser: LiferOS's page for installing it by hand. */
    override fun updateInBrowser() {
        // A phone with no computer downloads it from the website, as it was first downloaded.
        val address = store.host?.let { "http://$it/relay/update" } ?: store.website.trimEnd('/').takeIf { it.startsWith("https://") }?.let { "$it/download/LiferCompanion.apk" } ?: return
        runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(address))) }
    }

    companion object {
        /** The ritual's notification. */
        const val RITUAL = "app.liferos.relay.action.RITUAL"
        /** A reading session's notification. */
        const val READING = "app.liferos.relay.action.READING"
        /** A workout's notification. */
        const val WORKOUT = "app.liferos.relay.action.WORKOUT"
        /** A run, walk or ride's notification. */
        const val ACTIVITY = "app.liferos.relay.action.ACTIVITY"
        /** A chat notification: its conversation. */
        const val CHAT = "app.liferos.relay.action.CHAT"
        /** A request's notification: the notifications screen. */
        const val NOTICES = "app.liferos.relay.action.NOTICES"
        /** A game's notification: the Games tab, on that game. */
        const val GAMES = "app.liferos.relay.action.GAMES"
        /** The update notification's Update. */
        const val UPDATE = "app.liferos.relay.action.UPDATE"
        /** "Finish updating": Android's question comes up. */
        const val CONFIRM = "app.liferos.relay.action.CONFIRM_UPDATE"

        /** Its screen is in front, so Android's question about an update can come up over it. */
        @Volatile
        var shown = false
            private set

        /** When Update sent the person to allow it to install its updates. */
        private const val UPDATE_WHEN_ALLOWED = "updateWhenAllowed"
    }
}
