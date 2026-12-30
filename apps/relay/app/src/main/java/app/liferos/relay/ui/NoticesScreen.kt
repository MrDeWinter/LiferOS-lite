package app.liferos.relay.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.liferos.relay.DueTask
import app.liferos.relay.NoticeItem
import app.liferos.relay.NoticesActions
import app.liferos.relay.NoticesUi

/*
 * Notifications on the phone, as the computer's bell has them: what an agent asks you to approve first, with what it
 * would send and your yes or no in the computer's own words; your tasks due; then everything else, newest first.
 * Opening one goes where the phone has it (a CRM record, Mail).
 */

private fun colorOf(hex: String, fallback: Color): Color = runCatching { Color(android.graphics.Color.parseColor(hex)) }.getOrDefault(fallback)

/** What a notification is from, as a tile (an agent, the Career coach, an email…), or the person's own avatar. */
@Composable
private fun NoticeIcon(item: NoticeItem) {
    val c = Lifer.colors
    when (item.icon) {
        "agent" -> IconTile(LucideIcons.Bot, c.accent, size = 36.dp)
        "coach" -> IconTile(LucideIcons.Sparkles, c.spirit, size = 36.dp)
        "email" -> IconTile(LucideIcons.Mail, c.knowledge, size = 36.dp)
        "message" -> IconTile(LucideIcons.MessageSquare, c.green, size = 36.dp)
        "call" -> IconTile(LucideIcons.Phone, c.red, size = 36.dp)
        "reply" -> IconTile(LucideIcons.Clock, c.amber, size = 36.dp)
        "gear" -> IconTile(LucideIcons.Footprints, c.vitality, size = 36.dp)
        else -> Avatar(item.avatar.ifBlank { item.who.take(1).uppercase() }, colorOf(item.color, c.accent), colorOf(item.color, c.accentStrong), size = 36.dp, picture = app.liferos.relay.rememberPicture(item.personId, item.pictureId))
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NoticesScreen(ui: NoticesUi, actions: NoticesActions) {
    val c = Lifer.colors
    val home = ui.home
    PullToRefreshBox(isRefreshing = ui.loading && home != null, onRefresh = actions::refreshNotices, modifier = Modifier.fillMaxSize().background(c.background)) {
        Scroll {
            BackRow("Today", actions::closeNotices) {
                if ((home?.unread ?: 0) > 0) {
                    Text(
                        "Mark all as read",
                        style = Lifer.type.subhead,
                        color = if (c.dark) c.accentStrong else c.accent,
                        modifier = Modifier.clip(CircleShape).clickable(role = Role.Button, onClick = actions::readAll).padding(horizontal = 6.dp, vertical = 6.dp),
                    )
                }
            }
            Text("Notifications", style = Lifer.type.largeTitle, color = c.label)
            TroubleLine(ui.trouble, actions::refreshNotices)
            ui.said?.let { Banner(LucideIcons.CircleCheck, it, c.green, "OK", actions::saidSeen) }
            if (home == null) {
                LiferCard { Text(if (ui.loading) "Asking LiferOS on your computer…" else "Your notifications show here once LiferOS on your computer answers. Pull down to ask again.", style = Lifer.type.subhead, color = c.muted) }
                return@Scroll
            }
            val waiting = home.items.filter { it.approval?.waiting == true }
            if (waiting.isNotEmpty()) {
                Text("Waiting for your answer", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.secondary)
                for (item in waiting) ApprovalCard(item, ui.answering, actions)
            }
            if (home.due.isNotEmpty()) {
                Text("Due", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.secondary)
                LiferCard(padding = PaddingValues(horizontal = 16.dp, vertical = 4.dp)) {
                    Column {
                        home.due.forEachIndexed { i, task ->
                            if (i > 0) Hairline(Modifier.padding(start = 48.dp))
                            DueRow(task, actions)
                        }
                    }
                }
            }
            val rest = home.items.filter { it.approval?.waiting != true }
            if (rest.isNotEmpty()) {
                Text("Notifications", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.secondary)
                LiferCard(padding = PaddingValues(horizontal = 16.dp, vertical = 4.dp)) {
                    Column {
                        rest.forEachIndexed { i, item ->
                            if (i > 0) Hairline(Modifier.padding(start = 48.dp))
                            NoticeRow(item, actions)
                        }
                    }
                }
            }
            if (waiting.isEmpty() && home.due.isEmpty() && rest.isEmpty()) {
                LiferCard {
                    Text("Nothing new.", style = Lifer.type.body, color = c.label)
                    Text("What your agents ask you to approve, mentions, things assigned to you, and new emails, messages and calls from people in your CRM show up here.", style = Lifer.type.subhead, color = c.muted)
                }
            }
        }
    }
}

/** A request waiting for the person: who asks, what it would send (or share, or run), and their yes or no. */
@Composable
private fun ApprovalCard(item: NoticeItem, answering: String?, actions: NoticesActions) {
    val c = Lifer.colors
    val a = item.approval ?: return
    val busy = answering == item.id
    LiferCard {
        Row(verticalAlignment = Alignment.Top) {
            NoticeIcon(item)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    "${item.who}${item.via?.let { " ($it)" }.orEmpty()} ${item.line}",
                    style = Lifer.type.body,
                    fontWeight = FontWeight.SemiBold,
                    color = c.label,
                )
                Column(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(c.fill).padding(12.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Text(a.to, style = Lifer.type.caption, color = c.muted)
                    a.subject?.let { Text(it, style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = c.label) }
                    Text(a.text, style = Lifer.type.subhead, color = c.label, maxLines = 12, overflow = TextOverflow.Ellipsis)
                }
                Text(listOfNotNull(item.ago, item.space).joinToString(" · "), style = Lifer.type.caption, color = c.muted)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    PrimaryButton(if (busy) "Asking LiferOS…" else a.yes, onClick = { actions.answer(item, true) }, enabled = answering == null)
                    SecondaryButton(a.no, onClick = { actions.answer(item, false) }, enabled = answering == null)
                }
            }
        }
    }
}

@Composable
private fun DueRow(task: DueTask, actions: NoticesActions) {
    val c = Lifer.colors
    Row(
        Modifier.fillMaxWidth().heightIn(min = 56.dp).clickable(role = Role.Button, enabled = task.recordId != null) { actions.openTask(task) }.padding(vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconTile(LucideIcons.Calendar, c.amber, size = 36.dp)
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(task.title, style = Lifer.type.body, color = c.label, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(listOfNotNull(task.whenText, task.space).joinToString(" · "), style = Lifer.type.footnote, color = c.muted)
        }
    }
}

@Composable
private fun NoticeRow(item: NoticeItem, actions: NoticesActions) {
    val c = Lifer.colors
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 60.dp)
            .clickable(role = Role.Button, enabled = item.opens != null || !item.read) { actions.openNotice(item) }
            .padding(vertical = 10.dp),
        verticalAlignment = Alignment.Top,
    ) {
        NoticeIcon(item)
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                "${item.who}${item.via?.let { " ($it)" }.orEmpty()} ${item.line}",
                style = Lifer.type.subhead,
                fontWeight = if (item.read) FontWeight.Normal else FontWeight.SemiBold,
                color = c.label,
                maxLines = 3,
                overflow = TextOverflow.Ellipsis,
            )
            item.excerpt?.let { Text(it, style = Lifer.type.footnote, color = c.secondary, maxLines = 2, overflow = TextOverflow.Ellipsis) }
            item.approval?.outcome?.let { Text(it, style = Lifer.type.footnote, color = if (item.approval.state == "failed") c.red else c.muted) }
            Text(listOfNotNull(item.ago, item.space).joinToString(" · "), style = Lifer.type.caption, color = c.muted)
        }
        if (!item.read) Box(Modifier.padding(top = 6.dp, start = 8.dp).size(10.dp).clip(CircleShape).background(c.accent).semantics { contentDescription = "New" })
    }
}
