package app.liferos.relay

import org.json.JSONArray
import org.json.JSONObject

/**
 * The CRM as LiferOS on the computer tells it (src/lib/companion/crm.ts): the person's spaces with how many of each
 * record type they hold, their open tasks and what changed lately; a list of one record type; and one record whole
 * (its details by the space's own layout, how to reach them, its timeline, notes, tasks, files and linked records).
 * Anything missing reads as nothing.
 */

data class StatusView(val id: String, val label: String, val color: String, val outcome: String, val count: Int = 0)

data class TypeCount(val type: String, val label: String, val plural: String, val count: Int)

data class CrmSpaceView(val id: String, val name: String, val icon: String, val kind: String, val canEdit: Boolean, val types: List<TypeCount>)

data class RecordRef(val id: String, val type: String, val name: String)

data class CrmLine(val id: String, val type: String, val name: String, val subtitle: String, val status: StatusView?, val mine: Boolean, val updatedAt: String, val typeLabel: String)

data class CrmTaskView(val id: String, val title: String, val description: String, val done: Boolean, val priority: String, val due: String?, val forName: String?, val record: RecordRef?)

data class CrmHome(val spaces: List<CrmSpaceView>, val tasks: List<CrmTaskView>, val recent: List<CrmLine>, val unread: Int)

data class CrmListView(val spaceId: String, val spaceName: String, val spaceIcon: String, val canEdit: Boolean, val type: String, val label: String, val statuses: List<StatusView>, val total: Int, val records: List<CrmLine>)

data class OptionView(val value: String, val label: String)

data class FieldView(
    val key: String,
    val label: String,
    val kind: String,
    val value: String,
    val editable: Boolean,
    /** Its value as someone would type it. */
    val edit: String,
    val currency: String?,
    val options: List<OptionView>,
    /** A choice from the space's own list, which can also be typed. */
    val free: Boolean,
)

data class SectionView(val title: String, val fields: List<FieldView>)

data class PhoneNumber(val label: String, val number: String)

data class Reach(val email: String?, val phones: List<PhoneNumber>, val website: String?, val linkedin: String?)

data class CrmNoteView(val id: String, val title: String, val text: String, val at: String, val by: String)

data class CrmFileView(val id: String, val name: String, val type: String, val size: Long, val at: String)

data class FieldChangeView(val label: String, val from: String, val to: String)

data class EntryView(
    val id: String,
    val kind: String,
    val at: String,
    val who: String,
    val what: String,
    val text: String,
    val subject: String?,
    val direction: String?,
    val channel: String?,
    val changes: List<FieldChangeView>,
)

data class RecordView(
    val line: CrmLine,
    val spaceId: String,
    val spaceName: String,
    val canEdit: Boolean,
    val statuses: List<StatusView>,
    val lostReasons: List<String>,
    val reach: Reach,
    val assigned: List<String>,
    val sections: List<SectionView>,
    val related: List<CrmLine>,
    val tasks: List<CrmTaskView>,
    val notes: List<CrmNoteView>,
    val files: List<CrmFileView>,
    val timeline: List<EntryView>,
    val hash: String,
)

private fun JSONObject.str(name: String): String = if (isNull(name)) "" else optString(name)
private fun JSONObject.strOrNull(name: String): String? = if (!has(name) || isNull(name)) null else optString(name).takeIf { it.isNotEmpty() }
private inline fun <T> JSONArray?.each(read: (JSONObject) -> T): List<T> = if (this == null) emptyList() else List(length()) { i -> optJSONObject(i)?.let(read) }.filterNotNull()
private fun JSONArray?.strings(): List<String> = if (this == null) emptyList() else List(length()) { optString(it) }

private fun statusOf(s: JSONObject?) = s?.let { StatusView(it.str("id"), it.str("label"), it.optString("color", "gray"), it.optString("outcome", "open"), it.optInt("count")) }

fun crmLineOf(r: JSONObject) = CrmLine(r.str("id"), r.str("type"), r.str("name").ifBlank { "Unnamed" }, r.str("subtitle"), statusOf(r.optJSONObject("status")), r.optBoolean("mine"), r.str("updatedAt"), r.str("typeLabel"))

private fun refOf(r: JSONObject?) = r?.let { RecordRef(it.str("id"), it.str("type"), it.str("name")) }

fun crmTaskOf(t: JSONObject) = CrmTaskView(t.str("id"), t.str("title"), t.str("description"), t.optBoolean("done"), t.optString("priority", "medium"), t.strOrNull("due"), t.strOrNull("for"), refOf(t.optJSONObject("record")))

fun crmHomeOf(json: JSONObject) = CrmHome(
    spaces = json.optJSONArray("spaces").each { s ->
        CrmSpaceView(s.str("id"), s.str("name"), s.str("icon"), s.optString("kind", "sales"), s.optBoolean("canEdit"), s.optJSONArray("types").each { TypeCount(it.str("type"), it.str("label"), it.str("plural"), it.optInt("count")) })
    },
    tasks = json.optJSONArray("tasks").each(::crmTaskOf),
    recent = json.optJSONArray("recent").each(::crmLineOf),
    unread = json.optInt("unread"),
)

fun crmListOf(json: JSONObject): CrmListView {
    val space = json.optJSONObject("space") ?: JSONObject()
    return CrmListView(
        space.str("id"), space.str("name"), space.str("icon"), space.optBoolean("canEdit"),
        json.str("type"), json.str("label"),
        json.optJSONArray("statuses").each { statusOf(it)!! },
        json.optInt("total"),
        json.optJSONArray("records").each(::crmLineOf),
    )
}

fun recordViewOf(json: JSONObject): RecordView {
    val space = json.optJSONObject("space") ?: JSONObject()
    val reach = json.optJSONObject("reach") ?: JSONObject()
    return RecordView(
        line = crmLineOf(json),
        spaceId = space.str("id"),
        spaceName = space.str("name"),
        canEdit = json.optBoolean("canEdit"),
        statuses = json.optJSONArray("statuses").each { statusOf(it)!! },
        lostReasons = json.optJSONArray("lostReasons").strings(),
        reach = Reach(reach.strOrNull("email"), reach.optJSONArray("phones").each { PhoneNumber(it.str("label"), it.str("number")) }, reach.strOrNull("website"), reach.strOrNull("linkedin")),
        assigned = json.optJSONArray("assigned").strings(),
        sections = json.optJSONArray("sections").each { s ->
            SectionView(s.str("title"), s.optJSONArray("fields").each { f ->
                FieldView(
                    f.str("key"), f.str("label"), f.str("kind"), f.str("value"), f.optBoolean("editable"), f.str("edit"), f.strOrNull("currency"),
                    f.optJSONArray("options").each { OptionView(it.str("value"), it.str("label")) }, f.optBoolean("free"),
                )
            })
        },
        related = json.optJSONArray("related").each(::crmLineOf),
        tasks = json.optJSONArray("tasks").each(::crmTaskOf),
        notes = json.optJSONArray("notes").each { CrmNoteView(it.str("id"), it.str("title"), it.str("text"), it.str("at"), it.str("by")) },
        files = json.optJSONArray("files").each { CrmFileView(it.str("id"), it.str("name"), it.str("type"), it.optLong("size"), it.str("at")) },
        timeline = json.optJSONArray("timeline").each { e ->
            EntryView(
                e.str("id"), e.str("kind"), e.str("at"), e.str("who"), e.str("what"), e.str("text"), e.strOrNull("subject"), e.strOrNull("direction"), e.strOrNull("channel"),
                e.optJSONArray("changes").each { FieldChangeView(it.str("label"), it.str("from"), it.str("to")) },
            )
        },
        hash = json.str("hash"),
    )
}
