package app.liferos.relay

import org.json.JSONArray
import org.json.JSONObject

/**
 * Mail as LiferOS on the computer tells it (src/lib/companion/mail.ts): the person's mailboxes and a mailbox's
 * folders, a folder's conversations, and one email whole (Mail's own sealed document, its files, who on it is in the
 * CRM, the rest of its conversation, and who a reply or forward goes to). Anything missing reads as nothing.
 */

data class Party(val name: String, val address: String) {
    val shown: String get() = name.ifBlank { address }
}

data class MailboxView(val id: String, val email: String, val name: String)

data class FolderView(val path: String, val name: String, val role: String, val unread: Int, val main: Boolean)

data class MailHome(val mailboxes: List<MailboxView>, val mailbox: String?, val folders: List<FolderView>)

/** Someone on an email who is in the CRM (a lead or a contact). */
data class CrmTag(val id: String, val type: String, val name: String, val email: String)

data class ConversationLine(
    val key: String,
    val uid: Int,
    val uids: List<Int>,
    val subject: String,
    val from: Party?,
    val fromMe: Boolean,
    val people: List<String>,
    val date: String,
    val unread: Boolean,
    val starred: Boolean,
    val answered: Boolean,
    val files: Boolean,
    val count: Int,
    val crm: List<CrmTag>,
)

data class MailListView(val mailbox: String, val folder: String, val page: Int, val total: Int, val more: Boolean, val conversations: List<ConversationLine>)

data class MailFileView(val index: Int, val name: String, val type: String, val size: Long)

data class ThreadLine(val uid: Int, val folder: String, val from: Party?, val date: String, val subject: String, val unread: Boolean)

data class EmailView(
    val uid: Int,
    val folder: String,
    val subject: String,
    val from: Party?,
    val to: List<Party>,
    val cc: List<Party>,
    val date: String,
    val starred: Boolean,
    /** Mail's own document for the email: cleaned, no scripts, web pictures only when asked for. */
    val document: String,
    val remotePictures: Boolean,
    val picturesShown: Boolean,
    val files: List<MailFileView>,
    val tooBig: Boolean,
    val crm: List<CrmTag>,
    val conversation: List<ThreadLine>,
    val replyTo: List<Party>,
    val replySubject: String,
    val replyAllTo: List<Party>,
    val replyAllCc: List<Party>,
    val forwardSubject: String,
)

/** Someone Write suggests for what's typed: a contact, or a lead or contact in the CRM. */
data class Suggestion(val name: String, val address: String, val from: String, val detail: String)

private fun JSONObject.str(name: String): String = if (isNull(name)) "" else optString(name)
private inline fun <T> JSONArray?.each(read: (JSONObject) -> T): List<T> = if (this == null) emptyList() else List(length()) { i -> optJSONObject(i)?.let(read) }.filterNotNull()
private fun JSONArray?.strings(): List<String> = if (this == null) emptyList() else List(length()) { optString(it) }

private fun partyOf(p: JSONObject?) = p?.let { Party(it.str("name"), it.str("address")) }
private fun partiesOf(a: JSONArray?) = a.each { Party(it.str("name"), it.str("address")) }
private fun tagsOf(a: JSONArray?) = a.each { CrmTag(it.str("id"), it.str("type"), it.str("name"), it.str("email")) }

fun mailHomeOf(json: JSONObject) = MailHome(
    mailboxes = json.optJSONArray("mailboxes").each { MailboxView(it.str("id"), it.str("email"), it.str("name")) },
    mailbox = json.str("mailbox").ifEmpty { null },
    folders = json.optJSONArray("folders").each { FolderView(it.str("path"), it.str("name"), it.str("role"), it.optInt("unread"), it.optBoolean("main")) },
)

fun mailListOf(json: JSONObject) = MailListView(
    json.str("mailbox"), json.str("folder"), json.optInt("page"), json.optInt("total"), json.optBoolean("more"),
    json.optJSONArray("conversations").each { c ->
        val uids = c.optJSONArray("uids")
        ConversationLine(
            c.str("key"), c.optInt("uid"), if (uids == null) emptyList() else List(uids.length()) { uids.optInt(it) },
            c.str("subject"), partyOf(c.optJSONObject("from")), c.optBoolean("fromMe"), c.optJSONArray("people").strings(), c.str("date"),
            c.optBoolean("unread"), c.optBoolean("starred"), c.optBoolean("answered"), c.optBoolean("files"), c.optInt("count", 1), tagsOf(c.optJSONArray("crm")),
        )
    },
)

fun emailViewOf(json: JSONObject): EmailView {
    val reply = json.optJSONObject("reply") ?: JSONObject()
    val all = json.optJSONObject("replyAll") ?: JSONObject()
    return EmailView(
        uid = json.optInt("uid"),
        folder = json.str("folder"),
        subject = json.str("subject"),
        from = partyOf(json.optJSONObject("from")),
        to = partiesOf(json.optJSONArray("to")),
        cc = partiesOf(json.optJSONArray("cc")),
        date = json.str("date"),
        starred = json.optBoolean("starred"),
        document = json.str("document"),
        remotePictures = json.optBoolean("remotePictures"),
        picturesShown = json.optBoolean("picturesShown"),
        files = json.optJSONArray("files").each { MailFileView(it.optInt("index"), it.str("name"), it.str("type"), it.optLong("size")) },
        tooBig = json.optBoolean("tooBig"),
        crm = tagsOf(json.optJSONArray("crm")),
        conversation = json.optJSONArray("conversation").each { ThreadLine(it.optInt("uid"), it.str("folder"), partyOf(it.optJSONObject("from")), it.str("date"), it.str("subject"), it.optBoolean("unread")) },
        replyTo = partiesOf(reply.optJSONArray("to")),
        replySubject = reply.str("subject"),
        replyAllTo = partiesOf(all.optJSONArray("to")),
        replyAllCc = partiesOf(all.optJSONArray("cc")),
        forwardSubject = json.optJSONObject("forward")?.str("subject") ?: "",
    )
}

fun suggestionsOf(json: JSONObject?) = json?.optJSONArray("people").each { Suggestion(it.str("name"), it.str("address"), it.str("from"), it.str("detail")) }
