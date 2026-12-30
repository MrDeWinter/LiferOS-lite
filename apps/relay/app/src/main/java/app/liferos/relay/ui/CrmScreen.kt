package app.liferos.relay.ui

import android.content.Intent
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.liferos.relay.CrmActions
import app.liferos.relay.CrmLine
import app.liferos.relay.CrmPlace
import app.liferos.relay.CrmSheet
import app.liferos.relay.CrmTaskView
import app.liferos.relay.CrmUi
import app.liferos.relay.EntryView
import app.liferos.relay.FieldView
import app.liferos.relay.Files
import app.liferos.relay.RecordTab
import app.liferos.relay.RecordUi
import app.liferos.relay.RecordView
import app.liferos.relay.StatusView
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

/*
 * The CRM on the phone, in LiferOS's own look: the person's spaces with each kind of record, their open tasks and what
 * changed lately; a list of one kind, searchable and by stage; and one record: how to reach them (Call, Text, Email,
 * Website), its stage, its activity (with comments), details (changed in place), notes, tasks and files.
 */

/** A stage's colour, as the CRM's own stage colours (light and dark). */
internal fun stageColor(name: String, dark: Boolean): Color = when (name) {
    "blue" -> if (dark) Color(0xFF0A84FF) else Color(0xFF007AFF)
    "indigo" -> if (dark) Color(0xFF5E5CE6) else Color(0xFF5856D6)
    "purple" -> if (dark) Color(0xFFBF5AF2) else Color(0xFFAF52DE)
    "teal" -> if (dark) Color(0xFF40C8E0) else Color(0xFF30B0C7)
    "green" -> if (dark) Color(0xFF30D158) else Color(0xFF34C759)
    "amber" -> if (dark) Color(0xFFFFD60A) else Color(0xFFC79A00)
    "orange" -> if (dark) Color(0xFFFF9F0A) else Color(0xFFFF9500)
    "red" -> if (dark) Color(0xFFFF453A) else Color(0xFFFF3B30)
    "pink" -> if (dark) Color(0xFFFF375F) else Color(0xFFFF2D55)
    else -> if (dark) Color(0xFF98989D) else Color(0xFF8E8E93)
}

private fun typeIcon(type: String): ImageVector = when (type) {
    "lead" -> LucideIcons.User
    "deal" -> LucideIcons.Handshake
    "contact" -> LucideIcons.Users
    "organization" -> LucideIcons.Building
    else -> LucideIcons.Briefcase
}

/** A day in the middle of a line: "yesterday", or "Mon 12 Oct". */
internal fun dayInLine(day: String, today: String): String = dayWords(day, today).let { if (it == "Yesterday" || it == "Today") it.lowercase() else it }

/** "14:05", "Yesterday", "Mon 12 Oct": when something happened, in the phone's own words. */
internal fun whenWords(iso: String): String {
    val at = runCatching { Instant.parse(iso).atZone(ZoneId.systemDefault()) }.getOrNull() ?: return iso.take(10)
    val today = LocalDate.now()
    val day = at.toLocalDate()
    return when {
        day == today -> at.toLocalTime().format(DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT))
        day == today.minusDays(1) -> "Yesterday"
        day.year == today.year -> day.format(DateTimeFormatter.ofPattern("EEE d MMM"))
        else -> day.format(DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM))
    }
}

@Composable
internal fun StatusPill(status: StatusView) {
    val c = Lifer.colors
    val color = stageColor(status.color, c.dark)
    Row(
        Modifier.clip(CircleShape).background(color.copy(alpha = if (c.dark) 0.22f else 0.14f)).padding(horizontal = 9.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(7.dp).clip(CircleShape).background(color))
        Spacer(Modifier.width(6.dp))
        Text(status.label, style = Lifer.type.caption, fontWeight = FontWeight.SemiBold, color = c.label, maxLines = 1)
    }
}

@Composable
private fun Initials(name: String, type: String, size: androidx.compose.ui.unit.Dp = 36.dp) {
    val c = Lifer.colors
    val letters = name.split(' ').filter { it.isNotBlank() }.take(2).joinToString("") { it.take(1).uppercase() }.ifBlank { "•" }
    Box(Modifier.size(size).clip(CircleShape).background(c.accent.copy(alpha = if (c.dark) 0.24f else 0.13f)), contentAlignment = Alignment.Center) {
        if (type == "organization" || type == "deal") Icon(typeIcon(type), null, tint = c.accent, modifier = Modifier.size(size * 0.5f))
        else Text(letters, style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.accent)
    }
}

@Composable
private fun RecordRow(r: CrmLine, onOpen: () -> Unit) {
    val c = Lifer.colors
    Row(
        Modifier.fillMaxWidth().heightIn(min = 60.dp).clickable(role = Role.Button, onClick = onOpen).padding(vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Initials(r.name, r.type)
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(r.name, style = Lifer.type.body, fontWeight = FontWeight.SemiBold, color = c.label, maxLines = 1, overflow = TextOverflow.Ellipsis)
            val line = listOfNotNull(r.typeLabel.takeIf { it.isNotBlank() }, r.subtitle.takeIf { it.isNotBlank() }).joinToString(" · ")
            if (line.isNotBlank()) Text(line, style = Lifer.type.footnote, color = c.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        r.status?.let {
            Spacer(Modifier.width(8.dp))
            StatusPill(it)
        }
    }
}

@Composable
private fun TaskRow(t: CrmTaskView, busy: Boolean, enabled: Boolean, showRecord: Boolean, onTick: (Boolean) -> Unit, onOpen: (() -> Unit)?) {
    val c = Lifer.colors
    val today = LocalDate.now().toString()
    Row(Modifier.fillMaxWidth().heightIn(min = 52.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(
            Modifier
                .size(44.dp)
                .clip(CircleShape)
                .clickable(enabled = enabled && !busy, role = Role.Checkbox) { onTick(!t.done) }
                .semantics { stateDescription = if (t.done) "Done" else "Not done"; contentDescription = t.title },
            contentAlignment = Alignment.Center,
        ) {
            Box(
                Modifier.size(22.dp).clip(CircleShape).background(if (t.done) c.accent else Color.Transparent).border(BorderStroke(2.dp, if (t.done) c.accent else c.muted.copy(alpha = 0.6f)), CircleShape),
                contentAlignment = Alignment.Center,
            ) {
                if (t.done) Icon(LucideIcons.Check, null, tint = Color.White, modifier = Modifier.size(13.dp))
            }
        }
        Column(Modifier.weight(1f).then(if (onOpen != null) Modifier.clickable(role = Role.Button, onClick = onOpen) else Modifier).padding(vertical = 6.dp)) {
            Text(t.title, style = Lifer.type.body, color = if (t.done) c.muted else c.label, maxLines = 2, overflow = TextOverflow.Ellipsis)
            val overdue = t.due != null && !t.done && t.due < today
            val bits = listOfNotNull(
                t.due?.let { if (it == today) "Due today" else if (overdue) "Was due ${dayInLine(it, today)}" else "Due ${dayInLine(it, today)}" },
                if (showRecord) t.record?.name else null,
                t.priority.takeIf { it == "high" }?.let { "High priority" },
            )
            if (bits.isNotEmpty()) Text(bits.joinToString(" · "), style = Lifer.type.footnote, color = if (overdue) c.red else c.muted)
        }
        if (busy) Text("Saving…", style = Lifer.type.caption, color = c.muted)
    }
}

// ---- Home (inside the Workspace's home) --------------------------------------------------------------

@Composable
fun CrmHomePane(ui: CrmUi, actions: CrmActions) {
    val c = Lifer.colors
    TroubleLine(ui.trouble, actions::refreshCrm)
    ui.note?.let { Banner(LucideIcons.CircleCheck, it, c.green, "OK", actions::crmNoteSeen) }
    val home = ui.home
    if (home == null) {
        LiferCard { Text(if (ui.loading) "Asking LiferOS on your computer…" else "Your CRM shows here once LiferOS on your computer answers. Pull down to ask again.", style = Lifer.type.subhead, color = c.muted) }
        return
    }
    if (home.spaces.isEmpty()) {
        LiferCard { Text("No CRM space yet. Open the CRM in LiferOS on your computer to start one.", style = Lifer.type.subhead, color = c.muted) }
        return
    }
    val space = ui.shownSpace ?: return
    if (home.spaces.size > 1) {
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for (s in home.spaces) ChoiceChip("${s.icon} ${s.name}".trim(), s.id == space.id, { actions.crmSpace(s.id) })
        }
    }
    // Each kind of record, two to a row.
    for (pair in space.types.chunked(2)) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            for (t in pair) {
                LiferCard(modifier = Modifier.weight(1f), onClick = { actions.openList(space.id, t.type) }) {
                    IconTile(typeIcon(t.type), c.accent)
                    Text(t.plural, style = Lifer.type.headline, color = c.label)
                    Text("${t.count}", style = Lifer.type.footnote, color = c.muted)
                }
            }
            if (pair.size == 1) Spacer(Modifier.weight(1f))
        }
    }
    if (home.unread > 0) Text("${home.unread} new in your CRM notifications on the computer.", style = Lifer.type.footnote, color = c.muted)
    LiferCard {
        CardTitle("Your tasks", if (home.tasks.isEmpty()) "Nothing open" else "${home.tasks.size} open") {
            if (space.canEdit) RoundButton(LucideIcons.Plus, "A new task") { actions.crmSheet(CrmSheet.NewTask()) }
        }
        Column {
            home.tasks.forEachIndexed { i, t ->
                if (i > 0) Hairline(Modifier.padding(start = 44.dp))
                TaskRow(t, ui.busyTask == t.id, true, showRecord = true, { done -> actions.tickTask(t, done) }, t.record?.let { r -> { actions.openRecord(r.id) } })
            }
        }
    }
    if (home.recent.isNotEmpty()) {
        Text("Lately", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.secondary)
        LiferCard(padding = PaddingValues(horizontal = 16.dp, vertical = 4.dp)) {
            Column {
                home.recent.forEachIndexed { i, r ->
                    if (i > 0) Hairline(Modifier.padding(start = 48.dp))
                    RecordRow(r) { actions.openRecord(r.id) }
                }
            }
        }
    }
}

// ---- A list, or a record -----------------------------------------------------------------------------

@Composable
fun CrmPlaceScreen(ui: CrmUi, actions: CrmActions) {
    when (val p = ui.place) {
        is CrmPlace.List -> ListPane(ui, actions)
        is CrmPlace.Record -> RecordPane(ui.record, actions)
        CrmPlace.Home -> Unit
    }
}

@Composable
private fun ListPane(ui: CrmUi, actions: CrmActions) {
    val c = Lifer.colors
    val l = ui.list
    val data = l.data
    Scroll {
        BackRow("CRM", actions::crmBack) {
            if (data?.canEdit == true) RoundButton(LucideIcons.Plus, "Add one") { actions.crmSheet(CrmSheet.NewRecord(l.space, l.type)) }
        }
        Column {
            Text(data?.label ?: "", style = Lifer.type.largeTitle.copy(fontSize = Lifer.type.title.fontSize, lineHeight = Lifer.type.title.lineHeight), color = c.label)
            if (data != null) Text("${data.spaceIcon} ${data.spaceName} · ${data.total}".trim(), style = Lifer.type.footnote, color = c.muted)
        }
        TroubleLine(l.trouble) { actions.listQuery(l.query) }
        SearchField(l.query, actions::listQuery, "Search ${data?.label?.lowercase() ?: "the list"}")
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            ChoiceChip("Mine", l.mine, { actions.listMine(!l.mine) })
            if (data?.statuses?.isNotEmpty() == true) {
                ChoiceChip("Every stage", l.status == null, { actions.listStatus(null) })
                for (s in data.statuses) ChoiceChip("${s.label} ${s.count}", l.status == s.id, { actions.listStatus(if (l.status == s.id) null else s.id) }, stageColor(s.color, c.dark))
            }
        }
        when {
            data == null -> LiferCard { Text(if (l.loading) "Asking LiferOS…" else "This list couldn’t be opened.", style = Lifer.type.subhead, color = c.muted) }
            data.records.isEmpty() -> LiferCard { Text(if (l.query.isNotBlank()) "Nobody here has “${l.query.trim()}”." else "Nothing here yet.", style = Lifer.type.subhead, color = c.muted) }
            else -> LiferCard(padding = PaddingValues(horizontal = 16.dp, vertical = 4.dp)) {
                Column {
                    data.records.forEachIndexed { i, r ->
                        if (i > 0) Hairline(Modifier.padding(start = 48.dp))
                        RecordRow(r.copy(typeLabel = "")) { actions.openRecord(r.id) }
                    }
                }
            }
        }
        if (data != null && data.total > data.records.size) Text("The newest ${data.records.size} of ${data.total}. Search to find the others.", style = Lifer.type.caption, color = c.muted)
    }
}

@Composable
private fun RecordPane(r: RecordUi, actions: CrmActions) {
    val c = Lifer.colors
    val d = r.data
    val context = LocalContext.current
    val uri = LocalUriHandler.current
    val attach = rememberLauncherForActivityResult(ActivityResultContracts.GetMultipleContents()) { uris -> actions.attachToRecord(uris) }
    Column(Modifier.fillMaxSize()) {
        Box(Modifier.weight(1f)) {
            Scroll {
                BackRow("Back", actions::crmBack)
                TroubleLine(r.trouble) { actions.refreshCrm() }
                if (d == null) {
                    LiferCard { Text(if (r.loading) "Opening…" else "This couldn’t be opened.", style = Lifer.type.subhead, color = c.muted) }
                    return@Scroll
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Initials(d.line.name, d.line.type, 52.dp)
                    Spacer(Modifier.width(14.dp))
                    Column(Modifier.weight(1f)) {
                        Text(d.line.name, style = Lifer.type.title, color = c.label)
                        Text(listOfNotNull(d.line.typeLabel, d.line.subtitle.takeIf { it.isNotBlank() }).joinToString(" · "), style = Lifer.type.footnote, color = c.muted)
                        Text(listOfNotNull(d.spaceName, d.assigned.takeIf { it.isNotEmpty() }?.let { "for ${it.joinToString(", ")}" }, if (!d.canEdit) "view only" else null).joinToString(" · "), style = Lifer.type.caption, color = c.muted)
                    }
                }
                // How to reach them, with the phone's own apps (and Mail here).
                Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    val phone = d.reach.phones.firstOrNull()
                    if (phone != null) {
                        ReachButton(LucideIcons.Phone, "Call") { runCatching { context.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:${phone.number}"))) } }
                        ReachButton(LucideIcons.MessageSquare, "Text") { runCatching { context.startActivity(Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:${phone.number}"))) } }
                    }
                    d.reach.email?.let { email -> ReachButton(LucideIcons.Mail, "Email") { actions.emailTo(email, d.line.name) } }
                    d.reach.website?.let { site -> ReachButton(LucideIcons.Globe, "Website") { runCatching { uri.openUri(if (site.startsWith("http")) site else "https://$site") } } }
                }
                if (d.statuses.isNotEmpty()) {
                    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        for (s in d.statuses) ChoiceChip(s.label, s.id == d.line.status?.id, { if (d.canEdit && r.busy == null) actions.setStatus(s) }, stageColor(s.color, c.dark))
                    }
                    if (r.busy == "status") Text("Moving it…", style = Lifer.type.caption, color = c.muted)
                }
                r.data?.let { RecordTabs(r, it, actions) { attach.launch("*/*") } }
            }
        }
        if (d != null && r.tab == RecordTab.Activity) Composer(r.comment, "Write a comment", r.busy == "comment", actions::crmComment, actions::sendCrmComment)
    }
}

@Composable
private fun ReachButton(icon: ImageVector, label: String, onClick: () -> Unit) {
    val c = Lifer.colors
    Column(
        Modifier.width(76.dp).clip(RoundedCornerShape(14.dp)).background(c.card).clickable(role = Role.Button, onClick = onClick).padding(vertical = 10.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Icon(icon, null, tint = if (c.dark) c.accentStrong else c.accent, modifier = Modifier.size(20.dp))
        Spacer(Modifier.size(4.dp))
        Text(label, style = Lifer.type.caption, color = c.label)
    }
}

@Composable
private fun RecordTabs(r: RecordUi, d: RecordView, actions: CrmActions, onAttach: () -> Unit) {
    val c = Lifer.colors
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        for (t in RecordTab.entries) {
            val count = when (t) {
                RecordTab.Notes -> d.notes.size
                RecordTab.Tasks -> d.tasks.count { !it.done }
                RecordTab.Files -> d.files.size
                else -> 0
            }
            ChoiceChip(if (count > 0) "${t.label} $count" else t.label, r.tab == t, { actions.recordTab(t) })
        }
    }
    when (r.tab) {
        RecordTab.Activity -> {
            if (d.timeline.isEmpty()) LiferCard { Text("Nothing on the timeline yet.", style = Lifer.type.subhead, color = c.muted) }
            for (e in d.timeline) Entry(e)
        }
        RecordTab.Details -> {
            for (s in d.sections) {
                LiferCard {
                    Text(s.title, style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.secondary)
                    Column {
                        s.fields.forEachIndexed { i, f ->
                            if (i > 0) Hairline()
                            FieldRow(f) { actions.editField(f) }
                        }
                    }
                }
            }
            if (d.related.isNotEmpty()) {
                Text("Linked", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.secondary)
                LiferCard(padding = PaddingValues(horizontal = 16.dp, vertical = 4.dp)) {
                    Column {
                        d.related.forEachIndexed { i, x ->
                            if (i > 0) Hairline(Modifier.padding(start = 48.dp))
                            RecordRow(x) { actions.openRecord(x.id) }
                        }
                    }
                }
            }
        }
        RecordTab.Notes -> {
            if (d.canEdit) SecondaryButton("New note", onClick = { actions.crmSheet(CrmSheet.NewNote()) }, icon = LucideIcons.StickyNote)
            if (d.notes.isEmpty()) LiferCard { Text("No notes yet.", style = Lifer.type.subhead, color = c.muted) }
            for (n in d.notes) {
                LiferCard {
                    Text(n.title, style = Lifer.type.headline, color = c.label)
                    if (n.text.isNotBlank() && n.text.trim() != n.title.trim()) Text(n.text, style = Lifer.type.body, color = c.label)
                    Text(listOfNotNull(n.by.takeIf { it.isNotBlank() }, whenWords(n.at)).joinToString(" · "), style = Lifer.type.caption, color = c.muted)
                }
            }
        }
        RecordTab.Tasks -> {
            if (d.canEdit) SecondaryButton("New task", onClick = { actions.crmSheet(CrmSheet.NewTask()) }, icon = LucideIcons.ListTodo)
            if (d.tasks.isEmpty()) LiferCard { Text("No tasks.", style = Lifer.type.subhead, color = c.muted) }
            else LiferCard(padding = PaddingValues(horizontal = 8.dp, vertical = 4.dp)) {
                Column {
                    d.tasks.forEachIndexed { i, t ->
                        if (i > 0) Hairline(Modifier.padding(start = 44.dp))
                        TaskRow(t, r.busy == t.id, d.canEdit, showRecord = false, { done -> actions.tickTask(t, done) }, null)
                    }
                }
            }
        }
        RecordTab.Files -> {
            if (d.canEdit) SecondaryButton(if (r.busy == "files") "Adding…" else "Add files", onClick = onAttach, enabled = r.busy == null, icon = LucideIcons.Paperclip)
            if (d.files.isEmpty()) LiferCard { Text("No files.", style = Lifer.type.subhead, color = c.muted) }
            for (f in d.files) {
                LiferCard(onClick = { actions.openCrmFile(f) }, padding = PaddingValues(14.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(if (f.type.startsWith("image/")) LucideIcons.Image else LucideIcons.File, null, tint = c.accent, modifier = Modifier.size(20.dp))
                        Spacer(Modifier.width(12.dp))
                        Column(Modifier.weight(1f)) {
                            Text(f.name, style = Lifer.type.body, color = c.label, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(if (r.busy == f.id) "Getting it…" else "${Files.sizeWords(f.size)} · ${whenWords(f.at)}", style = Lifer.type.caption, color = c.muted)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun FieldRow(f: FieldView, onEdit: () -> Unit) {
    val c = Lifer.colors
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp).then(if (f.editable) Modifier.clickable(role = Role.Button, onClick = onEdit) else Modifier).padding(vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(f.label, style = Lifer.type.caption, color = c.muted)
            Text(f.value.ifBlank { "—" }, style = Lifer.type.body, color = if (f.value.isBlank()) c.muted else c.label)
        }
        if (f.editable) Icon(LucideIcons.Pencil, "Change ${f.label}", tint = c.muted, modifier = Modifier.size(16.dp))
    }
}

@Composable
private fun Entry(e: EntryView) {
    val c = Lifer.colors
    val icon = when (e.kind) {
        "email" -> LucideIcons.Mail
        "message" -> LucideIcons.MessageSquare
        "call" -> LucideIcons.Phone
        "comment" -> LucideIcons.MessageSquare
        "note" -> LucideIcons.StickyNote
        "task" -> LucideIcons.ListTodo
        "file" -> LucideIcons.Paperclip
        "changed" -> LucideIcons.Pencil
        else -> LucideIcons.Sparkles
    }
    Row(verticalAlignment = Alignment.Top) {
        Box(Modifier.size(30.dp).clip(CircleShape).background(c.fill), contentAlignment = Alignment.Center) {
            Icon(icon, null, tint = c.accent, modifier = Modifier.size(15.dp))
        }
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                // Emails, messages and calls say what they were; the rest who did it.
                val title = if (e.kind == "email" || e.kind == "message" || e.kind == "call") e.what else "${e.who} ${e.what}"
                Text(title, style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.label, modifier = Modifier.weight(1f), maxLines = 2, overflow = TextOverflow.Ellipsis)
                Text(whenWords(e.at), style = Lifer.type.caption, color = c.muted)
            }
            e.subject?.let { Text(it, style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = c.label) }
            for (ch in e.changes.take(6)) Text("${ch.label}: ${ch.from.ifBlank { "—" }} → ${ch.to.ifBlank { "—" }}", style = Lifer.type.footnote, color = c.secondary)
            if (e.text.isNotBlank()) {
                val bubble = e.kind == "message" || e.kind == "comment"
                Text(
                    e.text.take(600),
                    style = Lifer.type.subhead,
                    color = c.label,
                    modifier = if (bubble) Modifier.padding(top = 4.dp).clip(RoundedCornerShape(12.dp)).background(if (e.direction == "out") c.accent.copy(alpha = 0.14f) else c.fill).padding(horizontal = 12.dp, vertical = 8.dp) else Modifier,
                )
            }
        }
    }
}

// ---- Sheets ------------------------------------------------------------------------------------------

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CrmSheets(ui: CrmUi, actions: CrmActions) {
    val c = Lifer.colors
    val edit = ui.record.edit
    val lost = ui.record.lost
    val sheet = ui.sheet
    if (sheet == null && edit == null && lost == null) return
    val dismiss = { if (sheet != null) actions.crmSheet(null) else if (edit != null) actions.editField(null) else actions.lostReason(null) }
    ModalBottomSheet(onDismissRequest = dismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = c.card) {
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).imePadding().windowInsetsPadding(WindowInsets.navigationBars).padding(horizontal = 20.dp).padding(bottom = 20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            val field = OutlinedTextFieldDefaults.colors(focusedBorderColor = c.accent, focusedLabelColor = c.accent, cursorColor = c.accent)
            when {
                sheet is CrmSheet.NewRecord -> NewRecordSheet(sheet, ui, actions, field)
                sheet is CrmSheet.NewNote -> {
                    Text("New note", style = Lifer.type.title, color = c.label)
                    sheet.trouble?.let { Banner(LucideIcons.CircleAlert, it.text, c.amber) }
                    OutlinedTextField(sheet.title, { actions.crmSheet(sheet.copy(title = it)) }, label = { Text("Title (optional)") }, singleLine = true, shape = RoundedCornerShape(12.dp), colors = field, keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences), modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(sheet.text, { actions.crmSheet(sheet.copy(text = it)) }, label = { Text("Note") }, minLines = 5, shape = RoundedCornerShape(12.dp), colors = field, keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences), modifier = Modifier.fillMaxWidth())
                    PrimaryButton(if (sheet.sending) "Saving…" else "Save the note", onClick = actions::saveNote, enabled = sheet.text.isNotBlank() && !sheet.sending, modifier = Modifier.fillMaxWidth())
                }
                sheet is CrmSheet.NewTask -> {
                    Text("New task", style = Lifer.type.title, color = c.label)
                    sheet.trouble?.let { Banner(LucideIcons.CircleAlert, it.text, c.amber) }
                    OutlinedTextField(sheet.title, { actions.crmSheet(sheet.copy(title = it)) }, label = { Text("What to do") }, singleLine = true, shape = RoundedCornerShape(12.dp), colors = field, keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences), modifier = Modifier.fillMaxWidth())
                    Text("Due", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.label)
                    val today = LocalDate.now()
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        ChoiceChip("No day", sheet.due.isBlank(), { actions.crmSheet(sheet.copy(due = "")) })
                        for ((label, day) in listOf("Today" to today, "Tomorrow" to today.plusDays(1), "In a week" to today.plusDays(7))) ChoiceChip(label, sheet.due == day.toString(), { actions.crmSheet(sheet.copy(due = day.toString())) })
                    }
                    DayPicker(sheet.due) { actions.crmSheet(sheet.copy(due = it)) }
                    Text("Priority", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.label)
                    Segmented(listOf("low" to "Low", "medium" to "Medium", "high" to "High"), sheet.priority, { actions.crmSheet(sheet.copy(priority = it)) })
                    Text(if (ui.place is CrmPlace.Record) "It’s for you, on ${ui.record.data?.line?.name ?: "this record"}." else "It’s for you, in ${ui.shownSpace?.name ?: "your CRM"}.", style = Lifer.type.caption, color = c.muted)
                    PrimaryButton(if (sheet.sending) "Saving…" else "Add the task", onClick = actions::saveTask, enabled = sheet.title.isNotBlank() && !sheet.sending, modifier = Modifier.fillMaxWidth())
                }
                edit != null -> {
                    val f = edit.field
                    Text(f.label, style = Lifer.type.title, color = c.label)
                    edit.trouble?.let { Banner(LucideIcons.CircleAlert, it.text, c.amber) }
                    when {
                        f.options.isNotEmpty() -> {
                            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                for (o in f.options) ChoiceChip(o.label, edit.value == o.value, { actions.editValue(if (edit.value == o.value) "" else o.value) })
                            }
                            if (f.free) OutlinedTextField(if (f.options.any { it.value == edit.value }) "" else edit.value, actions::editValue, label = { Text("Or write one") }, singleLine = true, shape = RoundedCornerShape(12.dp), colors = field, modifier = Modifier.fillMaxWidth())
                        }
                        f.kind == "date" -> {
                            Text(if (edit.value.isBlank()) "No day" else dayWords(edit.value, LocalDate.now().toString()), style = Lifer.type.body, color = c.label)
                            DayPicker(edit.value, open = true) { actions.editValue(it) }
                        }
                        else -> OutlinedTextField(
                            edit.value,
                            actions::editValue,
                            label = { Text(if (f.kind == "money") "Amount (${f.currency ?: ""})" else if (f.kind == "tags") "Separated by commas" else f.label) },
                            singleLine = f.kind != "longText",
                            minLines = if (f.kind == "longText") 4 else 1,
                            shape = RoundedCornerShape(12.dp),
                            colors = field,
                            keyboardOptions = KeyboardOptions(
                                capitalization = if (f.kind == "text" || f.kind == "longText") KeyboardCapitalization.Sentences else KeyboardCapitalization.None,
                                keyboardType = when (f.kind) {
                                    "email" -> KeyboardType.Email
                                    "phone" -> KeyboardType.Phone
                                    "url" -> KeyboardType.Uri
                                    "number", "year", "money", "percent" -> KeyboardType.Decimal
                                    else -> KeyboardType.Text
                                },
                            ),
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        PrimaryButton(if (edit.saving) "Saving…" else "Save", onClick = actions::saveField, enabled = !edit.saving)
                        if (edit.value.isNotBlank()) SecondaryButton("Clear", onClick = { actions.editValue("") })
                    }
                }
                lost != null -> {
                    Text("Why was it lost?", style = Lifer.type.title, color = c.label)
                    Text("Moving it to ${lost.label} keeps the reason, as the CRM does.", style = Lifer.type.footnote, color = c.muted)
                    Column {
                        for (reason in ui.record.data?.lostReasons.orEmpty()) {
                            Row(
                                Modifier.fillMaxWidth().heightIn(min = 48.dp).clip(RoundedCornerShape(10.dp)).clickable(role = Role.Button) { actions.lostReason(reason) }.padding(horizontal = 10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) { Text(reason, style = Lifer.type.body, color = c.label) }
                        }
                    }
                    SecondaryButton("Don’t move it", onClick = { actions.lostReason(null) })
                }
            }
        }
    }
}

/** A day picked from a calendar (YYYY-MM-DD), opened from "Pick a day". */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun DayPicker(value: String, open: Boolean = false, onPick: (String) -> Unit) {
    val c = Lifer.colors
    var shown by remember { mutableStateOf(open) }
    if (!shown) {
        SecondaryButton("Pick a day", onClick = { shown = true }, icon = LucideIcons.Calendar)
        return
    }
    val start = runCatching { LocalDate.parse(value) }.getOrNull()
    val state = rememberDatePickerState(initialSelectedDateMillis = start?.atStartOfDay(java.time.ZoneOffset.UTC)?.toInstant()?.toEpochMilli())
    LaunchedEffect(state.selectedDateMillis) {
        state.selectedDateMillis?.let { ms ->
            val day = Instant.ofEpochMilli(ms).atZone(java.time.ZoneOffset.UTC).toLocalDate().toString()
            if (day != value) onPick(day)
        }
    }
    DatePicker(
        state,
        title = null,
        headline = null,
        showModeToggle = false,
        colors = DatePickerDefaults.colors(containerColor = c.card, selectedDayContainerColor = c.accent, todayDateBorderColor = c.accent, todayContentColor = c.accent),
    )
}

@Composable
private fun NewRecordSheet(sheet: CrmSheet.NewRecord, ui: CrmUi, actions: CrmActions, field: androidx.compose.material3.TextFieldColors) {
    val c = Lifer.colors
    val space = ui.home?.spaces?.firstOrNull { it.id == sheet.space }
    val types = space?.types.orEmpty()
    Text("Add to ${space?.name ?: "your CRM"}", style = Lifer.type.title, color = c.label)
    sheet.trouble?.let { Banner(LucideIcons.CircleAlert, it.text, c.amber) }
    if (types.size > 1) Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        for (t in types) ChoiceChip(t.label, sheet.type == t.type, { actions.crmSheet(sheet.copy(type = t.type, duplicate = null)) })
    }
    val person = sheet.type == "lead" || sheet.type == "contact"
    if (person) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(sheet.first, { actions.crmSheet(sheet.copy(first = it, duplicate = null)) }, label = { Text("First name") }, singleLine = true, shape = RoundedCornerShape(12.dp), colors = field, keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words), modifier = Modifier.weight(1f))
            OutlinedTextField(sheet.last, { actions.crmSheet(sheet.copy(last = it, duplicate = null)) }, label = { Text("Last name") }, singleLine = true, shape = RoundedCornerShape(12.dp), colors = field, keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words), modifier = Modifier.weight(1f))
        }
        OutlinedTextField(sheet.email, { actions.crmSheet(sheet.copy(email = it, duplicate = null)) }, label = { Text("Email") }, singleLine = true, shape = RoundedCornerShape(12.dp), colors = field, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email), modifier = Modifier.fillMaxWidth())
        OutlinedTextField(sheet.phone, { actions.crmSheet(sheet.copy(phone = it)) }, label = { Text(if (sheet.type == "contact") "Mobile" else "Phone") }, singleLine = true, shape = RoundedCornerShape(12.dp), colors = field, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone), modifier = Modifier.fillMaxWidth())
        if (sheet.type == "lead") OutlinedTextField(sheet.company, { actions.crmSheet(sheet.copy(company = it)) }, label = { Text("Company") }, singleLine = true, shape = RoundedCornerShape(12.dp), colors = field, keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words), modifier = Modifier.fillMaxWidth())
    } else {
        OutlinedTextField(sheet.name, { actions.crmSheet(sheet.copy(name = it, duplicate = null)) }, label = { Text(if (sheet.type == "application") "The role" else "Name") }, singleLine = true, shape = RoundedCornerShape(12.dp), colors = field, keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words), modifier = Modifier.fillMaxWidth())
        if (sheet.type == "organization") OutlinedTextField(sheet.company, { actions.crmSheet(sheet.copy(company = it, duplicate = null)) }, label = { Text("Website") }, singleLine = true, shape = RoundedCornerShape(12.dp), colors = field, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri), modifier = Modifier.fillMaxWidth())
    }
    sheet.duplicate?.let { dup ->
        LiferCard {
            Text("${dup.name} is in your CRM already${dup.typeLabel.takeIf { it.isNotBlank() }?.let { " (a ${it.lowercase()})" } ?: ""}.", style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = c.label)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                PrimaryButton("Open it", onClick = {
                    actions.crmSheet(null)
                    actions.openRecord(dup.id)
                })
                SecondaryButton("Add anyway", onClick = { actions.createRecord(anyway = true) }, enabled = !sheet.sending)
            }
        }
    }
    val ready = if (person) sheet.first.isNotBlank() else sheet.name.isNotBlank()
    if (sheet.duplicate == null) PrimaryButton(if (sheet.sending) "Adding…" else "Add", onClick = { actions.createRecord(anyway = false) }, enabled = ready && !sheet.sending, modifier = Modifier.fillMaxWidth(), icon = LucideIcons.ArrowRight)
}
