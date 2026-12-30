package app.liferos.relay

import android.app.NotificationManager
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

/**
 * Notifications on the phone, as the computer's bell has them (src/lib/companion/notices.ts): what an agent asks the
 * person to approve, with the computer's own words for yes and no (Send it / Don't send, Allow it / Don't allow), done
 * from the person's own accounts there; tasks due; and the rest of their notifications. Anything missing reads as
 * nothing.
 */

data class NoticeApproval(val state: String, val to: String, val subject: String?, val text: String, val yes: String, val no: String, val outcome: String?) {
    val waiting: Boolean get() = state == "waiting"
}

/** Where opening a notification goes on the phone: a CRM record ("record"), Mail ("mail"), or the Temple's Train view ("train"). */
data class NoticeOpens(val kind: String, val id: String?)

data class NoticeItem(
    val id: String,
    val kind: String,
    /** What it's from: agent, coach, email, message, call, reply, person. */
    val icon: String,
    val avatar: String,
    val color: String,
    val who: String,
    val via: String?,
    val line: String,
    val excerpt: String?,
    val at: String,
    val ago: String,
    val space: String?,
    val read: Boolean,
    val opens: NoticeOpens?,
    val approval: NoticeApproval?,
    /** Who it's from, and their photo's fingerprint (Pictures.kt), for a notification from a person. */
    val personId: String? = null,
    val pictureId: String = "",
)

data class DueTask(val id: String, val title: String, val whenText: String, val recordId: String?, val space: String?)

data class NoticesHome(val unread: Int, val waiting: Int, val due: List<DueTask>, val items: List<NoticeItem>)

private fun JSONObject.str(name: String): String = if (isNull(name)) "" else optString(name)
private fun JSONObject.strOrNull(name: String): String? = if (!has(name) || isNull(name)) null else optString(name).takeIf { it.isNotEmpty() }
private inline fun <T> JSONArray?.each(read: (JSONObject) -> T): List<T> = if (this == null) emptyList() else List(length()) { i -> optJSONObject(i)?.let(read) }.filterNotNull()

fun noticeOf(it: JSONObject): NoticeItem = NoticeItem(
    id = it.str("id"),
    kind = it.str("kind"),
    icon = it.str("icon"),
    avatar = it.str("avatar"),
    color = it.str("color"),
    who = it.str("who"),
    via = it.strOrNull("via"),
    line = it.str("line"),
    excerpt = it.strOrNull("excerpt"),
    at = it.str("at"),
    ago = it.str("ago"),
    space = it.strOrNull("space"),
    read = it.optBoolean("read"),
    opens = it.optJSONObject("opens")?.let { o -> NoticeOpens(o.str("kind"), o.strOrNull("id")) },
    approval = it.optJSONObject("approval")?.let { a ->
        NoticeApproval(a.str("state"), a.str("to"), a.strOrNull("subject"), a.str("text"), a.optString("yes", "Yes"), a.optString("no", "No"), a.strOrNull("outcome"))
    },
    personId = it.strOrNull("personId"),
    pictureId = it.str("pictureId"),
)

fun noticesOf(json: JSONObject): NoticesHome = NoticesHome(
    unread = json.optInt("unread"),
    waiting = json.optInt("waiting"),
    due = json.optJSONArray("due").each { DueTask(it.str("id"), it.str("title"), it.str("when"), it.strOrNull("recordId"), it.strOrNull("space")) },
    items = json.optJSONArray("items").each(::noticeOf),
)

data class NoticesUi(
    val home: NoticesHome? = null,
    val loading: Boolean = false,
    val trouble: Trouble? = null,
    /** The request being answered now. */
    val answering: String? = null,
    /** What came of the last answer, in words. */
    val said: String? = null,
)

/** What the notifications screen can do. */
interface NoticesActions {
    fun refreshNotices()
    fun answer(item: NoticeItem, yes: Boolean)
    fun openNotice(item: NoticeItem)
    fun openTask(task: DueTask)
    fun readAll()
    fun closeNotices()
    fun saidSeen()
}

/**
 * The notifications screen's state and what it does, asking LiferOS's window: the list (when it opens, when pulled
 * down, and when a request comes to the phone), the person's answer to a request (sent once more is safe: one
 * already answered stays as it is), and reading. Answers need LiferOS: they don't wait on the phone.
 */
class NoticesModel(
    private val app: Context,
    private val store: Store,
    private val scope: CoroutineScope,
    private val forgotten: (Forgotten) -> Unit,
    private val go: (NoticeOpens) -> Unit,
    private val close: () -> Unit,
) : NoticesActions {
    var ui by mutableStateOf(NoticesUi())
        private set

    private fun ask(work: () -> JSONObject?, done: (JSONObject?) -> Unit, failed: (Throwable) -> Unit) {
        scope.launch(Dispatchers.IO) {
            val result = runCatching(work)
            withContext(Dispatchers.Main) { result.fold(done) { e -> if (e is Forgotten) forgotten(e) else failed(e) } }
        }
    }

    override fun refreshNotices() {
        if (!store.linked || ui.loading) return
        ui = ui.copy(loading = true)
        ask({ Link.ask(store, "notifications", "list") }, { answer ->
            ui = ui.copy(home = answer?.let(::noticesOf) ?: ui.home, loading = false, trouble = null)
        }) { e -> ui = ui.copy(loading = false, trouble = troubleOf(store, e)) }
    }

    override fun answer(item: NoticeItem, yes: Boolean) {
        if (ui.answering != null) return
        ui = ui.copy(answering = item.id, said = null)
        ask({ Link.ask(store, "notifications", if (yes) "approve" else "decline", JSONObject().put("id", item.id)) }, { answer ->
            val now = answer?.optJSONObject("item")?.let(::noticeOf)
            ui = ui.copy(home = answer?.let(::noticesOf) ?: ui.home, answering = null, trouble = null, said = now?.approval?.outcome)
            // Answered here: its notification on the phone goes.
            app.getSystemService(NotificationManager::class.java)?.cancel(ApprovalNotes.idOf(item.id))
        }) { e -> ui = ui.copy(answering = null, trouble = troubleOf(store, e)) }
    }

    override fun openNotice(item: NoticeItem) {
        if (!item.read) read(listOf(item.id))
        item.opens?.let { go(it) }
    }

    override fun openTask(task: DueTask) {
        task.recordId?.let { go(NoticeOpens("record", it)) }
    }

    override fun readAll() = read(null)

    private fun read(ids: List<String>?) {
        val args = JSONObject()
        if (ids != null) args.put("ids", JSONArray(ids))
        // Shown read at once; LiferOS's answer has the list as it is.
        ui.home?.let { h -> ui = ui.copy(home = h.copy(unread = if (ids == null) 0 else (h.unread - h.items.count { !it.read && it.id in ids }).coerceAtLeast(0), items = h.items.map { if (ids == null || it.id in ids) it.copy(read = true) else it })) }
        ask({ Link.ask(store, "notifications", "read", args) }, { answer -> answer?.let { ui = ui.copy(home = noticesOf(it)) } }) { e -> ui = ui.copy(trouble = troubleOf(store, e)) }
    }

    override fun closeNotices() = close()

    override fun saidSeen() {
        ui = ui.copy(said = null)
    }
}
