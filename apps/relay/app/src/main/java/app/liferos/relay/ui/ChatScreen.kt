package app.liferos.relay.ui

import android.graphics.ImageDecoder
import android.graphics.drawable.AnimatedImageDrawable
import android.graphics.drawable.Drawable
import android.provider.Settings
import android.util.LruCache
import android.widget.ImageView
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.layout.widthIn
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
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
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
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import app.liferos.relay.Bubble
import app.liferos.relay.ChatActions
import app.liferos.relay.ChatAgentView
import app.liferos.relay.ChatPerson
import app.liferos.relay.ChatUi
import app.liferos.relay.ChatWith
import app.liferos.relay.ConversationUi
import app.liferos.relay.GifSheet
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.nio.ByteBuffer
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

/*
 * Chat on the phone, as the computer's chat panel has it: the people in this LiferOS and the agents in The Business
 * side by side, what's new marked; a conversation with day lines, an agent's answer written out as it formats it,
 * "… is answering", and GIFs in people chats (played, or still when the phone's animations are off).
 */

/** A person's colour as LiferOS gives it (`#rrggbb`), or the accent. */
private fun colorOf(hex: String, fallback: Color): Color = runCatching { Color(android.graphics.Color.parseColor(hex)) }.getOrDefault(fallback)

@Composable
internal fun PersonAvatar(avatar: String, name: String, color: String, colorDark: String, size: androidx.compose.ui.unit.Dp = 42.dp, personId: String? = null, pictureId: String = "") {
    val c = Lifer.colors
    Avatar(avatar.ifBlank { name.take(1).uppercase() }, colorOf(color, c.accent), colorOf(colorDark, c.accentStrong), size = size, picture = app.liferos.relay.rememberPicture(personId, pictureId))
}

@Composable
private fun AgentAvatar(name: String, size: androidx.compose.ui.unit.Dp = 42.dp) {
    val c = Lifer.colors
    Box(Modifier.size(size).clip(CircleShape).background(c.accent.copy(alpha = if (c.dark) 0.24f else 0.13f)), contentAlignment = Alignment.Center) {
        Icon(LucideIcons.Sparkles, null, tint = c.accent, modifier = Modifier.size(size * 0.45f))
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ChatScreen(ui: ChatUi, actions: ChatActions) {
    val c = Lifer.colors
    val chat = ui.chat
    if (chat != null) {
        Conversation(chat, ui, actions)
        ui.gifs?.let { GifPicker(it, actions) }
        return
    }
    PullToRefreshBox(isRefreshing = ui.loading && ui.home != null, onRefresh = actions::refreshChat, modifier = Modifier.fillMaxSize().background(c.background)) {
        Scroll {
            Column {
                Text("Chat", style = Lifer.type.largeTitle, color = c.label)
                Text("People and agents", style = Lifer.type.subhead, color = c.muted)
            }
            TroubleLine(ui.trouble, actions::refreshChat)
            ui.note?.let { Banner(LucideIcons.CircleCheck, it, c.green, "OK", actions::chatNoteSeen) }
            if (ui.notificationsOff) Banner(LucideIcons.Bell, "Android doesn’t show LiferCompanion’s chat notifications, so answers come without a sound or a note.", c.amber, "Turn on", actions::notificationSettings)
            val home = ui.home
            if (home == null) {
                LiferCard { Text(if (ui.loading) "Asking LiferOS on your computer…" else "Your chats show here once LiferOS on your computer answers. Pull down to ask again.", style = Lifer.type.subhead, color = c.muted) }
                return@Scroll
            }
            Text("People", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.secondary)
            if (home.people.isEmpty()) LiferCard { Text(home.peopleNote ?: "Nobody else is here yet.", style = Lifer.type.subhead, color = c.muted) }
            else LiferCard(padding = PaddingValues(horizontal = 16.dp, vertical = 4.dp)) {
                Column {
                    home.people.forEachIndexed { i, p ->
                        if (i > 0) Hairline(Modifier.padding(start = 56.dp))
                        ChatRow({ PersonAvatar(p.avatar, p.name, p.color, p.colorDark, personId = p.id, pictureId = p.pictureId) }, p.name, p.preview.ifBlank { "Say hello" }, p.at, p.unread) { actions.openPerson(p) }
                    }
                }
            }
            Text("The Business", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.secondary)
            when (home.business) {
                "ready" -> if (home.agents.isEmpty()) LiferCard { Text("No agents in The Business yet. Hire one there on your computer.", style = Lifer.type.subhead, color = c.muted) }
                else for ((company, agents) in home.agents.groupBy { it.companyName }) {
                    if (home.agents.map { it.companyName }.distinct().size > 1) Text(company, style = Lifer.type.caption, color = c.muted)
                    LiferCard(padding = PaddingValues(horizontal = 16.dp, vertical = 4.dp)) {
                        Column {
                            agents.forEachIndexed { i, a ->
                                if (i > 0) Hairline(Modifier.padding(start = 56.dp))
                                ChatRow({ AgentAvatar(a.name) }, a.name, if (a.waiting) "Answering…" else a.title.ifBlank { "Agent" }, a.at.takeIf { a.unread }.orEmpty(), a.unread) { actions.openAgent(a) }
                            }
                        }
                    }
                }
                "stopped" -> LiferCard {
                    Text("The Business isn’t running on your computer.", style = Lifer.type.subhead, color = c.label)
                    Text("Starting it takes about half a minute.", style = Lifer.type.footnote, color = c.muted)
                    PrimaryButton(if (ui.starting) "Starting…" else "Start The Business", onClick = actions::startBusiness, enabled = !ui.starting)
                }
                else -> LiferCard { Text("The Business runs with LiferOS on your computer (the desktop suite). Its agents show here once it’s there.", style = Lifer.type.subhead, color = c.muted) }
            }
        }
    }
}

@Composable
private fun ChatRow(avatar: @Composable () -> Unit, name: String, line: String, at: String, unread: Boolean, onOpen: () -> Unit) {
    val c = Lifer.colors
    Row(
        Modifier.fillMaxWidth().heightIn(min = 64.dp).clickable(role = Role.Button, onClick = onOpen).padding(vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        avatar()
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(name, style = Lifer.type.body, fontWeight = if (unread) FontWeight.Bold else FontWeight.SemiBold, color = c.label, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(line, style = Lifer.type.footnote, color = if (unread) c.label else c.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Column(horizontalAlignment = Alignment.End) {
            if (at.isNotBlank()) Text(whenWords(at), style = Lifer.type.caption, color = c.muted)
            if (unread) Box(Modifier.padding(top = 6.dp).size(10.dp).clip(CircleShape).background(c.accent).semantics { contentDescription = "New" })
        }
    }
}

// ---- A conversation ----------------------------------------------------------------------------------

private fun dayLine(iso: String): String {
    val day = runCatching { Instant.parse(iso).atZone(ZoneId.systemDefault()).toLocalDate() }.getOrNull() ?: return ""
    val today = LocalDate.now()
    return when (day) {
        today -> "Today"
        today.minusDays(1) -> "Yesterday"
        else -> day.format(DateTimeFormatter.ofPattern("EEEE d MMMM"))
    }
}

private fun timeOf(iso: String): String = runCatching { Instant.parse(iso).atZone(ZoneId.systemDefault()).toLocalTime().format(DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT)) }.getOrDefault("")

@Composable
private fun Conversation(chat: ConversationUi, ui: ChatUi, actions: ChatActions) {
    val c = Lifer.colors
    val scroll = rememberScrollState()
    val all = chat.messages.orEmpty() + chat.kept
    LaunchedEffect(all.size, chat.answering) { scroll.animateScrollTo(scroll.maxValue) }
    val agent = chat.with as? ChatWith.Agent
    val person = chat.with as? ChatWith.Person
    Column(Modifier.fillMaxSize().background(c.background)) {
        Column(Modifier.fillMaxWidth().windowInsetsPadding(WindowInsets.statusBars).padding(horizontal = 16.dp).padding(top = 12.dp, bottom = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            BackRow("Chat", actions::closeChat)
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (person != null) PersonAvatar(person.avatar, person.name, person.color, person.colorDark, 40.dp, person.id, person.pictureId) else AgentAvatar(chat.with.name, 40.dp)
                Spacer(Modifier.width(12.dp))
                Column {
                    Text(chat.with.name, style = Lifer.type.headline, color = c.label)
                    Text(agent?.let { listOf(it.title.ifBlank { "Agent" }, it.companyName).filter { s -> s.isNotBlank() }.joinToString(" · ") } ?: "In this LiferOS", style = Lifer.type.footnote, color = c.muted)
                }
            }
            TroubleLine(chat.trouble) { if (agent != null) actions.openAgent(ChatAgentView(agent.id, agent.name, agent.title, agent.companyId, agent.companyName, false, false, "")) else actions.refreshChat() }
            ui.note?.let { Banner(LucideIcons.Clock, it, c.amber, "OK", actions::chatNoteSeen) }
        }
        Hairline()
        Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(scroll).padding(horizontal = 12.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            if (chat.more) SecondaryButton("Earlier messages", onClick = actions::older, modifier = Modifier.align(Alignment.CenterHorizontally))
            when {
                chat.messages == null -> Text(if (chat.loading) if (agent != null) "Opening the chat in The Business…" else "Opening the chat…" else "This chat couldn’t be opened.", style = Lifer.type.subhead, color = c.muted, modifier = Modifier.padding(8.dp))
                all.isEmpty() -> Text(if (agent != null) "Ask ${agent.name} anything. The answer comes from The Business, usually within a minute." else "Say hello to ${chat.with.name}.", style = Lifer.type.subhead, color = c.muted, modifier = Modifier.padding(8.dp))
            }
            var lastDay = ""
            for (b in all) {
                val day = dayLine(b.at)
                if (day.isNotBlank() && day != lastDay) {
                    Text(day, style = Lifer.type.caption, color = c.muted, modifier = Modifier.align(Alignment.CenterHorizontally).padding(vertical = 6.dp))
                    lastDay = day
                }
                ChatBubble(b, markdown = agent != null && !b.mine)
            }
            if (chat.answering) {
                Row(Modifier.clip(RoundedCornerShape(16.dp)).background(c.card).padding(horizontal = 14.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("${chat.with.name} is answering…", style = Lifer.type.footnote, color = c.muted)
                }
            }
        }
        ChatComposer(chat, gifs = person != null && ui.home?.online == true, actions)
    }
}

@Composable
private fun ChatBubble(b: Bubble, markdown: Boolean) {
    val c = Lifer.colors
    Box(Modifier.fillMaxWidth(), contentAlignment = if (b.mine) Alignment.CenterEnd else Alignment.CenterStart) {
        Column(
            Modifier
                .widthIn(max = 320.dp)
                .clip(RoundedCornerShape(18.dp))
                .background(if (b.mine) c.accent else c.card)
                .padding(horizontal = 14.dp, vertical = 9.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            b.gif?.let { GifImage(it, "GIF", Modifier.width(200.dp).heightIn(min = 120.dp).clip(RoundedCornerShape(12.dp))) }
            if (b.text.isNotBlank()) {
                if (markdown) MarkdownPage(b.text, null)
                else Text(inline(b.text, if (b.mine) Color.White else c.label), style = Lifer.type.body)
            }
            val meta = when {
                b.sending -> "Waiting to send"
                b.failed != null -> "Not sent: ${b.failed}"
                else -> listOfNotNull(timeOf(b.at), when (b.from) { "odin" -> "Said in Odin"; "journal" -> "In your journal"; else -> null }).joinToString(" · ")
            }
            Text(meta, style = Lifer.type.caption, color = if (b.mine) Color.White.copy(alpha = 0.8f) else c.muted)
        }
    }
}

@Composable
private fun ChatComposer(chat: ConversationUi, gifs: Boolean, actions: ChatActions) {
    val c = Lifer.colors
    val ready = chat.draft.isNotBlank() && !chat.sending
    Column(Modifier.fillMaxWidth().background(c.card.copy(alpha = 0.96f)).imePadding().windowInsetsPadding(WindowInsets.navigationBars)) {
        Hairline()
        Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp), verticalAlignment = Alignment.Bottom) {
            if (gifs) {
                Box(
                    Modifier.size(42.dp).clip(CircleShape).clickable(role = Role.Button) { actions.gifSheet(true) }.semantics { contentDescription = "Send a GIF" },
                    contentAlignment = Alignment.Center,
                ) {
                    Text("GIF", style = Lifer.type.footnote, fontWeight = FontWeight.Bold, color = if (c.dark) c.accentStrong else c.accent)
                }
                Spacer(Modifier.width(4.dp))
            }
            Box(Modifier.weight(1f).clip(RoundedCornerShape(18.dp)).background(c.fill).padding(horizontal = 14.dp, vertical = 10.dp)) {
                if (chat.draft.isEmpty()) Text("Message ${chat.with.name}", style = Lifer.type.body, color = c.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                BasicTextField(chat.draft, actions::draft, textStyle = Lifer.type.body.copy(color = c.label), cursorBrush = SolidColor(c.accent), maxLines = 6, keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences), modifier = Modifier.fillMaxWidth().semantics { contentDescription = "Message ${chat.with.name}" })
            }
            Spacer(Modifier.width(8.dp))
            Box(
                Modifier.size(42.dp).clip(CircleShape).background(if (ready) c.accent else c.fill).clickable(enabled = ready, role = Role.Button, onClick = actions::send).semantics { contentDescription = "Send" },
                contentAlignment = Alignment.Center,
            ) {
                Icon(LucideIcons.Send, null, tint = if (ready) Color.White else c.muted, modifier = Modifier.size(18.dp))
            }
        }
    }
}

// ---- GIFs --------------------------------------------------------------------------------------------

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun GifPicker(sheet: GifSheet, actions: ChatActions) = GifPicker(sheet, actions::gifQuery, actions::sendGif, { actions.gifSheet(false) })

/** The GIF sheet: the person's library and GIPHY's trending, or a search. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun GifPicker(sheet: GifSheet, onQuery: (String) -> Unit, onPick: (app.liferos.relay.GifView) -> Unit, onClose: () -> Unit, pickWord: String = "Send") {
    val c = Lifer.colors
    ModalBottomSheet(onDismissRequest = onClose, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = c.card) {
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).imePadding().windowInsetsPadding(WindowInsets.navigationBars).padding(horizontal = 16.dp).padding(bottom = 20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text("GIFs", style = Lifer.type.title, color = c.label)
            SearchField(sheet.query, onQuery, "Search GIFs")
            sheet.trouble?.let { Banner(LucideIcons.CircleAlert, it.text, c.amber) }
            if (sheet.noKey) Text(if (sheet.query.isBlank()) "Your saved and recent GIFs. Searching GIPHY needs your GIPHY key: add it in LiferOS → Settings → Keys & connections, and keep your keys in your account so it’s here too." else "Searching GIPHY needs your GIPHY key: add it in LiferOS → Settings → Keys & connections, and keep your keys in your account so it’s here too.", style = Lifer.type.caption, color = c.muted)
            if (sheet.loading && sheet.items.isEmpty()) Text("Getting GIFs…", style = Lifer.type.subhead, color = c.muted)
            else if (sheet.items.isEmpty()) Text(if (sheet.query.isBlank()) "No GIFs saved yet." else "No GIFs for “${sheet.query.trim()}”.", style = Lifer.type.subhead, color = c.muted)
            for (row in sheet.items.chunked(3)) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (g in row) {
                        Box(Modifier.weight(1f).heightIn(min = 96.dp).clip(RoundedCornerShape(10.dp)).background(c.fill).clickable(role = Role.Button) { onPick(g) }.semantics { contentDescription = "$pickWord ${g.title}" }) {
                            GifImage(g.shown, g.title, Modifier.fillMaxWidth().heightIn(min = 96.dp))
                        }
                    }
                    repeat(3 - row.size) { Spacer(Modifier.weight(1f)) }
                }
            }
            if (sheet.giphy) Text("Powered by GIPHY", style = Lifer.type.caption, fontWeight = FontWeight.SemiBold, color = c.muted, modifier = Modifier.align(Alignment.End))
        }
    }
}

/** GIFs fetched once while LiferCompanion runs (the newest 40). */
private val gifCache = LruCache<String, ByteArray>(40)

/** Only GIPHY's and Tenor's GIFs are drawn, as on the computer. */
private fun gifAddress(url: String) = Regex("""^https://([a-z0-9-]+\.)*(giphy\.com|tenor\.com)/""", RegexOption.IGNORE_CASE).containsMatchIn(url)

/**
 * A GIF from GIPHY or Tenor, playing; still when the phone's animations are off (Settings → Accessibility), as
 * LiferOS shows GIFs still with Reduce Motion.
 */
@Composable
fun GifImage(url: String, description: String, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val still = remember { Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f }
    var drawable by remember(url) { mutableStateOf<Drawable?>(null) }
    LaunchedEffect(url) {
        if (!gifAddress(url)) return@LaunchedEffect
        drawable = withContext(Dispatchers.IO) {
            runCatching {
                val bytes = gifCache.get(url) ?: (java.net.URL(url).openConnection() as java.net.HttpURLConnection).run {
                    connectTimeout = 8_000
                    readTimeout = 15_000
                    inputStream.use { it.readBytes() }
                }.also { gifCache.put(url, it) }
                ImageDecoder.decodeDrawable(ImageDecoder.createSource(ByteBuffer.wrap(bytes)))
            }.getOrNull()
        }
    }
    val d = drawable
    if (d == null) {
        Box(modifier.background(Lifer.colors.fill), contentAlignment = Alignment.Center) { Text("GIF", style = Lifer.type.caption, color = Lifer.colors.muted) }
        return
    }
    AndroidView(
        factory = { ImageView(it).apply { scaleType = ImageView.ScaleType.FIT_CENTER; adjustViewBounds = true } },
        update = { view ->
            view.contentDescription = description
            view.setImageDrawable(d)
            if (d is AnimatedImageDrawable) if (still) d.stop() else d.start()
        },
        modifier = modifier,
    )
}
