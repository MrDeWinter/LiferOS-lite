package app.liferos.relay.ui

import android.annotation.SuppressLint
import android.content.Intent
import android.net.Uri
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import app.liferos.relay.ComposeKind
import app.liferos.relay.ComposeUi
import app.liferos.relay.ConversationLine
import app.liferos.relay.CrmTag
import app.liferos.relay.Files
import app.liferos.relay.MailActions
import app.liferos.relay.MailUi

/*
 * Mail on the phone, in LiferOS's own look: a mailbox's folders and conversations (who in the CRM they're with,
 * tagged), an email read in Mail's own sealed document (no scripts; pictures from the web only when asked for), its
 * files opened in the phone's own apps, and writing, answering and forwarding from the person's own mailbox.
 */

/** The mailbox's folders and conversations (inside the Workspace's home). */
@Composable
fun MailHomePane(ui: MailUi, actions: MailActions) {
    val c = Lifer.colors
    TroubleLine(ui.trouble, actions::refreshMail)
    ui.note?.let { Banner(LucideIcons.CircleCheck, it, c.green, "OK", actions::mailNoteSeen) }
    val home = ui.home
    if (home == null) {
        LiferCard { Text(if (ui.loading) "Asking LiferOS on your computer…" else "Your mail shows here once LiferOS on your computer answers. Pull down to ask again.", style = Lifer.type.subhead, color = c.muted) }
        return
    }
    if (home.mailboxes.isEmpty()) {
        LiferCard { Text("No mailbox is set up in LiferOS yet. Add one in Workspace → Mail on your computer, and it’s here too.", style = Lifer.type.subhead, color = c.muted) }
        return
    }
    if (home.mailboxes.size > 1) {
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for (b in home.mailboxes) ChoiceChip(b.email, b.id == (ui.mailbox ?: home.mailbox), { actions.mailbox(b.id) })
        }
    }
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        for (f in home.folders.sortedByDescending { it.main }) ChoiceChip(if (f.unread > 0 && f.role != "sent" && f.role != "trash") "${f.name} ${f.unread}" else f.name, f.path == ui.folder, { actions.folder(f.path) })
    }
    SearchField(ui.query, actions::mailQuery, "Search this folder")
    TroubleLine(ui.listTrouble, actions::refreshMail)
    val list = ui.list
    when {
        list == null -> LiferCard { Text(if (ui.listLoading) "Opening the folder…" else "This folder couldn’t be opened.", style = Lifer.type.subhead, color = c.muted) }
        list.conversations.isEmpty() -> LiferCard { Text(if (ui.query.isNotBlank()) "No email here has “${ui.query.trim()}”." else "Nothing here.", style = Lifer.type.subhead, color = c.muted) }
        else -> LiferCard(padding = PaddingValues(horizontal = 16.dp, vertical = 4.dp)) {
            Column {
                list.conversations.forEachIndexed { i, conv ->
                    if (i > 0) Hairline(Modifier.padding(start = 18.dp))
                    ConversationRow(conv) { actions.openEmail(conv.uid, list.folder) }
                }
            }
        }
    }
    if (list?.more == true) SecondaryButton(if (ui.older) "Getting older ones…" else "Older emails", onClick = actions::loadOlder, enabled = !ui.listLoading, modifier = Modifier.fillMaxWidth())
}

@Composable
private fun ConversationRow(conv: ConversationLine, onOpen: () -> Unit) {
    val c = Lifer.colors
    Row(Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = onOpen).padding(vertical = 10.dp), verticalAlignment = Alignment.Top) {
        Box(Modifier.padding(top = 7.dp).size(8.dp).clip(CircleShape).background(if (conv.unread) c.accent else androidx.compose.ui.graphics.Color.Transparent))
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f)) {
            val who = if (conv.fromMe) "To ${conv.people.joinToString(", ").ifBlank { "yourself" }}" else conv.from?.shown ?: conv.people.firstOrNull() ?: "Unknown sender"
            Row(verticalAlignment = Alignment.CenterVertically) {
                Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically) {
                    Text(who, style = Lifer.type.body, fontWeight = if (conv.unread) FontWeight.Bold else FontWeight.SemiBold, color = c.label, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                    if (conv.count > 1) Text("  ${conv.count}", style = Lifer.type.footnote, color = c.muted)
                }
                Spacer(Modifier.width(8.dp))
                Text(whenWords(conv.date), style = Lifer.type.caption, color = c.muted)
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(conv.subject, style = Lifer.type.subhead, fontWeight = if (conv.unread) FontWeight.SemiBold else FontWeight.Normal, color = if (conv.unread) c.label else c.secondary, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                if (conv.files) Icon(LucideIcons.Paperclip, "Has files", tint = c.muted, modifier = Modifier.padding(start = 6.dp).size(14.dp))
                if (conv.starred) Icon(LucideIcons.Star, "Starred", tint = c.amber, modifier = Modifier.padding(start = 6.dp).size(14.dp))
            }
            if (conv.crm.isNotEmpty()) {
                Row(Modifier.padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    for (t in conv.crm.take(2)) CrmChip(t, null, named = t.name != who)
                }
            }
        }
    }
}

/** Someone on an email who's in the CRM: Lead or Contact (with their name when it isn't said already); opens them there. */
@Composable
private fun CrmChip(t: CrmTag, onOpen: (() -> Unit)?, named: Boolean = true) {
    val c = Lifer.colors
    Text(
        (if (t.type == "lead") "Lead" else "Contact") + (if (named) " · ${t.name}" else ""),
        style = Lifer.type.caption,
        fontWeight = FontWeight.SemiBold,
        color = if (c.dark) c.accentStrong else c.accent,
        maxLines = 1,
        modifier = Modifier.clip(CircleShape).background(c.accent.copy(alpha = if (c.dark) 0.2f else 0.1f)).then(if (onOpen != null) Modifier.clickable(role = Role.Button, onClick = onOpen) else Modifier).padding(horizontal = 9.dp, vertical = 4.dp),
    )
}

// ---- Reading -----------------------------------------------------------------------------------------

@Composable
fun MailReader(ui: MailUi, actions: MailActions) {
    val c = Lifer.colors
    val r = ui.reader ?: return
    val e = r.data
    SideEffect { (actions as? app.liferos.relay.MailModel)?.dark = c.dark }
    Column(Modifier.fillMaxSize().background(c.background)) {
        Column(
            Modifier.fillMaxWidth().windowInsetsPadding(WindowInsets.statusBars).padding(horizontal = 16.dp).padding(top = 12.dp, bottom = 8.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            BackRow("Mail", actions::closeEmail) {
                if (e != null) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        RoundButton(if (e.starred) LucideIcons.Star else LucideIcons.Star, if (e.starred) "Not starred" else "Star it") { actions.star(!e.starred) }
                        RoundButton(LucideIcons.MailOpen, "Mark unread", actions::markUnread)
                    }
                }
            }
            TroubleLine(r.trouble) { actions.openEmail(r.uid, r.folder) }
            ui.note?.let { Banner(LucideIcons.CircleAlert, it, c.amber, "OK", actions::mailNoteSeen) }
            if (e == null) {
                LiferCard { Text(if (r.loading) "Opening the email…" else "This email couldn’t be opened.", style = Lifer.type.subhead, color = c.muted) }
                return@Column
            }
            Text(e.subject, style = Lifer.type.title, color = c.label, maxLines = 3, overflow = TextOverflow.Ellipsis)
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(e.from?.shown ?: "Unknown sender", style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = c.label, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text("To ${(e.to + e.cc).joinToString(", ") { it.shown }}", style = Lifer.type.caption, color = c.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                Text(whenWords(e.date), style = Lifer.type.caption, color = c.muted)
            }
            if (e.crm.isNotEmpty()) Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) { for (t in e.crm) CrmChip(t, onOpen = { actions.openInCrm(t) }) }
            if (e.conversation.isNotEmpty()) {
                Text("Also in this conversation", style = Lifer.type.caption, color = c.muted)
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    for (t in e.conversation) ChoiceChip("${t.from?.shown ?: "?"} · ${whenWords(t.date)}", false, { actions.openEmail(t.uid, t.folder) })
                }
            }
            if (e.files.isNotEmpty()) {
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (f in e.files) {
                        Row(
                            Modifier.clip(RoundedCornerShape(10.dp)).background(c.fill).clickable(enabled = r.busy == null, role = Role.Button) { actions.openMailFile(f) }.padding(horizontal = 10.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Icon(if (f.type.startsWith("image/")) LucideIcons.Image else LucideIcons.File, null, tint = c.accent, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Column {
                                Text(f.name, style = Lifer.type.caption, color = c.label, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.width(120.dp))
                                Text(if (r.busy == "file:${f.index}") "Getting it…" else Files.sizeWords(f.size), style = Lifer.type.caption, color = c.muted)
                            }
                        }
                    }
                }
            }
            if (e.remotePictures && !e.picturesShown) Banner(LucideIcons.ImageOff, "Pictures from the web aren’t shown, so the sender doesn’t learn you opened it.", c.accent, "Show pictures", actions::showPictures)
        }
        if (e != null) {
            Box(Modifier.weight(1f).fillMaxWidth()) { EmailDocument(e.document, e.picturesShown) }
            Hairline()
            Row(
                Modifier.fillMaxWidth().background(c.card).windowInsetsPadding(WindowInsets.navigationBars).padding(horizontal = 8.dp, vertical = 6.dp),
                horizontalArrangement = Arrangement.SpaceEvenly,
            ) {
                ActionIcon(LucideIcons.Reply, "Reply") { actions.write(ComposeKind.Reply) }
                if (e.replyAllTo.size + e.replyAllCc.size > 1) ActionIcon(LucideIcons.ReplyAll, "Reply all") { actions.write(ComposeKind.ReplyAll) }
                ActionIcon(LucideIcons.Forward, "Forward") { actions.write(ComposeKind.Forward) }
                val inbox = r.folder == "INBOX"
                if (inbox) ActionIcon(LucideIcons.Archive, if (r.busy == "archive") "Archiving…" else "Archive", enabled = r.busy == null, onClick = actions::archive)
                else ActionIcon(LucideIcons.Inbox, "To the Inbox", enabled = r.busy == null, onClick = actions::moveToInbox)
                ActionIcon(LucideIcons.Trash, if (r.busy == "delete") "Deleting…" else "Delete", enabled = r.busy == null, onClick = actions::deleteEmail)
            }
        }
    }
}

@Composable
private fun ActionIcon(icon: ImageVector, label: String, enabled: Boolean = true, onClick: () -> Unit) {
    val c = Lifer.colors
    Column(
        Modifier.clip(RoundedCornerShape(12.dp)).clickable(enabled = enabled, role = Role.Button, onClick = onClick).padding(horizontal = 10.dp, vertical = 6.dp).semantics { contentDescription = label },
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Icon(icon, null, tint = if (enabled) (if (c.dark) c.accentStrong else c.accent) else c.muted, modifier = Modifier.size(22.dp))
        Text(label, style = Lifer.type.caption, color = c.secondary)
    }
}

/**
 * The email as Mail draws it on the computer: its own sealed document (no scripts, nothing it can reach on the phone),
 * pictures from the web only when the person asked; links open in the browser.
 */
@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun EmailDocument(document: String, pictures: Boolean) {
    val c = Lifer.colors
    val background = c.background.toArgb()
    // Android may end the process drawing web pages when the phone is short of memory: the email is then drawn
    // again in a new view (an app that doesn't take that in is closed with it).
    var drawings by remember { mutableIntStateOf(0) }
    key(drawings) { AndroidView(
        factory = { context ->
            WebView(context).apply {
                settings.javaScriptEnabled = false
                settings.allowFileAccess = false
                settings.allowContentAccess = false
                settings.domStorageEnabled = false
                settings.loadWithOverviewMode = true
                settings.useWideViewPort = false
                settings.textZoom = 100
                webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                        val url = request.url
                        if (url.scheme == "http" || url.scheme == "https" || url.scheme == "mailto" || url.scheme == "tel") {
                            runCatching { view.context.startActivity(Intent(Intent.ACTION_VIEW, url).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                        }
                        return true
                    }

                    override fun onRenderProcessGone(view: WebView, detail: android.webkit.RenderProcessGoneDetail): Boolean {
                        (view.parent as? android.view.ViewGroup)?.removeView(view)
                        view.destroy()
                        drawings += 1
                        return true
                    }
                }
            }
        },
        update = { view ->
            view.setBackgroundColor(background)
            view.settings.blockNetworkImage = !pictures
            view.settings.blockNetworkLoads = !pictures
            if (view.tag != document) {
                view.tag = document
                view.loadDataWithBaseURL(null, document, "text/html", "utf-8", null)
            }
        },
        modifier = Modifier.fillMaxSize(),
    ) }
}

// ---- Writing -----------------------------------------------------------------------------------------

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ComposeSheet(compose: ComposeUi, ui: MailUi, actions: MailActions) {
    val c = Lifer.colors
    val attach = rememberLauncherForActivityResult(ActivityResultContracts.GetMultipleContents()) { uris -> actions.composeFiles(uris) }
    ModalBottomSheet(onDismissRequest = { actions.compose(null) }, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = c.card) {
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).imePadding().windowInsetsPadding(WindowInsets.navigationBars).padding(horizontal = 20.dp).padding(bottom = 20.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            val title = when (compose.kind) {
                ComposeKind.New -> "New email"
                ComposeKind.Reply, ComposeKind.ReplyAll -> "Reply"
                ComposeKind.Forward -> "Forward"
            }
            Text(title, style = Lifer.type.title, color = c.label)
            compose.trouble?.let { Banner(LucideIcons.CircleAlert, it.text, c.amber) }
            val boxes = ui.home?.mailboxes.orEmpty()
            if (boxes.size > 1) {
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (b in boxes) ChoiceChip(b.email, b.id == (compose.mailbox ?: ui.mailbox), { actions.compose(compose.copy(mailbox = b.id)) })
                }
            } else boxes.firstOrNull()?.let { Text("From ${it.email}", style = Lifer.type.footnote, color = c.muted) }
            val field = OutlinedTextFieldDefaults.colors(focusedBorderColor = c.accent, focusedLabelColor = c.accent, cursorColor = c.accent)
            OutlinedTextField(compose.to, {
                actions.compose(compose.copy(to = it))
                actions.suggest("to", it)
            }, label = { Text("To") }, shape = RoundedCornerShape(12.dp), colors = field, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email), modifier = Modifier.fillMaxWidth())
            if (compose.suggestFor == "to") Suggestions(compose, actions)
            if (compose.showCc) {
                OutlinedTextField(compose.cc, {
                    actions.compose(compose.copy(cc = it))
                    actions.suggest("cc", it)
                }, label = { Text("Cc") }, shape = RoundedCornerShape(12.dp), colors = field, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email), modifier = Modifier.fillMaxWidth())
                if (compose.suggestFor == "cc") Suggestions(compose, actions)
            } else Text("Add Cc", style = Lifer.type.footnote, color = if (c.dark) c.accentStrong else c.accent, modifier = Modifier.clip(RoundedCornerShape(8.dp)).clickable(role = Role.Button) { actions.compose(compose.copy(showCc = true)) }.padding(vertical = 4.dp))
            OutlinedTextField(compose.subject, { actions.compose(compose.copy(subject = it)) }, label = { Text("Subject") }, singleLine = true, shape = RoundedCornerShape(12.dp), colors = field, keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences), modifier = Modifier.fillMaxWidth())
            OutlinedTextField(compose.body, { actions.compose(compose.copy(body = it)) }, label = { Text("Message") }, minLines = 7, shape = RoundedCornerShape(12.dp), colors = field, keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences), modifier = Modifier.fillMaxWidth())
            if (compose.source != null) Text(if (compose.kind == ComposeKind.Forward) "The email and its files go under what you write." else "The email you’re answering goes under what you write, with your signature.", style = Lifer.type.caption, color = c.muted)
            if (compose.files.isNotEmpty()) {
                Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    compose.files.forEachIndexed { i, f -> FileChip(f) { actions.dropComposeFile(i) } }
                }
            }
            if (compose.reading) Text("Getting the files ready…", style = Lifer.type.caption, color = c.muted)
            else SecondaryButton("Add files", onClick = { attach.launch("*/*") }, icon = LucideIcons.Paperclip)
            val ready = compose.body.isNotBlank() && !compose.reading && (compose.to.isNotBlank() || compose.kind == ComposeKind.Reply || compose.kind == ComposeKind.ReplyAll)
            PrimaryButton(if (compose.sending) "Sending…" else "Send", onClick = actions::sendEmail, enabled = ready && !compose.sending, modifier = Modifier.fillMaxWidth(), icon = LucideIcons.Send)
        }
    }
}

@Composable
private fun Suggestions(compose: ComposeUi, actions: MailActions) {
    val c = Lifer.colors
    if (compose.suggestions.isEmpty()) return
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(c.fill)) {
        compose.suggestions.forEachIndexed { i, s ->
            if (i > 0) Hairline()
            Row(
                Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable(role = Role.Button) { actions.pickSuggestion(s) }.padding(horizontal = 12.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(if (s.from == "crm") LucideIcons.Users else LucideIcons.User, null, tint = c.accent, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(10.dp))
                Column(Modifier.weight(1f)) {
                    Text(s.name.ifBlank { s.address }, style = Lifer.type.subhead, color = c.label, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(listOfNotNull(s.address.takeIf { s.name.isNotBlank() }, s.detail.takeIf { it.isNotBlank() }).joinToString(" · "), style = Lifer.type.caption, color = c.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
        }
    }
}
