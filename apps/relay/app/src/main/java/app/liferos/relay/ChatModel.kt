package app.liferos.relay

import android.app.NotificationManager
import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.util.UUID

/** Who a conversation is with: an agent in The Business, or a person in this LiferOS. */
sealed interface ChatWith {
    val name: String

    data class Agent(val id: String, val companyId: String, override val name: String, val title: String, val companyName: String) : ChatWith
    data class Person(val id: String, override val name: String, val avatar: String, val color: String, val colorDark: String, val pictureId: String = "") : ChatWith
}

data class ConversationUi(
    val with: ChatWith,
    val messages: List<Bubble>? = null,
    val loading: Boolean = true,
    val trouble: Trouble? = null,
    /** The agent is answering. */
    val answering: Boolean = false,
    val draft: String = "",
    val sending: Boolean = false,
    /** The people chat's id for it (for its notifications). */
    val threadId: String? = null,
    /** Older messages to load (people chats). */
    val more: Boolean = false,
    /** Messages written here that wait on the phone until LiferOS can be reached. */
    val kept: List<Bubble> = emptyList(),
)

data class GifSheet(
    val query: String = "",
    val items: List<GifView> = emptyList(),
    val loading: Boolean = true,
    val trouble: Trouble? = null,
    /** GIPHY's results are in it (GIPHY's name is shown with them). */
    val giphy: Boolean = false,
    /** No GIPHY key on the computer: only the person's own library. */
    val noKey: Boolean = false,
)

data class ChatUi(
    val home: ChatHome? = null,
    val loading: Boolean = false,
    val trouble: Trouble? = null,
    val chat: ConversationUi? = null,
    val gifs: GifSheet? = null,
    /** The Business is being started on the computer. */
    val starting: Boolean = false,
    val note: String? = null,
    /** Android doesn't show LiferCompanion's chat notifications. */
    val notificationsOff: Boolean = false,
)

/** What the Chat tab can do. */
interface ChatActions {
    fun refreshChat()
    fun openAgent(agent: ChatAgentView)
    fun openPerson(person: ChatPerson)
    fun closeChat()
    fun draft(text: String)
    fun send()
    fun older()
    fun startBusiness()
    fun gifSheet(open: Boolean)
    fun gifQuery(text: String)
    fun sendGif(gif: GifView)
    fun chatNoteSeen()
    /** Android's notification settings for LiferCompanion's chat. */
    fun notificationSettings()
}

/**
 * The Chat tab's state and what it does, asking LiferOS's window (chat.ts): who there is to chat with and what's
 * new, a conversation (asked again every few seconds while it's open, quicker while an agent answers), messages sent
 * with the phone's own id for each (sent twice, one lands), and GIFs for people chats. A message written while
 * LiferOS can't be reached waits on the phone (Outbox.kt).
 */
class ChatModel(private val app: Context, private val store: Store, private val scope: CoroutineScope, private val forgotten: (Forgotten) -> Unit) : ChatActions {
    var ui by mutableStateOf(ChatUi())
        private set

    private var askedAt = 0L
    private var poller: Job? = null
    private var gifAsk: Job? = null

    companion object {
        /** The conversation on screen ("agent:<id>", "person:<chat id>"): its notifications don't show while it's read here. */
        @Volatile var onScreen: String? = null
    }

    /** Whether LiferCompanion is on screen (the conversation open counts as read only then). */
    var visible = false
        set(value) {
            field = value
            screenKey()
        }

    private fun screenKey() {
        val c = ui.chat
        onScreen = if (!visible || c == null) null else when (val w = c.with) {
            is ChatWith.Agent -> "agent:${w.id}"
            is ChatWith.Person -> c.threadId?.let { "person:$it" }
        }
        onScreen?.let { key -> app.getSystemService(NotificationManager::class.java)?.cancel(key.hashCode()) }
    }

    private fun ask(work: () -> JSONObject?, done: (JSONObject?) -> Unit, failed: (Throwable) -> Unit) {
        scope.launch(Dispatchers.IO) {
            val result = runCatching(work)
            withContext(Dispatchers.Main) { result.fold(done) { e -> if (e is Forgotten) forgotten(e) else failed(e) } }
        }
    }

    private fun opId() = UUID.randomUUID().toString().replace("-", "").take(16)

    fun appeared() {
        if (ui.home == null || System.currentTimeMillis() - askedAt > 20_000) refreshChat()
    }

    override fun refreshChat() {
        if (!store.linked || ui.loading) return
        askedAt = System.currentTimeMillis()
        ui = ui.copy(loading = true, notificationsOff = !ChatNotes.shown(app))
        ask({
            runCatching { Outbox.flush(store) }.onFailure { if (it is Forgotten) throw it }
            Link.ask(store, "chat", "home")
        }, { answer ->
            ui = ui.copy(home = answer?.let(::chatHomeOf) ?: ui.home, loading = false, trouble = null)
        }) { e -> ui = ui.copy(loading = false, trouble = troubleOf(store, e)) }
    }

    // ---- A conversation --------------------------------------------------------------------------

    override fun openAgent(agent: ChatAgentView) = open(ChatWith.Agent(agent.id, agent.companyId, agent.name, agent.title, agent.companyName))

    override fun openPerson(person: ChatPerson) = open(ChatWith.Person(person.id, person.name, person.avatar, person.color, person.colorDark, person.pictureId))

    /** Opens a conversation (from the list, or a notification). */
    fun open(with: ChatWith) {
        ui = ui.copy(chat = ConversationUi(with), gifs = null)
        screenKey()
        load(first = true)
        poller?.cancel()
        poller = scope.launch {
            while (isActive) {
                val c = ui.chat ?: break
                delay(if (c.answering) 3_000 else 8_000)
                if (visible && ui.chat?.with == with) load(first = false)
            }
        }
    }

    private fun args(with: ChatWith): Pair<String, JSONObject> = when (with) {
        is ChatWith.Agent -> "agent" to JSONObject().put("agent", with.id).put("companyId", with.companyId)
        is ChatWith.Person -> "person" to JSONObject().put("person", with.id)
    }

    private fun load(first: Boolean, older: Boolean = false) {
        val c = ui.chat ?: return
        val (op, a) = args(c.with)
        if (older) a.put("older", true)
        ask({ Link.ask(store, "chat", op, a) }, { answer -> took(c.with, answer, first) }) { e ->
            if (ui.chat?.with == c.with) ui = ui.copy(chat = ui.chat?.copy(loading = false, trouble = troubleOf(store, e)))
        }
    }

    private fun took(with: ChatWith, answer: JSONObject?, first: Boolean) {
        val now = ui.chat ?: return
        if (now.with != with || answer == null) return
        val messages = bubblesOf(answer)
        // What waited on the phone and has arrived is no longer shown as waiting.
        val kept = now.kept.filter { k -> messages.none { it.mine && it.text == k.text } }
        ui = ui.copy(chat = now.copy(messages = messages, loading = false, trouble = null, answering = answer.optBoolean("answering"), threadId = answer.optString("threadId").ifEmpty { now.threadId }, more = answer.optBoolean("more"), kept = kept))
        if (first) {
            screenKey()
            // Read here: the list says so without asking again.
            ui.home?.let { h ->
                ui = ui.copy(home = h.copy(agents = h.agents.map { if (with is ChatWith.Agent && it.id == with.id) it.copy(unread = false) else it }, people = h.people.map { if (with is ChatWith.Person && it.id == with.id) it.copy(unread = false) else it }))
            }
        }
    }

    override fun closeChat() {
        poller?.cancel()
        poller = null
        ui = ui.copy(chat = null, gifs = null)
        screenKey()
        refreshChat()
    }

    val canGoBack: Boolean get() = ui.gifs != null || ui.chat != null

    fun back() {
        if (ui.gifs != null) ui = ui.copy(gifs = null) else closeChat()
    }

    override fun draft(text: String) {
        ui = ui.copy(chat = ui.chat?.copy(draft = text))
    }

    override fun send() {
        val c = ui.chat ?: return
        val words = c.draft.trim()
        if (words.isEmpty() || c.sending) return
        ui = ui.copy(chat = c.copy(draft = "", sending = true, trouble = null))
        post(c.with, words) { ui = ui.copy(chat = ui.chat?.copy(draft = words)) }
    }

    private fun post(with: ChatWith, words: String, restore: () -> Unit) {
        val (op, a) = when (with) {
            is ChatWith.Agent -> "agent-send" to JSONObject().put("agent", with.id).put("companyId", with.companyId)
            is ChatWith.Person -> "person-send" to JSONObject().put("person", with.id)
        }
        a.put("opId", opId()).put("text", words)
        ask({ Outbox.send(store, "chat", op, a) }, { answer ->
            val now = ui.chat
            if (now?.with != with) return@ask
            if (answer == null) {
                val waiting = Bubble("kept-${System.currentTimeMillis()}", true, words, java.time.Instant.now().toString(), null, null, null, sending = true)
                ui = ui.copy(chat = now.copy(sending = false, kept = now.kept + waiting), note = "Kept on this phone: it’s sent as soon as LiferOS can be reached.")
                return@ask
            }
            ui = ui.copy(chat = now.copy(sending = false))
            took(with, answer, first = false)
        }) { e ->
            ui = ui.copy(chat = ui.chat?.copy(sending = false, trouble = troubleOf(store, e)))
            restore()
        }
    }

    override fun older() {
        if (ui.chat?.more == true) load(first = false, older = true)
    }

    override fun startBusiness() {
        if (ui.starting) return
        ui = ui.copy(starting = true)
        ask({ Link.ask(store, "chat", "business-start") }, { _ ->
            // It takes about half a minute: asked again until its agents are there.
            scope.launch {
                repeat(15) {
                    delay(4_000)
                    val got = withContext(Dispatchers.IO) { runCatching { Link.ask(store, "chat", "home") }.getOrNull() }?.let(::chatHomeOf)
                    if (got != null) ui = ui.copy(home = got)
                    if (got?.business == "ready") {
                        ui = ui.copy(starting = false)
                        return@launch
                    }
                }
                ui = ui.copy(starting = false, note = "The Business is still starting on your computer. Pull down in a moment.")
            }
        }) { e -> ui = ui.copy(starting = false, trouble = troubleOf(store, e)) }
    }

    // ---- GIFs ------------------------------------------------------------------------------------

    override fun gifSheet(open: Boolean) {
        ui = ui.copy(gifs = if (open) GifSheet() else null)
        if (open) searchGifs("")
    }

    override fun gifQuery(text: String) {
        ui = ui.copy(gifs = ui.gifs?.copy(query = text))
        gifAsk?.cancel()
        gifAsk = scope.launch {
            delay(400)
            if (ui.gifs?.query == text) searchGifs(text)
        }
    }

    private fun searchGifs(query: String) {
        ui = ui.copy(gifs = ui.gifs?.copy(loading = true, trouble = null))
        ask({ Link.ask(store, "chat", "gifs", JSONObject().put("query", query.trim())) }, { answer ->
            val now = ui.gifs ?: return@ask
            if (now.query.trim() != query.trim()) return@ask
            ui = ui.copy(gifs = now.copy(items = gifsOf(answer), loading = false, giphy = answer?.optBoolean("giphy") == true, noKey = answer?.optBoolean("noKey") == true))
        }) { e -> ui = ui.copy(gifs = ui.gifs?.copy(loading = false, trouble = troubleOf(store, e))) }
    }

    override fun sendGif(gif: GifView) {
        val c = ui.chat ?: return
        // A GIF goes as its link at the end of the message, as on the computer.
        val words = listOf(c.draft.trim(), gif.link).filter { it.isNotEmpty() }.joinToString("\n")
        ui = ui.copy(gifs = null, chat = c.copy(draft = "", sending = true))
        post(c.with, words) { ui = ui.copy(chat = ui.chat?.copy(draft = c.draft)) }
    }

    override fun chatNoteSeen() {
        ui = ui.copy(note = null)
    }

    override fun notificationSettings() {
        val manager = app.getSystemService(NotificationManager::class.java)
        val intent = if (manager.areNotificationsEnabled()) {
            android.content.Intent(android.provider.Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).putExtra(android.provider.Settings.EXTRA_CHANNEL_ID, ChatNotes.CHANNEL)
        } else android.content.Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
        runCatching { app.startActivity(intent.putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, app.packageName).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)) }
    }
}
