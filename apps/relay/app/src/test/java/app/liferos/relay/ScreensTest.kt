package app.liferos.relay

import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import app.liferos.relay.ui.LiferTheme
import app.liferos.relay.ui.LockScreen
import app.liferos.relay.ui.PhoneScreen
import app.liferos.relay.ui.RitualScreen
import app.liferos.relay.ui.WorkoutScreen
import app.liferos.relay.ui.Tab
import app.liferos.relay.ui.TabBar
import app.liferos.relay.ui.TempleScreen
import app.liferos.relay.ui.Quests
import app.liferos.relay.ui.templeSkyFill
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.unit.dp
import app.liferos.relay.ui.TodayActions
import app.liferos.relay.ui.TodayScreen
import app.liferos.relay.ui.NoticesScreen
import app.liferos.relay.ui.WelcomeScreen
import app.liferos.relay.ui.ChatScreen
import app.liferos.relay.ui.WorkspaceParts
import app.liferos.relay.ui.WorkspaceScreen
import app.liferos.relay.ui.GamesScreen
import app.liferos.relay.ui.PanelCard
import app.liferos.relay.ui.ReplayCard
import app.liferos.relay.ui.GearContent
import android.net.Uri
import androidx.compose.ui.graphics.asImageBitmap
import com.github.takahirom.roborazzi.captureRoboImage
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.ui.Modifier
import org.json.JSONObject
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/**
 * LiferCompanion's screens drawn on the computer, in both looks, at a Pixel 9's size: Today (with your Temple, a
 * focus session and habits; away from LiferOS; on a first open), the Temple, the Workspace (pages, boards, the CRM and
 * Mail), its own page, and the welcome before it's connected. The pictures go to tests/.out/companion
 * (npm run relay:shots) for a person to look at.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], qualifiers = "en-rGB-w412dp-h915dp-xxhdpi")
class ScreensTest {
    private val out = File(System.getProperty("liferos.shots")?.takeIf { it.isNotBlank() } ?: "build/shots")

    private fun shot(name: String, content: @Composable () -> Unit) {
        for (dark in listOf(true, false)) {
            captureRoboImage(File(out, "$name-${if (dark) "dark" else "light"}.png").path) { LiferTheme(dark) { content() } }
        }
    }

    private val now = System.currentTimeMillis()
    private val minute = 60_000L

    private val sam = TodayPerson("Sam Carter", "🦊", Color(0xFFDA8FFF), Color(0xFF8944AB))
    private val temple = TempleToday(
        character = Level(3, 61, 2598),
        xpToday = 35,
        streak = 21,
        attributes = listOf(
            AttributeToday("vitality", "Vitality", Level(2, 140, 283), 12),
            AttributeToday("knowledge", "Knowledge", Level(3, 417, 520), 10),
            AttributeToday("spirit", "Spirit", Level(1, 64, 100), 0),
            AttributeToday("dexterity", "Dexterity", Level(4, 512, 800), 25),
            AttributeToday("endurance", "Endurance", Level(2, 90, 283), 0),
        ),
        habits = listOf(
            HabitToday("h-water", "Drink 2 litres of water", false, 20, "vitality"),
            HabitToday("h-read", "Read 20 pages", true, 1, "knowledge"),
            HabitToday("h-plan", "Plan tomorrow before bed", false, 3, "spirit"),
        ),
    )
    private val today = Today(sam, "2026-10-13", temple, null, FocusNow("deep", 50, 12 * minute, 38 * minute, false), now, NoticeCount(3, 1), BodyGlance(61, "Good to go", 7400, 8290, 399))

    private val nothing = object : TodayActions {
        override fun refresh() = Unit
        override fun markHabit(id: String, done: Boolean) = Unit
        override fun openPhone() = Unit
        override fun openNotices() = Unit
        override fun openBody() = Unit
        override fun startTraining(routineId: String?) = Unit
        override fun openFood() = Unit
        override fun openGames(tab: String) = Unit
    }

    /** The Body tab as LiferOS works it out (body.ts), for a person with a watch: a month of days, Energy with why. */
    private val bodyData: BodyData = run {
        val days = org.json.JSONArray()
        for (i in 0 until 30) {
            val d = java.time.LocalDate.parse("2026-10-13").minusDays((29 - i).toLong()).toString()
            days.put(JSONObject().put("day", d).put("steps", 5200 + (i * 937) % 6100).put("asleepMin", 380 + (i * 53) % 130).put("restingHr", 56 + i % 4).put("energy", 55 + (i * 17) % 40).put("workoutMin", if (i % 2 == 0) 35 else 0))
        }
        val curve = org.json.JSONArray()
        listOf(410 to 77, 420 to 76, 480 to 70, 540 to 67, 600 to 64, 623 to 61).forEach { (m, v) -> curve.put(JSONObject().put("minute", m).put("value", v)) }
        val reasons = org.json.JSONArray()
            .put(JSONObject().put("text", "You slept 6 h 39 min, a little under the 8 hours most people do best on.").put("effect", "even"))
            .put(JSONObject().put("text", "Plenty of deep and dream sleep.").put("effect", "up"))
            .put(JSONObject().put("text", "Your resting heart rate is 4 beats above your normal (stress, a late meal or a cold coming on can do that).").put("effect", "down"))
        bodyOf(
            JSONObject()
                .put("day", "2026-10-13")
                .put("connected", true)
                .put("phone", JSONObject().put("name", "Pixel 9").put("at", "2026-10-13T08:23:00Z").put("granted", org.json.JSONArray(listOf("steps", "sleep", "exercise", "restingHr", "hrv", "weight", "water"))).put("background", true))
                .put("energy", JSONObject().put("morning", 77).put("now", 61).put("label", "Good to go").put("reasons", reasons).put("curve", curve).put("missing", org.json.JSONArray()).put("wokeAt", 410))
                .put("today", JSONObject().put("steps", 7400).put("stepsNormal", 8290).put("distanceM", 5200).put("floors", 6).put("activeKcal", 380).put("restingHr", 58).put("restingNormal", 54).put("hrv", 49.0).put("hrvNormal", 48).put("weightKg", 78.4).put("weightChange", -0.9).put("waterMl", 1500))
                .put("sleep", JSONObject().put("day", "2026-10-13").put("asleepMin", 399).put("inBedMin", 419).put("bedtime", 1340).put("wake", 410).put("usualBedtime", 1395).put("deepMin", 80).put("lightMin", 219).put("remMin", 100).put("awakeMin", 20))
                .put("workouts", org.json.JSONArray().put(JSONObject().put("day", "2026-10-13").put("label", "Strength training").put("minutes", 45).put("manual", true).put("xp", 90)).put(JSONObject().put("day", "2026-10-11").put("label", "Run").put("minutes", 35).put("xp", 70)))
                .put("week", JSONObject().put("minutes", 80).put("lastWeek", 140))
                .put("you", JSONObject().put("heightCm", 180).put("weightKg", 88.2).put("weightFrom", "health").put("sex", "male").put("birthYear", 1990).put("bmi", 27.2).put("bmiWords", "above the healthy range (overweight)").put("restingKcal", 1812).put("effort", 1.14).put("maxHr", 183).put("missing", org.json.JSONArray()))
                .put("calories", JSONObject().put("total", 1610).put("resting", 1230).put("active", 380).put("activeEstimated", false).put("totalEstimated", true))
                .put("xpToday", 143)
                .put("days", days),
            now,
        )
    }

    private val phoneOk = PhoneLine("Texts and calls", "With people in your CRM · through Tailscale", true)

    @Test
    fun today() = shot("today") { TodayScreen(TodayUi(today = today), phoneOk, nothing) }

    @Test
    fun todayAway() = shot("today-away") {
        TodayScreen(
            TodayUi(today = today.copy(focus = null, fetchedAt = now - 47 * minute), trouble = Trouble("Can’t reach LiferOS. Is your computer on, with Tailscale on there and here?", Trouble.Kind.Unreachable)),
            PhoneLine("Texts and calls", "Kept here until LiferOS can be reached", false),
            nothing,
        )
    }

    @Test
    fun todayFirst() = shot("today-first") {
        TodayScreen(TodayUi(trouble = Trouble("LiferOS isn’t open on your computer. Open it there, and your phone reaches your things again.", Trouble.Kind.Closed)), phoneOk, nothing)
    }

    private val state = ScreenState(
        paired = true, linked = true, personName = "Sam", host = "100.101.102.103:5175", status = "Connected to Sam’s LiferOS through Tailscale", lastContact = now - 2 * minute,
        connected = true, via = "tailscale", tailscale = true, people = 42, texts = true, longTexts = true, calls = true, notifications = true, battery = false,
        overlay = false, openNotesByItself = false, askedTexts = true, pairing = Pairing.Done, samsung = false, version = "1.0.411600", update = UpdateOffer("1.0.411700", true),
    )

    private val actions = object : ScreenActions {
        override fun allow() = Unit
        override fun keepRunning() = Unit
        override fun setOpenNotes(on: Boolean) = Unit
        override fun openAppInfo() = Unit
        override fun disconnect() = Unit
        override fun update() = Unit
        override fun updateInBrowser() = Unit
        override fun setLock(on: Boolean) = Unit
    }

    @Test
    fun phone() = shot("phone") { PhoneScreen(state, UpdateStep.Idle, actions) {} }

    @Test
    fun phoneAtHome() = shot("phone-home") { PhoneScreen(state.copy(via = "home", tailscale = false, update = null, host = "192.168.1.146:5175", battery = true), UpdateStep.Idle, actions) {} }

    @Test
    fun welcome() = shot("welcome") { WelcomeScreen(state.copy(paired = false, linked = false, pairing = Pairing.None)) }

    // ---- The Temple ----

    private fun lv(level: Int, into: Int, need: Int) = Level(level, into, need)
    private fun sub(key: String, label: String, level: Int, into: Int, need: Int, counts: String?) = SubView(key, label, "", counts, if (counts == null) "Quests and habits count here." else null, lv(level, into, need))
    private val templeData = TempleData(
        day = "2026-10-13", character = lv(3, 61, 2598), xpToday = 35, xpWeek = 182, streak = 21, questsDone30 = 4,
        attributes = listOf(
            AttributeView("vitality", "Vitality", "Workouts and physical health", lv(2, 140, 283), 12, listOf(sub("vitality.conditioning", "Conditioning", 2, 40, 283, null), sub("vitality.recovery", "Recovery", 1, 20, 100, null), sub("vitality.fuel", "Fuel", 2, 80, 283, null))),
            AttributeView("knowledge", "Knowledge", "Learning and study", lv(3, 417, 520), 10, listOf(sub("knowledge.academy", "Academy", 2, 10, 283, "Academy puzzles solved"), sub("knowledge.reading", "Reading", 2, 90, 283, "Focus sessions on your computer, and Reading on your phone"), sub("knowledge.remembering", "Remembering", 1, 30, 100, "Flashcards in the Academy"))),
            AttributeView("spirit", "Spirit", "Mindfulness, planning and reflection", lv(1, 64, 100), 0, emptyList()),
            AttributeView("dexterity", "Dexterity", "Creating and getting things done", lv(4, 512, 800), 25, emptyList()),
            AttributeView("endurance", "Endurance", "Consistency and discipline", lv(2, 90, 283), 0, emptyList()),
        ),
        habits = listOf(
            HabitView("h1", "Drink 2 litres of water", "vitality", "Vitality · Fuel", true, false, true, true, 20, 21),
            HabitView("h2", "Read 20 pages", "knowledge", "Knowledge · Reading", true, true, true, false, 1, 4),
            HabitView("h3", "Gym session", "vitality", "Vitality · Conditioning", false, false, true, true, 3, 6),
        ),
        vices = listOf(ViceView("v1", "late-night scrolling", '.', 'c', 4, 9)),
        quests = listOf(
            QuestView("q1", "Work out three times this week", "Every week · Vitality · Conditioning", "vitality", 50, 1, 3, "times", false, false, true, true, null, null),
            QuestView("q2", "Finish five board cards this week", "Every week · Dexterity · Milestones", "dexterity", 50, 2, 5, "cards", false, false, false, false, null, null),
            QuestView("q3", "Read a chapter of a book", "Once · Knowledge · Reading", "knowledge", 10, 1, 1, "time", true, false, true, false, null, "g1"),
            QuestView("q4", "Walk 8,000 steps four days this week", "Every week · Vitality · Conditioning", "vitality", 50, 0, 4, "times", false, false, true, false, null, null, "Gamemaster", "Your steps dipped last week, and your evening reviews say walks clear your head."),
        ),
        goals = listOf(GoalView("g1", "Run a half marathon", "To feel strong again", "2026-12-12", 60, "vitality", "active", 0.5f, listOf(StepView("s1", "Buy running shoes", true), StepView("s2", "Run 5 km without stopping", false), StepView("s3", "Sign up for the race", false)), listOf("q3"))),
        latest = listOf(LatestView("a", "Finished “Temple tab”", "2026-10-13", "", 25, "dexterity", time = "14:32"), LatestView("b", "Drink 2 litres of water, 20 in a row", "2026-10-12", "", 52, "vitality", time = "07:05"), LatestView("c", "Morning calm, 10 min, calmer", "2026-10-12", "", 20, "spirit", time = "06:40")),
        rituals = listOf(RitualPreset("r1", "Morning calm", "breathwork", 10, "box", 2)),
        journalWritten = true, journalMorning = true, journalEvening = false, journalWords = 120, fetchedAt = now,
    )
    private val journalData = JournalData(
        day = "2026-10-13", today = "2026-10-13",
        text = "Slept well and finally got the Temple onto my phone.\n\nThe ritual this morning helped: ten minutes of box breathing before any screens.",
        updatedAt = "x", morning = Morning("Ship the companion", listOf("Temple tab", "Ritual timer", "The lock"), "Calm and focused"), evening = null, wordsToday = 120,
        recent = List(14) { RecentDay(java.time.LocalDate.parse("2026-10-13").minusDays(it.toLong()).toString(), it % 3 != 2, it % 2 == 0, it % 4 == 1) },
        prompts = listOf("What’s on my mind right now?", "What went well today, and why?"), maxChars = 20_000,
    )

    private val templeActions = object : TempleActions {
        override fun refreshTemple() = Unit
        override fun tab(tab: TempleTab) = Unit
        override fun openAttribute(key: String) = Unit
        override fun habitsDay(day: Int) = Unit
        override fun habit(id: String, done: Boolean) = Unit
        override fun vice(id: String, mark: Char) = Unit
        override fun claim(id: String) = Unit
        override fun undo(id: String) = Unit
        override fun answerSuggestion(id: String, accept: Boolean) = Unit
        override fun step(goal: String, step: String, done: Boolean) = Unit
        override fun journalDay(day: String) = Unit
        override fun write(text: String) = Unit
        override fun keepMine() = Unit
        override fun useComputers() = Unit
        override fun sheet(kind: String?) = Unit
        override fun saveMorning(morning: Morning) = Unit
        override fun saveEvening(evening: Evening) = Unit
        override fun openRitual(open: Boolean) = Unit
        override fun startRitual(title: String, style: String, minutes: Int, pattern: String, interval: Int, sound: Boolean) = Unit
        override fun pauseRitual() = Unit
        override fun resumeRitual() = Unit
        override fun endRitual() = Unit
        override fun feelRitual(feel: String) = Unit
        override fun turnOnLock() = Unit
        override fun dismissLockHint() = Unit
        override fun refreshBody() = Unit
        override fun connectHealth() = Unit
        override fun manageHealth() = Unit
        override fun installHealth() = Unit
        override fun saveBody(heightCm: Double?, weightKg: Double?, sex: String?, birthYear: Int?, weightTyped: Boolean) = Unit
    }

    @Composable
    private fun WithTabs(tab: Tab, unread: Int = 0, content: @Composable () -> Unit) {
        Column(Modifier.fillMaxSize()) {
            Box(Modifier.weight(1f)) { content() }
            TabBar(tab, unread) {}
        }
    }

    @Test
    fun templeOverview() = shot("temple") { WithTabs(Tab.Temple) { TempleScreen(TempleUi(data = templeData, open = "knowledge"), JournalUi(), sam, null, false, templeActions) } }

    @Test
    fun templeJournal() = shot("temple-journal") {
        WithTabs(Tab.Temple) { TempleScreen(TempleUi(data = templeData, tab = TempleTab.Journal), JournalUi(day = "2026-10-13", data = journalData, draft = journalData.text, save = SaveState.Saved), sam, null, true, templeActions) }
    }

    @Test
    fun templeBody() = shot("temple-body") {
        WithTabs(Tab.Temple) { TempleScreen(TempleUi(data = templeData, tab = TempleTab.Body), JournalUi(), sam, null, false, templeActions, BodyUi(data = bodyData, kinds = listOf("steps", "sleep", "exercise", "restingHr", "hrv", "weight", "water"), background = true)) }
    }

    /** The "You" card, before anything from Health Connect (BMI and the effort bonus from what was typed). */
    @Test
    fun templeBodyYou() = shot("temple-body-you") {
        WithTabs(Tab.Temple) { TempleScreen(TempleUi(data = templeData, tab = TempleTab.Body), JournalUi(), sam, null, false, templeActions, BodyUi(data = bodyData.copy(connected = false), kinds = listOf("steps"))) }
    }

    @Test
    fun templeBodyConnect() = shot("temple-body-connect") { WithTabs(Tab.Temple) { TempleScreen(TempleUi(data = templeData, tab = TempleTab.Body), JournalUi(), sam, null, false, templeActions, BodyUi()) } }

    @Test
    fun templeBodyNoHealthConnect() = shot("temple-body-missing") {
        WithTabs(Tab.Temple) { TempleScreen(TempleUi(data = templeData, tab = TempleTab.Body), JournalUi(), sam, null, false, templeActions, BodyUi(health = Health.Availability.NotInstalled)) }
    }

    @Test
    fun templeQuests() = shot("temple-quests") {
        Box(Modifier.fillMaxSize().templeSkyFill()) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) { Quests(templeData.quests, TempleUi(data = templeData), templeActions) }
        }
    }

    @Test
    fun templeGoals() = shot("temple-goals") { WithTabs(Tab.Temple) { TempleScreen(TempleUi(data = templeData, tab = TempleTab.Goals, waiting = 1), JournalUi(), sam, null, false, templeActions) } }

    private val running = RunningRitual("r", "Morning calm", "breathwork", 10, "box", 2, true, startedAt = now - 3 * minute - 2000)

    @Test
    fun ritualSetup() = shot("ritual-setup") { RitualScreen(null, templeData.rituals, JSONObject().put("style", "breathwork").put("minutes", 10).put("pattern", "box").put("interval", 2), null, templeActions) }

    @Test
    fun ritualRunning() {
        // With "Remove animations" on: the breathing circle otherwise redraws every frame in real time, minutes a picture.
        android.provider.Settings.Global.putFloat(org.robolectric.RuntimeEnvironment.getApplication().contentResolver, android.provider.Settings.Global.ANIMATOR_DURATION_SCALE, 0f)
        shot("ritual-running") { RitualScreen(running, templeData.rituals, null, null, templeActions) }
    }

    @Test
    fun ritualDone() = shot("ritual-done") { RitualScreen(running.copy(finishedAt = now, minutesDone = 10, feel = "calmer"), templeData.rituals, null, true, templeActions) }

    private val reading = RunningReading("rd", "The Dawn of Everything", "phone", startedAt = now - 42 * minute - 5000)

    @Test
    fun readingSetup() = shot("reading-setup") { app.liferos.relay.ui.ReadingScreen(null, emptyList(), emptyMap(), false, "phone", null, false, templeActions) }

    @Test
    fun readingRunning() = shot("reading-running") { app.liferos.relay.ui.ReadingScreen(reading.copy(where = "other"), emptyList(), emptyMap(), true, "other", null, false, templeActions) }

    @Test
    fun readingDone() = shot("reading-done") {
        val done = reading.copy(finishedAt = now, fronts = listOf(Front("com.amazon.kindle", now - 41 * minute, now - 12 * minute), Front("com.whatsapp", now - 12 * minute, now - 9 * minute), Front("com.android.chrome", now - 9 * minute, now)))
        val apps = listOf(ReadApp("com.amazon.kindle", "Kindle", 29 * minute, true), ReadApp("com.android.chrome", "Chrome", 9 * minute, true), ReadApp("com.whatsapp", "WhatsApp", 3 * minute, false))
        app.liferos.relay.ui.ReadingScreen(done, apps, mapOf("com.whatsapp" to false), true, "phone", true, false, templeActions)
    }

    @Test
    fun readingUnsent() = shot("reading-unsent") {
        val done = reading.copy(where = "other", finishedAt = now)
        app.liferos.relay.ui.ReadingScreen(done, emptyList(), emptyMap(), true, "other", null, false, templeActions, problem = "This LiferOS doesn’t know that yet. Update LiferOS on your computer.")
    }

    @Test
    fun readingWaitsForUpdate() = shot("reading-waits-update") {
        app.liferos.relay.ui.ReadingScreen(reading.copy(where = "other", finishedAt = now), emptyList(), emptyMap(), true, "other", false, false, templeActions, waitsForUpdate = true)
    }

    @Test
    fun learningSheet() = shot("learning-sheet") {
        val view = app.liferos.relay.LearningView(
            allowed = true,
            minutes = 18,
            counted = listOf(app.liferos.relay.LearnApp("com.duolingo", "Duolingo", 18 * minute, 96 * minute, true), app.liferos.relay.LearnApp("com.ichi2.anki", "AnkiDroid", 0, 22 * minute, true)),
            others = listOf(app.liferos.relay.LearnApp("com.whatsapp", "WhatsApp", 31 * minute, 240 * minute, false), app.liferos.relay.LearnApp("com.android.chrome", "Chrome", 12 * minute, 190 * minute, false)),
        )
        WithTabs(Tab.Temple) { TempleScreen(TempleUi(data = templeData, learning = app.liferos.relay.LearningUi(open = true, view = view, today = 18)), JournalUi(), sam, null, false, templeActions) }
    }

    @Test
    fun readingByHand() = shot("reading-by-hand") { app.liferos.relay.ui.ReadingScreen(null, emptyList(), emptyMap(), true, "other", null, false, templeActions, app.liferos.relay.ByHandUi(open = true)) }

    @Test
    fun readingAdded() = shot("reading-added") { app.liferos.relay.ui.ReadingScreen(null, emptyList(), emptyMap(), true, "other", null, false, templeActions, app.liferos.relay.ByHandUi(open = true, minutes = 40, sent = false)) }

    @Test
    fun morningSheet() = shot("journal-morning") {
        TempleScreen(TempleUi(data = templeData, tab = TempleTab.Journal), JournalUi(day = "2026-10-13", data = journalData.copy(morning = null), draft = "", sheet = "morning"), sam, null, false, templeActions)
    }

    @Test
    fun locked() = shot("locked") { LockScreen {} }

    // ---- The Workspace ----

    private val home = WorkspaceHome(
        notebooks = listOf(NotebookView("nb1", "Work", "💼"), NotebookView("nb2", "Home", "🏠")),
        pages = listOf(
            PageLine("d1", "Launch plan", "🚀", "doc", "nb1", null, "2026-10-13", true, null, "This week Ship the companion. Buy milk Call Ana"),
            PageLine("d2", "Budget", "📊", "sheet", "nb2", null, "2026-10-12", true, null, ""),
            PageLine("d3", "Trip to Lisbon", "✈️", "doc", null, null, "2026-10-10", false, "Ana", "Flights on Friday, the hotel near the river."),
            PageLine("d4", "Reading list", "📚", "doc", "nb2", null, "2026-10-08", true, null, "Deep Work, The Making of a Manager, Four Thousand Weeks"),
        ),
        boards = listOf(
            BoardLine("b1", "Companion", "Building LiferCompanion", 7, 4, listOf(ColumnCount("Idea", "💡", 2), ColumnCount("Planning", "📋", 1), ColumnCount("In progress", "🔨", 3), ColumnCount("Done", "✅", 1)), "2026-10-13", false),
            BoardLine("b2", "Wedding", "Things to sort", 12, 5, listOf(ColumnCount("To do", "📝", 8), ColumnCount("Doing", "🔨", 2), ColumnCount("Done", "✅", 2)), "2026-10-11", true),
        ),
        fetchedAt = now,
    )
    private val markdown = """## This week

Ship the **companion** and read [the plan](https://example.com).

- [x] Buy milk
- [ ] Call Ana
- [ ] Book the venue

> [!💡]
> The share sheet puts links straight onto a board.

1. Temple tab
2. Workspace tab
   - Pages
   - Boards

| Thing | Cost |
| --- | --- |
| Rent | 900 |
| Food | 300 |

```
npm run relay:build
```

![The whiteboard](picture:1)"""
    private val pageView = PageView(home.pages[0], markdown, "abc", emptyList(), emptyList())
    private val boardView = BoardView(
        "b1", "Companion", "Building LiferCompanion", true,
        listOf(
            ColumnView("idea", "Idea", "💡", null, false, listOf(CardLine("c1", "Share sheet", listOf("phone"), "high", null, null, listOf(PersonChip("Sam", "🦊", "violet")), 0, 0, 0, false))),
            ColumnView("progress", "In progress", "🔨", 3, false, listOf(
                CardLine("c2", "Temple tab", listOf("phone", "temple"), "medium", "2026-10-15", "17:00", listOf(PersonChip("Sam", "🦊", "violet"), PersonChip("Ana", "A", "rose")), 2, 3, 2, true),
                CardLine("c3", "Fingerprint lock", emptyList(), "low", null, null, emptyList(), 0, 0, 0, false),
            )),
            ColumnView("done", "Done", "✅", null, false, emptyList()),
        ),
    )
    private val wsActions = object : WorkspaceActions {
        override fun refreshWorkspace() = Unit
        override fun section(section: WsSection) = Unit
        override fun notebook(id: String?) = Unit
        override fun query(text: String) = Unit
        override fun openPage(id: String) = Unit
        override fun openBoard(id: String) = Unit
        override fun back() = Unit
        override fun todo(index: Int, done: Boolean) = Unit
        override fun startEdit() = Unit
        override fun editText(text: String) = Unit
        override fun saveEdit() = Unit
        override fun cancelEdit() = Unit
        override fun keepMinePage() = Unit
        override fun useComputersPage() = Unit
        override fun addingText(text: String) = Unit
        override fun addToPage() = Unit
        override fun column(id: String) = Unit
        override fun openCard(id: String) = Unit
        override fun closeCard() = Unit
        override fun moveCard(column: String) = Unit
        override fun step(id: String, done: Boolean) = Unit
        override fun ready(id: String, done: Boolean) = Unit
        override fun commentText(text: String) = Unit
        override fun sendComment() = Unit
        override fun capture(capture: Capture?) = Unit
        override fun sendCapture() = Unit
        override fun noteSeen() = Unit
        override fun sheet(sheet: WsSheet?) = Unit
        override fun movePage(notebookId: String?, chapterId: String?) = Unit
        override fun chapter(id: String?) = Unit
        override fun createChapter() = Unit
        override fun createNotebook() = Unit
        override fun createBoard() = Unit
        override fun archiveCard() = Unit
        override fun restoreCard(id: String) = Unit
        override fun attachToCard(uris: List<Uri>) = Unit
        override fun addPicturesToPage(uris: List<Uri>) = Unit
        override fun captureFiles(uris: List<Uri>) = Unit
        override fun dropCaptureFile(index: Int) = Unit
        override fun loadPicture(src: String) = Unit
        override fun cardFile(link: LinkView, open: Boolean) = Unit
    }

    /** A picture as LiferOS would send one: a whiteboard sketch, drawn here. */
    private val sketch by lazy {
        val bitmap = android.graphics.Bitmap.createBitmap(800, 440, android.graphics.Bitmap.Config.ARGB_8888)
        val canvas = android.graphics.Canvas(bitmap)
        canvas.drawColor(0xFFF4F1EA.toInt())
        val pen = android.graphics.Paint().apply { isAntiAlias = true; strokeWidth = 10f; style = android.graphics.Paint.Style.STROKE; strokeCap = android.graphics.Paint.Cap.ROUND }
        pen.color = 0xFF4B49C7.toInt()
        canvas.drawRoundRect(70f, 80f, 330f, 250f, 26f, 26f, pen)
        pen.color = 0xFFD30F45.toInt()
        canvas.drawLine(330f, 165f, 470f, 165f, pen)
        pen.color = 0xFF248A3D.toInt()
        canvas.drawCircle(600f, 170f, 110f, pen)
        pen.color = 0xFF1D1D1F.toInt()
        canvas.drawLine(90f, 340f, 700f, 340f, pen)
        canvas.drawLine(90f, 385f, 520f, 385f, pen)
        bitmap
    }
    private val sketchFile by lazy {
        val png = java.io.ByteArrayOutputStream().also { sketch.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()
        SentFile("whiteboard.jpg", "image/jpeg", android.util.Base64.encodeToString(png, android.util.Base64.NO_WRAP), png.size)
    }
    private val pictures: Map<String, Picture> by lazy { mapOf("page:d1:picture:1" to Picture.Ready(sketch.asImageBitmap(), null), "card:b1:c2:l2" to Picture.Ready(sketch.asImageBitmap(), null)) }

    // ---- The CRM ----

    private val stages = listOf(
        StatusView("new", "New", "gray", "open", 4), StatusView("contacted", "Contacted", "blue", "open", 3), StatusView("qualified", "Qualified", "purple", "open", 2),
        StatusView("won", "Converted", "green", "won", 1), StatusView("lost", "Lost", "red", "lost", 1),
    )
    private val crmHome = CrmHome(
        spaces = listOf(
            CrmSpaceView("s1", "Sales", "💼", "sales", true, listOf(TypeCount("lead", "Lead", "Leads", 11), TypeCount("deal", "Deal", "Deals", 4), TypeCount("contact", "Contact", "Contacts", 38), TypeCount("organization", "Organization", "Organizations", 17))),
            CrmSpaceView("s2", "Job search", "🧭", "jobs", true, listOf(TypeCount("application", "Application", "Applications", 6), TypeCount("organization", "Organization", "Organizations", 5), TypeCount("contact", "Contact", "Contacts", 3))),
        ),
        tasks = listOf(
            CrmTaskView("t1", "Send the demo invite", "", false, "high", "2026-10-12", "Sam", RecordRef("l1", "lead", "Ana Silva")),
            CrmTaskView("t2", "Call about the renewal", "", false, "medium", java.time.LocalDate.now().toString(), "Sam", RecordRef("d1", "deal", "Nordlys renewal")),
            CrmTaskView("t3", "Draft the proposal", "", false, "medium", null, "Sam", null),
        ),
        recent = listOf(
            CrmLine("l1", "lead", "Ana Silva", "Head of Sales · Nordlys", stages[2], true, "2026-10-13", "Lead"),
            CrmLine("d1", "deal", "Nordlys renewal", "Nordlys · €12,400", StatusView("proposal", "Proposal", "amber", "open"), true, "2026-10-12", "Deal"),
            CrmLine("c1", "contact", "Bo Jensen", "CTO · Fjord Labs", null, false, "2026-10-11", "Contact"),
        ),
        unread = 2,
    )
    private val crmList = CrmListView(
        "s1", "Sales", "💼", true, "lead", "Leads", stages, 11,
        listOf(
            CrmLine("l1", "lead", "Ana Silva", "Head of Sales · Nordlys", stages[2], true, "2026-10-13", ""),
            CrmLine("l2", "lead", "Marco Rossi", "Founder · Vela Studio", stages[1], true, "2026-10-12", ""),
            CrmLine("l3", "lead", "Priya Nair", "ops@kestrel.example", stages[0], false, "2026-10-11", ""),
            CrmLine("l4", "lead", "Tom Becker", "Buyer · Alpenhaus", stages[4], false, "2026-10-02", ""),
        ),
    )
    private val record = RecordView(
        line = CrmLine("l1", "lead", "Ana Silva", "Head of Sales · Nordlys", stages[2], true, "2026-10-13", "Lead"),
        spaceId = "s1", spaceName = "Sales", canEdit = true, statuses = stages, lostReasons = listOf("Price too high", "Chose a competitor", "Went quiet"),
        reach = Reach("ana@nordlys.example", listOf(PhoneNumber("Phone", "+356 9912 3456")), "https://nordlys.example", null),
        assigned = listOf("Sam Carter"),
        sections = listOf(
            SectionView("About", listOf(
                FieldView("jobTitle", "Job title", "text", "Head of Sales", true, "Head of Sales", null, emptyList(), false),
                FieldView("email", "Email", "email", "ana@nordlys.example", true, "ana@nordlys.example", null, emptyList(), false),
                FieldView("phone", "Phone", "phone", "+356 9912 3456", true, "+356 9912 3456", null, emptyList(), false),
                FieldView("temperature", "Interest", "temperature", "Warm", true, "warm", null, listOf(OptionView("hot", "Hot"), OptionView("warm", "Warm"), OptionView("cold", "Cold")), false),
            )),
            SectionView("Company", listOf(
                FieldView("organizationName", "Company", "text", "Nordlys", true, "Nordlys", null, emptyList(), false),
                FieldView("employees", "Company size", "employees", "51–200 people", true, "51-200", null, emptyList(), false),
                FieldView("source", "Source", "option", "Event", true, "Event", null, listOf(OptionView("Website", "Website"), OptionView("Event", "Event"), OptionView("Referral", "Referral")), true),
            )),
        ),
        related = listOf(CrmLine("d1", "deal", "Nordlys renewal", "€12,400", StatusView("proposal", "Proposal", "amber", "open"), true, "2026-10-12", "Deal")),
        tasks = listOf(CrmTaskView("t1", "Send the demo invite", "", false, "high", "2026-10-15", "Sam", null), CrmTaskView("t4", "Find her on LinkedIn", "", true, "low", null, "Sam", null)),
        notes = listOf(CrmNoteView("n1", "Wants a demo in November", "Wants a demo in November.\nBudget is fine; decides with the CFO.", "2026-10-12T15:10:00Z", "Sam Carter")),
        files = listOf(CrmFileView("f1", "business-card.jpg", "image/jpeg", 284_000, "2026-10-11T09:00:00Z")),
        timeline = listOf(
            EntryView("e1", "email", "2026-10-13T09:12:00Z", "Sam Carter", "Email to Ana Silva", "Shall we say the 12th? I’ll bring the numbers.", "Demo in November", "out", null, emptyList()),
            EntryView("e2", "message", "2026-10-13T08:40:00Z", "Sam Carter", "WhatsApp from Ana", "Running five minutes late!", null, "in", "whatsapp", emptyList()),
            EntryView("e3", "changed", "2026-10-12T16:00:00Z", "Sam Carter", "changed", "", null, null, null, listOf(FieldChangeView("Status", "Contacted", "Qualified"), FieldChangeView("Job title", "", "Head of Sales"))),
            EntryView("e4", "call", "2026-10-12T14:30:00Z", "Sam Carter", "Called Ana · 12 min", "Interested in the Basic plan; send pricing.", null, "out", null, emptyList()),
            EntryView("e5", "comment", "2026-10-11T10:00:00Z", "Sam Carter", "commented", "Met her at the fair.", null, null, null, emptyList()),
        ),
        hash = "x",
    )
    private val crmActions = object : CrmActions {
        override fun refreshCrm() = Unit
        override fun crmSpace(id: String) = Unit
        override fun openList(space: String, type: String) = Unit
        override fun listQuery(text: String) = Unit
        override fun listStatus(id: String?) = Unit
        override fun listMine(on: Boolean) = Unit
        override fun openRecord(id: String) = Unit
        override fun crmBack() = Unit
        override fun recordTab(tab: RecordTab) = Unit
        override fun setStatus(status: StatusView) = Unit
        override fun lostReason(reason: String?) = Unit
        override fun editField(field: FieldView?) = Unit
        override fun editValue(value: String) = Unit
        override fun saveField() = Unit
        override fun crmComment(text: String) = Unit
        override fun sendCrmComment() = Unit
        override fun crmSheet(sheet: CrmSheet?) = Unit
        override fun saveNote() = Unit
        override fun saveTask() = Unit
        override fun createRecord(anyway: Boolean) = Unit
        override fun tickTask(task: CrmTaskView, done: Boolean) = Unit
        override fun attachToRecord(uris: List<Uri>) = Unit
        override fun openCrmFile(file: CrmFileView) = Unit
        override fun emailTo(address: String, name: String) = Unit
        override fun crmNoteSeen() = Unit
    }

    // ---- Mail ----

    private val ana = Party("Ana Silva", "ana@nordlys.example")
    private val mailHome = MailHome(
        listOf(MailboxView("m1", "sam@carter.example", "Sam Carter")), "m1",
        listOf(FolderView("INBOX", "Inbox", "inbox", 3, true), FolderView("Sent", "Sent", "sent", 0, true), FolderView("Archive", "Archive", "archive", 0, true), FolderView("Junk", "Junk", "junk", 0, true), FolderView("Trash", "Trash", "trash", 0, true), FolderView("Projects", "Projects", "", 0, false)),
    )
    private val mailList = MailListView(
        "m1", "INBOX", 0, 48, true,
        listOf(
            ConversationLine("k1", 7, listOf(5, 6, 7), "Pricing for Nordlys", ana, false, listOf("Ana Silva"), java.time.Instant.now().minusSeconds(3600).toString(), true, false, false, true, 3, listOf(CrmTag("l1", "lead", "Ana Silva", "ana@nordlys.example"))),
            ConversationLine("k2", 4, listOf(4), "Your invoice for October", Party("Fjord Labs", "billing@fjord.example"), false, listOf("Fjord Labs"), "2026-10-12T15:00:00Z", true, true, false, true, 1, emptyList()),
            ConversationLine("k3", 3, listOf(3), "Re: Dinner on Saturday?", Party("Bo Jensen", "bo@fjord.example"), false, listOf("Bo Jensen"), "2026-10-11T19:20:00Z", false, false, true, false, 2, listOf(CrmTag("c1", "contact", "Bo Jensen", "bo@fjord.example"))),
            ConversationLine("k4", 2, listOf(2), "The week in design", Party("Sidebar", "hello@sidebar.example"), false, listOf("Sidebar"), "2026-10-10T07:00:00Z", false, false, false, false, 1, emptyList()),
        ),
    )
    private val email = EmailView(
        7, "INBOX", "Pricing for Nordlys", ana, listOf(Party("Sam Carter", "sam@carter.example")), emptyList(), java.time.Instant.now().minusSeconds(3600).toString(), false,
        "<!doctype html><html><body><p>Hi Sam,</p><p>Here are the prices.</p></body></html>", true, false,
        listOf(MailFileView(0, "prices.csv", "text/csv", 2_400), MailFileView(1, "brochure.pdf", "application/pdf", 840_000)), false,
        listOf(CrmTag("l1", "lead", "Ana Silva", "ana@nordlys.example")),
        listOf(ThreadLine(5, "INBOX", ana, "2026-10-09T10:00:00Z", "Pricing for Nordlys", false), ThreadLine(6, "Sent", Party("Sam Carter", "sam@carter.example"), "2026-10-10T09:00:00Z", "Re: Pricing for Nordlys", false)),
        listOf(ana), "Re: Pricing for Nordlys", listOf(ana), emptyList(), "Fwd: Pricing for Nordlys",
    )
    private val mailActions = object : MailActions {
        override fun refreshMail() = Unit
        override fun mailbox(id: String) = Unit
        override fun folder(path: String) = Unit
        override fun mailQuery(text: String) = Unit
        override fun loadOlder() = Unit
        override fun openEmail(uid: Int, folder: String) = Unit
        override fun closeEmail() = Unit
        override fun showPictures() = Unit
        override fun star(on: Boolean) = Unit
        override fun markUnread() = Unit
        override fun archive() = Unit
        override fun deleteEmail() = Unit
        override fun moveToInbox() = Unit
        override fun openMailFile(file: MailFileView) = Unit
        override fun write(kind: ComposeKind) = Unit
        override fun compose(next: ComposeUi?) = Unit
        override fun composeFiles(uris: List<Uri>) = Unit
        override fun dropComposeFile(index: Int) = Unit
        override fun suggest(field: String, typed: String) = Unit
        override fun pickSuggestion(s: Suggestion) = Unit
        override fun sendEmail() = Unit
        override fun openInCrm(tag: CrmTag) = Unit
        override fun mailNoteSeen() = Unit
    }

    private val worldsActions = object : WorldsActions {
        override fun refreshWorlds() = Unit
        override fun openWorld(id: String) = Unit
        override fun openCard(id: String) = Unit
        override fun openMap(id: String) = Unit
        override fun openChapter(id: String) = Unit
        override fun worldsBack() = Unit
        override fun typeFilter(id: String?) = Unit
        override fun worldsQuery(text: String) = Unit
        override fun capture(capture: WorldCapture?) = Unit
        override fun sendCapture() = Unit
        override fun startMemo(cardId: String, cardName: String) = Unit
        override fun stopMemo(send: Boolean) = Unit
        override fun worldsNoteSeen() = Unit
    }
    private val worldLines = listOf(
        WorldLine("w1", "The Salt Coast", "A drowned kingdom and the smugglers who live on its bones.", "cyan", true, 42, 2, 1, true),
        WorldLine("w2", "Ninefold", "", "purple", false, 9, 0, 0, false),
    )
    private val worldView = WorldView(
        "w1", "The Salt Coast", "A drowned kingdom and the smugglers who live on its bones.", "cyan", true,
        listOf(WorldType("t-char", "Character", "Characters", "indigo", null), WorldType("t-place", "Place", "Places", "emerald", null), WorldType("t-group", "Group", "Groups", "amber", null)),
        listOf(
            WorldCardLine("c1", "Mira Vell", "t-char", "Captain of the Gull, born in Saltmarch."),
            WorldCardLine("c2", "Saltmarch", "t-place", "A town on stilts above the old harbour."),
            WorldCardLine("c3", "The Ledger", "t-group", "Smugglers who keep the coast’s secrets."),
            WorldCardLine("c4", "Olek Harrow", "t-char", ""),
        ),
        listOf(WorldMapLine("m1", "The Known Coast", 14, ""), WorldMapLine("m2", "Saltmarch", 6, "")),
        listOf(WorldStoryLine("s1", "Tidebound", "Mira takes one last job.", listOf(WorldChapterLine("ch1", "Chapter 1", "Low water", 3120), WorldChapterLine("ch2", "Chapter 2", "The Gull", 2480)))),
    )
    private val worldCard = WorldCardView(
        "c1", "Mira Vell", listOf("Mira", "the Captain"), "Character", listOf(WorldFact("Born", "399 AS"), WorldFact("Home", "Saltmarch")),
        listOf("## Looks", "Tall, with salt in her hair and a scar across one hand.", "## Story", "She ran the Gull for the Ledger until the night of the storm.").joinToString("\n\n"),
        "", "", emptyList(), listOf(WorldRef("c2", "Saltmarch"), WorldRef("c3", "The Ledger")), true,
    )
    private fun worldsParts(ui: WorldsUi) = WorkspaceParts(pictures, CrmUi(home = crmHome), crmActions, MailUi(home = mailHome, mailbox = "m1", list = mailList), mailActions, {}, {}, ui, worldsActions, {})
    private fun parts(crm: CrmUi = CrmUi(home = crmHome), mail: MailUi = MailUi(home = mailHome, mailbox = "m1", list = mailList)) = WorkspaceParts(pictures, crm, crmActions, mail, mailActions, {}, {}, WorldsUi(), worldsActions, {})

    @Test
    fun worldsHome() = shot("worlds") { WithTabs(Tab.Workspace) { WorkspaceScreen(WorkspaceUi(home = home, section = WsSection.Worlds), wsActions, worldsParts(WorldsUi(home = worldLines))) } }

    @Test
    fun worldsWorld() = shot("worlds-world") { WithTabs(Tab.Workspace) { WorkspaceScreen(WorkspaceUi(home = home, section = WsSection.Worlds), wsActions, worldsParts(WorldsUi(home = worldLines, stack = listOf(WorldPlace.World("w1")), world = worldView))) } }

    @Test
    fun worldsCard() = shot("worlds-card") { WithTabs(Tab.Workspace) { WorkspaceScreen(WorkspaceUi(home = home, section = WsSection.Worlds), wsActions, worldsParts(WorldsUi(home = worldLines, stack = listOf(WorldPlace.World("w1"), WorldPlace.Card("c1")), world = worldView, card = worldCard, note = "Your memo is on Mira Vell. LiferOS on your computer writes down its words."))) } }

    @Test
    fun worldsMap() = shot("worlds-map") {
        WithTabs(Tab.Workspace) {
            WorkspaceScreen(WorkspaceUi(home = home, section = WsSection.Worlds), wsActions, worldsParts(WorldsUi(home = worldLines, stack = listOf(WorldPlace.World("w1"), WorldPlace.Map("m1")), world = worldView, map = WorldMapView("m1", "The Known Coast", 1600, 1200, listOf(WorldPin(400f, 300f, "Saltmarch", "c2", null), WorldPin(1100f, 700f, "The Drowned Spire", null, null)), "", "", 0, 0))))
        }
    }

    @Test
    fun worldsCapture() = shot("worlds-capture") { WorkspaceScreen(WorkspaceUi(home = home, section = WsSection.Worlds), wsActions, worldsParts(WorldsUi(home = worldLines, stack = listOf(WorldPlace.World("w1")), world = worldView, capture = WorldCapture("w1", name = "Captain Rook", typeId = "t-char", text = "Runs the harbour watch.")))) }

    @Test
    fun worldsMemo() = shot("worlds-memo") { WorkspaceScreen(WorkspaceUi(home = home, section = WsSection.Worlds), wsActions, worldsParts(WorldsUi(home = worldLines, stack = listOf(WorldPlace.World("w1"), WorldPlace.Card("c1")), world = worldView, card = worldCard, memo = MemoUi("c1", "Mira Vell", startedAt = System.currentTimeMillis() - 37_000)))) }

    // ---- Chat ----

    private val chatHome = ChatHome(
        online = true, peopleNote = null,
        people = listOf(
            ChatPerson("p1", "Ana Silva", "🌻", "#FFB340", "#C25700", "Dinner at 8? 🍝", java.time.Instant.now().minusSeconds(900).toString(), true),
            ChatPerson("p2", "Bo Carter", "🐻", "#5AC8FA", "#0071A4", "You: The plans are on the board.", "2026-10-12T18:00:00Z", false),
        ),
        business = "ready",
        agents = listOf(
            ChatAgentView("a1", "Atlas", "Chief of staff", "co1", "Acme", false, true, java.time.Instant.now().minusSeconds(300).toString()),
            ChatAgentView("a2", "Career coach", "Job search", "co1", "Acme", true, false, ""),
            ChatAgentView("a3", "Journal companion", "The Temple", "co1", "Acme", false, false, ""),
        ),
        gifs = true,
    )
    private val chatActions = object : ChatActions {
        override fun refreshChat() = Unit
        override fun openAgent(agent: ChatAgentView) = Unit
        override fun openPerson(person: ChatPerson) = Unit
        override fun closeChat() = Unit
        override fun draft(text: String) = Unit
        override fun send() = Unit
        override fun older() = Unit
        override fun startBusiness() = Unit
        override fun gifSheet(open: Boolean) = Unit
        override fun gifQuery(text: String) = Unit
        override fun sendGif(gif: GifView) = Unit
        override fun chatNoteSeen() = Unit
        override fun notificationSettings() = Unit
    }
    private val earlier = java.time.Instant.now().minusSeconds(26 * 3600).toString()
    private val minutesAgo = { m: Long -> java.time.Instant.now().minusSeconds(m * 60).toString() }

    @Test
    fun chat() = shot("chat") { WithTabs(Tab.Chat, chatHome.unread) { ChatScreen(ChatUi(home = chatHome), chatActions) } }

    @Test
    fun chatStopped() = shot("chat-stopped") { WithTabs(Tab.Chat) { ChatScreen(ChatUi(notificationsOff = true, home = chatHome.copy(online = false, people = emptyList(), peopleNote = "Chat with people works once LiferOS is online (Settings → Online setup on your computer).", business = "stopped", agents = emptyList())), chatActions) } }

    @Test
    fun chatAgent() = shot("chat-agent") {
        val messages = listOf(
            Bubble("m1", true, "What’s on for today?", earlier, null, null, null),
            Bubble("m2", false, "Three things:\n\n- **Launch review** at 10:00\n- Call Ana about the venue\n- Send the November invoice", earlier, null, null, null),
            Bubble("m3", true, "Move the launch review to Thursday", minutesAgo(3), null, "odin", null),
        )
        WithTabs(Tab.Chat) { ChatScreen(ChatUi(home = chatHome, chat = ConversationUi(ChatWith.Agent("a1", "co1", "Atlas", "Chief of staff", "Acme"), messages, loading = false, answering = true)), chatActions) }
    }

    @Test
    fun chatPerson() = shot("chat-person") {
        val messages = listOf(
            Bubble("p1", false, "Are we still on for tonight?", minutesAgo(40), null, null, null),
            Bubble("p2", true, "Yes! Dinner at 8?", minutesAgo(30), null, null, null),
            Bubble("p3", false, "Perfect", minutesAgo(15), "https://example.com/party.gif", null, null),
            Bubble("p4", true, "See you there", minutesAgo(2), null, null, null, sending = true),
        )
        WithTabs(Tab.Chat) { ChatScreen(ChatUi(home = chatHome, chat = ConversationUi(ChatWith.Person("p1", "Ana Silva", "🌻", "#FFB340", "#C25700"), messages, loading = false, draft = "Bringing wine")), chatActions) }
    }

    @Test
    fun chatGifs() = shot("chat-gifs") {
        val gifs = List(6) { GifView("g$it", "Party $it", "https://example.com/$it.gif", "https://example.com/$it.gif") }
        ChatScreen(ChatUi(home = chatHome, chat = ConversationUi(ChatWith.Person("p1", "Ana Silva", "🌻", "#FFB340", "#C25700"), emptyList(), loading = false), gifs = GifSheet(query = "party", items = gifs, loading = false, giphy = true)), chatActions)
    }

    @Test
    fun workspacePages() = shot("workspace") { WithTabs(Tab.Workspace) { WorkspaceScreen(WorkspaceUi(home = home), wsActions, parts()) } }

    @Test
    fun workspaceBoards() = shot("workspace-boards") { WithTabs(Tab.Workspace) { WorkspaceScreen(WorkspaceUi(home = home, section = WsSection.Boards, note = "Put in a card on “Companion”."), wsActions, parts()) } }

    @Test
    fun workspacePage() = shot("workspace-page") { WithTabs(Tab.Workspace) { WorkspaceScreen(WorkspaceUi(home = home, screen = WsScreen.Page("d1"), page = PageUi(id = "d1", data = pageView)), wsActions, parts()) } }

    @Test
    fun workspaceMove() = shot("workspace-move") { WorkspaceScreen(WorkspaceUi(home = home, screen = WsScreen.Page("d1"), page = PageUi(id = "d1", data = pageView), sheet = WsSheet.MovePage), wsActions, parts()) }

    @Test
    fun workspaceNotebook() = shot("workspace-notebook") { WorkspaceScreen(WorkspaceUi(home = home, sheet = WsSheet.NewNotebook(name = "Garden", icon = "🌱")), wsActions, parts()) }

    @Test
    fun workspaceBoard() = shot("workspace-board") { WithTabs(Tab.Workspace) { WorkspaceScreen(WorkspaceUi(home = home, screen = WsScreen.Board("b1"), board = BoardUi(id = "b1", data = boardView.copy(archived = listOf(ArchivedCard("a1", "Old splash screen", "2026-10-11T10:00:00Z", "Idea"))), column = "progress")), wsActions, parts()) } }

    @Test
    fun workspaceArchive() = shot("workspace-archive") {
        WorkspaceScreen(WorkspaceUi(home = home, screen = WsScreen.Board("b1"), board = BoardUi(id = "b1", data = boardView.copy(archived = listOf(ArchivedCard("a1", "Old splash screen", "2026-10-11T10:00:00Z", "Idea"), ArchivedCard("a2", "Second lock idea", "2026-10-09T10:00:00Z", "Planning"))), column = "progress"), sheet = WsSheet.Archive), wsActions, parts())
    }

    @Test
    fun crmHome() = shot("crm") { WithTabs(Tab.Workspace) { WorkspaceScreen(WorkspaceUi(home = home, section = WsSection.Crm), wsActions, parts()) } }

    @Test
    fun crmList() = shot("crm-list") {
        WithTabs(Tab.Workspace) { WorkspaceScreen(WorkspaceUi(home = home, section = WsSection.Crm), wsActions, parts(CrmUi(home = crmHome, stack = listOf(CrmPlace.List("s1", "lead")), list = CrmListUi("s1", "lead", crmList)))) }
    }

    @Test
    fun crmRecord() = shot("crm-record") {
        WithTabs(Tab.Workspace) { WorkspaceScreen(WorkspaceUi(home = home, section = WsSection.Crm), wsActions, parts(CrmUi(home = crmHome, stack = listOf(CrmPlace.Record("l1")), record = RecordUi("l1", record)))) }
    }

    @Test
    fun crmRecordDetails() = shot("crm-record-details") {
        WithTabs(Tab.Workspace) { WorkspaceScreen(WorkspaceUi(home = home, section = WsSection.Crm), wsActions, parts(CrmUi(home = crmHome, stack = listOf(CrmPlace.Record("l1")), record = RecordUi("l1", record, tab = RecordTab.Details)))) }
    }

    @Test
    fun crmField() = shot("crm-field") {
        WorkspaceScreen(WorkspaceUi(home = home, section = WsSection.Crm), wsActions, parts(CrmUi(home = crmHome, stack = listOf(CrmPlace.Record("l1")), record = RecordUi("l1", record, tab = RecordTab.Details, edit = FieldEdit(record.sections[1].fields[2], "Event")))))
    }

    @Test
    fun crmNew() = shot("crm-new") {
        WorkspaceScreen(WorkspaceUi(home = home, section = WsSection.Crm), wsActions, parts(CrmUi(home = crmHome, sheet = CrmSheet.NewRecord("s1", "lead", first = "Ana", last = "Silva", email = "ana@nordlys.example", duplicate = crmList.records[0].copy(typeLabel = "Lead")))))
    }

    @Test
    fun mailList() = shot("mail") { WithTabs(Tab.Workspace) { WorkspaceScreen(WorkspaceUi(home = home, section = WsSection.Mail), wsActions, parts()) } }

    @Test
    fun mailReader() = shot("mail-reader") {
        WithTabs(Tab.Workspace) { WorkspaceScreen(WorkspaceUi(home = home, section = WsSection.Mail), wsActions, parts(mail = MailUi(home = mailHome, mailbox = "m1", list = mailList, reader = ReaderUi(7, "INBOX", email)))) }
    }

    @Test
    fun mailCompose() = shot("mail-compose") {
        val reply = ComposeUi(ComposeKind.Reply, "m1", to = "Ana Silva <ana@nordlys.example>", subject = "Re: Pricing for Nordlys", body = "Thanks Ana, Basic works for us. Shall we start in November?", source = ReaderUi(7, "INBOX", email), files = listOf(sketchFile))
        WorkspaceScreen(WorkspaceUi(home = home, section = WsSection.Mail), wsActions, parts(mail = MailUi(home = mailHome, mailbox = "m1", list = mailList, reader = ReaderUi(7, "INBOX", email), compose = reply)))
    }

    @Test
    fun workspaceCard() = shot("workspace-card") {
        val card = CardView(
            boardView.columns[1].cards[0], "b1", "Companion", true, "progress",
            listOf(ColumnCount("Idea", "💡", 0), ColumnCount("In progress", "🔨", 0), ColumnCount("Done", "✅", 0)), listOf("idea", "progress", "done"),
            "Matches the computer: **Overview**, Journal and Goals.",
            listOf(CheckItem("s1", "Overview", true), CheckItem("s2", "Journal", true), CheckItem("s3", "Goals", false)),
            emptyList(), listOf(LinkView("l1", "The design notes", "https://example.com", "link"), LinkView("l2", "sketch.jpg", "", "picture", 182_000), LinkView("l3", "spec.pdf", "", "file", 640_000)),
            listOf(CommentView("m1", "Ana", "A", "Looks great on my phone too.", "")),
        )
        WorkspaceScreen(WorkspaceUi(home = home, screen = WsScreen.Board("b1"), board = BoardUi(id = "b1", data = boardView, column = "progress"), card = CardUi("b1", "c2", data = card)), wsActions, parts())
    }

    @Test
    fun workspaceCapture() = shot("workspace-capture") {
        WorkspaceScreen(WorkspaceUi(home = home, capture = Capture(text = "Saw this, worth reading for the launch.\nhttps://example.com/article", title = "An article on launches", kind = CaptureKind.Card, boardId = "b1", link = "https://example.com/article")), wsActions, parts())
    }

    private val noticesActions = object : NoticesActions {
        override fun refreshNotices() = Unit
        override fun answer(item: NoticeItem, yes: Boolean) = Unit
        override fun openNotice(item: NoticeItem) = Unit
        override fun openTask(task: DueTask) = Unit
        override fun readAll() = Unit
        override fun closeNotices() = Unit
        override fun saidSeen() = Unit
    }

    private val noticesHome = NoticesHome(
        unread = 3,
        waiting = 1,
        due = listOf(DueTask("t1", "Follow up with Elias about the robotics pilot", "Overdue since 4 Oct", "lead-1", null)),
        items = listOf(
            NoticeItem(
                "n1", "approval", "agent", "", "", "Mail assistant", "The Business", "wants to email elias@example.com from sam@example.com", null,
                "2026-10-14T13:00:00Z", "2 hours ago", "My job search", false, NoticeOpens("mail", null),
                NoticeApproval("waiting", "To elias@example.com", "Friday’s demo", "Hi Elias,\n\nThe demo is ready for Friday at 10. Shall I send the agenda beforehand?", "Send it", "Don’t send", null),
            ),
            NoticeItem("n2", "email", "email", "", "", "Nora Berg", null, "emailed you", "Re: the website mock-ups", "2026-10-14T11:00:00Z", "4 hours ago", null, false, NoticeOpens("record", "contact-1"), null),
            NoticeItem("n3", "access", "agent", "", "", "The Director", null, "changed Writer’s access: CRM off → read", "To look up who a page is about", "2026-10-14T10:00:00Z", "5 hours ago", null, false, null, null),
            NoticeItem(
                "n4", "approval", "agent", "", "", "Sales assistant", "The Business", "wants to send an email to Ingrid Halvorsen", null,
                "2026-10-13T09:00:00Z", "yesterday", null, true, NoticeOpens("record", "lead-2"),
                NoticeApproval("sent", "To Ingrid Halvorsen <ingrid@example.com>", "Your demo", "Hi Ingrid,", "Send it", "Don’t send", "Sent."),
            ),
        ),
    )

    @Test
    fun notices() = shot("notices") { NoticesScreen(NoticesUi(home = noticesHome), noticesActions) }

    @Test
    fun workspaceCaptureFiles() = shot("workspace-capture-files") {
        WorkspaceScreen(WorkspaceUi(home = home, capture = Capture(title = "Whiteboard from the meeting", kind = CaptureKind.Card, boardId = "b1", files = listOf(sketchFile, SentFile("minutes.pdf", "application/pdf", "", 212_000)))), wsActions, parts())
    }

    // ---- Training (the Temple's Train view and a workout) ----------------------------------------------------------

    private val trainingData = trainingOf(
        JSONObject("""{
          "day": "2026-10-13", "unit": "kg", "schedule": "weekly", "restSeconds": 120,
          "routines": [
            {"id": "r-upper", "title": "Upper", "days": [1, 4], "exercises": [
              {"id": "a", "exercise": "repdb:bench-press", "name": "Barbell Bench Press", "category": "strength", "measure": "reps", "sets": [{"kind": "work", "reps": 6, "repsTop": 8}, {"kind": "work", "reps": 6, "repsTop": 8}, {"kind": "work", "reps": 6, "repsTop": 8}, {"kind": "work", "reps": 6, "repsTop": 8}], "restSeconds": 150, "progression": "double"},
              {"id": "b", "exercise": "repdb:barbell-row", "name": "Bent-Over Barbell Row", "category": "strength", "measure": "reps", "sets": [{"kind": "work", "reps": 6, "repsTop": 8}], "restSeconds": 120, "progression": "double"}
            ]},
            {"id": "r-lower", "title": "Lower", "days": [2, 5], "exercises": [{"id": "c", "exercise": "repdb:squat", "name": "Barbell Back Squat", "sets": [{"kind": "work", "reps": 6}], "restSeconds": 180, "progression": "double"}]}
          ],
          "own": [], "next": {"id": "r-upper", "title": "Upper"}, "doneToday": false,
          "last": {"repdb:bench-press": {"day": "2026-10-09", "sets": [{"kind": "work", "reps": 8, "weightKg": 60}, {"kind": "work", "reps": 8, "weightKg": 60}, {"kind": "work", "reps": 7, "weightKg": 60}]}},
          "recent": [
            {"id": "w1", "day": "2026-10-12", "title": "Lower", "minutes": 52, "sets": 16, "volumeKg": 5400, "xp": 63, "updatedAt": "2026-10-12T18:00:00.000Z", "exercises": [
              {"exercise": "repdb:squat", "name": "Barbell Back Squat", "category": "strength", "sets": [{"kind": "warmup", "reps": 8, "weightKg": 40}, {"kind": "work", "reps": 6, "weightKg": 90}, {"kind": "work", "reps": 6, "weightKg": 90}]},
              {"exercise": "repdb:plank", "name": "High Plank", "category": "strength", "sets": [{"kind": "work", "seconds": 45}]}
            ]},
            {"id": "w2", "day": "2026-10-09", "title": "Upper", "minutes": 61, "sets": 18, "volumeKg": 4980, "xp": 79, "updatedAt": "2026-10-09T18:00:00.000Z", "exercises": [{"exercise": "repdb:bench-press", "name": "Barbell Bench Press", "category": "strength", "sets": [{"kind": "work", "reps": 8, "weightKg": 62.5}]}]}
          ],
          "suggest": {"a": {"sets": [{"kind": "work", "reps": 6, "weightKg": 65}, {"kind": "work", "reps": 6, "weightKg": 65}, {"kind": "work", "reps": 6, "weightKg": 65}, {"kind": "work", "reps": 6, "weightKg": 65}], "reason": "All 4 sets reached 8 reps at 62.5 kg last time, so 65 kg, starting again at 6 reps.", "kind": "up", "basedOn": "2026-10-09"}},
          "plates": {"barKg": 20, "platesKg": [25, 20, 15, 10, 5, 2.5, 1.25], "choicesKg": [50, 25, 20, 15, 10, 5, 2.5, 2, 1.25, 1, 0.5, 0.25], "own": false},
          "progress": {
            "figure": "male", "pictureId": "", "guide": {"low": 10, "high": 20},
            "week": {"from": "2026-10-12", "to": "2026-10-18", "unknown": 0, "groups": [
              {"id": "CHEST", "label": "Chest", "sets": 12, "mark": "within", "words": "Within the guide", "drawn": true},
              {"id": "TRICEPS", "label": "Triceps", "sets": 6, "mark": "under", "words": "Under the guide", "drawn": true},
              {"id": "SHOULDERS_FRONT", "label": "Front shoulders", "sets": 6, "mark": "under", "words": "Under the guide", "drawn": true},
              {"id": "QUADS", "label": "Quads", "sets": 22, "mark": "over", "words": "Over the guide", "drawn": true},
              {"id": "GLUTES", "label": "Glutes", "sets": 14, "mark": "within", "words": "Within the guide", "drawn": true},
              {"id": "HAMSTRINGS", "label": "Hamstrings", "sets": 4.5, "mark": "under", "words": "Under the guide", "drawn": true},
              {"id": "LATS", "label": "Lats", "sets": 0, "mark": "none", "words": "Not trained", "drawn": true},
              {"id": "HIP_FLEXORS", "label": "Hip flexors", "sets": 0, "mark": "none", "words": "Not trained", "drawn": false}
            ]},
            "lastWeek": {"from": "2026-10-05", "to": "2026-10-11", "unknown": 0, "groups": []},
            "bests": [{"ref": "repdb:bench-press", "name": "Barbell Bench Press", "sessions": 5, "points": [
              {"day": "2026-09-21", "max": 72, "kg": 57.5, "reps": 8}, {"day": "2026-09-25", "max": 74, "kg": 60, "reps": 7}, {"day": "2026-09-29", "max": 76, "kg": 60, "reps": 8},
              {"day": "2026-10-05", "max": 77.5, "kg": 62.5, "reps": 7}, {"day": "2026-10-09", "max": 79.2, "kg": 62.5, "reps": 8}
            ]}, {"ref": "repdb:squat", "name": "Barbell Back Squat", "sessions": 3, "points": [{"day": "2026-10-01", "max": 100, "kg": 85, "reps": 6}, {"day": "2026-10-12", "max": 108, "kg": 90, "reps": 6}]}],
            "weight": [{"day": "2026-09-20", "kg": 82.4, "typed": false}, {"day": "2026-09-27", "kg": 81.9, "typed": false}, {"day": "2026-10-04", "kg": 81.6, "typed": false}, {"day": "2026-10-11", "kg": 81.1, "typed": true}]
          },
          "repdb": {"release": "free-708-2026-11", "url": "https://github.com/RepDB/exercise-dataset/releases/download/free-708-2026-11/repdb-free.zip", "sha256": "1c806049086f8a11c2f53b07ba17d69f92759461d622cb8c7419b687da3cd7bc", "bytes": 29862497},
          "labels": {"muscles": {"pectoralis_major": "Chest"}, "equipment": {"barbell": "Barbell"}, "parts": {}, "kinds": {}}
        }"""),
        now,
    )

    private val trainingActions = object : TrainingActions {
        override fun refreshTraining() = Unit
        override fun downloadLibrary() = Unit
        override fun startWorkout(routineId: String?) = Unit
        override fun openWorkout(open: Boolean) = Unit
        override fun showExercise(index: Int) = Unit
        override fun adjust(field: String, by: Int) = Unit
        override fun doneSet() = Unit
        override fun undoSet() = Unit
        override fun skipRest() = Unit
        override fun moreRest(seconds: Int) = Unit
        override fun trainSheet(kind: String?) = Unit
        override fun trainSearch(text: String) = Unit
        override fun addExercise(ref: String) = Unit
        override fun swapExercise(ref: String) = Unit
        override fun removeExercise(index: Int) = Unit
        override fun finishWorkout(felt: Int?) = Unit
        override fun discardWorkout() = Unit
        override fun closeResult() = Unit
        override fun screenOn(on: Boolean) = Unit
        override fun restSound(on: Boolean) = Unit
        override fun startCardio() = Unit
        override fun stopCardio() = Unit
        override fun readCardio() = Unit
        override fun keepGoing() = Unit
        override fun deleteWorkout(id: String) = Unit
        override fun showProgress(on: Boolean) = Unit
        override fun showPlates(kg: Double?) = Unit
        override fun closePlates() = Unit
        override fun setPlates(barKg: Double?, platesKg: List<Double>?) = Unit
        override fun openEdit(id: String) = Unit
        override fun closeEdit() = Unit
        override fun editTitle(text: String) = Unit
        override fun editNotes(text: String) = Unit
        override fun editAdjust(exercise: Int, set: Int, field: String, by: Int) = Unit
        override fun editAddSet(exercise: Int) = Unit
        override fun editRemoveSet(exercise: Int, set: Int) = Unit
        override fun editRemoveExercise(exercise: Int) = Unit
        override fun saveEdit() = Unit
        override fun openRoutine(id: String?) = Unit
        override fun closeRoutine() = Unit
        override fun editRoutine(change: (RoutineDraft) -> RoutineDraft) = Unit
        override fun saveRoutine() = Unit
        override fun deleteRoutine(id: String) = Unit
        override fun orderRoutines(ids: List<String>) = Unit
        override fun acceptSuggestion(id: String) = Unit
        override fun dismissSuggestion(id: String) = Unit
        override fun undoRoutine(id: String) = Unit
        override fun addStarter(planId: String) = Unit
        override fun setTraining(schedule: String?, unit: String?, restSeconds: Int?) = Unit
        override fun openOwn(id: String?) = Unit
        override fun closeOwn() = Unit
        override fun editOwn(change: (OwnDraft) -> OwnDraft) = Unit
        override fun saveOwn() = Unit
        override fun deleteOwn(id: String) = Unit
        override fun setEquipment(have: List<String>?) = Unit
    }

    private val session = Session(
        id = "workout-phone-test",
        routineId = "r-upper",
        title = "Upper",
        startedAt = now - 23 * minute,
        exercises = listOf(
            SessionExercise("repdb:bench-press", "Barbell Bench Press", "strength", "reps", false, 150, null, List(4) { PlanSet("work", 6, 8) }, listOf(DoneSet("work", 6, 65.0, at = now - 9 * minute), DoneSet("work", 6, 65.0, at = now - 5 * minute)), DoneSet("work", 6, 65.0), List(4) { PlanSet("work", 6, weightKg = 65.0) }, "All 4 sets reached 8 reps at 62.5 kg last time, so 65 kg, starting again at 6 reps."),
            SessionExercise("repdb:barbell-row", "Bent-Over Barbell Row", "strength", "reps", false, 120, null, List(4) { PlanSet("work", 6, 8) }, emptyList(), DoneSet("work", 8, 50.0)),
        ),
        current = 0,
    )

    @Test
    fun templeTrain() = shot("temple-train") {
        WithTabs(Tab.Temple) { TempleScreen(TempleUi(data = templeData, tab = TempleTab.Train), JournalUi(), sam, null, false, templeActions, BodyUi(), TrainingUi(data = trainingData), trainingActions) }
    }

    // ---- The food log ------------------------------------------------------------------------------------

    private val foodData = foodOf(
        JSONObject("""{
          "day": "2026-10-14",
          "targets": {"kcal": 2350, "protein": 150, "carbs": 260, "fat": 66, "waterMl": 2900, "reasons": ["About 1,720 kcal at rest, × 1.375 for “lightly active”: about 2,365 a day.", "Protein 1.6 g a kg, fat 0.8 g a kg, carbs the rest."]},
          "totals": {"kcal": 1240, "protein": 82, "carbs": 131, "fat": 41, "fibre": 14},
          "waterMl": 1500,
          "meals": [
            {"id": "meal-1", "day": "2026-10-14", "at": "2026-10-14T07:40:00Z", "slot": "breakfast", "title": "Porridge with berries", "source": "photo", "by": "Food reader", "items": [{"name": "Porridge with milk", "grams": 300, "kcal": 320, "protein": 12, "carbs": 52, "fat": 7}, {"name": "Blueberries", "grams": 80, "kcal": 46, "protein": 0.6, "carbs": 11, "fat": 0.3}]},
            {"id": "meal-2", "day": "2026-10-14", "at": "2026-10-14T12:30:00Z", "slot": "lunch", "title": "Chicken pasta and salad", "source": "photo", "items": [{"name": "Penne with chicken in tomato sauce", "grams": 320, "kcal": 540, "protein": 34, "carbs": 68, "fat": 14}, {"name": "Side salad with dressing", "grams": 120, "kcal": 140, "protein": 2, "carbs": 6, "fat": 12}]},
            {"id": "meal-3", "day": "2026-10-14", "at": "2026-10-14T15:10:00Z", "slot": "snack", "title": "Protein shake", "source": "barcode", "items": [{"name": "Protein shake (Brand)", "grams": 330, "kcal": 194, "protein": 33, "carbs": 3, "fat": 7.4}]}
          ],
          "again": [{"id": "meal-2", "day": "2026-10-14", "at": "2026-10-14T12:30:00Z", "slot": "lunch", "title": "Chicken pasta and salad", "source": "photo", "items": [{"name": "Pasta", "kcal": 680, "protein": 36, "carbs": 74, "fat": 26}]}],
          "plan": {"id": "mealplan-1", "title": "Training day", "days": [], "active": true, "kcal": 2300, "meals": [{"id": "m1", "slot": "breakfast", "title": "Porridge with berries", "kcal": 380, "protein": 13, "carbs": 63, "fat": 7}, {"id": "m2", "slot": "dinner", "title": "Salmon, rice and greens", "kcal": 720, "protein": 45, "carbs": 70, "fat": 26}], "followed": {"m1": "meal-1"}},
          "plans": [],
          "suggestions": [{"id": "mealplan-s1", "title": "More protein on rest days", "days": [0, 6], "active": true, "kcal": 2100, "meals": [{"id": "a", "slot": "breakfast", "title": "Greek yoghurt and oats", "kcal": 420, "protein": 32, "carbs": 50, "fat": 9}], "suggested": {"by": "Training coach", "why": "Your protein was under target on 4 of the last 7 days."}}],
          "settings": {"goal": "lose", "paceKg": 0.5, "activity": "light", "own": {}},
          "fast": {"startedAt": "2026-10-13T20:00:00Z", "goalHours": 16, "hours": 14.2},
          "fasts": [],
          "reader": {"name": "Food reader"},
          "labels": {"slots": {"breakfast": "Breakfast", "lunch": "Lunch", "dinner": "Dinner", "snack": "Snack"}, "activity": {"sedentary": "Mostly sitting: A desk day", "light": "Lightly active: On your feet some of the day", "moderate": "Active: Training 3–5 days a week"}},
          "credit": "Food data from Open Food Facts (openfoodfacts.org), under the Open Database Licence."
        }"""),
        now,
    )

    private val foodActions = object : FoodActions {
        override fun refreshFood() = Unit
        override fun photos(uris: List<android.net.Uri>) = Unit
        override fun describe(text: String) = Unit
        override fun barcode(code: String) = Unit
        override fun typeIn() = Unit
        override fun again(mealId: String) = Unit
        override fun logPlanned(planMealId: String) = Unit
        override fun editMeal(id: String) = Unit
        override fun openRead(id: String) = Unit
        override fun retryRead(id: String) = Unit
        override fun forgetRead(id: String) = Unit
        override fun closeDraft() = Unit
        override fun draftItem(index: Int, item: FoodItemV) = Unit
        override fun draftAmount(index: Int, grams: Double) = Unit
        override fun draftAdd() = Unit
        override fun draftRemove(index: Int) = Unit
        override fun draftSlot(slot: String) = Unit
        override fun draftDay(day: String) = Unit
        override fun draftTitle(title: String) = Unit
        override fun saveDraft() = Unit
        override fun deleteMeal(id: String) = Unit
        override fun acceptPlan(id: String) = Unit
        override fun dismissPlan(id: String) = Unit
        override fun undoPlan(id: String) = Unit
        override fun setGoal(goal: String?, paceKg: Double?, activity: String?) = Unit
        override fun startFast(goalHours: Int) = Unit
        override fun endFast(discard: Boolean) = Unit
        override fun problem(text: String?) = Unit
    }

    @Test
    fun templeFood() = shot("temple-food") {
        val ui = FoodUi(data = foodData, healthWrite = true, pending = listOf(PendingRead("r1", emptyList(), "A flat white and a croissant", "breakfast", now, state = "reading"), PendingRead("r2", emptyList(), "", "lunch", now, state = "waiting", problem = "It’s read when your computer is back (The Business reads it).")))
        WithTabs(Tab.Temple) { TempleScreen(TempleUi(data = templeData, tab = TempleTab.Food), JournalUi(), sam, null, false, templeActions, BodyUi(), TrainingUi(), trainingActions, ui, foodActions) }
    }

    @Test
    fun foodCheck() = shot("food-check") {
        val draft = MealDraft(null, "2026-10-14", now, "lunch", "Chicken pasta and salad", listOf(FoodItemV("Penne with chicken in tomato sauce", 320.0, "a full plate", 540, 34.0, 68.0, 14.0), FoodItemV("Side salad with dressing", 120.0, null, 140, 2.0, 6.0, 12.0), FoodItemV("Sparkling water", 330.0, "a can", 0, 0.0, 0.0, 0.0, drink = true)), "photo", by = "Food reader", sure = "medium", note = "The dressing could add about 100 kcal.")
        WithTabs(Tab.Temple) { TempleScreen(TempleUi(data = templeData, tab = TempleTab.Food), JournalUi(), sam, null, false, templeActions, BodyUi(), TrainingUi(), trainingActions, FoodUi(data = foodData, healthWrite = true, draft = draft), foodActions) }
    }

    /** Stage 4: a routine change an agent suggested, waiting; a routine it changed itself, with Undo; a workout from Strong. */
    @Test
    fun templeTrainSuggested() = shot("temple-train-suggested") {
        val data = trainingData.copy(
            routines = trainingData.routines.mapIndexed { i, r -> if (i == 1) r.copy(changedBy = AgentChange("Training coach", "2026-10-13T09:00:00.000Z", "Squats went up every session, so a fourth set.", true)) else r },
            suggestions = listOf(
                RoutineSuggestion("routine-s1", "Upper", "Training coach", "Your back had half the sets your chest did last week; a pulldown evens it out.", "r-upper", "Upper", null, listOf("Adds Lat Pulldown: 3 × 8–12 reps", "Barbell Bench Press: 3 × 6–8 reps (was 4 × 6–8 reps)")),
            ),
            recent = trainingData.recent.map { if (it.id == "w2") it.copy(came = "From Strong") else it },
        )
        WithTabs(Tab.Temple) { TempleScreen(TempleUi(data = templeData, tab = TempleTab.Train), JournalUi(), sam, null, false, templeActions, BodyUi(), TrainingUi(data = data), trainingActions) }
    }

    @Test
    fun workout() = shot("workout") { WorkoutScreen(TrainingUi(data = trainingData, session = session, workoutOpen = true), trainingActions) }

    @Test
    fun workoutResting() = shot("workout-rest") { WorkoutScreen(TrainingUi(data = trainingData, session = session.copy(restUntil = now + 95_000, restTotal = 150), workoutOpen = true), trainingActions) }

    @Test
    fun workoutDone() = shot("workout-done") {
        WorkoutScreen(TrainingUi(data = trainingData, workoutOpen = true, result = WorkoutResult("Upper", 58, 18, 5120, 84, listOf("Barbell Bench Press, 65 kg × 8"), waiting = false)), trainingActions)
    }

    /** A run with a goal, going in another app (Zombies, Run!), then stopped with what Health Connect had. */
    private val run = SessionExercise("repdb:running", "Running", "cardio", "time", false, 0, null, listOf(PlanSet("work", seconds = 1800, metres = 5000)), emptyList(), DoneSet("work", seconds = 1800))

    @Test
    fun workoutRunning() = shot("workout-run") { WorkoutScreen(TrainingUi(data = trainingData, session = session.copy(exercises = listOf(run), cardioSince = now - 12 * minute - 4000), workoutOpen = true), trainingActions) }

    @Test
    fun workoutRunStopped() = shot("workout-run-stopped") {
        WorkoutScreen(TrainingUi(data = trainingData, session = session.copy(exercises = listOf(run.copy(draft = DoneSet("work", seconds = 1874, metres = 5230, steps = 5810))), cardioFrom = now - 32 * minute, cardioTo = now, cardioFound = "From Health Connect: 5.2 km · 5,810 steps"), workoutOpen = true), trainingActions)
    }

    // ---- Training's progress ----------------------------------------------------------------------------

    @Test
    fun templeTrainProgress() = shot("temple-train-progress") {
        WithTabs(Tab.Temple) { TempleScreen(TempleUi(data = templeData, tab = TempleTab.Train), JournalUi(), sam, null, false, templeActions, BodyUi(), TrainingUi(data = trainingData, progressOpen = true), trainingActions) }
    }

    @Test
    fun workoutPlates() = shot("workout-plates") { WorkoutScreen(TrainingUi(data = trainingData, session = session, workoutOpen = true, platesAt = 65.0), trainingActions) }

    @Test
    fun workoutEdit() = shot("workout-edit") {
        val w = trainingData.recent.first()
        app.liferos.relay.ui.WorkoutEditScreen(TrainingUi(data = trainingData, editing = EditDraft(w.id, w.title, "", w.exercises, w.updatedAt)), trainingActions)
    }

    @Test
    fun routineEdit() = shot("routine-edit") {
        val r = trainingData.routines.first()
        app.liferos.relay.ui.RoutineEditScreen(TrainingUi(data = trainingData, routine = Routines.draftOf(r).let { d -> Routines.superset(d, 0) }), trainingActions)
    }

    /** No workouts yet: the body still shows, every muscle untrained. */
    @Test
    fun templeTrainProgressEmpty() = shot("temple-train-progress-empty") {
        val empty = trainingData.progress!!.let { p -> p.copy(week = p.week.copy(groups = p.week.groups.map { it.copy(sets = 0.0, mark = "none", words = "Not trained") }), bests = emptyList(), weight = emptyList()) }
        WithTabs(Tab.Temple) { TempleScreen(TempleUi(data = templeData, tab = TempleTab.Train), JournalUi(), sam, null, false, templeActions, BodyUi(), TrainingUi(data = trainingData.copy(progress = empty), progressOpen = true), trainingActions) }
    }

    // ---- Runs, walks and rides ------------------------------------------------------------

    private val moveActions = object : MoveActions {
        override fun openRecorder(sport: String?) = Unit
        override fun closeRecorder() = Unit
        override fun chooseSport(sport: String) = Unit
        override fun chooseIndoor(indoor: Boolean) = Unit
        override fun startRecording() = Unit
        override fun pauseRecording() = Unit
        override fun resumeRecording() = Unit
        override fun lap() = Unit
        override fun finishRecording() = Unit
        override fun keepRecording() = Unit
        override fun discardRecording() = Unit
        override fun editFinish(change: (FinishDraft) -> FinishDraft) = Unit
        override fun saveRecording() = Unit
        override fun openActivity(id: String) = Unit
        override fun closeActivity() = Unit
        override fun refreshActivity() = Unit
        override fun deleteActivity(id: String) = Unit
        override fun openGear(id: String?) = Unit
        override fun editGear(change: (GearDraft) -> GearDraft) = Unit
        override fun saveGear() = Unit
        override fun closeGear() = Unit
        override fun deleteGear(id: String) = Unit
        override fun openSensors(open: Boolean) = Unit
        override fun searchSensors() = Unit
        override fun pairSensor(s: PairedSensor) = Unit
        override fun forgetSensor(address: String) = Unit
        override fun moveSetting(key: String, on: Boolean) = Unit
        override fun openGoal(open: Boolean) = Unit
        override fun setWeekGoal(km: Double?, sports: List<String>) = Unit
        override fun setDistanceUnit(unit: String) = Unit
        override fun askPermissions() = Unit
        override fun openHistory(open: Boolean) = Unit
        override fun historyTab(tab: String) = Unit
        override fun historySport(sport: String?) = Unit
        override fun moreHistory() = Unit
        override fun refreshHistory() = Unit
        override fun shareSet(change: JSONObject) = Unit
        override fun hideHere() = Unit
    }

    /** A loop round a park, about 5 km. */
    private val loop: List<Pair<Double, Double>> = (0..240).map { i ->
        val a = i / 240.0 * 2 * Math.PI
        (55.692 + 0.0062 * Math.sin(a) + 0.0008 * Math.sin(5 * a)) to (12.548 + 0.0125 * Math.cos(a))
    }

    private val shoes = GearItem("gear-phone-shoes1", "Pegasus 41", "shoes", "Nike", "Pegasus 41", listOf("run", "walk", "hike"), true, false, 412_300.0, 120_000.0, 700_000.0, false, null)
    private val oldShoes = GearItem("gear-phone-shoes0", "Old trail shoes", "shoes", null, null, listOf("hike"), false, false, 688_000.0, null, 650_000.0, true, null)

    private val movesData = trainingData.copy(
        week = WeekDistance(20.0, listOf("run", "walk", "hike"), "2026-10-12", 12_400.0),
        gear = listOf(shoes, oldShoes),
        recent = listOf(
            RecentWorkout("workout-phone-run1", "2026-10-13", "Morning run", 31, 0, 0, 74, activity = RecentActivity("run", false, 5240.0, 1864.0, 1910.0, "km", 42, 152, 412, 6, 61, Polyline.route(loop.filterIndexed { i, _ -> i % 4 == 0 }), true, shoes.id)),
            RecentWorkout("workout-phone-walk1", "2026-10-12", "Evening walk", 48, 0, 0, 96, activity = RecentActivity("walk", false, 4100.0, 2880.0, 3000.0, "km", 12, null, 210, 3, 29, Polyline.route(loop.take(150).filterIndexed { i, _ -> i % 5 == 0 }), true, null)),
        ) + trainingData.recent,
    )

    private val runRec = Recording("workout-phone-shot", "run", false, "going", startedAt = now - 32 * minute, sensors = setOf("gps", "barometer", "strap", "steps"), barometer = true)

    private val liveRun = LiveView(
        recording = runRec,
        timer = 1864.0,
        elapsed = 1910.0,
        distance = 5240.0,
        moving = 1850.0,
        paceNow = 338.0,
        paceAvg = 355.7,
        ascent = 42.0,
        hr = 152,
        cad = 168,
        gps = "ok",
        accuracy = 4f,
        position = loop[200],
        route = loop.take(201),
        splits = listOf(LiveSplit(1, 1000.0, 362.0), LiveSplit(2, 1000.0, 355.0), LiveSplit(3, 1000.0, 349.0), LiveSplit(4, 1000.0, 361.0), LiveSplit(5, 1000.0, 341.0)),
        steps = 5_380,
        unit = "km",
    )

    private val runPage: ActivityPage = run {
        val samples = (0..300).map { i ->
            val d = i / 300.0 * 5240
            ActivityPage.Sample(d, i / 300.0 * 1864, 355 - 25 * Math.sin(i / 300.0 * 6) + (if (i in 140..150) 90 else 0).toDouble(), null, 350 - 15 * Math.sin(i / 300.0 * 6), 18 + 14 * Math.sin(i / 300.0 * Math.PI), (128 + 30 * i / 300.0 + 4 * Math.sin(i / 8.0)).toInt(), 166 + (i % 5), null, null)
        }
        val summary = JSONObject("""{"sport": "run", "distanceM": 5240, "movingS": 1850, "elapsedS": 1910, "timerS": 1864, "ascentM": 42, "descentM": 40, "gapS": 1832, "avgHr": 146, "maxHr": 171, "avgCad": 168, "avgPw": 251, "pwEstimated": true, "kcal": 412, "kcalFrom": "heart", "effort": 61, "effortFrom": "heart", "felt": 6,
          "splits": [{"n": 1, "m": 1000, "s": 362, "moving": 360, "gap": 355, "up": 12, "down": 2, "hr": 134}, {"n": 2, "m": 1000, "s": 355, "moving": 355, "gap": 351, "up": 9, "down": 6, "hr": 142}, {"n": 3, "m": 1000, "s": 349, "moving": 349, "gap": 352, "up": 4, "down": 11, "hr": 148}, {"n": 4, "m": 1000, "s": 361, "moving": 351, "gap": 360, "up": 8, "down": 9, "hr": 151}, {"n": 5, "m": 1000, "s": 341, "moving": 341, "gap": 339, "up": 6, "down": 10, "hr": 158}, {"n": 6, "m": 240, "s": 96, "moving": 94, "hr": 166}],
          "splitUnit": "km", "sensors": ["gps", "barometer", "strap", "steps"]}""")
        ActivityPage(
            "workout-phone-run1", "Morning run", "2026-10-13", "2026-10-13T06:42:00Z", "Easy start, pushed the last km.", "run", "km", summary, samples, loop, emptyList(),
            listOf(ActivityPage.Zone(55, "Easy", 410), ActivityPage.Zone(132, "Steady", 620), ActivityPage.Zone(145, "Moderate", 540), ActivityPage.Zone(158, "Hard", 260), ActivityPage.Zone(171, "Maximum", 34)),
            listOf(ActivityPage.Best("1k", "1 km", 331.0, true), ActivityPage.Best("5k", "5 km", 1772.0, false)),
            shoes.title to shoes.metres,
            xp = 74,
            newBests = listOf("1 km"),
        )
    }

    @Test
    fun templeTrainMoves() = shot("temple-train-moves") {
        WithTabs(Tab.Temple) {
            TempleScreen(
                TempleUi(data = templeData, tab = TempleTab.Train), JournalUi(), sam, null, false, templeActions, BodyUi(), TrainingUi(data = movesData), trainingActions,
                moves = MovesUi(sport = "run", paired = listOf(PairedSensor("AA:BB", "Polar H10", "heart"))), moveActions = moveActions,
            )
        }
    }

    @Test
    fun recordSetUp() = shot("record-setup") {
        app.liferos.relay.ui.RecordScreen(MovesUi(open = true, sport = "run", canLocate = true, canCount = true, barometer = true, stepSensor = true, paired = listOf(PairedSensor("AA:BB", "Polar H10", "heart"))), LiveView(recording = runRec.copy(state = "ready", startedAt = 0), gps = "finding"), movesData, moveActions)
    }

    @Test
    fun recordGoing() = shot("record-going") { app.liferos.relay.ui.RecordScreen(MovesUi(open = true, sport = "run"), liveRun, movesData, moveActions) }

    @Test
    fun recordPaused() = shot("record-paused") { app.liferos.relay.ui.RecordScreen(MovesUi(open = true, sport = "run"), liveRun.copy(recording = runRec.copy(state = "paused", laps = listOf(900.0)), paceNow = null, lapTimer = 900.0, lapDistance = 2500.0), movesData, moveActions) }

    @Test
    fun recordFinish() = shot("record-finish") {
        app.liferos.relay.ui.RecordScreen(MovesUi(open = true, sport = "run", finishing = FinishDraft("Morning run", 6, shoes.id, "")), liveRun.copy(recording = runRec.copy(state = "finished", finishedAt = now)), movesData, moveActions)
    }

    @Test
    fun activityPage() = shot("activity-page") { app.liferos.relay.ui.ActivityPageScreen(MovesUi(page = runPage), runPage, moveActions) }

    // ---- Every kind of workout ------------------------------------------------

    /** The Train view with strength picked on the Record card: the plan's next routine, or an empty workout. */
    @Test
    fun templeTrainRecordStrength() = shot("temple-train-record-strength") {
        WithTabs(Tab.Temple) {
            TempleScreen(
                TempleUi(data = templeData, tab = TempleTab.Train), JournalUi(), sam, null, false, templeActions, BodyUi(), TrainingUi(data = movesData), trainingActions,
                moves = MovesUi(sport = "strength"), moveActions = moveActions,
            )
        }
    }

    /** Intervals on the clock: no map, no distance; the time, the heart and the round. */
    private val clockRec = Recording("workout-phone-clock", "intervals", true, "going", startedAt = now - 26 * minute, laps = listOf(300.0, 600.0, 900.0), sensors = setOf("strap"))

    @Test
    fun recordClockSetUp() = shot("record-clock-setup") {
        app.liferos.relay.ui.RecordScreen(MovesUi(open = true, sport = "yoga", indoor = true, paired = listOf(PairedSensor("AA:BB", "Polar H10", "heart"))), LiveView(recording = clockRec.copy(sport = "yoga", state = "ready", startedAt = 0, laps = emptyList())), movesData, moveActions)
    }

    @Test
    fun recordClockGoing() = shot("record-clock-going") {
        app.liferos.relay.ui.RecordScreen(MovesUi(open = true, sport = "intervals", indoor = true), LiveView(recording = clockRec, timer = 1560.0, elapsed = 1560.0, hr = 158, lapTimer = 900.0, unit = "km"), movesData, moveActions)
    }

    /** A strength session's page: its sets, time, heart and calories, as LiferOS works it out. */
    private val strengthPage: ActivityPage = run {
        val samples = (0..120).map { i -> ActivityPage.Sample(0.0, i * 25.0, null, null, null, null, (98 + 40 * Math.abs(Math.sin(i / 9.0))).toInt(), null, null, null) }
        val summary = JSONObject("""{"sport": "strength", "indoor": true, "distanceM": 0, "movingS": 3000, "elapsedS": 3000, "timerS": 3000, "avgHr": 118, "maxHr": 141, "kcal": 286, "kcalFrom": "heart", "effort": 48, "effortFrom": "heart", "felt": 7, "splits": [], "splitUnit": "km", "sensors": ["strap"]}""")
        ActivityPage(
            "workout-phone-gym1", "Push", "2026-10-14", "2026-10-14T17:05:00Z", null, "strength", "km", summary, samples, emptyList(), emptyList(),
            listOf(ActivityPage.Zone(55, "Easy", 1900), ActivityPage.Zone(132, "Steady", 900), ActivityPage.Zone(145, "Moderate", 200)),
            emptyList(), null, xp = 51,
            sets = listOf("Barbell Bench Press" to "4 × 8 reps at 60 kg", "Overhead Press" to "3 × 10 reps at 35 kg", "Push-up" to "3 × 15 reps"),
            setsDone = 10, volume = "3,945 kg",
        )
    }

    @Test
    fun activityStrength() = shot("activity-strength") { app.liferos.relay.ui.ActivityPageScreen(MovesUi(page = strengthPage), strengthPage, moveActions) }

    @Test
    fun activityWaiting() = shot("activity-waiting") {
        val waiting = runPage.copy(samples = emptyList(), zones = emptyList(), bests = emptyList(), waiting = true, xp = null, newBests = emptyList())
        app.liferos.relay.ui.ActivityPageScreen(MovesUi(page = waiting), waiting, moveActions)
    }

    // ---- History: what companion/training.ts historyView sends ------------------------

    private val movesHistory: MovesHistory = run {
        fun total(from: String, to: String, count: Int, km: Double, minutes: Double, up: Double = 0.0, effort: Double = 0.0) = PeriodTotal(from, to, count, count.coerceAtMost(5), km * 1000, minutes * 60, up, effort, km * 62)
        val weekStarts = (25 downTo 0).map { java.time.LocalDate.parse("2026-12-07").minusWeeks(it.toLong()) }
        val weeks = weekStarts.mapIndexed { i, d -> val km = if (i % 7 == 3) 0.0 else 8.0 + i * 0.6 + 4 * Math.sin(i / 2.0); total(d.toString(), d.plusDays(6).toString(), if (km > 0) 2 + i % 3 else 0, km, km * 6.2, km * 4) }
        val months = (11 downTo 0).map { java.time.YearMonth.of(2026, 12).minusMonths(it.toLong()) }.mapIndexed { i, m -> total("$m-01", m.atEndOfMonth().toString(), 6 + i, 30.0 + i * 5, 180.0 + i * 30, 120.0 + i * 10) }
        val years = listOf(total("2025-01-01", "2025-12-31", 64, 310.0, 1900.0, 2100.0), total("2026-01-01", "2026-12-31", 121, 702.4, 4380.0, 5230.0))
        val log = (0 until 6).map { k ->
            val from = java.time.LocalDate.parse("2026-11-30").minusWeeks(k.toLong())
            val days = (0..6).map { i ->
                val day = from.plusDays(i.toLong()).toString()
                val acts = when ((i + k) % 4) {
                    0 -> listOf(LogAct("workout-phone-l$k$i", "Morning run", "run", 5200.0 + 900 * k, 1850.0))
                    2 -> listOf(LogAct("workout-phone-w$k$i", "Evening walk", "walk", 3100.0, 2400.0))
                    3 -> if (i == 6) listOf(LogAct("workout-phone-r$k$i", "Long ride", "ride", 32_000.0, 4200.0)) else emptyList()
                    else -> emptyList()
                }
                LogDay(day, acts)
            }
            val all = days.flatMap { it.acts }
            LogWeek(from.toString(), total(from.toString(), from.plusDays(6).toString(), all.size, all.sumOf { it.metres } / 1000, all.sumOf { it.movingS } / 60), days)
        }
        fun bt(day: String, s: Double) = BestTime("workout-phone-b$day", day, "Morning run", s)
        val fiveK = BestRecord("5k", "5 km", 5000.0, 23, bt("2026-11-26", 1505.0), bt("2026-11-26", 1505.0), listOf(bt("2026-11-26", 1505.0), bt("2026-10-30", 1541.0), bt("2026-10-02", 1588.0)), listOf(bt("2026-03-14", 1752.0), bt("2026-05-02", 1690.0), bt("2026-07-19", 1633.0), bt("2026-10-02", 1588.0), bt("2026-11-26", 1505.0)))
        val oneK = BestRecord("1k", "1 km", 1000.0, 58, bt("2026-11-26", 281.0), bt("2026-11-26", 281.0), listOf(bt("2026-11-26", 281.0)), listOf(bt("2026-03-14", 322.0), bt("2026-11-26", 281.0)))
        val tenK = BestRecord("10k", "10 km", 10000.0, 6, bt("2026-11-01", 3260.0), bt("2026-11-01", 3260.0), listOf(bt("2026-11-01", 3260.0)), listOf(bt("2026-09-20", 3390.0), bt("2026-11-01", 3260.0)))
        val fitness = (0 until 180).map { i ->
            val day = java.time.LocalDate.parse("2026-06-11").plusDays(i.toLong()).toString()
            val fit = 20 + i * 0.18 + 3 * Math.sin(i / 9.0)
            val fat = fit + 12 * Math.sin(i / 4.0)
            FitnessDay(day, if (i % 2 == 0) 70.0 else 0.0, fit, fat, fit - fat)
        }
        MovesHistory(
            unit = "km", sport = null, sports = listOf("run", "walk", "ride"), first = "2025-02-03",
            weeks = weeks, months = months, years = years,
            thisWeek = weeks.last(), lastWeek = weeks[weeks.lastIndex - 1], thisMonth = months.last(), thisYear = years.last(), allTime = total("2025-02-03", "2026-12-07", 185, 1012.4, 6280.0, 7330.0),
            log = log, more = true,
            records = listOf(oneK, fiveK, tenK),
            biggest = listOf(
                SportBiggest("run", 96, 702_400.0, 248_000.0, Biggest("workout-phone-x1", "2026-10-18", "Long run", 21_400.0), Biggest("workout-phone-x1", "2026-10-18", "Long run", 7120.0), Biggest("workout-phone-x2", "2026-08-09", "Hill reps", 412.0), null),
                SportBiggest("ride", 12, 310_000.0, 41_000.0, Biggest("workout-phone-x3", "2026-07-04", "Coast ride", 82_000.0), Biggest("workout-phone-x3", "2026-07-04", "Coast ride", 11_200.0), Biggest("workout-phone-x3", "2026-07-04", "Coast ride", 860.0), Biggest("workout-phone-x4", "2026-09-12", "Fast loop", 8.4)),
            ),
            fitness = fitness,
            now = FitnessNow(52.4, 61.0, -8.6, "Steady", "Training about as much as usual."),
            zoneWords = listOf("Easy", "Steady", "Moderate", "Hard", "Maximum"),
            zoneEdges = listOf(60, 125, 138, 151, 164),
            zones = (0 until 12).map { k -> ZoneWeek(java.time.LocalDate.parse("2026-09-21").plusWeeks(k.toLong()).toString(), listOf(1200.0 + 200 * k, 2400.0 + 100 * (k % 3), 1800.0, 600.0 + 80 * k, 60.0 * (k % 2)), if (k % 4 == 0) 1800.0 else 0.0) },
            gear = listOf(GearMonths(shoes.id, (11 downTo 0).map { java.time.YearMonth.of(2026, 12).minusMonths(it.toLong()).toString() to (20_000.0 + 9_000 * Math.sin(it.toDouble())).coerceAtLeast(0.0) }, 412_300.0, null)),
        )
    }

    private val heatLines: List<HeatLine> = (0 until 18).map { k ->
        val shift = (k % 6) * 0.0009
        val part = loop.filterIndexed { i, _ -> i % 3 == 0 }.map { (la, lo) -> (la + shift * Math.sin(k.toDouble())) to (lo + shift) }
        HeatLine("workout-phone-h$k", if (k % 5 == 0) "ride" else "run", "2026-${(k % 12 + 1).toString().padStart(2, '0')}-10", Polyline.route(if (k % 3 == 0) part.take(50) else part))
    }

    @Test
    fun historyTotals() = shot("history-totals") { app.liferos.relay.ui.HistoryScreen(MovesUi(historyOpen = true, history = movesHistory), moveActions) }

    @Test
    fun historyLog() = shot("history-log") { app.liferos.relay.ui.HistoryScreen(MovesUi(historyOpen = true, historyTab = "log", history = movesHistory), moveActions) }

    @Test
    fun historyRecords() = shot("history-records") { app.liferos.relay.ui.HistoryScreen(MovesUi(historyOpen = true, historyTab = "records", history = movesHistory), moveActions) }

    @Test
    fun historyFitness() = shot("history-fitness") { app.liferos.relay.ui.HistoryScreen(MovesUi(historyOpen = true, historyTab = "fitness", history = movesHistory), moveActions) }

    @Test
    fun historyMap() = shot("history-map") { app.liferos.relay.ui.HistoryScreen(MovesUi(historyOpen = true, historyTab = "map", history = movesHistory, heat = Heatmap(heatLines, 20, 18, false)), moveActions) }

    // ---- Stages 3 and 4: the world's numbers on a page, sharing, the shared heatmap -------------------------------------

    private val sharing = SharingData(
        online = true, missing = false, crossed = true, heatmap = true,
        zones = listOf(SharingZone("zone-1", "Home", 400), SharingZone("zone-2", "Work", 200)),
        radii = listOf(200, 400, 800, 1600), homeCount = null,
        others = listOf(SharingPerson("Mia", true, true), SharingPerson("Leo", false, true)),
        crossings = listOf(CrossedPath(3, "workout-phone-run1", "Mia, Tue 3 Dec at 07:14, on “Morning run”"), CrossedPath(2, "workout-phone-walk1", "Mia, Sat 30 Nov at 18:02, on “Evening walk”")),
        problem = null,
    )

    @Test
    fun sharingCard() = shot("sharing-card") {
        androidx.compose.foundation.layout.Column(androidx.compose.ui.Modifier.padding(16.dp)) { app.liferos.relay.ui.SharingCard(MovesUi(), movesData.copy(sharing = sharing), moveActions) }
    }

    @Test
    fun sharingOffline() = shot("sharing-offline") {
        androidx.compose.foundation.layout.Column(androidx.compose.ui.Modifier.padding(16.dp)) { app.liferos.relay.ui.SharingCard(MovesUi(), movesData.copy(sharing = sharing.copy(online = false)), moveActions) }
    }

    @Test
    fun historyMapShared() = shot("history-map-shared") {
        val others = heatLines.take(6).map { l -> l.copy(id = "shared", line = Polyline.route(Polyline.decodeRoute(l.line).map { (la, lo) -> (la + 0.0025) to (lo - 0.002) })) }
        app.liferos.relay.ui.HistoryScreen(MovesUi(historyOpen = true, historyTab = "map", history = movesHistory, heat = Heatmap(heatLines, 20, 18, false, others, listOf("Mia", "Leo"))), moveActions)
    }

    @Test
    fun activityWorld() = shot("activity-world") {
        val page = runPage.copy(world = ActivityPage.World("4 °C, feels like 1 °C · Rain · wind 14 km/h from the west · 0.4 mm of rain", "Paved 72% · unpaved 28%", "Roads 48% · paths and trails 28% · pavements and footpaths 24%", true, "Weather and ground: Open-Meteo (CC BY 4.0) · Ways: © OpenStreetMap contributors"))
        app.liferos.relay.ui.ActivityPageScreen(MovesUi(page = page), page, moveActions)
    }

    @Test
    fun ownExercise() = shot("own-exercise") {
        app.liferos.relay.ui.OwnExerciseScreen(TrainingUi(data = trainingData, own = OwnDraft("exercise-phone-test", false, "Sled push", "strength", "distance", "upper_legs", "quadriceps", null, false, "Low and fast, 20 m each way.", "")), trainingActions)
    }

    // ---- The games (the Games tab): what LiferOS describes, as companion/games.ts writes it -----------------------

    private val gamesActions = object : GamesActions {
        override fun refreshGames() = Unit
        override fun gamesTab(tab: GamesTab) = Unit
        override fun showAlone(kind: String, alone: Boolean) = Unit
        override fun press(act: GAct) = Unit
        override fun sheet(sheet: GamesSheet?) = Unit
        override fun setPower(power: JSONObject) = Unit
        override fun setRules(rules: JSONObject, forOpen: Boolean) = Unit
        override fun setLevel(level: String, forOpen: Boolean) = Unit
        override fun setUpTogether(kind: String, invited: List<String>, length: String, open: Boolean) = Unit
        override fun seen(game: String, marks: List<String>) = Unit
        override fun gamesNoteSeen() = Unit
        override fun toggleSounds() = Unit
    }

    private val gamesSetup = """
        {"power":{"name":"Everything you do","says":"Any XP you earn in the Temple hits.","raw":{"kind":"everything"}},
         "rules":{"summary":"Missed habits, slips, quests and goals, and the morning preview and evening review.","raw":{"life":{}}},
         "level":"normal","levels":[{"id":"normal","label":"Normal","says":"As the games were made.","raid":"The boss’s health as made; a normal miss heals it 4% of its health.","race":"Your ghost runs at 100% of last week."}],
         "openGames":"your raid","choices":{"kinds":[],"attributes":[],"boards":[],"mix":[]},"lifeRules":[],"presets":[],"sizes":[],"preset":"life"}
    """

    private val raidAlone = """
        {"game":"raid","state":"on","title":"The Goblin King","subtitle":"Normal · Everything you do",
         "bars":[{"label":"The Goblin King’s health","value":612,"max":980,"tone":"enemy"}],
         "pills":[{"text":"210 gold","icon":"coins","tone":"gold"},{"text":"4 days 6 h left","icon":"calendar-clock"},{"text":"Next rally fails","tone":"good","icon":"shield"}],
         "panels":[{"kicker":"This week’s boss","title":"The Goblin King","picture":"goblin-warlord","bars":[{"label":"Its health","value":612,"max":980,"tone":"enemy"}],
           "body":["To bring it down by Sunday: about 144 a day."],"notes":["Weak to Spirit · resists Dexterity: those hits land harder, and the ones it resists lighter."]},
           {"below":true,"title":"Your traits","body":["Your strongest is Calm ×1.6, with its signature."],"rows":[
             {"title":"Calm ×1.6 · Spirit","detail":"The boss’s rallies heal 16% less. Signature: A ritual of 10 minutes or more makes the boss’s next rally fail.","icon":"attr:spirit"},
             {"title":"Hardy ×1.2 · Vitality","detail":"A good day’s bonus hit lands 12% harder.","icon":"attr:vitality"},
             {"title":"Momentum ×1 · Endurance","detail":"Each day in a row with a hit adds 2% to every hit, up to 10%.","icon":"attr:endurance"},
             {"title":"Insight ×0.6 · Knowledge","detail":"Hits on the boss’s weak spot land 6% harder still.","icon":"attr:knowledge"},
             {"title":"Precise ×0.6 · Dexterity","detail":"6% of your hits are critical (half again as hard).","icon":"attr:dexterity"}],
            "notes":["Read from your Temple when this raid began, and kept for it."]}],
         "log":[{"at":${now - 50 * minute},"text":"Finished “Launch plan”: you hit for 40.","tone":"hit"},{"at":${now - 20 * minute},"text":"The Goblin King rallies: no morning preview by 09:00. It heals 39.","tone":"hurt"}],
         "replay":[],"actions":[{"id":"raid-leave","label":"Leave raid","style":"ghost","icon":"log-out"}]}
    """

    private val raidTogether = """
        {"game":"raid-together","state":"on","title":"The Goblin King, together","subtitle":"2 of you · powered by everything you do",
         "bars":[{"label":"The Goblin King’s health","value":1012,"max":1512,"tone":"enemy"}],
         "pills":[{"text":"210 gold","icon":"coins","tone":"gold"},{"text":"5 days 3 h left","icon":"calendar-clock"},{"text":"2 together","icon":"users"},{"text":"Everything you do"},{"text":"Normal"}],
         "panels":[{"kicker":"A raid together","title":"The Goblin King","picture":"goblin-warlord","bars":[{"label":"Its health","value":1012,"max":1512,"tone":"enemy"}],
           "body":["To bring it down by Sunday: about 197 a day between you."],"notes":["Each of you hits with your own Power; anyone’s miss makes it rally."]},
           {"title":"Everyone’s part","rows":[{"title":"You","icon":"person:me:🦊","detail":"−380"},{"title":"Ana Reyes","icon":"person:ana:🐢","detail":"−150 · rallies +30"}]}],
         "log":[{"at":${now - 90 * minute},"text":"Ana Reyes hits −90.","tone":"hit"},{"at":${now - 30 * minute},"text":"You hit −380: Finished the whole plan.","tone":"hit"}],
         "replay":[],"actions":[{"id":"together-leave","value":"raid","label":"Leave","style":"ghost","icon":"log-out"}]}
    """

    private val raceTogether = """
        {"game":"race-together","state":"on","title":"A day race, together","subtitle":"Each of you on your own pace: the line is your usual stretch.",
         "bars":[],"pills":[{"text":"210 gold","icon":"coins","tone":"gold"},{"text":"14 h left","icon":"calendar-clock"},{"text":"3 runners · fair","icon":"users"},{"text":"In the lead","tone":"good"},{"text":"Shield up","tone":"good"}],
         "track":{"length":1000,"lanes":[{"id":"me","name":"You","avatar":"🦊","person":"me","pos":620,"label":"62%","me":true},{"id":"ana","name":"Ana Reyes","avatar":"🐢","person":"ana","pos":540,"label":"54%"},{"id":"leo","name":"Leo Park","avatar":"🦉","person":"leo","pos":310,"label":"31%"}],"traps":[600]},
         "panels":[{"kicker":"In your hand","title":"Smokescreen","body":["The runner nearest you goes half as far with their next move."],"actions":[{"id":"together-item","label":"Use it","style":"primary"}]},
           {"title":"The prize","body":["Ends 23:10. First across the line wins 50 gold; second, half of it."]}],
         "log":[{"at":${now - 40 * minute},"text":"Ana Reyes uses Lasso: On You.","tone":"info"},{"at":${now - 10 * minute},"text":"You run +120: Finished “Draft the talk”.","tone":"hit"}],
         "replay":[],"actions":[]}
    """

    private fun gamesHome(raid: String = "null", race: String = "null", invitations: String = "[]", alone: String = "null") = gamesHomeOf(
        JSONObject(
            """{"gold":210,"music":"The music plays on the computer and the website.",
               "setup":$gamesSetup,"best":[{"game":"Goblin King raid · 2 together","how":"won in 30 h · Normal · Everything you do","score":"2,810","won":true}],
               "raid":{"together":$raid,"alone":$alone,"lobby":null,"invitations":$invitations,"form":null},
               "race":{"together":$race,"alone":null,"lobby":null,"invitations":[],"form":null},
               "gear":$gearJson,
               "tabs":{"raid":{"on":true,"news":true},"race":{"on":true,"news":false}}}""",
        ),
    )

    /** Gear: a Rare breastplate and a Magic staff worn, a legendary and a Magic set piece in the stash. */
    private val gearJson = """
        {"figure":"male","pictureId":"","stashSize":40,"shards":13,"gold":210,"wornOut":1,"summary":"3 worn, 2 in the stash",
         "foundNote":"Your stash is full: these wait 7 days for room, then they’re gone.","empty":"Beaten raid bosses drop gear. It waits here.",
         "says":"What you wear counts in every Boss Raid, from the moment it’s on.",
         "sets":[],
         "places":[
           {"place":"head","label":"Head","piece":{"id":"helm","kind":"iron-helm","name":"Iron Helm","rarity":"Common","glow":"common","level":4,"d":5,"max":20,"wear":"worn","place":"head",
             "need":{"attr":"endurance","label":"Endurance","level":1,"met":true},"props":[{"text":"Rallies heal 4% less","builtIn":true}],"durability":"Durability 5 of 20: worn, mend it soon.",
             "actions":[{"id":"gear-off","value":"head","label":"Take off","style":"secondary","icon":"undo"},{"id":"gear-mend","value":"helm","label":"Mend: 15 gold","style":"secondary","icon":"hammer"}]}},
           {"place":"neck","label":"Neck"},
           {"place":"body","label":"Body","piece":{"id":"plate","kind":"breastplate","name":"Willow Promise","rarity":"Rare","glow":"rare","level":8,"d":40,"max":40,"place":"body",
             "need":{"attr":"vitality","label":"Vitality","level":3,"met":true},"props":[{"text":"Rallies heal 9% less","builtIn":true},{"text":"A morning preview makes the next rally 8% weaker"},{"text":"6% more from Knowledge hits"}],"durability":"Durability 40 of 40.",
             "actions":[{"id":"gear-off","value":"body","label":"Take off","style":"secondary","icon":"undo"},{"id":"gear-salvage","value":"plate","label":"Salvage (8 shards)","style":"ghost","icon":"recycle"},{"id":"gear-sell","value":"plate","label":"Sell (60 gold)","style":"ghost","icon":"coins"}]}},
           {"place":"weapon","label":"Weapon","piece":{"id":"staff","kind":"oak-staff","name":"Oak Staff","rarity":"Magic","glow":"magic","level":4,"d":29,"max":30,"place":"weapon",
             "need":{"attr":"knowledge","label":"Knowledge","level":1,"met":true},"props":[{"text":"6% more from Knowledge hits","builtIn":true}],"durability":"Durability 29 of 30.","actions":[]}},
           {"place":"offhand","label":"Off-hand"},{"place":"hands","label":"Hands"},{"place":"feet","label":"Feet"},{"place":"ring1","label":"Ring"},{"place":"ring2","label":"Ring"}],
         "stash":[
           {"id":"heart","kind":"heartstone","name":"The Heartstone","rarity":"Legendary","glow":"legendary","level":12,"d":60,"max":60,
             "need":{"attr":"vitality","label":"Vitality","level":5,"met":false},
             "props":[{"text":"Critical hits land 20% harder","builtIn":true},{"text":"6% more from Vitality hits"}],"power":"The first rally of each raid fails.","durability":"Durability 60 of 60. Jewellery never wears.",
             "found":"Found 7 Dec: The King Slime raid, Hell.",
             "actions":[{"id":"gear-on","value":"heart","label":"Put on","style":"primary","icon":"shirt"},{"id":"gear-salvage","value":"heart","label":"Salvage (25 shards)","style":"ghost","icon":"recycle"},{"id":"gear-sell","value":"heart","label":"Sell (240 gold)","style":"ghost","icon":"coins"}]},
           {"id":"boots","kind":"trail-boots","name":"Trail Boots","rarity":"Magic set","glow":"set","level":6,"d":30,"max":30,
             "need":{"attr":"endurance","label":"Endurance","level":2,"met":true},
             "props":[{"text":"5% more from Endurance hits","builtIn":true},{"text":"5% more gold from raids","reforge":{"id":"gear-reforge","value":"boots/0","label":"Reforge (5 shards)","style":"ghost"}}],
             "set":{"name":"The Early Riser","worn":0,"of":3,"bonuses":[{"n":2,"text":"A morning preview makes the next rally 10% weaker.","on":false},{"n":3,"text":"Hits before 9:00 land 20% harder.","on":false}]},
             "durability":"Durability 30 of 30.","actions":[{"id":"gear-on","value":"boots","label":"Put on","style":"primary","icon":"shirt"}]}],
         "found":[]}
    """

    /** What's worn on the figure, and the stash (the gear sheet's content). */
    @Test
    fun gamesGear() = shot("games-gear") {
        // On the sheet's own card colour, as the gear sheet draws it.
        Column(Modifier.background(app.liferos.relay.ui.Lifer.colors.card).padding(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) { GearContent(gamesHome().gear!!, busy = false, press = {}) }
    }

    /** A piece's page: a legendary waiting for the Temple to catch up. */
    @Test
    fun gamesGearPiece() = shot("games-gear-piece") {
        Column(Modifier.background(app.liferos.relay.ui.Lifer.colors.card).padding(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) { GearContent(gamesHome().gear!!, busy = false, press = {}, opened = "heart") }
    }

    /** A piece dropping from the beaten boss, in the replay. */
    @Test
    fun gamesDrop() = shot("games-drop") {
        Column(Modifier.padding(16.dp)) {
            ReplayCard(
                GMoment(
                    mark = "seq:12", kind = "drop", side = "foe", who = "The King Slime", verb = "dropped Willow Promise", cause = "Rare", amount = null, critical = false, shake = null,
                    at = now - 5 * minute, foe = GFoe("The King Slime", "king-slime", 0, 0, 980), lane = null,
                    piece = GDrop("breastplate", "rare", "Rare", "Willow Promise"),
                ),
                total = 1, index = 0, landed = true, still = true, onSkip = {},
            )
        }
    }

    @Test
    fun gamesRaid() = shot("games-raid") { WithTabs(Tab.Games) { GamesScreen(GamesUi(home = gamesHome(alone = raidAlone), tab = GamesTab.Raid), gamesActions, emptySet()) } }

    /** A hit as the replay shows it, with its Temple attribute; the whole screen plays the replay through. */
    @Test
    fun gamesHitCard() = shot("games-hit-card") {
        Column(Modifier.padding(16.dp)) {
            ReplayCard(
                GMoment(
                    mark = "seq:9", kind = "hit", side = "foe", who = "You", verb = "hit", cause = "A ritual, 12 min", amount = "−31", critical = false, shake = "foe",
                    at = now - 5 * minute, foe = GFoe("The King Slime", "king-slime", 612, 581, 980, pose = "king-slime-hit"), lane = null,
                    attr = "spirit", note = "its weak spot",
                ),
                total = 3, index = 0, landed = true, still = true, onSkip = {},
            )
        }
    }

    /** The boss rallying, in its strike pose, whole. */
    @Test
    fun gamesStrikeCard() = shot("games-strike-card") {
        Column(Modifier.padding(16.dp)) {
            ReplayCard(
                GMoment(
                    mark = "seq:10", kind = "rally", side = "foe", who = "The King Slime", verb = "rallies", cause = "No morning preview by 09:00 today", amount = "+41", critical = false, shake = "screen",
                    at = now - 5 * minute, foe = GFoe("The King Slime", "king-slime", 581, 622, 980, pose = "king-slime-strike"), lane = null,
                ),
                total = 3, index = 1, landed = true, still = true, onSkip = {},
            )
        }
    }

    /** The traits panel: each trait with its attribute's own icon and colour. */
    @Test
    fun gamesTraits() = shot("games-traits") {
        val attrs = listOf(
            Triple("Calm ×1.6 · Spirit", "The boss’s rallies heal 16% less. Signature: A ritual of 10 minutes or more makes the boss’s next rally fail.", "spirit"),
            Triple("Hardy ×1.2 · Vitality", "A good day’s bonus hit lands 12% harder.", "vitality"),
            Triple("Momentum ×1 · Endurance", "Each day in a row with a hit adds 2% to every hit, up to 10%.", "endurance"),
            Triple("Insight ×0.6 · Knowledge", "Hits on the boss’s weak spot land 6% harder still.", "knowledge"),
            Triple("Precise ×0.6 · Dexterity", "6% of your hits are critical (half again as hard).", "dexterity"),
        )
        Column(Modifier.padding(16.dp)) {
            PanelCard(
                GPanel(
                    kicker = null, title = "Your traits", picture = null, body = listOf("Your strongest is Calm ×1.6, with its signature."), bars = emptyList(),
                    notes = listOf("Read from your Temple when this raid began, and kept for it."),
                    rows = attrs.map { (t, d, a) -> GRow(t, d, "attr:$a", null) }, actions = emptyList(), beaten = false, below = true,
                ),
                busy = false, press = {},
            )
        }
    }

    @Test
    fun gamesRaidTogether() = shot("games-raid-together") { WithTabs(Tab.Games) { GamesScreen(GamesUi(home = gamesHome(raid = raidTogether), tab = GamesTab.Raid), gamesActions, emptySet()) } }

    @Test
    fun gamesRaceTogether() = shot("games-race-together") { WithTabs(Tab.Games) { GamesScreen(GamesUi(home = gamesHome(race = raceTogether), tab = GamesTab.Race), gamesActions, emptySet()) } }

    @Test
    fun gamesInvitation() = shot("games-invitation") {
        WithTabs(Tab.Games) {
            GamesScreen(
                GamesUi(home = gamesHome(invitations = """[{"room":"r1","from":"Ana Reyes","fromId":"ana","avatar":"🐢","title":"Ana Reyes invites you to a raid on The Goblin King","detail":"With Ana Reyes. You play with your own Power (everything you do), rules and level (Normal).","canJoin":true}]"""), tab = GamesTab.Raid),
                gamesActions,
                emptySet(),
            )
        }
    }

    @Test
    fun todayGames() = shot("today-games") {
        TodayScreen(TodayUi(today = today.copy(games = GamesGlance(listOf(GlanceLine("race", "A day race", "You 62%, your ghost 54%", "good"), GlanceLine("raid", "The Goblin King, together", "1,012/1,512 · 2 of you", "info"))))), phoneOk, nothing)
    }
}
