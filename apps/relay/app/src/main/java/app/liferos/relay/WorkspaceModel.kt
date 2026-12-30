package app.liferos.relay

import android.content.Context
import android.net.Uri
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.ImageBitmap
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.util.UUID

enum class WsSection { Pages, Boards, Crm, Mail, Worlds }

/** A picture or file asked for from LiferOS (a page's picture, a card's), or a picture from the web. */
sealed interface Picture {
    data object Loading : Picture
    data class Ready(val bitmap: ImageBitmap?, val file: GotFile?) : Picture
    data class Failed(val text: String) : Picture
}

/** The Workspace tab's small sheets. */
sealed interface WsSheet {
    /** Moving the open page to a notebook (and one of its chapters), or out of them. */
    data object MovePage : WsSheet
    /** A chapter in a notebook; `thenMove` puts the open page in it. */
    data class NewChapter(val notebookId: String, val name: String = "", val sending: Boolean = false, val trouble: Trouble? = null, val thenMove: Boolean = false) : WsSheet
    data class NewNotebook(val name: String = "", val icon: String = "", val sending: Boolean = false, val trouble: Trouble? = null, val thenMove: Boolean = false) : WsSheet
    data class NewBoard(val title: String = "", val subtitle: String = "", val sending: Boolean = false, val trouble: Trouble? = null) : WsSheet
    /** The open board's archive. */
    data object Archive : WsSheet
}

/** Where in the Workspace tab the person is. */
sealed interface WsScreen {
    data object Home : WsScreen
    data class Page(val id: String) : WsScreen
    data class Board(val id: String) : WsScreen
}

data class PageUi(
    val id: String? = null,
    val data: PageView? = null,
    val loading: Boolean = false,
    val trouble: Trouble? = null,
    /** Writing the page as text (Markdown). */
    val editing: Boolean = false,
    val draft: String = "",
    val baseHash: String = "",
    val saving: Boolean = false,
    /** The computer's page, when it changed while it was being written here (the draft is the phone's). */
    val conflict: PageView? = null,
    /** What's being added at the end. */
    val adding: String = "",
    /** A to-do being ticked (its place among the page's to-dos). */
    val busyTodo: Int? = null,
    /** Said once: an addition kept on the phone until LiferOS can be reached. */
    val waiting: Boolean = false,
)

data class BoardUi(
    val id: String? = null,
    val data: BoardView? = null,
    val loading: Boolean = false,
    val trouble: Trouble? = null,
    /** The column shown. */
    val column: String? = null,
)

data class CardUi(
    val board: String,
    val id: String,
    val data: CardView? = null,
    val loading: Boolean = false,
    val trouble: Trouble? = null,
    /** A step, check or the card's column being changed. */
    val busy: String? = null,
    val comment: String = "",
)

enum class CaptureKind { Page, Append, Card }

/** Something to put in the Workspace: a new page, an addition to a page, or a new card (from + or the share sheet). */
data class Capture(
    val text: String = "",
    val title: String = "",
    val kind: CaptureKind = CaptureKind.Page,
    val notebookId: String? = null,
    val chapterId: String? = null,
    val pageId: String? = null,
    val boardId: String? = null,
    val columnId: String? = null,
    /** A web address that came with it (the share sheet), kept as a card's link. */
    val link: String? = null,
    /** Pictures and files with it (the share sheet, or picked here). */
    val files: List<SentFile> = emptyList(),
    /** Pictures being made ready (made smaller) on the phone. */
    val reading: Boolean = false,
    val sending: Boolean = false,
    val trouble: Trouble? = null,
) {
    /** Pages keep pictures; other files only go on a card. */
    val onlyCard: Boolean get() = files.any { !it.picture }
}

data class WorkspaceUi(
    val home: WorkspaceHome? = null,
    val loading: Boolean = false,
    val trouble: Trouble? = null,
    val section: WsSection = WsSection.Pages,
    /** The notebook the pages are filtered to ("unfiled" for pages in none); null for all. */
    val notebook: String? = null,
    /** The chapter of that notebook the pages are filtered to ("loose" for pages in none); null for the whole notebook. */
    val chapter: String? = null,
    val query: String = "",
    val screen: WsScreen = WsScreen.Home,
    val page: PageUi = PageUi(),
    val board: BoardUi = BoardUi(),
    val card: CardUi? = null,
    val capture: Capture? = null,
    val sheet: WsSheet? = null,
    /** Said once: what was put in the Workspace (or that it waits on the phone). */
    val note: String? = null,
)

/** What the Workspace tab can do. */
interface WorkspaceActions {
    fun refreshWorkspace()
    fun section(section: WsSection)
    fun notebook(id: String?)
    fun chapter(id: String?)
    fun query(text: String)
    fun openPage(id: String)
    fun openBoard(id: String)
    fun back()
    fun todo(index: Int, done: Boolean)
    fun startEdit()
    fun editText(text: String)
    fun saveEdit()
    fun cancelEdit()
    fun keepMinePage()
    fun useComputersPage()
    fun addingText(text: String)
    fun addToPage()
    fun column(id: String)
    fun openCard(id: String)
    fun closeCard()
    fun moveCard(column: String)
    fun step(id: String, done: Boolean)
    fun ready(id: String, done: Boolean)
    fun commentText(text: String)
    fun sendComment()
    fun capture(capture: Capture?)
    fun sendCapture()
    fun noteSeen()
    fun sheet(sheet: WsSheet?)
    fun movePage(notebookId: String?, chapterId: String? = null)
    fun createNotebook()
    fun createChapter()
    fun createBoard()
    fun archiveCard()
    fun restoreCard(id: String)
    fun attachToCard(uris: List<Uri>)
    fun addPicturesToPage(uris: List<Uri>)
    fun captureFiles(uris: List<Uri>)
    fun dropCaptureFile(index: Int)
    /** A page's own picture (`picture:1`…), or one from the web, asked for when it comes on screen. */
    fun loadPicture(src: String)
    /** A card's kept picture or file: drawn (`open` false) or opened in the phone's own apps. */
    fun cardFile(link: LinkView, open: Boolean)
}

/**
 * The Workspace tab's state and what it does, asking LiferOS's window (workspace.ts): pages read as Markdown with
 * their to-dos to tick, something added at the end, or the whole page written as text (only if it's still the text
 * the phone started from); boards a column at a time, cards opened, moved (by the board's own rules), ticked and
 * commented on; and quick capture into a new page, a page or a card, which waits on the phone when LiferOS can't be
 * reached.
 */
class WorkspaceModel(private val app: Context, private val store: Store, private val scope: CoroutineScope, private val forgotten: (Forgotten) -> Unit) : WorkspaceActions {
    var ui by mutableStateOf(WorkspaceUi(home = store.workspace))
        private set

    /** Pictures and files asked for, by where they're from ("page:<id>:picture:1", "card:<board>:<card>:<link>", "web:<address>"). */
    val pictures = mutableStateMapOf<String, Picture>()

    private fun ask(work: () -> JSONObject?, done: (JSONObject?) -> Unit, failed: (Throwable) -> Unit) {
        scope.launch(Dispatchers.IO) {
            val result = runCatching(work)
            withContext(Dispatchers.Main) {
                result.fold(done) { e -> if (e is Forgotten) forgotten(e) else failed(e) }
            }
        }
    }

    private fun opId() = UUID.randomUUID().toString().replace("-", "").take(16)

    override fun refreshWorkspace() {
        if (!store.linked || ui.loading) return
        ui = ui.copy(loading = true)
        ask(
            {
                runCatching { Outbox.flush(store) }.onFailure { if (it is Forgotten) throw it }
                Link.ask(store, "workspace", "home")
            },
            { answer ->
                if (answer != null) {
                    val at = System.currentTimeMillis()
                    store.keepWorkspace(answer, at)
                    ui = ui.copy(home = workspaceHomeOf(answer, at), loading = false, trouble = null)
                } else ui = ui.copy(loading = false)
            },
        ) { e -> ui = ui.copy(loading = false, trouble = troubleOf(store, e)) }
        // The page or board on screen is asked for again too.
        when (val s = ui.screen) {
            is WsScreen.Page -> if (!ui.page.editing) loadPage(s.id)
            is WsScreen.Board -> loadBoard(s.id)
            WsScreen.Home -> Unit
        }
    }

    override fun section(section: WsSection) {
        ui = ui.copy(section = section)
    }

    /** The Workspace's notebooks, pages and boards, from any answer that carries them. */
    private fun tookHome(answer: JSONObject?) {
        if (answer == null || !answer.has("pages")) return
        val at = System.currentTimeMillis()
        store.keepWorkspace(answer, at)
        ui = ui.copy(home = workspaceHomeOf(answer, at))
    }

    override fun notebook(id: String?) {
        ui = ui.copy(notebook = id, chapter = null)
    }

    override fun chapter(id: String?) {
        ui = ui.copy(chapter = id)
    }

    override fun query(text: String) {
        ui = ui.copy(query = text)
    }

    override fun back() {
        ui = when {
            ui.sheet != null -> ui.copy(sheet = null)
            ui.card != null -> ui.copy(card = null)
            ui.capture != null -> ui.copy(capture = null)
            ui.page.editing -> ui.copy(page = ui.page.copy(editing = false, conflict = null))
            else -> ui.copy(screen = WsScreen.Home)
        }
    }

    /** Whether Back has something to do in the Workspace tab. */
    val canGoBack: Boolean get() = ui.sheet != null || ui.card != null || ui.capture != null || ui.screen != WsScreen.Home

    // ---- Pages -----------------------------------------------------------------------------------

    override fun openPage(id: String) {
        ui = ui.copy(screen = WsScreen.Page(id), page = PageUi(id = id, loading = true))
        loadPage(id)
    }

    private fun loadPage(id: String) {
        ask({ Link.ask(store, "workspace", "page", JSONObject().put("id", id)) }, { answer ->
            val page = answer?.optJSONObject("page")?.let(::pageViewOf)
            if (ui.page.id == id) ui = ui.copy(page = ui.page.copy(data = page ?: ui.page.data, loading = false, trouble = null))
        }) { e -> if (ui.page.id == id) ui = ui.copy(page = ui.page.copy(loading = false, trouble = troubleOf(store, e))) }
    }

    private fun tookPage(answer: JSONObject?) {
        val page = answer?.optJSONObject("page")?.let(::pageViewOf) ?: return
        if (ui.page.id == page.line.id) ui = ui.copy(page = ui.page.copy(data = page, busyTodo = null, trouble = null))
    }

    override fun todo(index: Int, done: Boolean) {
        val p = ui.page
        val id = p.id ?: return
        ui = ui.copy(page = p.copy(busyTodo = index))
        ask({ Link.ask(store, "workspace", "page-todo", JSONObject().put("id", id).put("index", index).put("done", done)) }, ::tookPage) { e ->
            ui = ui.copy(page = ui.page.copy(busyTodo = null, trouble = troubleOf(store, e)))
        }
    }

    override fun startEdit() {
        val data = ui.page.data ?: return
        ui = ui.copy(page = ui.page.copy(editing = true, draft = data.markdown ?: "", baseHash = data.hash ?: ""))
    }

    override fun editText(text: String) {
        ui = ui.copy(page = ui.page.copy(draft = text))
    }

    override fun cancelEdit() {
        ui = ui.copy(page = ui.page.copy(editing = false, conflict = null))
    }

    override fun saveEdit() {
        val p = ui.page
        val id = p.id ?: return
        ui = ui.copy(page = p.copy(saving = true))
        ask({ Link.ask(store, "workspace", "page-edit", JSONObject().put("id", id).put("markdown", p.draft).put("baseHash", p.baseHash)) }, { answer ->
            val page = answer?.optJSONObject("page")?.let(::pageViewOf)
            ui = when {
                answer?.optBoolean("conflict") == true -> ui.copy(page = ui.page.copy(saving = false, conflict = page))
                page != null -> ui.copy(page = ui.page.copy(saving = false, editing = false, data = page, conflict = null))
                else -> ui.copy(page = ui.page.copy(saving = false))
            }
        }) { e -> ui = ui.copy(page = ui.page.copy(saving = false, trouble = troubleOf(store, e))) }
    }

    override fun keepMinePage() {
        val theirs = ui.page.conflict ?: return
        // Written over the computer's, knowingly: it starts from the computer's text.
        ui = ui.copy(page = ui.page.copy(baseHash = theirs.hash ?: "", conflict = null))
        saveEdit()
    }

    override fun useComputersPage() {
        val theirs = ui.page.conflict ?: return
        ui = ui.copy(page = ui.page.copy(data = theirs, editing = false, conflict = null))
    }

    override fun addingText(text: String) {
        ui = ui.copy(page = ui.page.copy(adding = text))
    }

    override fun addToPage() {
        val p = ui.page
        val id = p.id ?: return
        val words = p.adding.trim()
        if (words.isEmpty()) return
        val args = JSONObject().put("id", id).put("opId", opId()).put("markdown", words)
        ui = ui.copy(page = p.copy(adding = "", saving = true))
        ask({ Outbox.send(store, "workspace", "page-append", args) }, { answer ->
            ui = ui.copy(page = ui.page.copy(saving = false, waiting = answer == null))
            tookPage(answer)
        }) { e -> ui = ui.copy(page = ui.page.copy(saving = false, adding = words, trouble = troubleOf(store, e))) }
    }

    override fun addPicturesToPage(uris: List<Uri>) {
        val id = ui.page.id ?: return
        if (uris.isEmpty()) return
        ui = ui.copy(page = ui.page.copy(saving = true, trouble = null))
        ask({
            val files = Files.readAll(app, uris, Files.CARD_FILE)
            if (files.any { !it.picture }) throw FileProblem("A page keeps pictures. Put other files on a card.")
            Outbox.send(store, "workspace", "page-append", JSONObject().put("id", id).put("opId", opId()).put("markdown", "").put("files", files.json()))
        }, { answer ->
            ui = ui.copy(page = ui.page.copy(saving = false, waiting = answer == null))
            tookPage(answer)
        }) { e -> ui = ui.copy(page = ui.page.copy(saving = false, trouble = troubleOf(store, e))) }
    }

    override fun movePage(notebookId: String?, chapterId: String?) {
        val id = ui.page.id ?: return
        ui = ui.copy(sheet = null, page = ui.page.copy(saving = true, trouble = null))
        ask({ Link.ask(store, "workspace", "page-move", JSONObject().put("id", id).put("notebookId", notebookId ?: JSONObject.NULL).put("chapterId", chapterId ?: JSONObject.NULL)) }, { answer ->
            tookHome(answer)
            ui = ui.copy(page = ui.page.copy(saving = false))
            tookPage(answer)
            val notebook = ui.home?.notebooks?.firstOrNull { it.id == notebookId }
            val name = notebook?.let { n -> "${n.icon} ${n.name}".trim() + (n.chapters.firstOrNull { it.id == chapterId }?.let { " › ${it.name}" } ?: "") }
            ui = ui.copy(note = if (name != null) "Moved to $name." else "Moved to Unfiled.")
        }) { e -> ui = ui.copy(page = ui.page.copy(saving = false, trouble = troubleOf(store, e))) }
    }

    override fun sheet(sheet: WsSheet?) {
        ui = ui.copy(sheet = sheet)
    }

    override fun createNotebook() {
        val s = ui.sheet as? WsSheet.NewNotebook ?: return
        val name = s.name.trim()
        if (name.isEmpty()) return
        ui = ui.copy(sheet = s.copy(sending = true, trouble = null))
        ask({ Link.ask(store, "workspace", "notebook-new", JSONObject().put("opId", opId()).put("name", name).put("icon", s.icon.trim())) }, { answer ->
            tookHome(answer)
            val id = answer?.optString("notebook")?.takeIf { it.isNotEmpty() }
            ui = ui.copy(sheet = null)
            // Made from a page's Move to: the page goes in it.
            if (s.thenMove && id != null) movePage(id) else ui = ui.copy(notebook = id ?: ui.notebook, note = "Made the notebook “$name”.")
        }) { e -> ui = ui.copy(sheet = (ui.sheet as? WsSheet.NewNotebook)?.copy(sending = false, trouble = troubleOf(store, e))) }
    }

    override fun createChapter() {
        val s = ui.sheet as? WsSheet.NewChapter ?: return
        val name = s.name.trim()
        if (name.isEmpty()) return
        ui = ui.copy(sheet = s.copy(sending = true, trouble = null))
        ask({ Link.ask(store, "workspace", "chapter-new", JSONObject().put("opId", opId()).put("notebookId", s.notebookId).put("name", name)) }, { answer ->
            tookHome(answer)
            val id = answer?.optString("chapter")?.takeIf { it.isNotEmpty() }
            ui = ui.copy(sheet = null)
            // Made from a page's Move to: the page goes in it.
            if (s.thenMove && id != null) movePage(s.notebookId, id) else ui = ui.copy(notebook = s.notebookId, chapter = id ?: ui.chapter, note = "Made the chapter “$name”.")
        }) { e -> ui = ui.copy(sheet = (ui.sheet as? WsSheet.NewChapter)?.copy(sending = false, trouble = troubleOf(store, e))) }
    }

    override fun createBoard() {
        val s = ui.sheet as? WsSheet.NewBoard ?: return
        val title = s.title.trim()
        if (title.isEmpty()) return
        ui = ui.copy(sheet = s.copy(sending = true, trouble = null))
        ask({ Link.ask(store, "workspace", "board-new", JSONObject().put("opId", opId()).put("title", title).put("subtitle", s.subtitle.trim())) }, { answer ->
            tookHome(answer)
            val board = answer?.optJSONObject("board")?.let(::boardViewOf)
            ui = ui.copy(sheet = null)
            if (board != null) {
                ui = ui.copy(screen = WsScreen.Board(board.id), board = BoardUi(id = board.id))
                tookBoard(answer, board.id)
            }
        }) { e -> ui = ui.copy(sheet = (ui.sheet as? WsSheet.NewBoard)?.copy(sending = false, trouble = troubleOf(store, e))) }
    }

    // ---- Pictures and files ----------------------------------------------------------------------

    override fun loadPicture(src: String) {
        val key = when {
            src.startsWith("picture:") -> "page:${ui.page.id}:$src"
            src.startsWith("https://") -> "web:$src"
            else -> return
        }
        if (pictures[key] != null && pictures[key] !is Picture.Failed) return
        pictures[key] = Picture.Loading
        val page = ui.page.id
        ask({
            if (key.startsWith("web:")) {
                // A picture from the web, as the page shows it on the computer.
                val conn = (java.net.URL(src).openConnection() as java.net.HttpURLConnection).apply {
                    connectTimeout = 8_000
                    readTimeout = 15_000
                    instanceFollowRedirects = true
                }
                val bytes = conn.inputStream.use { it.readBytes() }
                JSONObject().put("web", android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP))
            } else Link.ask(store, "workspace", "picture", JSONObject().put("id", page).put("name", src))
        }, { answer ->
            val file = gotFileOf(answer) ?: answer?.optString("web")?.takeIf { it.isNotEmpty() }?.let { GotFile(src.substringAfterLast('/'), "image/*", android.util.Base64.decode(it, android.util.Base64.DEFAULT)) }
            pictures[key] = if (file == null) Picture.Failed("The picture didn’t come.") else Picture.Ready(Files.bitmapOf(file.bytes), file)
        }) { e -> pictures[key] = Picture.Failed(troubleOf(store, e).text) }
    }

    override fun cardFile(link: LinkView, open: Boolean) {
        val c = ui.card ?: return
        val key = "card:${c.board}:${c.id}:${link.id}"
        val have = pictures[key] as? Picture.Ready
        if (have?.file != null) {
            if (open) Files.open(app, have.file)?.let { ui = ui.copy(note = it) }
            return
        }
        if (pictures[key] == Picture.Loading) return
        pictures[key] = Picture.Loading
        ask({ Link.ask(store, "workspace", "card-file", JSONObject().put("board", c.board).put("card", c.id).put("link", link.id)) }, { answer ->
            val file = gotFileOf(answer)
            pictures[key] = if (file == null) Picture.Failed("It didn’t come.") else Picture.Ready(if (link.kind == "picture") Files.bitmapOf(file.bytes) else null, file)
            if (open && file != null) Files.open(app, file)?.let { ui = ui.copy(note = it) }
        }) { e -> pictures[key] = Picture.Failed(troubleOf(store, e).text) }
    }

    override fun attachToCard(uris: List<Uri>) {
        val c = ui.card ?: return
        if (uris.isEmpty()) return
        ui = ui.copy(card = c.copy(busy = "files", trouble = null))
        ask({
            val files = Files.readAll(app, uris, Files.CARD_FILE)
            Outbox.send(store, "workspace", "card-attach", JSONObject().put("board", c.board).put("card", c.id).put("opId", opId()).put("files", files.json()))
        }, { answer ->
            if (answer == null) ui = ui.copy(card = ui.card?.copy(busy = null), note = "Kept on this phone: it goes on the card as soon as LiferOS can be reached.")
            else tookCard(answer)
        }) { e -> ui = ui.copy(card = ui.card?.copy(busy = null, trouble = troubleOf(store, e))) }
    }

    override fun captureFiles(uris: List<Uri>) {
        val c = ui.capture ?: return
        if (uris.isEmpty()) return
        ui = ui.copy(capture = c.copy(reading = true, trouble = null))
        scope.launch(Dispatchers.IO) {
            val read = runCatching { Files.readAll(app, uris, Files.CARD_FILE) }
            withContext(Dispatchers.Main) {
                val now = ui.capture ?: return@withContext
                read.fold({ files ->
                    val all = (now.files + files).take(10)
                    if (all.sumOf { it.size } > Files.MAX_TOTAL) {
                        ui = ui.copy(capture = now.copy(reading = false, trouble = Trouble("That’s more than can go at once (${Files.sizeWords(Files.MAX_TOTAL.toLong())}). Send fewer at a time.", Trouble.Kind.Other)))
                        return@fold
                    }
                    val next = now.copy(files = all, reading = false)
                    // Other files only go on a card.
                    ui = ui.copy(capture = if (next.onlyCard) next.copy(kind = CaptureKind.Card, boardId = next.boardId ?: ui.home?.boards?.firstOrNull()?.id) else next)
                }) { e -> ui = ui.copy(capture = now.copy(reading = false, trouble = troubleOf(store, e))) }
            }
        }
    }

    override fun dropCaptureFile(index: Int) {
        val c = ui.capture ?: return
        ui = ui.copy(capture = c.copy(files = c.files.filterIndexed { i, _ -> i != index }))
    }

    // ---- Boards ----------------------------------------------------------------------------------

    override fun openBoard(id: String) {
        ui = ui.copy(screen = WsScreen.Board(id), board = BoardUi(id = id, loading = true))
        loadBoard(id)
    }

    private fun loadBoard(id: String) {
        ask({ Link.ask(store, "workspace", "board", JSONObject().put("id", id)) }, { answer -> tookBoard(answer, id) }) { e ->
            if (ui.board.id == id) ui = ui.copy(board = ui.board.copy(loading = false, trouble = troubleOf(store, e)))
        }
    }

    private fun tookBoard(answer: JSONObject?, id: String) {
        val board = answer?.optJSONObject("board")?.let(::boardViewOf) ?: return
        if (ui.board.id != id) return
        // The column shown: the one chosen, else the first with cards in it.
        val column = ui.board.column?.takeIf { c -> board.columns.any { it.id == c } } ?: board.columns.firstOrNull { it.cards.isNotEmpty() }?.id ?: board.columns.firstOrNull()?.id
        ui = ui.copy(board = ui.board.copy(data = board, loading = false, trouble = null, column = column))
    }

    override fun column(id: String) {
        ui = ui.copy(board = ui.board.copy(column = id))
    }

    override fun openCard(id: String) {
        val board = ui.board.id ?: return
        ui = ui.copy(card = CardUi(board, id, loading = true))
        ask({ Link.ask(store, "workspace", "card", JSONObject().put("board", board).put("card", id)) }, ::tookCard) { e ->
            ui = ui.copy(card = ui.card?.copy(loading = false, trouble = troubleOf(store, e)))
        }
    }

    private fun tookCard(answer: JSONObject?) {
        answer?.optJSONObject("board")?.let { b -> ui.board.id?.let { tookBoard(JSONObject().put("board", b), it) } }
        val card = answer?.optJSONObject("card")?.let(::cardViewOf) ?: run {
            ui = ui.copy(card = ui.card?.copy(loading = false, busy = null))
            return
        }
        val now = ui.card ?: return
        if (now.id == card.line.id) ui = ui.copy(card = now.copy(data = card, loading = false, busy = null, trouble = null))
    }

    override fun closeCard() {
        ui = ui.copy(card = null)
    }

    private fun changeCard(busy: String, op: String, args: JSONObject) {
        val c = ui.card ?: return
        ui = ui.copy(card = c.copy(busy = busy, trouble = null))
        ask({ Link.ask(store, "workspace", op, args.put("board", c.board).put("card", c.id)) }, ::tookCard) { e ->
            ui = ui.copy(card = ui.card?.copy(busy = null, trouble = troubleOf(store, e)))
        }
    }

    override fun moveCard(column: String) = changeCard("column", "card-move", JSONObject().put("column", column))

    override fun archiveCard() {
        val c = ui.card ?: return
        val title = c.data?.line?.title ?: "The card"
        ui = ui.copy(card = c.copy(busy = "archive", trouble = null))
        ask({ Link.ask(store, "workspace", "card-archive", JSONObject().put("board", c.board).put("card", c.id)) }, { answer ->
            ui.board.id?.let { tookBoard(answer, it) }
            ui = ui.copy(card = null, note = "“$title” is in the board’s archive for 7 days.")
        }) { e -> ui = ui.copy(card = ui.card?.copy(busy = null, trouble = troubleOf(store, e))) }
    }

    override fun restoreCard(id: String) {
        val board = ui.board.id ?: return
        val title = ui.board.data?.archived?.firstOrNull { it.id == id }?.title ?: "The card"
        ui = ui.copy(board = ui.board.copy(loading = true))
        ask({ Link.ask(store, "workspace", "card-restore", JSONObject().put("board", board).put("card", id)) }, { answer ->
            val column = answer?.optString("column")?.takeIf { it.isNotEmpty() }
            if (column != null) ui = ui.copy(board = ui.board.copy(column = column))
            tookBoard(answer, board)
            ui = ui.copy(board = ui.board.copy(loading = false), sheet = if (ui.board.data?.archived.isNullOrEmpty()) null else ui.sheet, note = "“$title” is back on the board.")
        }) { e -> ui = ui.copy(board = ui.board.copy(loading = false, trouble = troubleOf(store, e))) }
    }

    override fun step(id: String, done: Boolean) = changeCard(id, "card-step", JSONObject().put("item", id).put("done", done))

    override fun ready(id: String, done: Boolean) = changeCard(id, "card-ready", JSONObject().put("item", id).put("done", done))

    override fun commentText(text: String) {
        ui = ui.copy(card = ui.card?.copy(comment = text))
    }

    override fun sendComment() {
        val c = ui.card ?: return
        val words = c.comment.trim()
        if (words.isEmpty()) return
        ui = ui.copy(card = c.copy(comment = ""))
        changeCard("comment", "card-comment", JSONObject().put("opId", opId()).put("text", words))
    }

    // ---- Quick capture ---------------------------------------------------------------------------

    override fun capture(capture: Capture?) {
        ui = ui.copy(capture = capture)
    }

    override fun sendCapture() {
        val c = ui.capture ?: return
        if (c.reading) return
        val words = c.text.trim()
        if (c.onlyCard && c.kind != CaptureKind.Card) return
        val (op, args) = when (c.kind) {
            CaptureKind.Page -> "page-new" to JSONObject().put("title", c.title.trim().ifBlank { words.lineSequence().firstOrNull()?.take(80) ?: "From my phone" }).put("markdown", words).apply {
                c.notebookId?.let { put("notebookId", it) }
                c.chapterId?.let { put("chapterId", it) }
            }
            CaptureKind.Append -> "page-append" to JSONObject().put("id", c.pageId ?: return).put("markdown", words)
            CaptureKind.Card -> "card-new" to JSONObject().put("board", c.boardId ?: return).put("title", c.title.trim().ifBlank { words.lineSequence().firstOrNull()?.take(120) ?: "From my phone" }).put("notes", if (c.title.isBlank()) words.lineSequence().drop(1).joinToString("\n").trim() else words).put("mine", true).apply {
                c.columnId?.let { put("column", it) }
                c.link?.let { put("link", it) }
            }
        }
        if (words.isEmpty() && c.files.isEmpty() && (c.kind == CaptureKind.Append || c.title.isBlank())) return
        if (c.kind == CaptureKind.Card && c.title.isBlank() && words.isEmpty()) args.put("title", c.files.firstOrNull()?.name ?: "From my phone")
        if (c.files.isNotEmpty()) args.put("files", c.files.json())
        args.put("opId", opId())
        ui = ui.copy(capture = c.copy(sending = true, trouble = null))
        val where = when (c.kind) {
            CaptureKind.Page -> "a new page"
            CaptureKind.Append -> "“${ui.home?.pages?.firstOrNull { it.id == c.pageId }?.title ?: "the page"}”"
            CaptureKind.Card -> "a card on “${ui.home?.boards?.firstOrNull { it.id == c.boardId }?.title ?: "the board"}”"
        }
        ask({ Outbox.send(store, "workspace", op, args) }, { answer ->
            ui = ui.copy(capture = null, note = if (answer == null) "Kept on this phone: it goes to $where as soon as LiferOS can be reached." else "Put in $where.")
            if (answer != null) refreshWorkspace()
        }) { e -> ui = ui.copy(capture = ui.capture?.copy(sending = false, trouble = troubleOf(store, e))) }
    }

    override fun noteSeen() {
        ui = ui.copy(note = null)
    }
}
