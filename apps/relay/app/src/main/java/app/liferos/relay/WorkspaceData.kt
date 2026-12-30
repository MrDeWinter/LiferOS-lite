package app.liferos.relay

import org.json.JSONArray
import org.json.JSONObject

/**
 * The Workspace as LiferOS on the computer tells it (src/lib/companion/workspace.ts): notebooks, pages (a line of
 * each, and one page whole: Markdown for a document, values for a sheet, text for slides), boards with their
 * columns and cards, and one card whole. Anything missing reads as nothing.
 */

/** A folder inside a notebook ("chapter"): its pages say which one they are in. */
data class ChapterView(val id: String, val name: String)

data class NotebookView(val id: String, val name: String, val icon: String, val chapters: List<ChapterView> = emptyList())

data class PageLine(val id: String, val title: String, val icon: String, val kind: String, val notebookId: String?, val chapterId: String?, val updatedAt: String, val canEdit: Boolean, val sharedBy: String?, val excerpt: String)

data class ColumnCount(val title: String, val emoji: String, val cards: Int)

data class BoardLine(val id: String, val title: String, val subtitle: String, val cards: Int, val mine: Int, val columns: List<ColumnCount>, val updatedAt: String, val shared: Boolean)

data class WorkspaceHome(val notebooks: List<NotebookView>, val pages: List<PageLine>, val boards: List<BoardLine>, val fetchedAt: Long)

data class PageView(
    val line: PageLine,
    /** A document, as Markdown. */
    val markdown: String?,
    /** Its fingerprint (TempleData.kt textHash), for a rewrite to say which text it started from. */
    val hash: String?,
    /** A sheet's values, row by row. */
    val rows: List<List<String>>,
    /** A slide deck's text, slide by slide. */
    val slides: List<List<String>>,
)

data class PersonChip(val name: String, val avatar: String, val color: String)

data class CardLine(
    val id: String,
    val title: String,
    val tags: List<String>,
    val priority: String,
    val due: String?,
    val dueTime: String?,
    val people: List<PersonChip>,
    val stepsDone: Int,
    val stepsTotal: Int,
    val comments: Int,
    val hasNotes: Boolean,
)

data class ColumnView(val id: String, val title: String, val emoji: String, val wipLimit: Int?, val readyCheck: Boolean, val cards: List<CardLine>)

/** A card in the board's archive (kept 7 days): where it was. */
data class ArchivedCard(val id: String, val title: String, val archivedAt: String, val from: String)

data class BoardView(val id: String, val title: String, val subtitle: String, val canEdit: Boolean, val columns: List<ColumnView>, val archived: List<ArchivedCard> = emptyList())

data class CheckItem(val id: String, val text: String, val done: Boolean)

/** A card's link, picture or file: a web address opens; a picture or file kept on the card is asked for (`id`). */
data class LinkView(val id: String, val title: String, val url: String, val kind: String, val size: Long = 0) {
    val kept: Boolean get() = url.isEmpty() && id.isNotEmpty()
}

data class CommentView(val id: String, val author: String, val avatar: String, val text: String, val at: String)

data class CardView(
    val line: CardLine,
    val board: String,
    val boardTitle: String,
    val canEdit: Boolean,
    val column: String,
    val columns: List<ColumnCount>,
    val columnIds: List<String>,
    val notes: String,
    val steps: List<CheckItem>,
    val ready: List<CheckItem>,
    val links: List<LinkView>,
    val thread: List<CommentView>,
)

private fun JSONObject.str(name: String): String = if (isNull(name)) "" else optString(name)
private fun JSONObject.strOrNull(name: String): String? = if (!has(name) || isNull(name)) null else optString(name).takeIf { it.isNotEmpty() }
private inline fun <T> JSONArray?.each(read: (JSONObject) -> T): List<T> = if (this == null) emptyList() else List(length()) { i -> optJSONObject(i)?.let(read) }.filterNotNull()
private fun JSONArray?.strings(): List<String> = if (this == null) emptyList() else List(length()) { optString(it) }

fun pageLineOf(p: JSONObject) = PageLine(p.str("id"), p.str("title").ifBlank { "Untitled" }, p.str("icon"), p.optString("kind", "doc"), p.strOrNull("notebookId"), p.strOrNull("chapterId"), p.str("updatedAt"), p.optBoolean("canEdit", true), p.strOrNull("sharedBy"), p.str("excerpt"))

fun workspaceHomeOf(json: JSONObject, fetchedAt: Long) = WorkspaceHome(
    notebooks = json.optJSONArray("notebooks").each { n -> NotebookView(n.str("id"), n.str("name"), n.str("icon"), n.optJSONArray("chapters").each { ChapterView(it.str("id"), it.str("name")) }) },
    pages = json.optJSONArray("pages").each(::pageLineOf),
    boards = json.optJSONArray("boards").each { b ->
        BoardLine(b.str("id"), b.str("title"), b.str("subtitle"), b.optInt("cards"), b.optInt("mine"), b.optJSONArray("columns").each { ColumnCount(it.str("title"), it.str("emoji"), it.optInt("cards")) }, b.str("updatedAt"), b.optBoolean("shared"))
    },
    fetchedAt = fetchedAt,
)

fun pageViewOf(json: JSONObject) = PageView(
    line = pageLineOf(json),
    markdown = if (json.has("markdown")) json.str("markdown") else null,
    hash = json.strOrNull("hash"),
    rows = json.optJSONArray("rows").let { rows -> if (rows == null) emptyList() else List(rows.length()) { rows.optJSONArray(it).strings() } },
    slides = json.optJSONArray("slides").let { s -> if (s == null) emptyList() else List(s.length()) { s.optJSONArray(it).strings() } },
)

private fun cardLineOf(c: JSONObject): CardLine {
    val steps = c.optJSONObject("subtasks") ?: JSONObject()
    return CardLine(
        c.str("id"), c.str("title"), c.optJSONArray("tags").strings(), c.optString("priority", "medium"), c.strOrNull("due"), c.strOrNull("dueTime"),
        c.optJSONArray("people").each { PersonChip(it.str("name"), it.str("avatar"), it.str("color")) },
        steps.optInt("done"), steps.optInt("total"), c.optInt("comments"), c.optBoolean("hasNotes"),
    )
}

fun boardViewOf(json: JSONObject) = BoardView(
    json.str("id"), json.str("title"), json.str("subtitle"), json.optBoolean("canEdit", true),
    json.optJSONArray("columns").each { c ->
        ColumnView(c.str("id"), c.str("title"), c.str("emoji"), if (c.has("wipLimit")) c.optInt("wipLimit") else null, c.optBoolean("readyCheck"), c.optJSONArray("cards").each(::cardLineOf))
    },
    json.optJSONArray("archived").each { ArchivedCard(it.str("id"), it.str("title"), it.str("archivedAt"), it.str("from")) },
)

fun cardViewOf(json: JSONObject): CardView {
    val columns = json.optJSONArray("columns")
    return CardView(
        line = cardLineOf(json),
        board = json.str("board"),
        boardTitle = json.str("boardTitle"),
        canEdit = json.optBoolean("canEdit", true),
        column = json.str("column"),
        columns = columns.each { ColumnCount(it.str("title"), it.str("emoji"), 0) },
        columnIds = columns.each { it.str("id") },
        notes = json.str("notes"),
        steps = json.optJSONArray("steps").each { CheckItem(it.str("id"), it.str("text"), it.optBoolean("done")) },
        ready = json.optJSONArray("ready").each { CheckItem(it.str("id"), it.str("text"), it.optBoolean("done")) },
        links = json.optJSONArray("links").each { LinkView(it.str("id"), it.str("title"), it.str("url"), it.optString("kind", "link"), it.optLong("size")) },
        thread = json.optJSONArray("thread").each { CommentView(it.str("id"), it.str("author"), it.str("avatar"), it.str("text"), it.str("at")) },
    )
}
