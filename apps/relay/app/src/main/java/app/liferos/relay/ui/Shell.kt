package app.liferos.relay.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import app.liferos.relay.Rituals
import app.liferos.relay.RunningRitual
import kotlinx.coroutines.delay

/** LiferCompanion's parts, one tab each. */
enum class Tab(val label: String, val icon: ImageVector) {
    Today("Today", LucideIcons.Sun),
    Workspace("Workspace", LucideIcons.FileText),
    Chat("Chat", LucideIcons.MessageSquare),
    Temple("Temple", LucideIcons.Flame),
    Games("Games", LucideIcons.Swords),
}

/** The tabs at the bottom: the navigation layer, so it's the one part drawn as LiferOS's thick glass. `unread`: chats with something new. */
@Composable
fun TabBar(tab: Tab, unread: Int = 0, gamesNews: Boolean = false, onTab: (Tab) -> Unit) {
    val c = Lifer.colors
    Column(Modifier.fillMaxWidth().background(c.card.copy(alpha = 0.94f))) {
        Hairline()
        Row(
            Modifier
                .fillMaxWidth()
                .windowInsetsPadding(WindowInsets.navigationBars)
                .padding(horizontal = 6.dp, vertical = 6.dp),
            horizontalArrangement = Arrangement.SpaceEvenly,
        ) {
            for (t in Tab.entries) {
                val on = t == tab
                val tint = if (on) (if (c.dark) c.accentStrong else c.accent) else c.muted
                Column(
                    Modifier
                        .weight(1f)
                        .clip(CircleShape)
                        .clickable(role = Role.Tab) { onTab(t) }
                        .semantics { selected = on }
                        .padding(vertical = 6.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Box {
                        Icon(t.icon, null, tint = tint, modifier = Modifier.size(22.dp))
                        if (t == Tab.Games && gamesNews) Box(Modifier.align(Alignment.TopEnd).size(8.dp).clip(CircleShape).background(c.red).semantics { contentDescription = "Something happened" })
                        if (t == Tab.Chat && unread > 0) {
                            Box(
                                Modifier.align(Alignment.TopEnd).padding(start = 14.dp).size(16.dp).clip(CircleShape).background(c.red).semantics { contentDescription = "$unread new" },
                                contentAlignment = Alignment.Center,
                            ) {
                                Text(if (unread > 9) "9+" else "$unread", style = Lifer.type.caption.copy(fontSize = androidx.compose.ui.unit.TextUnit(10f, androidx.compose.ui.unit.TextUnitType.Sp)), fontWeight = FontWeight.Bold, color = androidx.compose.ui.graphics.Color.White)
                            }
                        }
                    }
                    Spacer(Modifier.height(3.dp))
                    // A label stays on one line, a little smaller where the phone's text is large ("Workspace" wrapped).
                    androidx.compose.foundation.text.BasicText(
                        t.label,
                        style = Lifer.type.caption.copy(fontWeight = if (on) FontWeight.SemiBold else FontWeight.Medium, color = tint),
                        maxLines = 1,
                        softWrap = false,
                        autoSize = androidx.compose.foundation.text.TextAutoSize.StepBased(minFontSize = androidx.compose.ui.unit.TextUnit(8f, androidx.compose.ui.unit.TextUnitType.Sp), maxFontSize = Lifer.type.caption.fontSize),
                    )
                }
            }
        }
    }
}

/** A ritual running while its screen is closed: what it is and the time left (tap to open it). */
@Composable
fun RitualPill(r: RunningRitual, onOpen: () -> Unit) {
    val c = Lifer.colors
    val t = c.temple
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(r.paused, r.startedAt, r.pausedMs) {
        while (!r.paused) {
            now = System.currentTimeMillis()
            delay(1000)
        }
    }
    val left = r.remaining(now)
    Box(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), contentAlignment = Alignment.Center) {
        Row(
            Modifier
                .heightIn(min = 40.dp)
                .clip(CircleShape)
                .background(t.glass)
                .border(BorderStroke(1.dp, t.glassBorder), CircleShape)
                .background(c.card.copy(alpha = 0.6f))
                .clickable(role = Role.Button, onClick = onOpen)
                .padding(horizontal = 16.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(LucideIcons.Wind, null, tint = c.spirit, modifier = Modifier.size(16.dp))
            Spacer(Modifier.width(8.dp))
            Text(r.title.ifBlank { Rituals.styleLabel(r.style) }, style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.label)
            Spacer(Modifier.width(8.dp))
            Text(if (r.paused) "Paused" else "%02d:%02d left".format((left + 999) / 1000 / 60, (left + 999) / 1000 % 60), style = Lifer.type.footnote, color = c.muted)
        }
    }
}

/** A reading session running while its screen is closed: what's being read and the time so far (tap to open it). */
@Composable
fun ReadingPill(r: app.liferos.relay.RunningReading, onOpen: () -> Unit) {
    val c = Lifer.colors
    val t = c.temple
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(r.paused, r.startedAt, r.pauses.size) {
        now = System.currentTimeMillis()
        while (!r.paused && !r.finished) {
            delay(1000)
            now = System.currentTimeMillis()
        }
    }
    val m = (r.elapsed(now) / 60_000).toInt()
    Box(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), contentAlignment = Alignment.Center) {
        Row(
            Modifier
                .heightIn(min = 40.dp)
                .clip(CircleShape)
                .background(t.glass)
                .border(BorderStroke(1.dp, t.glassBorder), CircleShape)
                .background(c.card.copy(alpha = 0.6f))
                .clickable(role = Role.Button, onClick = onOpen)
                .padding(horizontal = 16.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(LucideIcons.BookOpen, null, tint = c.knowledge, modifier = Modifier.size(16.dp))
            Spacer(Modifier.width(8.dp))
            Text(r.title.ifBlank { "Reading" }, style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.label, maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
            Spacer(Modifier.width(8.dp))
            Text(if (r.finished) "Done" else if (r.paused) "Paused" else if (m < 60) "$m min" else "${m / 60} h %02d min".format(m % 60), style = Lifer.type.footnote, color = c.muted)
        }
    }
}

/** LiferCompanion locked: the person's fingerprint, face or screen lock opens it. */
@Composable
fun LockScreen(onUnlock: () -> Unit) {
    val c = Lifer.colors
    Column(
        Modifier.fillMaxSize().background(c.background).windowInsetsPadding(WindowInsets.navigationBars).padding(32.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        BrandMark(72.dp)
        Spacer(Modifier.height(20.dp))
        Text("LiferCompanion is locked", style = Lifer.type.title, color = c.label, textAlign = TextAlign.Center)
        Spacer(Modifier.height(6.dp))
        Text("Your journal and your day are behind it.", style = Lifer.type.subhead, color = c.muted, textAlign = TextAlign.Center)
        Spacer(Modifier.height(24.dp))
        PrimaryButton("Unlock", onClick = onUnlock, icon = LucideIcons.Fingerprint)
    }
}

/** A workout running while its screen is closed: its name and sets so far (tap to go back to it). */
@Composable
fun WorkoutPill(s: app.liferos.relay.Session, onOpen: () -> Unit) {
    val c = Lifer.colors
    val t = c.temple
    Box(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), contentAlignment = Alignment.Center) {
        Row(
            Modifier
                .heightIn(min = 40.dp)
                .clip(CircleShape)
                .background(t.glass)
                .border(BorderStroke(1.dp, t.glassBorder), CircleShape)
                .background(c.card.copy(alpha = 0.6f))
                .clickable(role = Role.Button, onClick = onOpen)
                .padding(horizontal = 16.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(LucideIcons.Dumbbell, null, tint = c.vitality, modifier = Modifier.size(16.dp))
            Spacer(Modifier.width(8.dp))
            Text(s.title, style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.label)
            Spacer(Modifier.width(8.dp))
            val resting = s.restUntil?.let { it > System.currentTimeMillis() } == true && !s.restRang
            Text(if (resting) "Resting" else "${s.setsDone} sets", style = Lifer.type.footnote, color = c.muted)
        }
    }
}
