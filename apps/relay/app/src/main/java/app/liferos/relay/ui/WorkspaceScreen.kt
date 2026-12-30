package app.liferos.relay.ui

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.liferos.relay.Capture
import app.liferos.relay.CaptureKind
import app.liferos.relay.CardLine
import app.liferos.relay.CardUi
import app.liferos.relay.CheckItem
import app.liferos.relay.ComposeKind
import app.liferos.relay.CrmActions
import app.liferos.relay.CrmPlace
import app.liferos.relay.CrmSheet
import app.liferos.relay.CrmUi
import app.liferos.relay.Files
import app.liferos.relay.LinkView
import app.liferos.relay.MailActions
import app.liferos.relay.MailUi
import app.liferos.relay.PageLine
import app.liferos.relay.PageUi
import app.liferos.relay.Picture
import app.liferos.relay.SentFile
import app.liferos.relay.Trouble
import app.liferos.relay.WorkspaceActions
import app.liferos.relay.WorkspaceHome
import app.liferos.relay.WorkspaceUi
import app.liferos.relay.WsScreen
import app.liferos.relay.WsSection
import app.liferos.relay.WsSheet
import app.liferos.relay.WorldCapture
import app.liferos.relay.WorldsActions
import app.liferos.relay.WorldsUi

private fun kindIcon(kind: String): ImageVector = when (kind) {
    "sheet" -> LucideIcons.Sheet
    "slides" -> LucideIcons.Presentation
    else -> LucideIcons.FileText
}

/** What the Workspace tab shows besides pages and boards: the CRM and Mail, as on the computer. */
class WorkspaceParts(
    val pictures: Map<String, Picture>,
    val crm: CrmUi,
    val crmActions: CrmActions,
    val mail: MailUi,
    val mailActions: MailActions,
    /** The CRM or Mail came on screen: asked for when it hasn't been lately. */
    val crmAppeared: () -> Unit,
    val mailAppeared: () -> Unit,
    val worlds: WorldsUi,
    val worldsActions: WorldsActions,
    val worldsAppeared: () -> Unit,
)

/**
 * The Workspace on the phone, in LiferOS's own look: pages (by notebook, searchable, moved between notebooks), boards,
 * the CRM and Mail. A page to read, tick its to-dos, add to (text or pictures), or write as text; a board a column at a
 * time, with its cards to open, move, tick, comment on, put pictures and files on, and archive (and its archive to
 * bring them back); and quick capture into a new page, a page or a card, from + or the share sheet. Pull down to ask
 * LiferOS again.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun WorkspaceScreen(ui: WorkspaceUi, actions: WorkspaceActions, parts: WorkspaceParts) {
    val c = Lifer.colors
    LaunchedEffect(ui.section) {
        when (ui.section) {
            WsSection.Crm -> parts.crmAppeared()
            WsSection.Mail -> parts.mailAppeared()
            WsSection.Worlds -> parts.worldsAppeared()
            else -> Unit
        }
    }
    val refreshing = when (ui.section) {
        WsSection.Crm -> parts.crm.loading && parts.crm.home != null
        WsSection.Mail -> (parts.mail.loading || parts.mail.listLoading) && parts.mail.list != null
        WsSection.Worlds -> (parts.worlds.loading && parts.worlds.home != null) || (parts.worlds.placeLoading && parts.worlds.place != null)
        else -> ui.loading && ui.home != null
    }
    val refresh = when (ui.section) {
        WsSection.Crm -> parts.crmActions::refreshCrm
        WsSection.Mail -> parts.mailActions::refreshMail
        WsSection.Worlds -> parts.worldsActions::refreshWorlds
        else -> actions::refreshWorkspace
    }
    PullToRefreshBox(isRefreshing = refreshing, onRefresh = refresh, modifier = Modifier.fillMaxSize().background(c.background)) {
        when {
            ui.section == WsSection.Crm && parts.crm.place != CrmPlace.Home -> CrmPlaceScreen(parts.crm, parts.crmActions)
            ui.section == WsSection.Mail && parts.mail.reader != null -> MailReader(parts.mail, parts.mailActions)
            ui.section == WsSection.Worlds && parts.worlds.place != null -> WorldPlaceScreen(parts.worlds, parts.worldsActions)
            ui.screen is WsScreen.Page -> PagePane(ui.page, ui.home, actions, parts.pictures)
            ui.screen is WsScreen.Board -> BoardPane(ui, actions)
            else -> Home(ui, actions, parts)
        }
    }
    ui.card?.let { CardSheet(it, actions, parts.pictures) }
    ui.capture?.let { CaptureSheet(it, ui.home, actions) }
    ui.sheet?.let { WsSheetView(it, ui, actions) }
    if (ui.section == WsSection.Crm) CrmSheets(parts.crm, parts.crmActions)
    if (ui.section == WsSection.Mail) parts.mail.compose?.let { ComposeSheet(it, parts.mail, parts.mailActions) }
    if (ui.section == WsSection.Worlds) {
        parts.worlds.capture?.let { WorldCaptureSheet(it, parts.worlds.world, parts.worldsActions) }
        parts.worlds.memo?.let { WorldMemoSheet(it, parts.worldsActions) }
    }
}

@Composable
internal fun Scroll(content: @Composable () -> Unit) {
    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .windowInsetsPadding(WindowInsets.statusBars)
            .padding(horizontal = 16.dp)
            .padding(top = 12.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) { content() }
}

@Composable
internal fun BackRow(label: String, onBack: () -> Unit, trailing: @Composable () -> Unit = {}) {
    val c = Lifer.colors
    Row(verticalAlignment = Alignment.CenterVertically) {
        Row(
            Modifier.clip(CircleShape).clickable(role = Role.Button, onClick = onBack).padding(end = 10.dp, top = 6.dp, bottom = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(LucideIcons.ChevronLeft, null, tint = if (c.dark) c.accentStrong else c.accent, modifier = Modifier.size(22.dp))
            Text(label, style = Lifer.type.body, color = if (c.dark) c.accentStrong else c.accent)
        }
        Spacer(Modifier.weight(1f))
        trailing()
    }
}

@Composable
internal fun RoundButton(icon: ImageVector, description: String, onClick: () -> Unit) {
    val c = Lifer.colors
    Box(
        Modifier.size(40.dp).clip(CircleShape).background(c.fill).clickable(role = Role.Button, onClick = onClick).semantics { contentDescription = description },
        contentAlignment = Alignment.Center,
    ) {
        Icon(icon, null, tint = if (c.dark) c.accentStrong else c.accent, modifier = Modifier.size(20.dp))
    }
}

@Composable
internal fun TroubleLine(trouble: Trouble?, retry: () -> Unit) {
    trouble ?: return
    Banner(if (trouble.kind == Trouble.Kind.Unreachable) LucideIcons.WifiOff else LucideIcons.CircleAlert, trouble.text, Lifer.colors.amber, "Try again", retry)
}

// ---- Home --------------------------------------------------------------------------------------------

@Composable
private fun Home(ui: WorkspaceUi, actions: WorkspaceActions, parts: WorkspaceParts) {
    val c = Lifer.colors
    val home = ui.home
    Scroll {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("Workspace", style = Lifer.type.largeTitle, color = c.label)
                Text("Your pages, boards, CRM, mail and worlds", style = Lifer.type.subhead, color = c.muted)
            }
            when (ui.section) {
                WsSection.Crm -> parts.crm.shownSpace?.takeIf { it.canEdit }?.let { space ->
                    RoundButton(LucideIcons.UserPlus, "Add someone to your CRM") { parts.crmActions.crmSheet(CrmSheet.NewRecord(space.id, if (space.kind == "jobs") "application" else "lead")) }
                }
                WsSection.Mail -> if (!parts.mail.home?.mailboxes.isNullOrEmpty()) RoundButton(LucideIcons.Pencil, "Write an email") { parts.mailActions.write(ComposeKind.New) }
                WsSection.Worlds -> Unit
                else -> RoundButton(LucideIcons.Plus, "Put something in your Workspace") { actions.capture(Capture(kind = if (ui.section == WsSection.Boards) CaptureKind.Card else CaptureKind.Page, boardId = home?.boards?.firstOrNull()?.id)) }
            }
        }
        Segmented(listOf(WsSection.Pages to "Pages", WsSection.Boards to "Boards", WsSection.Crm to "CRM", WsSection.Mail to "Mail", WsSection.Worlds to "Worlds"), ui.section, actions::section)
        when (ui.section) {
            WsSection.Crm -> {
                CrmHomePane(parts.crm, parts.crmActions)
                return@Scroll
            }
            WsSection.Mail -> {
                MailHomePane(parts.mail, parts.mailActions)
                return@Scroll
            }
            WsSection.Worlds -> {
                WorldsHomePane(parts.worlds, parts.worldsActions)
                return@Scroll
            }
            else -> Unit
        }
        TroubleLine(ui.trouble, actions::refreshWorkspace)
        ui.note?.let { Banner(LucideIcons.CircleCheck, it, c.green, "OK", actions::noteSeen) }
        SearchField(ui.query, actions::query, "Search pages and boards")
        if (home == null) {
            LiferCard { Text(if (ui.loading) "Asking LiferOS on your computer…" else "Your pages and boards show here once LiferOS on your computer answers. Pull down to ask again.", style = Lifer.type.subhead, color = c.muted) }
            return@Scroll
        }
        if (ui.section == WsSection.Pages) Pages(home, ui, actions) else Boards(home, ui, actions)
    }
}

@Composable
internal fun SearchField(query: String, onQuery: (String) -> Unit, description: String) {
    val c = Lifer.colors
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(c.fill).padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(LucideIcons.Search, null, tint = c.muted, modifier = Modifier.size(18.dp))
        Spacer(Modifier.width(8.dp))
        Box(Modifier.weight(1f)) {
            if (query.isEmpty()) Text("Search", style = Lifer.type.body, color = c.muted)
            BasicTextField(query, onQuery, singleLine = true, textStyle = Lifer.type.body.copy(color = c.label), cursorBrush = SolidColor(c.accent), modifier = Modifier.fillMaxWidth().semantics { contentDescription = description })
        }
        if (query.isNotEmpty()) Icon(LucideIcons.X, "Clear", tint = c.muted, modifier = Modifier.size(18.dp).clip(CircleShape).clickable { onQuery("") })
    }
}

private fun matches(query: String, vararg texts: String) = query.isBlank() || texts.any { it.contains(query.trim(), ignoreCase = true) }

@Composable
private fun Pages(home: WorkspaceHome, ui: WorkspaceUi, actions: WorkspaceActions) {
    val c = Lifer.colors
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        ChoiceChip("All", ui.notebook == null, { actions.notebook(null) })
        for (n in home.notebooks) ChoiceChip("${n.icon} ${n.name}".trim(), ui.notebook == n.id, { actions.notebook(n.id) })
        if (home.pages.any { it.notebookId == null || home.notebooks.none { n -> n.id == it.notebookId } }) ChoiceChip("Unfiled", ui.notebook == "unfiled", { actions.notebook("unfiled") })
        ChoiceChip("+ New notebook", false, { actions.sheet(WsSheet.NewNotebook()) })
    }
    // A notebook's chapters: the whole notebook, one chapter, or the pages in none.
    val chosen = home.notebooks.firstOrNull { it.id == ui.notebook }
    if (chosen != null) {
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (chosen.chapters.isNotEmpty()) {
                ChoiceChip("Everything", ui.chapter == null, { actions.chapter(null) })
                for (ch in chosen.chapters) ChoiceChip("📁 ${ch.name}", ui.chapter == ch.id, { actions.chapter(ch.id) })
                ChoiceChip("No chapter", ui.chapter == "loose", { actions.chapter("loose") })
            }
            ChoiceChip("+ New chapter", false, { actions.sheet(WsSheet.NewChapter(chosen.id)) })
        }
    }
    val pages = home.pages.filter { p ->
        val inNotebook = when (ui.notebook) {
            null -> true
            "unfiled" -> p.notebookId == null || home.notebooks.none { it.id == p.notebookId }
            else -> p.notebookId == ui.notebook
        }
        val inChapter = when (ui.chapter) {
            null -> true
            "loose" -> chosen?.chapters?.none { it.id == p.chapterId } != false
            else -> p.chapterId == ui.chapter
        }
        inNotebook && inChapter && matches(ui.query, p.title, p.excerpt)
    }
    if (pages.isEmpty()) {
        LiferCard { Text(if (ui.query.isNotBlank()) "No page has “${ui.query.trim()}”." else "No pages here yet. + puts one in.", style = Lifer.type.subhead, color = c.muted) }
        return
    }
    LiferCard(padding = androidx.compose.foundation.layout.PaddingValues(horizontal = 16.dp, vertical = 6.dp)) {
        Column {
            pages.forEachIndexed { i, p ->
                if (i > 0) Hairline(Modifier.padding(start = 44.dp))
                PageRow(p, home) { actions.openPage(p.id) }
            }
        }
    }
}

@Composable
private fun PageRow(p: PageLine, home: WorkspaceHome, onOpen: () -> Unit) {
    val c = Lifer.colors
    val notebook = home.notebooks.firstOrNull { it.id == p.notebookId }
    Row(
        Modifier.fillMaxWidth().heightIn(min = 60.dp).clickable(role = Role.Button, onClick = onOpen).padding(vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(32.dp), contentAlignment = Alignment.Center) {
            if (p.icon.isNotBlank()) Text(p.icon, style = Lifer.type.headline) else Icon(kindIcon(p.kind), null, tint = c.accent, modifier = Modifier.size(20.dp))
        }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(p.title, style = Lifer.type.body, fontWeight = FontWeight.SemiBold, color = c.label, maxLines = 1, overflow = TextOverflow.Ellipsis)
            val chapter = notebook?.chapters?.firstOrNull { it.id == p.chapterId }
            val line = listOfNotNull(p.excerpt.takeIf { it.isNotBlank() }, notebook?.name?.takeIf { p.excerpt.isBlank() }?.let { n -> if (chapter != null) "$n › ${chapter.name}" else n }).firstOrNull()
                ?: when (p.kind) { "sheet" -> "A sheet"; "slides" -> "Slides"; else -> "Empty" }
            Text(line, style = Lifer.type.footnote, color = c.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
            p.sharedBy?.let { Text("Shared by $it${if (!p.canEdit) " · view only" else ""}", style = Lifer.type.caption, color = c.muted) }
        }
        Icon(LucideIcons.ChevronRight, null, tint = c.muted, modifier = Modifier.size(16.dp))
    }
}

@Composable
private fun Boards(home: WorkspaceHome, ui: WorkspaceUi, actions: WorkspaceActions) {
    val c = Lifer.colors
    val boards = home.boards.filter { matches(ui.query, it.title, it.subtitle) }
    SecondaryButton("New board", onClick = { actions.sheet(WsSheet.NewBoard()) }, icon = LucideIcons.Plus, modifier = Modifier.fillMaxWidth())
    if (boards.isEmpty()) {
        LiferCard { Text("No boards here.", style = Lifer.type.subhead, color = c.muted) }
        return
    }
    for (b in boards) {
        LiferCard(onClick = { actions.openBoard(b.id) }) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconTile(LucideIcons.SquareKanban, c.accent)
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text(b.title, style = Lifer.type.headline, color = c.label)
                    Text(listOfNotNull(b.subtitle.takeIf { it.isNotBlank() }, "${b.cards} ${if (b.cards == 1) "card" else "cards"}", if (b.mine > 0) "${b.mine} for you" else null).joinToString(" · "), style = Lifer.type.footnote, color = c.muted, maxLines = 2)
                }
                Icon(LucideIcons.ChevronRight, null, tint = c.muted, modifier = Modifier.size(16.dp))
            }
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                for (col in b.columns) {
                    Text("${col.emoji} ${col.title} ${col.cards}".trim(), style = Lifer.type.caption, color = c.secondary, modifier = Modifier.clip(CircleShape).background(c.fill).padding(horizontal = 10.dp, vertical = 5.dp))
                }
            }
        }
    }
}

// ---- A page ------------------------------------------------------------------------------------------

@Composable
private fun PagePane(page: PageUi, home: WorkspaceHome?, actions: WorkspaceActions, pictures: Map<String, Picture>) {
    val c = Lifer.colors
    val data = page.data
    val addPictures = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(10)) { uris -> actions.addPicturesToPage(uris) }
    Column(Modifier.fillMaxSize()) {
        Box(Modifier.weight(1f)) {
            Scroll {
                BackRow("Workspace", actions::back) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        // Your own pages move between notebooks; one shared with you stays under who shared it.
                        if (data != null && data.line.sharedBy == null && !page.editing) RoundButton(LucideIcons.FolderInput, "Move to a notebook") { actions.sheet(WsSheet.MovePage) }
                        if (data != null && data.markdown != null && data.line.canEdit && !page.editing) RoundButton(LucideIcons.Pencil, "Write this page as text", actions::startEdit)
                    }
                }
                TroubleLine(page.trouble) { page.id?.let(actions::openPage) }
                if (data == null) {
                    LiferCard { Text(if (page.loading) "Opening the page…" else "This page couldn’t be opened.", style = Lifer.type.subhead, color = c.muted) }
                    return@Scroll
                }
                val notebook = home?.notebooks?.firstOrNull { it.id == data.line.notebookId }
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        if (data.line.icon.isNotBlank()) {
                            Text(data.line.icon, style = Lifer.type.title)
                            Spacer(Modifier.width(8.dp))
                        }
                        Text(data.line.title, style = Lifer.type.largeTitle.copy(fontSize = Lifer.type.title.fontSize, lineHeight = Lifer.type.title.lineHeight), color = c.label)
                    }
                    Text(listOfNotNull(notebook?.let { n -> "${n.icon} ${n.name}".trim() + (n.chapters.firstOrNull { it.id == data.line.chapterId }?.let { " › ${it.name}" } ?: "") }, data.line.sharedBy?.let { "Shared by $it" }, if (!data.line.canEdit) "View only" else null).joinToString(" · ").ifBlank { "Unfiled" }, style = Lifer.type.footnote, color = c.muted)
                }
                if (page.waiting) Banner(LucideIcons.Clock, "What you added is kept on this phone until LiferOS can be reached.", c.amber)
                when {
                    page.editing -> Editor(page, actions)
                    data.markdown != null -> LiferCard {
                        MarkdownPage(data.markdown, if (data.line.canEdit) actions::todo else null, page.busyTodo) { alt, src ->
                            val key = if (src.startsWith("picture:")) "page:${data.line.id}:$src" else "web:$src"
                            LaunchedEffect(key) { actions.loadPicture(src) }
                            PictureView(pictures[key], alt)
                        }
                    }
                    data.rows.isNotEmpty() -> SheetView(data.rows)
                    data.slides.isNotEmpty() -> SlidesView(data.slides)
                    else -> LiferCard { Text("This page is empty.", style = Lifer.type.subhead, color = c.muted) }
                }
            }
        }
        if (data != null && data.markdown != null && data.line.canEdit && !page.editing) {
            Composer(page.adding, "Add to this page", page.saving, actions::addingText, actions::addToPage) {
                addPictures.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
            }
        }
    }
}

/** A picture LiferOS sent (a page's, a card's), drawn when it's come; what it is while it comes, or if it can't. */
@Composable
internal fun PictureView(picture: Picture?, alt: String, modifier: Modifier = Modifier.fillMaxWidth()) {
    val c = Lifer.colors
    when (picture) {
        is Picture.Ready -> picture.bitmap?.let {
            Image(it, alt, contentScale = ContentScale.Fit, modifier = modifier.clip(RoundedCornerShape(10.dp)))
        } ?: PicturePlace(LucideIcons.ImageOff, "“$alt” can’t be shown on this phone.")
        is Picture.Failed -> PicturePlace(LucideIcons.ImageOff, picture.text)
        else -> PicturePlace(LucideIcons.Image, "Getting the picture…")
    }
}

@Composable
private fun PicturePlace(icon: ImageVector, words: String) {
    val c = Lifer.colors
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(c.fill).padding(horizontal = 12.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icon, null, tint = c.muted, modifier = Modifier.size(18.dp))
        Spacer(Modifier.width(10.dp))
        Text(words, style = Lifer.type.footnote, color = c.muted)
    }
}

@Composable
private fun Editor(page: PageUi, actions: WorkspaceActions) {
    val c = Lifer.colors
    page.conflict?.let { theirs ->
        LiferCard {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(LucideIcons.CircleAlert, null, tint = c.amber, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(10.dp))
                Text("This page changed on your computer while you wrote here. Which should it keep?", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.label)
            }
            Text("On your computer: “${(theirs.markdown ?: "").trim().take(160)}…”", style = Lifer.type.footnote, color = c.muted)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                PrimaryButton("Keep this phone’s", onClick = actions::keepMinePage)
                SecondaryButton("Keep the computer’s", onClick = actions::useComputersPage)
            }
        }
    }
    LiferCard {
        Text("Written as text: # for headings, - for lists, - [ ] for to-dos, **bold**. Pictures stay where they are. The page as it was goes into Version History.", style = Lifer.type.caption, color = c.muted)
        BasicTextField(
            page.draft,
            actions::editText,
            textStyle = Lifer.type.body.copy(color = c.label),
            cursorBrush = SolidColor(c.accent),
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
            modifier = Modifier.fillMaxWidth().heightIn(min = 320.dp).semantics { contentDescription = "The page, as text" },
        )
    }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        PrimaryButton(if (page.saving) "Saving…" else "Save", onClick = actions::saveEdit, enabled = !page.saving && page.conflict == null)
        SecondaryButton("Cancel", onClick = actions::cancelEdit)
    }
}

@Composable
private fun SheetView(rows: List<List<String>>) {
    val c = Lifer.colors
    LiferCard(padding = androidx.compose.foundation.layout.PaddingValues(0.dp)) {
        Box(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState())) {
            Column {
                rows.forEachIndexed { r, row ->
                    Row(Modifier.background(if (r == 0) c.fill else Color.Transparent)) {
                        Text("${r + 1}", style = Lifer.type.caption, color = c.muted, modifier = Modifier.width(36.dp).padding(vertical = 8.dp, horizontal = 8.dp))
                        for (cell in row) Text(cell, style = Lifer.type.footnote, color = c.label, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.width(110.dp).padding(horizontal = 8.dp, vertical = 8.dp))
                    }
                    if (r < rows.size - 1) Hairline()
                }
            }
        }
    }
}

@Composable
private fun SlidesView(slides: List<List<String>>) {
    val c = Lifer.colors
    slides.forEachIndexed { i, texts ->
        LiferCard {
            Text("Slide ${i + 1}", style = Lifer.type.caption, color = c.muted)
            texts.forEachIndexed { j, t -> Text(t, style = if (j == 0) Lifer.type.headline else Lifer.type.body, color = c.label) }
        }
    }
}

/** A line to write in, with Send: adding to a page, a comment on a card or a record. `onAttach`: pictures with it. */
@Composable
internal fun Composer(value: String, placeholder: String, busy: Boolean, onChange: (String) -> Unit, onSend: () -> Unit, onAttach: (() -> Unit)? = null) {
    val c = Lifer.colors
    Column(Modifier.fillMaxWidth().background(c.card.copy(alpha = 0.96f)).imePadding()) {
        Hairline()
        Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp), verticalAlignment = Alignment.Bottom) {
            if (onAttach != null) {
                Box(
                    Modifier.size(42.dp).clip(CircleShape).clickable(enabled = !busy, role = Role.Button, onClick = onAttach).semantics { contentDescription = "Add pictures" },
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(LucideIcons.Image, null, tint = if (c.dark) c.accentStrong else c.accent, modifier = Modifier.size(20.dp))
                }
                Spacer(Modifier.width(4.dp))
            }
            Box(Modifier.weight(1f).clip(RoundedCornerShape(18.dp)).background(c.fill).padding(horizontal = 14.dp, vertical = 10.dp)) {
                if (value.isEmpty()) Text(placeholder, style = Lifer.type.body, color = c.muted)
                BasicTextField(value, onChange, textStyle = Lifer.type.body.copy(color = c.label), cursorBrush = SolidColor(c.accent), maxLines = 6, keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences), modifier = Modifier.fillMaxWidth().semantics { contentDescription = placeholder })
            }
            Spacer(Modifier.width(8.dp))
            Box(
                Modifier.size(42.dp).clip(CircleShape).background(if (value.isNotBlank() && !busy) c.accent else c.fill).clickable(enabled = value.isNotBlank() && !busy, role = Role.Button, onClick = onSend).semantics { contentDescription = "Send" },
                contentAlignment = Alignment.Center,
            ) {
                Icon(LucideIcons.Send, null, tint = if (value.isNotBlank() && !busy) Color.White else c.muted, modifier = Modifier.size(18.dp))
            }
        }
    }
}

// ---- A board -----------------------------------------------------------------------------------------

@Composable
private fun BoardPane(ui: WorkspaceUi, actions: WorkspaceActions) {
    val c = Lifer.colors
    val b = ui.board
    val data = b.data
    Scroll {
        BackRow("Workspace", actions::back) {
            if (data?.canEdit == true) RoundButton(LucideIcons.Plus, "A new card") { actions.capture(Capture(kind = CaptureKind.Card, boardId = data.id, columnId = b.column)) }
        }
        TroubleLine(b.trouble) { b.id?.let(actions::openBoard) }
        if (data == null) {
            LiferCard { Text(if (b.loading) "Opening the board…" else "This board couldn’t be opened.", style = Lifer.type.subhead, color = c.muted) }
            return@Scroll
        }
        Column {
            Text(data.title, style = Lifer.type.largeTitle.copy(fontSize = Lifer.type.title.fontSize, lineHeight = Lifer.type.title.lineHeight), color = c.label)
            if (data.subtitle.isNotBlank()) Text(data.subtitle, style = Lifer.type.footnote, color = c.muted)
        }
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for (col in data.columns) ChoiceChip("${col.emoji} ${col.title} · ${col.cards.size}".trim(), b.column == col.id, { actions.column(col.id) })
        }
        val column = data.columns.firstOrNull { it.id == b.column } ?: data.columns.firstOrNull()
        if (column == null) return@Scroll
        if (column.wipLimit != null && column.cards.size > column.wipLimit) Banner(LucideIcons.CircleAlert, "${column.title} holds ${column.cards.size} cards, over its limit of ${column.wipLimit}.", c.amber)
        if (column.readyCheck) Text("Cards leave ${column.title} once their Definition of Ready is ticked off.", style = Lifer.type.caption, color = c.muted)
        if (column.cards.isEmpty()) LiferCard { Text("No cards in ${column.title}.", style = Lifer.type.subhead, color = c.muted) }
        for (card in column.cards) CardRow(card) { actions.openCard(card.id) }
        if (data.archived.isNotEmpty()) {
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).clickable(role = Role.Button) { actions.sheet(WsSheet.Archive) }.padding(vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(LucideIcons.Archive, null, tint = c.muted, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(10.dp))
                Text("Archive · ${data.archived.size}", style = Lifer.type.subhead, color = c.secondary, modifier = Modifier.weight(1f))
                Icon(LucideIcons.ChevronRight, null, tint = c.muted, modifier = Modifier.size(16.dp))
            }
        }
    }
}

/** "Due tomorrow, 17:00", in the phone's own words. */
private fun dueWords(due: String, time: String?): String {
    val today = java.time.LocalDate.now().toString()
    val tomorrow = java.time.LocalDate.now().plusDays(1).toString()
    val day = when (due) {
        today -> "today"
        tomorrow -> "tomorrow"
        else -> dayWords(due, today)
    }
    return "Due $day${time?.let { ", $it" } ?: ""}"
}

private fun priorityColor(p: String, c: LiferColors) = when (p) {
    "high" -> c.red
    "low" -> c.green
    else -> c.amber
}

@Composable
private fun CardRow(card: CardLine, onOpen: () -> Unit) {
    val c = Lifer.colors
    LiferCard(onClick = onOpen, padding = androidx.compose.foundation.layout.PaddingValues(14.dp)) {
        Row(verticalAlignment = Alignment.Top) {
            Box(Modifier.padding(top = 6.dp).size(8.dp).clip(CircleShape).background(priorityColor(card.priority, c)))
            Spacer(Modifier.width(10.dp))
            Text(card.title, style = Lifer.type.body, fontWeight = FontWeight.SemiBold, color = c.label, modifier = Modifier.weight(1f))
            if (card.people.isNotEmpty()) Row(horizontalArrangement = Arrangement.spacedBy((-6).dp)) { for (p in card.people.take(3)) PersonDot(p.avatar, p.color) }
        }
        val bits = listOfNotNull(
            card.due?.let { dueWords(it, card.dueTime) },
            if (card.stepsTotal > 0) "${card.stepsDone} of ${card.stepsTotal} steps" else null,
            if (card.comments > 0) "${card.comments} ${if (card.comments == 1) "comment" else "comments"}" else null,
        )
        if (card.tags.isNotEmpty()) {
            Row(Modifier.horizontalScroll(rememberScrollState()).padding(start = 18.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                for (t in card.tags) Text(t, style = Lifer.type.caption, color = c.secondary, modifier = Modifier.clip(CircleShape).background(c.fill).padding(horizontal = 8.dp, vertical = 3.dp))
            }
        }
        if (bits.isNotEmpty()) Text(bits.joinToString(" · "), style = Lifer.type.footnote, color = c.muted, modifier = Modifier.padding(start = 18.dp))
    }
}

/** A person on a card: their avatar on their colour (LiferOS's person colours). */
@Composable
private fun PersonDot(avatar: String, color: String) {
    val (a, b) = when (color) {
        "emerald" -> Color(0xFF4CD964) to Color(0xFF248A3D)
        "amber" -> Color(0xFFFFB340) to Color(0xFFC25700)
        "rose" -> Color(0xFFFF6482) to Color(0xFFD30F45)
        "cyan" -> Color(0xFF5AC8FA) to Color(0xFF0071A4)
        "violet" -> Color(0xFFDA8FFF) to Color(0xFF8944AB)
        "teal" -> Color(0xFF59ADC4) to Color(0xFF00828B)
        else -> Color(0xFF7D7AFF) to Color(0xFF4B49C7)
    }
    Avatar(avatar, a, b, size = 24.dp, modifier = Modifier.border(BorderStroke(2.dp, Lifer.colors.card), CircleShape))
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CardSheet(card: CardUi, actions: WorkspaceActions, pictures: Map<String, Picture>) {
    val c = Lifer.colors
    val uri = LocalUriHandler.current
    val attach = rememberLauncherForActivityResult(ActivityResultContracts.GetMultipleContents()) { uris -> actions.attachToCard(uris) }
    ModalBottomSheet(onDismissRequest = actions::closeCard, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = c.card) {
        Column(Modifier.fillMaxWidth().imePadding()) {
            Column(
                Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState()).padding(horizontal = 20.dp).padding(bottom = 12.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                val d = card.data
                card.trouble?.let { Banner(LucideIcons.CircleAlert, it.text, c.amber) }
                if (d == null) {
                    Text(if (card.loading) "Opening the card…" else "This card couldn’t be opened.", style = Lifer.type.subhead, color = c.muted)
                    return@Column
                }
                Column {
                    Text(d.boardTitle, style = Lifer.type.caption, color = c.muted)
                    Text(d.line.title, style = Lifer.type.title, color = c.label)
                    val who = d.line.people.joinToString(", ") { it.name }
                    val line = listOfNotNull(who.takeIf { it.isNotBlank() }?.let { "For $it" }, d.line.due?.let { dueWords(it, d.line.dueTime) }).joinToString(" · ")
                    if (line.isNotBlank()) Text(line, style = Lifer.type.footnote, color = c.muted)
                }
                if (d.canEdit) {
                    Text("Column", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.label)
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        d.columns.forEachIndexed { i, col ->
                            val id = d.columnIds[i]
                            ChoiceChip("${col.emoji} ${col.title}".trim(), id == d.column, { if (id != d.column && card.busy == null) actions.moveCard(id) })
                        }
                    }
                }
                if (d.notes.isNotBlank()) Text(inline(d.notes), style = Lifer.type.body)
                if (d.steps.isNotEmpty()) Checklist("Steps", d.steps, card.busy, d.canEdit, actions::step)
                if (d.ready.isNotEmpty()) Checklist("Definition of Ready", d.ready, card.busy, d.canEdit, actions::ready)
                if (d.links.isNotEmpty()) {
                    Text("Links and files", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.label)
                    // Pictures kept on the card are drawn; files open in the phone's own apps; links open.
                    for (l in d.links.filter { it.kept && it.kind == "picture" }) {
                        val key = "card:${card.board}:${card.id}:${l.id}"
                        LaunchedEffect(key) { actions.cardFile(l, open = false) }
                        Box(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).clickable(role = Role.Button) { actions.cardFile(l, open = true) }) {
                            PictureView(pictures[key], l.title)
                        }
                    }
                    for (l in d.links.filterNot { it.kept && it.kind == "picture" }) LinkRow(l, card.busy, pictures["card:${card.board}:${card.id}:${l.id}"]) {
                        if (l.kept) actions.cardFile(l, open = true) else runCatching { uri.openUri(l.url) }
                    }
                }
                if (d.canEdit) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        SecondaryButton(if (card.busy == "files") "Adding…" else "Add a picture or file", onClick = { attach.launch("*/*") }, enabled = card.busy == null, icon = LucideIcons.Paperclip)
                        SecondaryButton(if (card.busy == "archive") "Archiving…" else "Archive", onClick = actions::archiveCard, enabled = card.busy == null, icon = LucideIcons.Archive)
                    }
                }
                Text(if (d.thread.isEmpty()) "No comments yet" else "Comments", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.label)
                for (m in d.thread) {
                    Row(verticalAlignment = Alignment.Top) {
                        Avatar(m.avatar.ifBlank { m.author.take(1) }, c.accent, c.accentStrong, size = 28.dp)
                        Spacer(Modifier.width(10.dp))
                        Column(Modifier.weight(1f)) {
                            Text(m.author, style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.label)
                            Text(m.text, style = Lifer.type.subhead, color = c.label)
                        }
                    }
                }
            }
            if (card.data != null) Composer(card.comment, "Write a comment", card.busy == "comment", actions::commentText, actions::sendComment)
        }
    }
}

/** A card's link or kept file: what it is, and opening it. */
@Composable
private fun LinkRow(l: LinkView, busy: String?, got: Picture?, onOpen: () -> Unit) {
    val c = Lifer.colors
    Row(
        Modifier.fillMaxWidth().heightIn(min = 44.dp).clip(RoundedCornerShape(10.dp)).clickable(role = Role.Button, onClick = onOpen).padding(vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(if (l.kept) LucideIcons.File else LucideIcons.Link, null, tint = c.accent, modifier = Modifier.size(16.dp))
        Spacer(Modifier.width(8.dp))
        Column(Modifier.weight(1f)) {
            Text(l.title, style = Lifer.type.subhead, color = c.accent, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (l.kept) Text(if (got == Picture.Loading) "Getting it…" else (got as? Picture.Failed)?.text ?: "Kept on the card · ${Files.sizeWords(l.size)}", style = Lifer.type.caption, color = c.muted)
        }
    }
}

@Composable
private fun Checklist(title: String, items: List<CheckItem>, busy: String?, enabled: Boolean, onTick: (String, Boolean) -> Unit) {
    val c = Lifer.colors
    val done = items.count { it.done }
    Text("$title · $done of ${items.size}", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.label)
    Column {
        for (item in items) {
            Row(
                Modifier.fillMaxWidth().heightIn(min = 44.dp).clip(RoundedCornerShape(10.dp)).clickable(enabled = enabled && busy != item.id, role = Role.Checkbox) { onTick(item.id, !item.done) }.padding(vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    Modifier.size(22.dp).clip(RoundedCornerShape(6.dp)).background(if (item.done) c.accent else Color.Transparent).border(BorderStroke(2.dp, if (item.done) c.accent else c.muted.copy(alpha = 0.6f)), RoundedCornerShape(6.dp)),
                    contentAlignment = Alignment.Center,
                ) {
                    if (item.done) Icon(LucideIcons.Check, null, tint = Color.White, modifier = Modifier.size(14.dp))
                }
                Spacer(Modifier.width(12.dp))
                Text(item.text, style = Lifer.type.subhead, color = if (item.done) c.muted else c.label, modifier = Modifier.weight(1f))
                if (busy == item.id) Text("Saving…", style = Lifer.type.caption, color = c.muted)
            }
        }
    }
}

// ---- Quick capture -----------------------------------------------------------------------------------

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CaptureSheet(capture: Capture, home: WorkspaceHome?, actions: WorkspaceActions) {
    val c = Lifer.colors
    val pick = rememberLauncherForActivityResult(ActivityResultContracts.GetMultipleContents()) { uris -> actions.captureFiles(uris) }
    ModalBottomSheet(onDismissRequest = { actions.capture(null) }, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = c.card) {
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).imePadding().windowInsetsPadding(WindowInsets.navigationBars).padding(horizontal = 20.dp).padding(bottom = 20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text("Put in your Workspace", style = Lifer.type.title, color = c.label)
            capture.trouble?.let { Banner(LucideIcons.CircleAlert, it.text, c.amber) }
            Segmented(listOf(CaptureKind.Page to "New page", CaptureKind.Append to "Add to a page", CaptureKind.Card to "New card"), capture.kind, { kind ->
                if (capture.onlyCard && kind != CaptureKind.Card) return@Segmented
                actions.capture(capture.copy(kind = kind, boardId = capture.boardId ?: home?.boards?.firstOrNull()?.id, pageId = capture.pageId ?: home?.pages?.firstOrNull { it.canEdit && it.kind == "doc" }?.id))
            })
            if (capture.onlyCard) Text("Pages keep pictures, so files go on a card (1 MB each at most).", style = Lifer.type.caption, color = c.muted)
            CaptureFiles(capture, actions) { pick.launch("*/*") }
            val field = OutlinedTextFieldDefaults.colors(focusedBorderColor = c.accent, focusedLabelColor = c.accent, cursorColor = c.accent)
            if (capture.kind != CaptureKind.Append) {
                OutlinedTextField(capture.title, { actions.capture(capture.copy(title = it)) }, label = { Text(if (capture.kind == CaptureKind.Card) "The card’s title" else "Title") }, singleLine = true, shape = RoundedCornerShape(12.dp), colors = field, modifier = Modifier.fillMaxWidth())
            }
            OutlinedTextField(capture.text, { actions.capture(capture.copy(text = it)) }, label = { Text(if (capture.kind == CaptureKind.Card) "Notes" else "Text") }, minLines = 4, shape = RoundedCornerShape(12.dp), colors = field, keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences), modifier = Modifier.fillMaxWidth())
            when (capture.kind) {
                CaptureKind.Page -> if (!home?.notebooks.isNullOrEmpty()) {
                    Text("Notebook", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.label)
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        ChoiceChip("None", capture.notebookId == null, { actions.capture(capture.copy(notebookId = null)) })
                        for (n in home!!.notebooks) ChoiceChip("${n.icon} ${n.name}".trim(), capture.notebookId == n.id, { actions.capture(capture.copy(notebookId = n.id, chapterId = null)) })
                    }
                    // In a notebook with chapters, one of them.
                    val chapters = home.notebooks.firstOrNull { it.id == capture.notebookId }?.chapters.orEmpty()
                    if (chapters.isNotEmpty()) {
                        Text("Chapter", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.label)
                        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            ChoiceChip("None", capture.chapterId == null, { actions.capture(capture.copy(chapterId = null)) })
                            for (ch in chapters) ChoiceChip("📁 ${ch.name}", capture.chapterId == ch.id, { actions.capture(capture.copy(chapterId = ch.id)) })
                        }
                    }
                }
                CaptureKind.Append -> {
                    Text("Which page", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.label)
                    val pages = home?.pages?.filter { it.canEdit && it.kind == "doc" }.orEmpty().take(30)
                    Column {
                        for (p in pages) {
                            Row(
                                Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(if (capture.pageId == p.id) c.accent.copy(alpha = 0.12f) else Color.Transparent).clickable(role = Role.RadioButton) { actions.capture(capture.copy(pageId = p.id)) }.padding(10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text(p.icon.ifBlank { "📄" }, style = Lifer.type.body)
                                Spacer(Modifier.width(10.dp))
                                Text(p.title, style = Lifer.type.subhead, fontWeight = if (capture.pageId == p.id) FontWeight.SemiBold else FontWeight.Normal, color = c.label, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }
                    }
                }
                CaptureKind.Card -> {
                    Text("Board", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.label)
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        for (b in home?.boards.orEmpty()) ChoiceChip(b.title, capture.boardId == b.id, { actions.capture(capture.copy(boardId = b.id, columnId = null)) })
                    }
                    Text("It goes in the board’s first column, for you, unless you add it from a column.", style = Lifer.type.caption, color = c.muted)
                }
            }
            capture.link?.let { Text("With the link: $it", style = Lifer.type.caption, color = c.muted, maxLines = 2, overflow = TextOverflow.Ellipsis) }
            val something = capture.files.isNotEmpty()
            val ready = !capture.reading && when (capture.kind) {
                CaptureKind.Page -> !capture.onlyCard && (capture.text.isNotBlank() || capture.title.isNotBlank() || something)
                CaptureKind.Append -> !capture.onlyCard && (capture.text.isNotBlank() || something) && capture.pageId != null
                CaptureKind.Card -> (capture.title.isNotBlank() || capture.text.isNotBlank() || something) && capture.boardId != null
            }
            PrimaryButton(if (capture.sending) "Putting it in…" else "Put it in", onClick = actions::sendCapture, enabled = ready && !capture.sending, modifier = Modifier.fillMaxWidth(), icon = LucideIcons.ArrowRight)
        }
    }
}

/** What comes with a capture: pictures (small) and files, each with a way to take it off; and adding more. */
@Composable
private fun CaptureFiles(capture: Capture, actions: WorkspaceActions, onAdd: () -> Unit) {
    val c = Lifer.colors
    if (capture.files.isNotEmpty()) {
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            capture.files.forEachIndexed { i, f -> FileChip(f) { actions.dropCaptureFile(i) } }
        }
    }
    if (capture.reading) Text("Getting the pictures ready…", style = Lifer.type.caption, color = c.muted)
    else SecondaryButton(if (capture.files.isEmpty()) "Add pictures or files" else "Add more", onClick = onAdd, icon = LucideIcons.Paperclip)
}

/** A picture or file about to go: a small picture, or its name and size; X takes it off. */
@Composable
internal fun FileChip(f: SentFile, onRemove: () -> Unit) {
    val c = Lifer.colors
    val thumb = remember(f) { if (f.picture) Files.bitmapOf(android.util.Base64.decode(f.data, android.util.Base64.DEFAULT)) else null }
    Box {
        if (thumb != null) {
            Image(thumb, f.name, contentScale = ContentScale.Crop, modifier = Modifier.size(72.dp).clip(RoundedCornerShape(10.dp)))
        } else {
            Column(Modifier.width(132.dp).heightIn(min = 72.dp).clip(RoundedCornerShape(10.dp)).background(c.fill).padding(10.dp)) {
                Icon(LucideIcons.File, null, tint = c.accent, modifier = Modifier.size(18.dp))
                Text(f.name, style = Lifer.type.caption, color = c.label, maxLines = 2, overflow = TextOverflow.Ellipsis)
                Text(Files.sizeWords(f.size.toLong()), style = Lifer.type.caption, color = c.muted)
            }
        }
        Box(
            Modifier.align(Alignment.TopEnd).padding(3.dp).size(24.dp).clip(CircleShape).background(Color.Black.copy(alpha = 0.55f)).clickable(role = Role.Button, onClick = onRemove).semantics { contentDescription = "Take off ${f.name}" },
            contentAlignment = Alignment.Center,
        ) {
            Icon(LucideIcons.X, null, tint = Color.White, modifier = Modifier.size(14.dp))
        }
    }
}

// ---- Small sheets: moving a page, a new notebook or board, the board's archive -----------------------

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun WsSheetView(sheet: WsSheet, ui: WorkspaceUi, actions: WorkspaceActions) {
    val c = Lifer.colors
    ModalBottomSheet(onDismissRequest = { actions.sheet(null) }, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = c.card) {
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).imePadding().windowInsetsPadding(WindowInsets.navigationBars).padding(horizontal = 20.dp).padding(bottom = 20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            val field = OutlinedTextFieldDefaults.colors(focusedBorderColor = c.accent, focusedLabelColor = c.accent, cursorColor = c.accent)
            when (sheet) {
                WsSheet.MovePage -> {
                    val page = ui.page.data?.line
                    Text("Move “${page?.title ?: "the page"}”", style = Lifer.type.title, color = c.label)
                    val here = page?.notebookId?.takeIf { id -> ui.home?.notebooks?.any { it.id == id } == true }
                    val hereChapter = ui.home?.notebooks?.firstOrNull { it.id == here }?.chapters?.firstOrNull { it.id == page?.chapterId }?.id
                    Column {
                        for (n in ui.home?.notebooks.orEmpty()) {
                            MoveRow("${n.icon.ifBlank { "📓" }}  ${n.name}", n.id == here && hereChapter == null) { actions.movePage(n.id) }
                            // A notebook's chapters, a step in, with a way to make one.
                            for (ch in n.chapters) MoveRow("      📁  ${ch.name}", n.id == here && ch.id == hereChapter) { actions.movePage(n.id, ch.id) }
                            if (n.id == here) MoveRow("      + New chapter in ${n.name}", false, LucideIcons.FolderPlus) { actions.sheet(WsSheet.NewChapter(n.id, thenMove = true)) }
                        }
                        MoveRow("Unfiled", here == null, LucideIcons.Folder) { actions.movePage(null) }
                    }
                    SecondaryButton("New notebook", onClick = { actions.sheet(WsSheet.NewNotebook(thenMove = true)) }, icon = LucideIcons.FolderPlus)
                }
                is WsSheet.NewNotebook -> {
                    Text("New notebook", style = Lifer.type.title, color = c.label)
                    sheet.trouble?.let { Banner(LucideIcons.CircleAlert, it.text, c.amber) }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        OutlinedTextField(sheet.icon, { actions.sheet(sheet.copy(icon = it.take(4))) }, label = { Text("Emoji") }, singleLine = true, shape = RoundedCornerShape(12.dp), colors = field, modifier = Modifier.width(96.dp))
                        OutlinedTextField(sheet.name, { actions.sheet(sheet.copy(name = it)) }, label = { Text("Name") }, singleLine = true, shape = RoundedCornerShape(12.dp), colors = field, keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences), modifier = Modifier.weight(1f))
                    }
                    if (sheet.thenMove) Text("The page goes in it.", style = Lifer.type.caption, color = c.muted)
                    PrimaryButton(if (sheet.sending) "Making it…" else "Make it", onClick = actions::createNotebook, enabled = sheet.name.isNotBlank() && !sheet.sending, modifier = Modifier.fillMaxWidth())
                }
                is WsSheet.NewChapter -> {
                    val notebook = ui.home?.notebooks?.firstOrNull { it.id == sheet.notebookId }
                    Text("New chapter in ${notebook?.name ?: "the notebook"}", style = Lifer.type.title, color = c.label)
                    sheet.trouble?.let { Banner(LucideIcons.CircleAlert, it.text, c.amber) }
                    OutlinedTextField(sheet.name, { actions.sheet(sheet.copy(name = it)) }, label = { Text("Name") }, singleLine = true, shape = RoundedCornerShape(12.dp), colors = field, keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences), modifier = Modifier.fillMaxWidth())
                    if (sheet.thenMove) Text("The page goes in it.", style = Lifer.type.caption, color = c.muted)
                    PrimaryButton(if (sheet.sending) "Making it…" else "Make it", onClick = actions::createChapter, enabled = sheet.name.isNotBlank() && !sheet.sending, modifier = Modifier.fillMaxWidth())
                }
                is WsSheet.NewBoard -> {
                    Text("New board", style = Lifer.type.title, color = c.label)
                    sheet.trouble?.let { Banner(LucideIcons.CircleAlert, it.text, c.amber) }
                    OutlinedTextField(sheet.title, { actions.sheet(sheet.copy(title = it)) }, label = { Text("Title") }, singleLine = true, shape = RoundedCornerShape(12.dp), colors = field, keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences), modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(sheet.subtitle, { actions.sheet(sheet.copy(subtitle = it)) }, label = { Text("What it’s for (optional)") }, singleLine = true, shape = RoundedCornerShape(12.dp), colors = field, keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences), modifier = Modifier.fillMaxWidth())
                    Text("It starts with LiferOS’s usual columns, as New board makes it on the computer.", style = Lifer.type.caption, color = c.muted)
                    PrimaryButton(if (sheet.sending) "Making it…" else "Make it", onClick = actions::createBoard, enabled = sheet.title.isNotBlank() && !sheet.sending, modifier = Modifier.fillMaxWidth())
                }
                WsSheet.Archive -> {
                    val board = ui.board.data
                    Text("Archive", style = Lifer.type.title, color = c.label)
                    Text("Archived cards stay here for 7 days.", style = Lifer.type.footnote, color = c.muted)
                    val today = java.time.LocalDate.now().toString()
                    for (a in board?.archived.orEmpty()) {
                        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                            Column(Modifier.weight(1f)) {
                                Text(a.title, style = Lifer.type.body, color = c.label, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                Text(listOfNotNull(a.from.takeIf { it.isNotBlank() }?.let { "From $it" }, a.archivedAt.take(10).takeIf { it.isNotBlank() }?.let { "archived ${dayInLine(it, today)}" }).joinToString(" · "), style = Lifer.type.caption, color = c.muted)
                            }
                            if (board?.canEdit == true) SecondaryButton("Bring back", onClick = { actions.restoreCard(a.id) }, enabled = !ui.board.loading, icon = LucideIcons.ArchiveRestore)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun MoveRow(label: String, here: Boolean, icon: ImageVector? = null, onClick: () -> Unit) {
    val c = Lifer.colors
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp).clip(RoundedCornerShape(10.dp)).background(if (here) c.accent.copy(alpha = 0.12f) else Color.Transparent).clickable(enabled = !here, role = Role.RadioButton, onClick = onClick).padding(horizontal = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) {
            Icon(icon, null, tint = c.muted, modifier = Modifier.size(18.dp))
            Spacer(Modifier.width(10.dp))
        }
        Text(label, style = Lifer.type.body, fontWeight = if (here) FontWeight.SemiBold else FontWeight.Normal, color = c.label, modifier = Modifier.weight(1f))
        if (here) Icon(LucideIcons.Check, "It’s here", tint = c.accent, modifier = Modifier.size(18.dp))
    }
}
