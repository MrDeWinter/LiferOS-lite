package app.liferos.relay

import android.content.Context
import android.net.Uri
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.util.UUID

/** Where in the CRM the person is: its home, a list of one record type, or one record. */
sealed interface CrmPlace {
    data object Home : CrmPlace
    data class List(val space: String, val type: String) : CrmPlace
    data class Record(val id: String) : CrmPlace
}

enum class RecordTab(val label: String) { Activity("Activity"), Details("Details"), Notes("Notes"), Tasks("Tasks"), Files("Files") }

data class CrmListUi(
    val space: String = "",
    val type: String = "",
    val data: CrmListView? = null,
    val loading: Boolean = false,
    val trouble: Trouble? = null,
    val query: String = "",
    val status: String? = null,
    val mine: Boolean = false,
)

/** A field being changed on the phone. */
data class FieldEdit(val field: FieldView, val value: String, val saving: Boolean = false, val trouble: Trouble? = null)

data class RecordUi(
    val id: String = "",
    val data: RecordView? = null,
    val loading: Boolean = false,
    val trouble: Trouble? = null,
    val tab: RecordTab = RecordTab.Activity,
    /** A stage, a task or a file being changed or fetched. */
    val busy: String? = null,
    val comment: String = "",
    val edit: FieldEdit? = null,
    /** Moving to a lost stage, which asks why. */
    val lost: StatusView? = null,
)

/** The CRM's sheets: a new record, note or task. */
sealed interface CrmSheet {
    data class NewRecord(
        val space: String,
        val type: String,
        val first: String = "",
        val last: String = "",
        val name: String = "",
        val email: String = "",
        val phone: String = "",
        val company: String = "",
        val sending: Boolean = false,
        val trouble: Trouble? = null,
        /** Someone with the same email (or a company with the same website) is in the CRM already. */
        val duplicate: CrmLine? = null,
    ) : CrmSheet

    data class NewNote(val title: String = "", val text: String = "", val sending: Boolean = false, val trouble: Trouble? = null) : CrmSheet
    data class NewTask(val title: String = "", val due: String = "", val priority: String = "medium", val sending: Boolean = false, val trouble: Trouble? = null) : CrmSheet
}

data class CrmUi(
    val home: CrmHome? = null,
    val loading: Boolean = false,
    val trouble: Trouble? = null,
    /** The space shown on the CRM's home (null: the first). */
    val space: String? = null,
    /** Where the person is, and the way back. */
    val stack: List<CrmPlace> = emptyList(),
    val list: CrmListUi = CrmListUi(),
    val record: RecordUi = RecordUi(),
    val sheet: CrmSheet? = null,
    /** A task being ticked (on the home). */
    val busyTask: String? = null,
    val note: String? = null,
) {
    val place: CrmPlace get() = stack.lastOrNull() ?: CrmPlace.Home
    val shownSpace: CrmSpaceView? get() = home?.spaces?.firstOrNull { it.id == space } ?: home?.spaces?.firstOrNull()
}

/** What the CRM's screens can do. */
interface CrmActions {
    fun refreshCrm()
    fun crmSpace(id: String)
    fun openList(space: String, type: String)
    fun listQuery(text: String)
    fun listStatus(id: String?)
    fun listMine(on: Boolean)
    fun openRecord(id: String)
    fun crmBack()
    fun recordTab(tab: RecordTab)
    fun setStatus(status: StatusView)
    fun lostReason(reason: String?)
    fun editField(field: FieldView?)
    fun editValue(value: String)
    fun saveField()
    fun crmComment(text: String)
    fun sendCrmComment()
    fun crmSheet(sheet: CrmSheet?)
    fun saveNote()
    fun saveTask()
    fun createRecord(anyway: Boolean)
    fun tickTask(task: CrmTaskView, done: Boolean)
    fun attachToRecord(uris: List<Uri>)
    fun openCrmFile(file: CrmFileView)
    /** Write to them from Mail on the phone. */
    fun emailTo(address: String, name: String)
    fun crmNoteSeen()
}

/**
 * The CRM's state and what it does, asking LiferOS's window (crm.ts): spaces with their record types, lists and records;
 * a record's stage, fields, comments, notes, tasks and files changed as the person; and new leads and contacts, checked
 * against the CRM for someone already there. Notes, comments and tasks wait on the phone when LiferOS can't be reached.
 */
class CrmModel(
    private val app: Context,
    private val store: Store,
    private val scope: CoroutineScope,
    private val forgotten: (Forgotten) -> Unit,
    private val writeEmail: (address: String, name: String, recordId: String?) -> Unit,
) : CrmActions {
    var ui by mutableStateOf(CrmUi())
        private set

    private var askedAt = 0L

    private fun ask(work: () -> JSONObject?, done: (JSONObject?) -> Unit, failed: (Throwable) -> Unit) {
        scope.launch(Dispatchers.IO) {
            val result = runCatching(work)
            withContext(Dispatchers.Main) { result.fold(done) { e -> if (e is Forgotten) forgotten(e) else failed(e) } }
        }
    }

    private fun opId() = UUID.randomUUID().toString().replace("-", "").take(16)

    /** Asked again when the CRM comes on screen and hasn't been asked lately. */
    fun appeared() {
        if (ui.home == null || System.currentTimeMillis() - askedAt > 30_000) refreshCrm()
    }

    override fun refreshCrm() {
        if (!store.linked || ui.loading) return
        askedAt = System.currentTimeMillis()
        ui = ui.copy(loading = true)
        ask({ Link.ask(store, "crm", "home") }, { answer ->
            ui = ui.copy(home = answer?.let(::crmHomeOf) ?: ui.home, loading = false, trouble = null)
        }) { e -> ui = ui.copy(loading = false, trouble = troubleOf(store, e)) }
        when (val p = ui.place) {
            is CrmPlace.List -> loadList()
            is CrmPlace.Record -> if (ui.record.edit == null) loadRecord(p.id)
            CrmPlace.Home -> Unit
        }
    }

    override fun crmSpace(id: String) {
        ui = ui.copy(space = id)
    }

    // ---- Lists -----------------------------------------------------------------------------------

    override fun openList(space: String, type: String) {
        ui = ui.copy(stack = ui.stack + CrmPlace.List(space, type), list = CrmListUi(space = space, type = type, loading = true))
        loadList()
    }

    private fun loadList() {
        val l = ui.list
        if (l.space.isEmpty()) return
        val args = JSONObject().put("space", l.space).put("type", l.type).put("query", l.query.trim()).put("mine", l.mine).apply { l.status?.let { put("status", it) } }
        ui = ui.copy(list = l.copy(loading = true))
        ask({ Link.ask(store, "crm", "list", args) }, { answer ->
            if (ui.list.space == l.space && ui.list.type == l.type) ui = ui.copy(list = ui.list.copy(data = answer?.let(::crmListOf) ?: ui.list.data, loading = false, trouble = null))
        }) { e -> ui = ui.copy(list = ui.list.copy(loading = false, trouble = troubleOf(store, e))) }
    }

    override fun listQuery(text: String) {
        ui = ui.copy(list = ui.list.copy(query = text))
        // Searched on the computer, a moment after typing stops.
        val asked = text
        scope.launch {
            kotlinx.coroutines.delay(350)
            if (ui.list.query == asked) loadList()
        }
    }

    override fun listStatus(id: String?) {
        ui = ui.copy(list = ui.list.copy(status = id))
        loadList()
    }

    override fun listMine(on: Boolean) {
        ui = ui.copy(list = ui.list.copy(mine = on))
        loadList()
    }

    // ---- A record --------------------------------------------------------------------------------

    override fun openRecord(id: String) {
        ui = ui.copy(stack = ui.stack + CrmPlace.Record(id), record = RecordUi(id = id, loading = true))
        loadRecord(id)
    }

    private fun loadRecord(id: String) {
        ask({ Link.ask(store, "crm", "record", JSONObject().put("id", id)) }, ::tookRecord) { e ->
            if (ui.record.id == id) ui = ui.copy(record = ui.record.copy(loading = false, trouble = troubleOf(store, e)))
        }
    }

    private fun tookRecord(answer: JSONObject?) {
        val record = answer?.optJSONObject("record")?.let(::recordViewOf) ?: run {
            ui = ui.copy(record = ui.record.copy(loading = false, busy = null))
            return
        }
        if (ui.record.id == record.line.id) ui = ui.copy(record = ui.record.copy(data = record, loading = false, busy = null, trouble = null))
    }

    override fun crmBack() {
        ui = when {
            ui.sheet != null -> ui.copy(sheet = null)
            ui.record.edit != null -> ui.copy(record = ui.record.copy(edit = null))
            ui.record.lost != null -> ui.copy(record = ui.record.copy(lost = null))
            else -> {
                val stack = ui.stack.dropLast(1)
                val next = ui.copy(stack = stack)
                // Back on a list or a record: it's asked for again (it may have changed).
                when (val p = stack.lastOrNull()) {
                    is CrmPlace.List -> {
                        ui = next.copy(list = CrmListUi(space = p.space, type = p.type, data = if (ui.list.space == p.space && ui.list.type == p.type) ui.list.data else null, query = ui.list.query, status = ui.list.status, mine = ui.list.mine))
                        loadList()
                        return
                    }
                    is CrmPlace.Record -> {
                        ui = next.copy(record = RecordUi(id = p.id, loading = true))
                        loadRecord(p.id)
                        return
                    }
                    null -> refreshCrm()
                    else -> Unit
                }
                next
            }
        }
    }

    val canGoBack: Boolean get() = ui.sheet != null || ui.record.edit != null || ui.record.lost != null || ui.stack.isNotEmpty()

    override fun recordTab(tab: RecordTab) {
        ui = ui.copy(record = ui.record.copy(tab = tab))
    }

    private fun change(busy: String, op: String, args: JSONObject, kept: Boolean = false, after: (JSONObject?) -> Unit = {}) {
        val r = ui.record
        ui = ui.copy(record = r.copy(busy = busy, trouble = null))
        ask({ if (kept) Outbox.send(store, "crm", op, args) else Link.ask(store, "crm", op, args) }, { answer ->
            if (answer == null && kept) {
                ui = ui.copy(record = ui.record.copy(busy = null), note = "Kept on this phone: it goes to your CRM as soon as LiferOS can be reached.")
                return@ask
            }
            tookRecord(answer)
            after(answer)
        }) { e -> ui = ui.copy(record = ui.record.copy(busy = null, trouble = troubleOf(store, e))) }
    }

    override fun setStatus(status: StatusView) {
        val r = ui.record
        val data = r.data ?: return
        if (status.id == data.line.status?.id) return
        // A lost deal or lead says why, as the CRM's stage menu asks.
        if (status.outcome == "lost" && (data.line.type == "deal" || data.line.type == "lead")) {
            ui = ui.copy(record = r.copy(lost = status))
            return
        }
        change("status", "status", JSONObject().put("id", r.id).put("status", status.id))
    }

    override fun lostReason(reason: String?) {
        val r = ui.record
        val stage = r.lost ?: return
        ui = ui.copy(record = r.copy(lost = null))
        if (reason == null) return
        change("status", "status", JSONObject().put("id", r.id).put("status", stage.id).put("lostReason", reason))
    }

    override fun editField(field: FieldView?) {
        ui = ui.copy(record = ui.record.copy(edit = field?.let { FieldEdit(it, it.edit) }))
    }

    override fun editValue(value: String) {
        ui = ui.copy(record = ui.record.copy(edit = ui.record.edit?.copy(value = value)))
    }

    override fun saveField() {
        val r = ui.record
        val e = r.edit ?: return
        ui = ui.copy(record = r.copy(edit = e.copy(saving = true, trouble = null)))
        val args = JSONObject().put("id", r.id).put("key", e.field.key).put("value", e.value.trim()).put("hash", r.data?.hash ?: "").put("was", e.field.edit)
        ask({ Link.ask(store, "crm", "field", args) }, { answer ->
            tookRecord(answer)
            ui = if (answer?.optBoolean("conflict") == true) {
                ui.copy(record = ui.record.copy(edit = ui.record.edit?.copy(saving = false, trouble = Trouble("“${e.field.label}” was changed on your computer meanwhile. It shows what’s there now; change it again if you want.", Trouble.Kind.Other))))
            } else ui.copy(record = ui.record.copy(edit = null))
        }) { x -> ui = ui.copy(record = ui.record.copy(edit = ui.record.edit?.copy(saving = false, trouble = troubleOf(store, x)))) }
    }

    override fun crmComment(text: String) {
        ui = ui.copy(record = ui.record.copy(comment = text))
    }

    override fun sendCrmComment() {
        val r = ui.record
        val words = r.comment.trim()
        if (words.isEmpty()) return
        ui = ui.copy(record = r.copy(comment = ""))
        change("comment", "comment", JSONObject().put("id", r.id).put("opId", opId()).put("text", words), kept = true)
    }

    override fun crmSheet(sheet: CrmSheet?) {
        ui = ui.copy(sheet = sheet)
    }

    override fun saveNote() {
        val s = ui.sheet as? CrmSheet.NewNote ?: return
        if (s.text.isBlank()) return
        val id = ui.record.id
        ui = ui.copy(sheet = s.copy(sending = true, trouble = null))
        ask({ Outbox.send(store, "crm", "note", JSONObject().put("id", id).put("opId", opId()).put("title", s.title.trim()).put("text", s.text.trim())) }, { answer ->
            ui = ui.copy(sheet = null, note = if (answer == null) "Kept on this phone: the note goes to your CRM as soon as LiferOS can be reached." else ui.note)
            tookRecord(answer)
        }) { e -> ui = ui.copy(sheet = (ui.sheet as? CrmSheet.NewNote)?.copy(sending = false, trouble = troubleOf(store, e))) }
    }

    override fun saveTask() {
        val s = ui.sheet as? CrmSheet.NewTask ?: return
        if (s.title.isBlank()) return
        val onRecord = ui.place is CrmPlace.Record
        val args = JSONObject().put("opId", opId()).put("title", s.title.trim()).put("priority", s.priority).apply {
            if (s.due.isNotBlank()) put("due", s.due)
            if (onRecord) put("id", ui.record.id) else put("space", ui.shownSpace?.id ?: "")
        }
        ui = ui.copy(sheet = s.copy(sending = true, trouble = null))
        ask({ Outbox.send(store, "crm", "task", args) }, { answer ->
            ui = ui.copy(sheet = null, note = if (answer == null) "Kept on this phone: the task goes to your CRM as soon as LiferOS can be reached." else ui.note)
            if (onRecord) tookRecord(answer) else answer?.let { ui = ui.copy(home = crmHomeOf(it)) }
        }) { e -> ui = ui.copy(sheet = (ui.sheet as? CrmSheet.NewTask)?.copy(sending = false, trouble = troubleOf(store, e))) }
    }

    override fun tickTask(task: CrmTaskView, done: Boolean) {
        val onRecord = ui.place is CrmPlace.Record
        if (onRecord) ui = ui.copy(record = ui.record.copy(busy = task.id)) else ui = ui.copy(busyTask = task.id)
        ask({ Link.ask(store, "crm", "task-done", JSONObject().put("task", task.id).put("done", done).put("from", if (onRecord) "record" else "home")) }, { answer ->
            if (onRecord) tookRecord(answer) else ui = ui.copy(home = answer?.let(::crmHomeOf) ?: ui.home, busyTask = null)
        }) { e ->
            ui = if (onRecord) ui.copy(record = ui.record.copy(busy = null, trouble = troubleOf(store, e))) else ui.copy(busyTask = null, trouble = troubleOf(store, e))
        }
    }

    override fun createRecord(anyway: Boolean) {
        val s = ui.sheet as? CrmSheet.NewRecord ?: return
        val person = s.type == "lead" || s.type == "contact"
        if (person && s.first.isBlank()) return
        if (!person && s.name.isBlank()) return
        val fields = JSONObject().apply {
            if (person) {
                put("firstName", s.first.trim())
                put("lastName", s.last.trim())
                put("email", s.email.trim())
                put(if (s.type == "contact") "mobile" else "phone", s.phone.trim())
                if (s.type == "lead") put("organizationName", s.company.trim())
            } else {
                put(if (s.type == "application") "title" else "name", s.name.trim())
                if (s.type == "organization") put("domain", s.company.trim())
            }
        }
        val opId = opId()
        ui = ui.copy(sheet = s.copy(sending = true, trouble = null))
        ask({ Link.ask(store, "crm", "new", JSONObject().put("opId", opId).put("space", s.space).put("type", s.type).put("fields", fields).put("anyway", anyway)) }, { answer ->
            val duplicate = answer?.optJSONObject("duplicate")?.let(::crmLineOf)
            val record = answer?.optJSONObject("record")?.let(::recordViewOf)
            when {
                duplicate != null -> ui = ui.copy(sheet = s.copy(sending = false, duplicate = duplicate))
                record != null -> {
                    ui = ui.copy(sheet = null, stack = ui.stack + CrmPlace.Record(record.line.id), record = RecordUi(id = record.line.id, data = record))
                    askedAt = 0
                }
                else -> ui = ui.copy(sheet = s.copy(sending = false))
            }
        }) { e -> ui = ui.copy(sheet = (ui.sheet as? CrmSheet.NewRecord)?.copy(sending = false, trouble = troubleOf(store, e))) }
    }

    override fun attachToRecord(uris: List<Uri>) {
        val r = ui.record
        if (uris.isEmpty()) return
        ui = ui.copy(record = r.copy(busy = "files", trouble = null))
        ask({
            val files = Files.readAll(app, uris, Files.ANY_FILE)
            Link.ask(store, "crm", "attach", JSONObject().put("id", r.id).put("opId", opId()).put("files", files.json()))
        }, ::tookRecord) { e -> ui = ui.copy(record = ui.record.copy(busy = null, trouble = troubleOf(store, e))) }
    }

    override fun openCrmFile(file: CrmFileView) {
        ui = ui.copy(record = ui.record.copy(busy = file.id))
        ask({ Link.ask(store, "crm", "file", JSONObject().put("file", file.id)) }, { answer ->
            ui = ui.copy(record = ui.record.copy(busy = null))
            val got = gotFileOf(answer) ?: return@ask
            Files.open(app, got)?.let { ui = ui.copy(note = it) }
        }) { e -> ui = ui.copy(record = ui.record.copy(busy = null, trouble = troubleOf(store, e))) }
    }

    override fun emailTo(address: String, name: String) = writeEmail(address, name, ui.record.id.takeIf { ui.place is CrmPlace.Record })

    override fun crmNoteSeen() {
        ui = ui.copy(note = null)
    }
}
