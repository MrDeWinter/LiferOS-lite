package app.liferos.relay

import android.content.Context
import android.net.Uri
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
import java.util.UUID

/** One email open on the phone. */
data class ReaderUi(
    val uid: Int,
    val folder: String,
    val data: EmailView? = null,
    val loading: Boolean = false,
    val trouble: Trouble? = null,
    /** A file being fetched, or the email being archived, deleted or marked. */
    val busy: String? = null,
)

enum class ComposeKind { New, Reply, ReplyAll, Forward }

/** An email being written. Addresses are typed as people write them ("Ana <ana@…>, bo@…"). */
data class ComposeUi(
    val kind: ComposeKind = ComposeKind.New,
    val mailbox: String? = null,
    val to: String = "",
    val cc: String = "",
    val showCc: Boolean = false,
    val subject: String = "",
    val body: String = "",
    /** The email answered or forwarded. */
    val source: ReaderUi? = null,
    val files: List<SentFile> = emptyList(),
    val reading: Boolean = false,
    val sending: Boolean = false,
    val trouble: Trouble? = null,
    /** Who Write suggests for the address being typed, and for which line. */
    val suggestions: List<Suggestion> = emptyList(),
    val suggestFor: String = "to",
    /** Written from a record in the CRM: it goes on that record's timeline. */
    val fromRecord: String? = null,
)

data class MailUi(
    val home: MailHome? = null,
    val loading: Boolean = false,
    val trouble: Trouble? = null,
    val mailbox: String? = null,
    val folder: String = "INBOX",
    val list: MailListView? = null,
    val listLoading: Boolean = false,
    val listTrouble: Trouble? = null,
    val query: String = "",
    val older: Boolean = false,
    val reader: ReaderUi? = null,
    val compose: ComposeUi? = null,
    val note: String? = null,
)

/** What Mail's screens can do. */
interface MailActions {
    fun refreshMail()
    fun mailbox(id: String)
    fun folder(path: String)
    fun mailQuery(text: String)
    fun loadOlder()
    fun openEmail(uid: Int, folder: String)
    fun closeEmail()
    fun showPictures()
    fun star(on: Boolean)
    fun markUnread()
    fun archive()
    fun deleteEmail()
    fun moveToInbox()
    fun openMailFile(file: MailFileView)
    fun write(kind: ComposeKind)
    fun compose(next: ComposeUi?)
    fun composeFiles(uris: List<Uri>)
    fun dropComposeFile(index: Int)
    fun suggest(field: String, typed: String)
    fun pickSuggestion(s: Suggestion)
    fun sendEmail()
    fun openInCrm(tag: CrmTag)
    fun mailNoteSeen()
}

/**
 * Mail's state and what it does, asking LiferOS's window (mail.ts): a mailbox's folders and conversations, an email
 * opened (marked read once it's on screen, as Mail does), its files opened in the phone's own apps, and emails written,
 * answered and forwarded from the person's own mailbox. An email written while LiferOS can't be reached waits on the
 * phone and goes as soon as it can.
 */
class MailModel(
    private val app: Context,
    private val store: Store,
    private val scope: CoroutineScope,
    private val forgotten: (Forgotten) -> Unit,
    private val openRecord: (String) -> Unit,
) : MailActions {
    var ui by mutableStateOf(MailUi())
        private set

    /** The look the reader draws plain-text emails in (set by the screen). */
    var dark = false
    private var askedAt = 0L
    private var suggesting: Job? = null

    private fun ask(work: () -> JSONObject?, done: (JSONObject?) -> Unit, failed: (Throwable) -> Unit) {
        scope.launch(Dispatchers.IO) {
            val result = runCatching(work)
            withContext(Dispatchers.Main) { result.fold(done) { e -> if (e is Forgotten) forgotten(e) else failed(e) } }
        }
    }

    private fun opId() = UUID.randomUUID().toString().replace("-", "").take(16)

    private fun where() = JSONObject().put("mailbox", ui.mailbox ?: ui.home?.mailbox ?: "").put("folder", ui.folder)

    fun appeared() {
        if (ui.home == null || System.currentTimeMillis() - askedAt > 30_000) refreshMail()
    }

    override fun refreshMail() {
        if (!store.linked || ui.loading) return
        askedAt = System.currentTimeMillis()
        ui = ui.copy(loading = true)
        ask({ Link.ask(store, "mail", "home", JSONObject().put("mailbox", ui.mailbox ?: "")) }, { answer ->
            val home = answer?.let(::mailHomeOf)
            ui = ui.copy(home = home ?: ui.home, mailbox = ui.mailbox ?: home?.mailbox, loading = false, trouble = null)
            if (home != null && home.mailboxes.isNotEmpty()) loadList()
        }) { e -> ui = ui.copy(loading = false, trouble = troubleOf(store, e)) }
        val r = ui.reader
        if (r != null && r.data == null && !r.loading) openEmail(r.uid, r.folder)
    }

    private fun loadList(page: Int = 0) {
        val args = where().put("page", page).put("query", ui.query.trim())
        val shown = ui.mailbox to ui.folder
        ui = ui.copy(listLoading = true, older = page > 0)
        ask({ Link.ask(store, "mail", "list", args) }, { answer ->
            if (shown != (ui.mailbox to ui.folder)) return@ask
            val got = answer?.let(::mailListOf)
            val list = when {
                got == null -> ui.list
                page > 0 && ui.list != null -> got.copy(conversations = ui.list!!.conversations + got.conversations.filter { c -> ui.list!!.conversations.none { it.key == c.key } })
                else -> got
            }
            ui = ui.copy(list = list, listLoading = false, older = false, listTrouble = null)
        }) { e -> ui = ui.copy(listLoading = false, older = false, listTrouble = troubleOf(store, e)) }
    }

    override fun mailbox(id: String) {
        if (id == ui.mailbox) return
        ui = ui.copy(mailbox = id, folder = "INBOX", list = null, query = "")
        askedAt = 0
        refreshMail()
    }

    override fun folder(path: String) {
        if (path == ui.folder) return
        ui = ui.copy(folder = path, list = null, query = "")
        loadList()
    }

    override fun mailQuery(text: String) {
        ui = ui.copy(query = text)
        val asked = text
        scope.launch {
            delay(500)
            if (ui.query == asked) loadList()
        }
    }

    override fun loadOlder() {
        val l = ui.list ?: return
        if (!l.more || ui.listLoading) return
        loadList(l.page + 1)
    }

    // ---- Reading ---------------------------------------------------------------------------------

    override fun openEmail(uid: Int, folder: String) {
        ui = ui.copy(reader = ReaderUi(uid, folder, loading = true))
        read(uid, folder, pictures = false)
    }

    private fun read(uid: Int, folder: String, pictures: Boolean) {
        val args = where().put("folder", folder).put("uid", uid).put("markRead", true).put("pictures", pictures).put("dark", dark)
        ask({ Link.ask(store, "mail", "read", args) }, { answer ->
            val email = answer?.optJSONObject("email")?.let(::emailViewOf)
            val r = ui.reader ?: return@ask
            if (r.uid != uid || r.folder != folder) return@ask
            ui = ui.copy(reader = r.copy(data = email ?: r.data, loading = false, trouble = null))
            // Read now: the list says so without asking again.
            ui.list?.let { l -> ui = ui.copy(list = l.copy(conversations = l.conversations.map { if (uid in it.uids) it.copy(unread = false) else it })) }
        }) { e -> ui = ui.copy(reader = ui.reader?.copy(loading = false, trouble = troubleOf(store, e))) }
    }

    override fun closeEmail() {
        ui = ui.copy(reader = null)
    }

    val canGoBack: Boolean get() = ui.compose != null || ui.reader != null

    fun back() {
        ui = when {
            ui.compose != null -> ui.copy(compose = null)
            else -> ui.copy(reader = null)
        }
    }

    override fun showPictures() {
        val r = ui.reader ?: return
        ui = ui.copy(reader = r.copy(loading = true))
        read(r.uid, r.folder, pictures = true)
    }

    /** The open email's whole conversation in this folder, as Mail acts on it. */
    private fun uidsOfOpen(r: ReaderUi): List<Int> = ui.list?.conversations?.firstOrNull { r.uid in it.uids }?.uids?.takeIf { r.folder == ui.folder } ?: listOf(r.uid)

    private fun act(busy: String, op: String, args: JSONObject, said: String?, close: Boolean) {
        val r = ui.reader ?: return
        ui = ui.copy(reader = r.copy(busy = busy, trouble = null))
        ask({ Link.ask(store, "mail", op, args) }, { _ ->
            ui = ui.copy(reader = if (close) null else ui.reader?.copy(busy = null), note = said ?: ui.note)
            loadList()
        }) { e -> ui = ui.copy(reader = ui.reader?.copy(busy = null, trouble = troubleOf(store, e))) }
    }

    private fun uidsArgs(r: ReaderUi) = where().put("folder", r.folder).put("uids", JSONArray(uidsOfOpen(r)))

    override fun star(on: Boolean) {
        val r = ui.reader ?: return
        ui = ui.copy(reader = r.copy(data = r.data?.copy(starred = on)))
        act("star", "flags", where().put("folder", r.folder).put("uids", JSONArray(listOf(r.uid))).put("starred", on), null, close = false)
    }

    override fun markUnread() {
        val r = ui.reader ?: return
        act("unread", "flags", uidsArgs(r).put("read", false), "Marked unread.", close = true)
    }

    override fun archive() {
        val r = ui.reader ?: return
        act("archive", "move", uidsArgs(r).put("to", "archive"), "Archived.", close = true)
    }

    override fun deleteEmail() {
        val r = ui.reader ?: return
        act("delete", "move", uidsArgs(r).put("to", "trash"), "Moved to the Trash.", close = true)
    }

    override fun moveToInbox() {
        val r = ui.reader ?: return
        act("inbox", "move", uidsArgs(r).put("to", "inbox"), "Moved to the Inbox.", close = true)
    }

    override fun openMailFile(file: MailFileView) {
        val r = ui.reader ?: return
        ui = ui.copy(reader = r.copy(busy = "file:${file.index}"))
        ask({ Link.ask(store, "mail", "file", where().put("folder", r.folder).put("uid", r.uid).put("file", file.index)) }, { answer ->
            ui = ui.copy(reader = ui.reader?.copy(busy = null))
            val got = gotFileOf(answer) ?: return@ask
            Files.open(app, got)?.let { ui = ui.copy(note = it) }
        }) { e -> ui = ui.copy(reader = ui.reader?.copy(busy = null, trouble = troubleOf(store, e))) }
    }

    // ---- Writing ---------------------------------------------------------------------------------

    private fun line(list: List<Party>) = list.joinToString(", ") { if (it.name.isNotBlank()) "${it.name} <${it.address}>" else it.address }

    override fun write(kind: ComposeKind) {
        val r = ui.reader
        val e = r?.data
        ui = ui.copy(
            compose = when {
                kind == ComposeKind.New || e == null -> ComposeUi(mailbox = ui.mailbox)
                kind == ComposeKind.Reply -> ComposeUi(kind, ui.mailbox, to = line(e.replyTo), subject = e.replySubject, source = r)
                kind == ComposeKind.ReplyAll -> ComposeUi(kind, ui.mailbox, to = line(e.replyAllTo), cc = line(e.replyAllCc), showCc = e.replyAllCc.isNotEmpty(), subject = e.replySubject, source = r)
                else -> ComposeUi(kind, ui.mailbox, subject = e.forwardSubject, source = r)
            },
        )
    }

    /** Write email to someone (from a record in the CRM on the phone, where it goes on the timeline). */
    fun writeTo(address: String, name: String, recordId: String?) {
        ui = ui.copy(reader = null, compose = ComposeUi(mailbox = ui.mailbox, to = if (name.isNotBlank()) "$name <$address>" else address, fromRecord = recordId))
        if (ui.home == null) refreshMail()
    }

    override fun compose(next: ComposeUi?) {
        ui = ui.copy(compose = next)
    }

    override fun composeFiles(uris: List<Uri>) {
        val c = ui.compose ?: return
        if (uris.isEmpty()) return
        ui = ui.copy(compose = c.copy(reading = true, trouble = null))
        scope.launch(Dispatchers.IO) {
            val read = runCatching { Files.readAll(app, uris, Files.ANY_FILE) }
            withContext(Dispatchers.Main) {
                val now = ui.compose ?: return@withContext
                read.fold({ files ->
                    val all = (now.files + files).take(10)
                    ui = if (all.sumOf { it.size } > Files.MAX_TOTAL) {
                        ui.copy(compose = now.copy(reading = false, trouble = Trouble("That’s more than an email from the phone carries (${Files.sizeWords(Files.MAX_TOTAL.toLong())}).", Trouble.Kind.Other)))
                    } else ui.copy(compose = now.copy(files = all, reading = false))
                }) { e -> ui = ui.copy(compose = now.copy(reading = false, trouble = troubleOf(store, e))) }
            }
        }
    }

    override fun dropComposeFile(index: Int) {
        val c = ui.compose ?: return
        ui = ui.copy(compose = c.copy(files = c.files.filterIndexed { i, _ -> i != index }))
    }

    override fun suggest(field: String, typed: String) {
        suggesting?.cancel()
        // What's being typed: after the last comma.
        val part = typed.substringAfterLast(',').trim()
        if (part.length < 2 || part.contains('@') && part.endsWith('>')) {
            ui = ui.copy(compose = ui.compose?.copy(suggestions = emptyList()))
            return
        }
        suggesting = scope.launch {
            delay(250)
            val got = withContext(Dispatchers.IO) { runCatching { Link.ask(store, "mail", "suggest", JSONObject().put("query", part)) }.getOrNull() }
            val c = ui.compose ?: return@launch
            val current = if (field == "cc") c.cc else c.to
            if (current.substringAfterLast(',').trim() == part) ui = ui.copy(compose = c.copy(suggestions = suggestionsOf(got), suggestFor = field))
        }
    }

    override fun pickSuggestion(s: Suggestion) {
        val c = ui.compose ?: return
        val picked = if (s.name.isNotBlank()) "${s.name} <${s.address}>" else s.address
        fun with(value: String): String {
            val before = value.substringBeforeLast(',', "").trim()
            return (if (before.isEmpty()) "" else "$before, ") + picked + ", "
        }
        ui = ui.copy(compose = if (c.suggestFor == "cc") c.copy(cc = with(c.cc), suggestions = emptyList()) else c.copy(to = with(c.to), suggestions = emptyList()))
    }

    override fun sendEmail() {
        val c = ui.compose ?: return
        if (c.sending || c.reading) return
        val to = c.to.split(',').map { it.trim() }.filter { it.isNotEmpty() }
        val cc = c.cc.split(',').map { it.trim() }.filter { it.isNotEmpty() }
        if (c.body.isBlank() || (to.isEmpty() && c.kind != ComposeKind.Reply && c.kind != ComposeKind.ReplyAll)) return
        val args = JSONObject()
            .put("opId", opId())
            .put("mailbox", c.mailbox ?: ui.mailbox ?: "")
            .put("to", JSONArray(to))
            .put("cc", JSONArray(cc))
            .put("subject", c.subject.trim())
            .put("body", c.body)
        c.source?.let { s ->
            val where = JSONObject().put("folder", s.folder).put("uid", s.uid)
            when (c.kind) {
                ComposeKind.Reply -> args.put("replyTo", where)
                ComposeKind.ReplyAll -> args.put("replyTo", where).put("replyAll", true)
                ComposeKind.Forward -> args.put("forward", where)
                ComposeKind.New -> Unit
            }
        }
        if (c.files.isNotEmpty()) args.put("files", c.files.json())
        c.fromRecord?.let { args.put("fromRecord", it) }
        ui = ui.copy(compose = c.copy(sending = true, trouble = null, suggestions = emptyList()))
        ask({ Outbox.send(store, "mail", "send", args) }, { answer ->
            val logged = answer?.optInt("logged") ?: 0
            ui = ui.copy(
                compose = null,
                note = when {
                    answer == null -> "Kept on this phone: it’s sent as soon as LiferOS can be reached."
                    logged == 1 -> "Sent. It’s on the CRM timeline."
                    logged > 1 -> "Sent. It’s on $logged CRM timelines."
                    else -> "Sent."
                } + (answer?.optString("note")?.takeIf { it.isNotEmpty() }?.let { " $it" } ?: ""),
            )
            if (answer != null) loadList()
        }) { e -> ui = ui.copy(compose = ui.compose?.copy(sending = false, trouble = troubleOf(store, e))) }
    }

    override fun openInCrm(tag: CrmTag) = openRecord(tag.id)

    override fun mailNoteSeen() {
        ui = ui.copy(note = null)
    }
}
