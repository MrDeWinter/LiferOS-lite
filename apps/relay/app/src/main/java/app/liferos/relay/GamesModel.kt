package app.liferos.relay

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/** The Games tab's two games. */
enum class GamesTab(val key: String, val label: String) {
    Raid("raid", "Boss Raid"),
    Race("race", "Foot Race"),
}

/** A sheet over the Games tab: what fights for you, what hurts you, how hard, or setting up a game with people. */
sealed interface GamesSheet {
    data object Power : GamesSheet
    data object Rules : GamesSheet
    data object Level : GamesSheet
    data class Together(val kind: String) : GamesSheet
    /** What you wear, on your figure, and the stash. */
    data object Gear : GamesSheet
}

data class GamesUi(
    val home: GamesHome? = null,
    /** When LiferOS said it (this phone's clock): the tab opens on it at once, and away from LiferOS. */
    val fetchedAt: Long = 0L,
    val loading: Boolean = false,
    val trouble: Trouble? = null,
    val tab: GamesTab = GamesTab.Raid,
    /** In the raid and race tabs, the game alone shown instead of the one together (when there are both). */
    val alone: Set<String> = emptySet(),
    /** A button LiferOS is doing. */
    val busy: Boolean = false,
    val note: String? = null,
    val sheet: GamesSheet? = null,
    /** The games' sounds on (this phone; the speaker in the Games tab). */
    val sounds: Boolean = true,
)

interface GamesActions {
    fun refreshGames()
    fun gamesTab(tab: GamesTab)
    fun showAlone(kind: String, alone: Boolean)
    /** A button LiferOS described (asked about first, when it said to). */
    fun press(act: GAct)
    fun sheet(sheet: GamesSheet?)
    fun setPower(power: JSONObject)
    fun setRules(rules: JSONObject, forOpen: Boolean)
    fun setLevel(level: String, forOpen: Boolean)
    fun setUpTogether(kind: String, invited: List<String>, length: String, open: Boolean)
    /** The replay played these moments (or they were skipped). */
    fun seen(game: String, marks: List<String>)
    fun gamesNoteSeen()
    /** The games' sounds on or off on this phone. */
    fun toggleSounds()
}

/**
 * The Academy's games on the phone (the Games tab), asking LiferOS's window (src/lib/companion/games.ts): it describes
 * each game and its buttons, and does the button pressed with the games' own steps. Every button carries the phone's
 * own id, so it's done once whatever the connection does. Nothing waits on the phone: a game's buttons depend on the
 * game as it is right then, so when LiferOS can't be reached the tab says so and shows what LiferOS last said.
 */
class GamesModel(
    private val app: Context,
    private val store: Store,
    private val scope: CoroutineScope,
    private val forgotten: (Forgotten) -> Unit,
) : GamesActions {
    var ui by mutableStateOf(GamesUi())
        private set

    /** Moments the replay played here: not played again while LiferOS hears they were seen. */
    val played = mutableSetOf<String>()
    private var askedAt = 0L

    init {
        val kept = store.prefs.getString(KEPT, null)
        val tab = GamesTab.entries.firstOrNull { it.key == store.prefs.getString(TAB, null) } ?: GamesTab.Raid
        ui = ui.copy(tab = tab, sounds = store.prefs.getBoolean(SOUNDS, true))
        if (kept != null) runCatching { JSONObject(kept) }.getOrNull()?.let { j -> ui = ui.copy(home = gamesHomeOf(j.optJSONObject("home") ?: JSONObject()), fetchedAt = j.optLong("at")) }
    }

    private fun ask(work: () -> JSONObject?, done: (JSONObject?) -> Unit, failed: (Throwable) -> Unit) {
        scope.launch(Dispatchers.IO) {
            val result = runCatching(work)
            withContext(Dispatchers.Main) { result.fold(done) { e -> if (e is Forgotten) forgotten(e) else failed(e) } }
        }
    }

    private fun opId() = UUID.randomUUID().toString().replace("-", "").take(16)

    private fun took(answer: JSONObject?) {
        if (answer == null) return
        val at = System.currentTimeMillis()
        val home = gamesHomeOf(answer)
        // Kept without what was said about a button (it's for now only).
        answer.remove("said")
        store.prefs.edit().putString(KEPT, JSONObject().put("home", answer).put("at", at).toString()).apply()
        ui = ui.copy(home = home.copy(said = null), fetchedAt = at, loading = false, busy = false, trouble = null, note = home.said ?: ui.note)
    }

    fun appeared() {
        if (ui.home == null || System.currentTimeMillis() - askedAt > 15_000) refreshGames()
    }

    val canGoBack: Boolean get() = ui.sheet != null

    fun back() {
        if (ui.sheet != null) ui = ui.copy(sheet = null)
    }

    /** Opens a tab (from a notification or Today's card). */
    fun open(tab: String?) {
        GamesTab.entries.firstOrNull { it.key == tab }?.let(::gamesTab)
        refreshGames()
    }

    override fun refreshGames() {
        if (!store.linked || ui.loading) return
        askedAt = System.currentTimeMillis()
        ui = ui.copy(loading = true)
        ask({ Link.ask(store, "games", "home") }, ::took) { e -> ui = ui.copy(loading = false, trouble = troubleOf(store, e)) }
    }

    override fun gamesTab(tab: GamesTab) {
        ui = ui.copy(tab = tab)
        store.prefs.edit().putString(TAB, tab.key).apply()
    }

    override fun showAlone(kind: String, alone: Boolean) {
        ui = ui.copy(alone = if (alone) ui.alone + kind else ui.alone - kind)
    }

    private fun send(op: String, args: JSONObject) {
        if (ui.busy) return
        ui = ui.copy(busy = true, note = null)
        ask({ Link.ask(store, "games", op, args.put("opId", opId())) }, { answer ->
            if (answer == null) ui = ui.copy(busy = false) else took(answer)
        }) { e -> ui = ui.copy(busy = false, trouble = troubleOf(store, e)) }
    }

    override fun press(act: GAct) {
        if (!act.enabled || ui.busy) return
        GameSounds.play(act.sound, ui.sounds)
        send("act", JSONObject().put("action", act.id).put("value", act.value))
    }

    override fun sheet(sheet: GamesSheet?) {
        ui = ui.copy(sheet = sheet)
    }

    override fun setPower(power: JSONObject) {
        ui = ui.copy(sheet = null)
        send("setup", JSONObject().put("power", power))
    }

    override fun setRules(rules: JSONObject, forOpen: Boolean) {
        ui = ui.copy(sheet = null)
        send("setup", JSONObject().put("rules", rules).put("forOpen", forOpen))
    }

    override fun setLevel(level: String, forOpen: Boolean) {
        ui = ui.copy(sheet = null)
        val game = if (forOpen) ui.tab.key else "none"
        send("act", JSONObject().put("action", "level").put("value", "$game/$level"))
    }

    override fun setUpTogether(kind: String, invited: List<String>, length: String, open: Boolean) {
        ui = ui.copy(sheet = null)
        send("together-setup", JSONObject().put("kind", kind).put("invited", JSONArray(invited)).put("length", length).put("open", open))
    }

    override fun seen(game: String, marks: List<String>) {
        if (marks.isEmpty()) return
        played += marks
        scope.launch(Dispatchers.IO) { runCatching { Link.ask(store, "games", "seen", JSONObject().put("game", game).put("marks", JSONArray(marks))) } }
    }

    override fun toggleSounds() {
        ui = ui.copy(sounds = !ui.sounds)
        store.prefs.edit().putBoolean(SOUNDS, ui.sounds).apply()
    }

    override fun gamesNoteSeen() {
        ui = ui.copy(note = null)
    }

    companion object {
        private const val KEPT = "gamesHome"
        private const val TAB = "gamesTab"
        private const val SOUNDS = "gamesSounds"
    }
}
