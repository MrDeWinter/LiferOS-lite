package app.liferos.relay.ui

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
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import android.app.TimePickerDialog
import android.text.format.DateFormat
import androidx.compose.foundation.background
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import app.liferos.relay.ByHandUi
import app.liferos.relay.ReadApp
import app.liferos.relay.ReadingByHand
import app.liferos.relay.ReadingRules
import app.liferos.relay.RunningReading
import app.liferos.relay.TempleActions
import kotlinx.coroutines.delay
import java.time.LocalTime
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

/** "07:42", "1:07:42" */
private fun upClock(ms: Long): String {
    val total = ms / 1000
    val h = total / 3600
    return if (h > 0) "%d:%02d:%02d".format(h, total / 60 % 60, total % 60) else "%02d:%02d".format(total / 60, total % 60)
}

private fun minutesWords(ms: Long): String {
    val m = (ms / 60_000).toInt()
    return if (m < 1) "under a minute" else if (m < 60) "$m min" else "${m / 60} h${if (m % 60 > 0) " %02d min".format(m % 60) else ""}"
}

/**
 * Reading on the phone, on the Temple's sky (Reading.kt): set up (what, and on this phone or another device), then a
 * clock counting up, then what it counted, with the apps seen on the phone to say which are for reading.
 */
@Composable
fun ReadingScreen(reading: RunningReading?, apps: List<ReadApp>, labels: Map<String, Boolean>, usageAllowed: Boolean, where: String, sent: Boolean?, ending: Boolean, actions: TempleActions, byHand: ByHandUi = ByHandUi(), problem: String? = null, waitsForUpdate: Boolean = false) {
    Box(Modifier.fillMaxSize().templeSkyFill()) {
        Column(
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .windowInsetsPadding(WindowInsets.statusBars)
                .windowInsetsPadding(WindowInsets.navigationBars)
                .imePadding()
                .padding(horizontal = 20.dp)
                .padding(top = 8.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Spacer(Modifier.weight(1f))
                Box(
                    Modifier
                        .size(40.dp)
                        .clip(CircleShape)
                        .clickable(role = Role.Button) { actions.openReading(false) }
                        .semantics { contentDescription = if (reading != null && !reading.finished) "Hide the session (it keeps going)" else "Close" },
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(LucideIcons.X, null, tint = Lifer.colors.temple.label, modifier = Modifier.size(22.dp))
                }
            }
            when {
                reading == null && byHand.open -> ByHand(byHand, actions)
                reading == null -> Setup(usageAllowed, where, actions)
                reading.finished -> Done(reading, apps, labels, sent, ending, problem, waitsForUpdate, actions)
                else -> Running(reading, ending, actions)
            }
        }
    }
}

@Composable
private fun Setup(usageAllowed: Boolean, lastWhere: String, actions: TempleActions) {
    val c = Lifer.colors
    val t = c.temple
    var title by rememberSaveable { mutableStateOf("") }
    var where by rememberSaveable { mutableStateOf(if (lastWhere == "other") "other" else "phone") }
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text("Reading", style = Lifer.type.largeTitle, color = t.label)
        Text("Books, articles and research away from your computer. 1 XP for every 2 minutes, to Knowledge · Reading.", style = Lifer.type.subhead, color = t.secondary)
    }
    GlassCard(padding = 16.dp) {
        OutlinedTextField(
            value = title,
            onValueChange = { title = it.take(120) },
            label = { Text("What are you reading? (if you like)") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(12.dp),
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
            colors = OutlinedTextFieldDefaults.colors(
                focusedBorderColor = t.violet, unfocusedBorderColor = t.glassBorder, focusedLabelColor = t.violet, unfocusedLabelColor = t.secondary,
                cursorColor = t.violet, focusedTextColor = t.label, unfocusedTextColor = t.label,
            ),
        )
        Text("Where", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = t.label)
        Segmented(listOf("phone" to "On this phone", "other" to "Another device"), where, { where = it })
        Text(
            if (where == "phone") "When you end it, LiferCompanion looks at which apps were in front during the session, and only then. Time in reading apps counts; the screen off doesn’t. App names stay on this phone."
            else "An e-reader, a paper book, a tablet without LiferCompanion. The time counts as you say, like a ritual: pause it when you stop reading.",
            style = Lifer.type.caption,
            fontWeight = FontWeight.Normal,
            color = t.secondary,
        )
    }
    if (where == "phone" && !usageAllowed) {
        GlassCard(padding = 16.dp) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconTile(LucideIcons.Smartphone, c.knowledge, size = 30.dp)
                Spacer(Modifier.width(12.dp))
                Text("Allow usage access", style = Lifer.type.headline, color = t.label)
            }
            Text(
                "To count reading on this phone, Android needs to let LiferCompanion see which app is in front. Find LiferCompanion under Usage access and turn it on, then come back. If Android says it’s a restricted setting: App info → ⋮ → Allow restricted settings, then try again.",
                style = Lifer.type.subhead,
                color = t.secondary,
            )
            SecondaryButton("Open Usage access", onClick = actions::allowUsageAccess, modifier = Modifier.fillMaxWidth())
        }
    }
    PrimaryButton(
        "Start reading",
        onClick = { actions.startReading(title, where) },
        enabled = where == "other" || usageAllowed,
        modifier = Modifier.fillMaxWidth(),
        icon = LucideIcons.BookOpen,
    )
    Text("A session counts from ${ReadingRules.MIN_MINUTES} minutes of reading, the same as on your computer.", style = Lifer.type.caption, fontWeight = FontWeight.Normal, color = t.secondary, modifier = Modifier.fillMaxWidth(), textAlign = TextAlign.Center)
    TextButton(onClick = { actions.openByHand(true) }, modifier = Modifier.fillMaxWidth()) {
        Text("Forgot the timer? Add reading time", color = t.cyan)
    }
}

/** How long, in minutes: 5-minute steps up to an hour, then 15. */
private fun longer(m: Int) = minOf(ReadingRules.MAX_MINUTES, if (m < 60) m + 5 else m + 15)
private fun shorter(m: Int) = maxOf(ReadingRules.MIN_MINUTES, if (m <= 60) m - 5 else m - 15)

/** Reading added afterwards, when the timer was forgotten: what, which day, when it started and how long. */
@Composable
private fun ByHand(state: ByHandUi, actions: TempleActions) {
    val c = Lifer.colors
    val t = c.temple
    val context = LocalContext.current
    if (state.minutes != null) {
        val counts = state.minutes > 0
        Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Spacer(Modifier.height(24.dp))
            IconTile(if (counts) LucideIcons.Sparkles else LucideIcons.BookOpen, c.knowledge, size = 64.dp)
            Text("Reading added", style = Lifer.type.largeTitle, color = t.label)
            Text(
                if (counts) "${state.minutes} min · +${ReadingRules.xp(state.minutes)} XP to Knowledge · Reading" else "Under ${ReadingRules.MIN_MINUTES} minutes, so it isn’t counted.",
                style = Lifer.type.subhead,
                color = t.secondary,
                textAlign = TextAlign.Center,
            )
            if (state.sent != null) Text(if (state.sent) "On your Temple." else keptWords(state.waitsForUpdate), style = Lifer.type.footnote, color = if (state.sent) c.green else t.cyan)
        }
        SecondaryButton("Add more", onClick = { actions.openByHand(true) }, modifier = Modifier.fillMaxWidth(), icon = LucideIcons.Plus)
        PrimaryButton("Done", onClick = { actions.openReading(false) }, modifier = Modifier.fillMaxWidth())
        return
    }
    var title by rememberSaveable { mutableStateOf("") }
    var daysBack by rememberSaveable { mutableIntStateOf(0) }
    var minutes by rememberSaveable { mutableIntStateOf(30) }
    // The start follows the day and length until the person picks one.
    var picked by rememberSaveable { mutableStateOf<Int?>(null) }
    val start = picked ?: ReadingByHand.defaultStart(daysBack, minutes)
    val problem = ReadingByHand.problem(daysBack, start, minutes)
    val is24 = DateFormat.is24HourFormat(context)
    val timeWords = LocalTime.of(start / 60, start % 60).format(if (is24) DateTimeFormatter.ofPattern("HH:mm") else DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT))
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text("Add reading time", style = Lifer.type.largeTitle, color = t.label)
        Text("Forgot to start the timer? Say when you read and it counts the same: 1 XP for every 2 minutes, to Knowledge · Reading. Any day in the last ${ReadingByHand.DAYS}.", style = Lifer.type.subhead, color = t.secondary)
    }
    GlassCard(padding = 16.dp) {
        OutlinedTextField(
            value = title,
            onValueChange = { title = it.take(120) },
            label = { Text("What did you read? (if you like)") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(12.dp),
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
            colors = OutlinedTextFieldDefaults.colors(
                focusedBorderColor = t.violet, unfocusedBorderColor = t.glassBorder, focusedLabelColor = t.violet, unfocusedLabelColor = t.secondary,
                cursorColor = t.violet, focusedTextColor = t.label, unfocusedTextColor = t.label,
            ),
        )
        StepRow(
            "Day", ReadingByHand.dayWords(daysBack),
            LucideIcons.ChevronLeft, "An earlier day", daysBack < ReadingByHand.DAYS - 1, { daysBack += 1; picked = null },
            LucideIcons.ChevronRight, "A later day", daysBack > 0, { daysBack -= 1; picked = null },
        )
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
            Text("Started", style = Lifer.type.subhead, color = t.secondary, modifier = Modifier.width(76.dp))
            SecondaryButton(timeWords, onClick = {
                TimePickerDialog(context, { _, h, m -> picked = h * 60 + m }, start / 60, start % 60, is24).show()
            }, modifier = Modifier.weight(1f), icon = LucideIcons.Clock)
        }
        StepRow(
            "How long", if (minutes < 60) "$minutes min" else "${minutes / 60} h${if (minutes % 60 > 0) " %02d".format(minutes % 60) else ""}",
            LucideIcons.Minus, "Shorter", minutes > ReadingRules.MIN_MINUTES, { minutes = shorter(minutes) },
            LucideIcons.Plus, "Longer", minutes < ReadingRules.MAX_MINUTES, { minutes = longer(minutes) },
        )
    }
    val said = problem ?: state.problem
    if (said != null) Text(said, style = Lifer.type.footnote, color = c.red, modifier = Modifier.fillMaxWidth(), textAlign = TextAlign.Center)
    PrimaryButton(
        if (state.adding) "Adding…" else "Add ${ReadingRules.xp(minutes)} XP of reading",
        onClick = { actions.addReading(title, ReadingByHand.startOf(daysBack, start), minutes) },
        enabled = problem == null && !state.adding,
        modifier = Modifier.fillMaxWidth(),
        icon = LucideIcons.BookOpen,
    )
    TextButton(onClick = { actions.openByHand(false) }, modifier = Modifier.fillMaxWidth()) {
        Text("Back to the timer", color = t.secondary)
    }
}

@Composable
private fun StepRow(
    label: String, value: String,
    lessIcon: ImageVector, lessLabel: String, lessOn: Boolean, onLess: () -> Unit,
    moreIcon: ImageVector, moreLabel: String, moreOn: Boolean, onMore: () -> Unit,
) {
    val t = Lifer.colors.temple
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
        Text(label, style = Lifer.type.subhead, color = t.secondary, modifier = Modifier.width(76.dp))
        StepDot(lessIcon, lessLabel, lessOn, onLess)
        Text(value, style = Lifer.type.headline, color = t.label, textAlign = TextAlign.Center, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).semantics { contentDescription = "$label: $value" })
        StepDot(moreIcon, moreLabel, moreOn, onMore)
    }
}

@Composable
private fun StepDot(icon: ImageVector, label: String, on: Boolean, onClick: () -> Unit) {
    val t = Lifer.colors.temple
    Box(
        Modifier.size(48.dp).clip(CircleShape).background(t.track).clickable(enabled = on, role = Role.Button, onClick = onClick).semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) { Icon(icon, null, tint = if (on) t.label else t.secondary.copy(alpha = 0.4f), modifier = Modifier.size(22.dp)) }
}

@Composable
private fun Running(r: RunningReading, ending: Boolean, actions: TempleActions) {
    val c = Lifer.colors
    val t = c.temple
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(r.paused, r.startedAt, r.pauses.size) {
        now = System.currentTimeMillis()
        while (!r.paused) {
            delay(1000)
            now = System.currentTimeMillis()
        }
    }
    var confirmEnd by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Spacer(Modifier.height(24.dp))
        IconTile(if (r.onPhone) LucideIcons.Smartphone else LucideIcons.BookOpen, c.knowledge, size = 56.dp)
        Spacer(Modifier.height(8.dp))
        Text(r.title.ifBlank { "Reading" }, style = Lifer.type.title, color = t.label, textAlign = TextAlign.Center, maxLines = 2, overflow = TextOverflow.Ellipsis)
        Text(if (r.paused) "Paused" else if (r.onPhone) "On this phone" else "On another device", style = Lifer.type.subhead, color = t.secondary)
        Spacer(Modifier.height(12.dp))
        Text(upClock(r.elapsed(now)), style = Lifer.type.number.copy(fontSize = 56.sp), color = t.label)
    }
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterHorizontally)) {
        if (r.paused) PrimaryButton("Go on", onClick = actions::resumeReading, icon = LucideIcons.Play) else SecondaryButton("Pause", onClick = actions::pauseReading, icon = LucideIcons.Pause)
        SecondaryButton(if (ending) "Ending…" else "End", onClick = { confirmEnd = true }, enabled = !ending, icon = LucideIcons.Square)
    }
    Text(
        if (r.onPhone) "Go and read: open your book, article or browser. Come back here (or tap the notification) to end it."
        else "Put the phone down and read. Pause it if you stop for a while.",
        style = Lifer.type.caption,
        fontWeight = FontWeight.Normal,
        color = t.secondary,
        modifier = Modifier.fillMaxWidth(),
        textAlign = TextAlign.Center,
    )
    if (confirmEnd) {
        AlertDialog(
            onDismissRequest = { confirmEnd = false },
            title = { Text("End this session?") },
            text = { Text(if (r.onPhone) "LiferCompanion will look at which apps were in front while it ran, and count the reading." else "Its ${minutesWords(r.elapsed(now))} go on your Temple${if (r.elapsed(now) < ReadingRules.MIN_MINUTES * 60_000L) " (under ${ReadingRules.MIN_MINUTES} minutes doesn’t count)" else ""}.") },
            confirmButton = {
                TextButton(onClick = {
                    confirmEnd = false
                    actions.endReading()
                }) { Text("End it") }
            },
            dismissButton = { TextButton(onClick = { confirmEnd = false }) { Text("Keep reading") } },
        )
    }
}

private fun keptWords(waitsForUpdate: Boolean) =
    if (waitsForUpdate) "Kept on this phone until LiferOS on your computer is updated." else "Kept on this phone until LiferOS can be reached."

@Composable
private fun Done(r: RunningReading, apps: List<ReadApp>, labels: Map<String, Boolean>, sent: Boolean?, sending: Boolean, problem: String?, waitsForUpdate: Boolean, actions: TempleActions) {
    val c = Lifer.colors
    val t = c.temple
    val minutes = ReadingRules.minutes(r, labels)
    val counts = minutes > 0
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Spacer(Modifier.height(24.dp))
        IconTile(if (counts) LucideIcons.Sparkles else LucideIcons.BookOpen, c.knowledge, size = 64.dp)
        Text("Reading done", style = Lifer.type.largeTitle, color = t.label)
        Text(
            when {
                counts -> "$minutes min · +${ReadingRules.xp(minutes)} XP to Knowledge · Reading"
                r.onPhone && apps.none { it.reading } -> "No reading app was in front, so nothing counts. If you read in one of the apps below, say so."
                else -> "Under ${ReadingRules.MIN_MINUTES} minutes of reading, so it isn’t counted."
            },
            style = Lifer.type.subhead,
            color = t.secondary,
            textAlign = TextAlign.Center,
        )
        if (sent != null && (counts || sent)) {
            Text(if (sent) "On your Temple." else keptWords(waitsForUpdate), style = Lifer.type.footnote, color = if (sent) c.green else t.cyan, textAlign = TextAlign.Center)
        }
        if (sending) Text("Sending to LiferOS…", style = Lifer.type.footnote, color = t.secondary)
    }
    // It didn't go: said here, with Send again (closing keeps it on the phone to go later, never thrown away).
    if (problem != null && counts) {
        GlassCard(padding = 16.dp) {
            Text("Not on your Temple yet", style = Lifer.type.headline, color = t.label)
            Text(problem, style = Lifer.type.subhead, color = t.secondary)
            Text("Closing keeps it on this phone; it goes with the next round.", style = Lifer.type.footnote, color = t.secondary)
            SecondaryButton(if (sending) "Sending…" else "Send again", onClick = actions::sendReading, modifier = Modifier.fillMaxWidth())
        }
    }
    if (r.onPhone && apps.isNotEmpty()) {
        GlassCard(padding = 16.dp) {
            Text("Apps during the session", style = Lifer.type.headline, color = t.label)
            Text("Say which are for reading. LiferCompanion remembers it for next time; only the times go to LiferOS.", style = Lifer.type.footnote, color = t.secondary)
            for (app in apps) {
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth().padding(vertical = 2.dp)) {
                    Column(Modifier.weight(1f)) {
                        Text(app.name, style = Lifer.type.body, color = t.label, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text("${minutesWords(app.ms)} · ${if (app.reading) "counts as reading" else "doesn’t count"}", style = Lifer.type.caption, fontWeight = FontWeight.Normal, color = t.secondary)
                    }
                    Switch(
                        checked = app.reading,
                        onCheckedChange = { actions.labelReadingApp(app.pkg, it) },
                        colors = SwitchDefaults.colors(checkedTrackColor = t.fillA, checkedThumbColor = Color.White, checkedBorderColor = t.fillA),
                        modifier = Modifier.semantics { contentDescription = "${app.name} counts as reading" },
                    )
                }
            }
        }
    }
    PrimaryButton("Done", onClick = { actions.openReading(false) }, modifier = Modifier.fillMaxWidth())
}
