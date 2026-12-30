package app.liferos.relay.ui

import androidx.compose.foundation.BorderStroke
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
import androidx.compose.foundation.text.BasicTextField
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
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import app.liferos.relay.Evening
import app.liferos.relay.JournalData
import app.liferos.relay.JournalUi
import app.liferos.relay.Morning
import app.liferos.relay.SaveState
import app.liferos.relay.TempleActions
import app.liferos.relay.Trouble

private val MOODS = listOf("Hard", "Meh", "Okay", "Good", "Great")

/**
 * The journal on the phone: one private page a day with its morning preview and evening review, as in the Temple
 * on the computer. The page saves a moment after typing stops; words typed (not pasted) count toward Journaling,
 * and each day's first preview and review toward Planning. Kept here and sent later when LiferOS can't be reached.
 */
@Composable
fun JournalPane(journal: JournalUi, lockHint: Boolean, actions: TempleActions) {
    val c = Lifer.colors
    val t = c.temple
    val data = journal.data
    journal.trouble?.let { Banner(if (it.kind == Trouble.Kind.Unreachable) LucideIcons.WifiOff else LucideIcons.CircleAlert, it.text, c.amber, "Try again") { actions.journalDay(journal.day ?: "") } }
    if (data == null) {
        GlassCard { Text(if (journal.loading) "Opening your journal…" else "Your journal opens here once LiferOS on your computer answers.", style = Lifer.type.subhead, color = t.secondary) }
        return
    }
    Days(data, actions)
    if (lockHint) LockHint(actions)
    journal.conflict?.let { mine -> Clash(mine, data, actions) }
    ReviewCard(
        LucideIcons.Sunrise,
        c.dexterity,
        "Morning preview",
        if (data.morning == null) "The one thing that matters, and three to get done." else null,
        if (data.morning == null) "Plan the day" else "Change",
        { actions.sheet("morning") },
    ) {
        data.morning?.let { m ->
            if (m.focus.isNotBlank()) Text(m.focus, style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = t.label)
            for (task in m.tasks.filter { it.isNotBlank() }) Bullet(task)
            if (m.feel.isNotBlank()) Text("Wants to feel: ${m.feel}", style = Lifer.type.footnote, color = t.secondary)
        }
    }
    ReviewCard(
        LucideIcons.Sunset,
        c.spirit,
        "Evening review",
        if (data.evening == null) "What went well, what didn’t, and what you’re grateful for." else null,
        if (data.evening == null) "Review the day" else "Change",
        { actions.sheet("evening") },
    ) {
        data.evening?.let { e ->
            if (e.mood in 1..5) Text("The day was ${MOODS[e.mood - 1].lowercase()}", style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = t.label)
            if (e.wins.isNotBlank()) Line("Went well", e.wins)
            if (e.misses.isNotBlank()) Line("Didn’t", e.misses)
            if (e.grateful.isNotBlank()) Line("Grateful for", e.grateful)
        }
    }
    Page(journal, data, actions)
    when (journal.sheet) {
        "morning" -> MorningSheet(data, actions)
        "evening" -> EveningSheet(data, actions)
    }
}

/** The last week, a day at a time (a dot where there's a page). */
@Composable
private fun Days(data: JournalData, actions: TempleActions) {
    val t = Lifer.colors.temple
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        for (d in data.recent.take(7)) {
            val on = d.day == data.day
            val shape = RoundedCornerShape(14.dp)
            Column(
                Modifier
                    .clip(shape)
                    .background(if (on) t.violet.copy(alpha = if (Lifer.colors.dark) 0.32f else 0.16f) else t.glass)
                    .border(BorderStroke(1.dp, if (on) t.violet else t.glassBorder), shape)
                    .clickable(role = Role.Tab) { actions.journalDay(d.day) }
                    .padding(horizontal = 12.dp, vertical = 8.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(dayWords(d.day, data.today), style = Lifer.type.footnote, fontWeight = if (on) FontWeight.SemiBold else FontWeight.Medium, color = t.label)
                Row(horizontalArrangement = Arrangement.spacedBy(3.dp), modifier = Modifier.padding(top = 4.dp).heightIn(min = 6.dp)) {
                    if (d.written) Dot(t.violet)
                    if (d.morning) Dot(Lifer.colors.dexterity)
                    if (d.evening) Dot(t.pink)
                }
            }
        }
    }
}

@Composable
private fun Dot(color: Color) {
    Box(Modifier.size(6.dp).clip(CircleShape).background(color))
}

@Composable
private fun LockHint(actions: TempleActions) {
    val t = Lifer.colors.temple
    GlassCard(padding = 14.dp) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconTile(LucideIcons.Fingerprint, t.violet, size = 30.dp)
            Spacer(Modifier.width(12.dp))
            Text("Your journal is private. Lock LiferCompanion with your fingerprint or screen lock?", style = Lifer.type.footnote, color = t.label, modifier = Modifier.weight(1f))
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(start = 42.dp)) {
            PrimaryButton("Lock it", onClick = actions::turnOnLock)
            SecondaryButton("Not now", onClick = actions::dismissLockHint)
        }
    }
}

/** The page changed on the computer while it was written here too: which to keep. */
@Composable
private fun Clash(mine: String, data: JournalData, actions: TempleActions) {
    val c = Lifer.colors
    val t = c.temple
    GlassCard(padding = 14.dp) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(LucideIcons.CircleAlert, null, tint = c.amber, modifier = Modifier.size(18.dp))
            Spacer(Modifier.width(10.dp))
            Text("This page changed on your computer while you wrote here. Which should it keep?", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = t.label)
        }
        Text("On your computer: “${data.text.trim().take(160)}${if (data.text.trim().length > 160) "…" else ""}”", style = Lifer.type.footnote, color = t.secondary)
        Text("On this phone: “${mine.trim().take(160)}${if (mine.trim().length > 160) "…" else ""}”", style = Lifer.type.footnote, color = t.secondary)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            PrimaryButton("Keep this phone’s", onClick = actions::keepMine)
            SecondaryButton("Keep the computer’s", onClick = actions::useComputers)
        }
    }
}

@Composable
private fun ReviewCard(icon: ImageVector, tint: Color, title: String, empty: String?, action: String, onAction: () -> Unit, filled: @Composable () -> Unit) {
    val t = Lifer.colors.temple
    GlassCard(padding = 16.dp) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconTile(icon, tint, size = 30.dp)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(title, style = Lifer.type.headline, color = t.label)
                if (empty != null) Text(empty, style = Lifer.type.footnote, color = t.secondary)
            }
            Text(
                action,
                style = Lifer.type.footnote,
                fontWeight = FontWeight.SemiBold,
                color = t.violet,
                modifier = Modifier.clip(CircleShape).clickable(role = Role.Button, onClick = onAction).padding(horizontal = 8.dp, vertical = 6.dp),
            )
        }
        if (empty == null) Column(Modifier.padding(start = 42.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) { filled() }
    }
}

@Composable
private fun Bullet(text: String) {
    val t = Lifer.colors.temple
    Row(verticalAlignment = Alignment.Top) {
        Box(Modifier.padding(top = 8.dp).size(5.dp).clip(CircleShape).background(t.secondary))
        Spacer(Modifier.width(8.dp))
        Text(text, style = Lifer.type.footnote, color = t.label)
    }
}

@Composable
private fun Line(label: String, text: String) {
    val t = Lifer.colors.temple
    Column {
        Text(label, style = Lifer.type.caption, color = t.secondary)
        Text(text, style = Lifer.type.footnote, color = t.label)
    }
}

/** The page itself: writes as the person types; saved a moment after they stop. */
@Composable
private fun Page(journal: JournalUi, data: JournalData, actions: TempleActions) {
    val c = Lifer.colors
    val t = c.temple
    GlassCard(padding = 16.dp) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(dayWords(data.day, data.today), style = Lifer.type.headline, color = t.label, modifier = Modifier.weight(1f))
            Text(
                when (journal.save) {
                    SaveState.Saving -> "Saving…"
                    SaveState.Saved -> "Saved"
                    SaveState.Waiting -> "Kept here until LiferOS can be reached"
                    SaveState.Idle -> if (journal.draft != data.text) "Not saved yet" else ""
                },
                style = Lifer.type.caption,
                color = if (journal.save == SaveState.Waiting) t.cyan else t.secondary,
            )
        }
        Box(Modifier.fillMaxWidth().heightIn(min = 260.dp)) {
            if (journal.draft.isEmpty()) Text(data.prompts.firstOrNull() ?: "What’s on your mind?", style = Lifer.type.body, color = t.secondary.copy(alpha = 0.7f))
            BasicTextField(
                value = journal.draft,
                onValueChange = actions::write,
                textStyle = Lifer.type.body.copy(color = t.label),
                cursorBrush = SolidColor(t.violet),
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                enabled = journal.conflict == null,
                modifier = Modifier.fillMaxWidth().heightIn(min = 260.dp).semantics { contentDescription = "Your journal page" },
            )
        }
        if (journal.draft.isEmpty() && data.prompts.size > 1) {
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for (prompt in data.prompts.drop(1)) ChoiceChip(prompt, false, { actions.write("$prompt\n") }, t.violet)
            }
        }
        Text(
            if (data.wordsToday > 0) "${number.format(data.wordsToday)} words written in your journal today · 1 XP for every 5" else "Words you write earn Spirit · Journaling: 1 XP for every 5.",
            style = Lifer.type.caption,
            fontWeight = FontWeight.Normal,
            color = t.secondary,
        )
    }
}

@Composable
private fun Field(value: String, onChange: (String) -> Unit, label: String, lines: Int = 1) {
    OutlinedTextField(
        value = value,
        onValueChange = onChange,
        label = { Text(label) },
        minLines = lines,
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(12.dp),
        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
        colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = Lifer.colors.accent, focusedLabelColor = Lifer.colors.accent, cursorColor = Lifer.colors.accent),
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun Sheet(title: String, line: String, onClose: () -> Unit, content: @Composable () -> Unit) {
    val c = Lifer.colors
    ModalBottomSheet(onDismissRequest = onClose, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = c.card) {
        Column(
            Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .imePadding()
                .windowInsetsPadding(WindowInsets.navigationBars)
                .padding(horizontal = 20.dp)
                .padding(bottom = 20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(title, style = Lifer.type.title, color = c.label)
            Text(line, style = Lifer.type.footnote, color = c.muted)
            content()
        }
    }
}

/** The day's workouts recorded in LiferOS, in the evening review. */
@Composable
private fun DayTrainingList(data: JournalData, label: String) {
    if (data.training.isEmpty()) return
    val c = Lifer.colors
    Text(label, style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.label)
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        for (w in data.training) {
            Row(verticalAlignment = Alignment.Top) {
                Text("${w.minutes} min", style = Lifer.type.caption, color = c.muted, modifier = Modifier.width(96.dp))
                Column(Modifier.weight(1f)) {
                    Text("${w.title} · ${w.sets} ${if (w.sets == 1) "set" else "sets"}", style = Lifer.type.subhead, color = c.label)
                    if (w.exercises.isNotBlank()) Text(w.exercises, style = Lifer.type.caption, color = c.secondary)
                    for (b in w.bests) Text("🏆 New best: $b", style = Lifer.type.caption, color = c.vitality)
                }
            }
        }
    }
}

/** What's on the day in the person's calendars, above the preview or review. */
@Composable
private fun DayCalendar(data: JournalData, label: String) {
    if (data.calendar.isEmpty()) return
    val c = Lifer.colors
    Text(label, style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.label)
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        for (e in data.calendar) {
            Row(verticalAlignment = Alignment.Top) {
                Text(e.time, style = Lifer.type.caption, color = c.muted, modifier = Modifier.width(96.dp))
                Text(e.title, style = Lifer.type.subhead, color = c.label, modifier = Modifier.weight(1f))
            }
        }
    }
}

@Composable
private fun MorningSheet(data: JournalData, actions: TempleActions) {
    val m = data.morning
    var focus by rememberSaveable(data.day) { mutableStateOf(m?.focus ?: "") }
    val tasks = remember(data.day) { mutableStateListOf(*Array(3) { m?.tasks?.getOrNull(it) ?: "" }) }
    var feel by rememberSaveable(data.day) { mutableStateOf(m?.feel ?: "") }
    Sheet("Morning preview", "${dayWords(data.day, data.today)}. +20 XP the first time a day, to Spirit · Planning.", { actions.sheet(null) }) {
        DayCalendar(data, if (data.day == data.today) "Today in your calendar" else "That day in your calendar")
        Field(focus, { focus = it }, "The one thing that matters most today")
        Text("Up to three things to get done", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = Lifer.colors.label)
        for (i in 0 until 3) Field(tasks[i], { tasks[i] = it }, "Thing ${i + 1}")
        Field(feel, { feel = it }, "How do you want to feel?")
        PrimaryButton("Save the preview", onClick = { actions.saveMorning(Morning(focus.trim(), tasks.map { it.trim() }, feel.trim())) }, enabled = focus.isNotBlank() || tasks.any { it.isNotBlank() }, modifier = Modifier.fillMaxWidth())
    }
}

@Composable
private fun EveningSheet(data: JournalData, actions: TempleActions) {
    val c = Lifer.colors
    val e = data.evening
    val planned = data.morning?.tasks?.filter { it.isNotBlank() }.orEmpty()
    val done = remember(data.day) { mutableStateListOf(*Array(planned.size) { e?.done?.getOrNull(it) ?: false }) }
    var wins by rememberSaveable(data.day) { mutableStateOf(e?.wins ?: "") }
    var misses by rememberSaveable(data.day) { mutableStateOf(e?.misses ?: "") }
    var grateful by rememberSaveable(data.day) { mutableStateOf(e?.grateful ?: "") }
    var mood by rememberSaveable(data.day) { mutableStateOf(e?.mood ?: 0) }
    Sheet("Evening review", "${dayWords(data.day, data.today)}. +25 XP the first time a day, to Spirit · Planning.", { actions.sheet(null) }) {
        DayCalendar(data, if (data.day == data.today) "What was on today" else "What was on that day")
        DayTrainingList(data, if (data.day == data.today) "Training today" else "Training that day")
        if (planned.isNotEmpty()) {
            Text("This morning’s things: did they get done?", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.label)
            planned.forEachIndexed { i, task ->
                Row(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).clickable(role = Role.Checkbox) { done[i] = !done[i] }.padding(vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(
                        Modifier.size(22.dp).clip(RoundedCornerShape(7.dp)).background(if (done[i]) c.green else Color.Transparent).border(BorderStroke(2.dp, if (done[i]) c.green else c.muted), RoundedCornerShape(7.dp)),
                        contentAlignment = Alignment.Center,
                    ) {
                        if (done[i]) Icon(LucideIcons.Check, null, tint = Color.White, modifier = Modifier.size(14.dp))
                    }
                    Spacer(Modifier.width(12.dp))
                    Text(task, style = Lifer.type.subhead, color = c.label)
                }
            }
        }
        Text("How was the day?", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.label)
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            MOODS.forEachIndexed { i, word -> ChoiceChip(word, mood == i + 1, { mood = if (mood == i + 1) 0 else i + 1 }) }
        }
        Field(wins, { wins = it }, "What went well", 2)
        Field(misses, { misses = it }, "What didn’t", 2)
        Field(grateful, { grateful = it }, "What you’re grateful for", 2)
        PrimaryButton(
            "Save the review",
            onClick = { actions.saveEvening(Evening(done.toList(), wins.trim(), misses.trim(), grateful.trim(), mood)) },
            enabled = mood > 0 || wins.isNotBlank() || misses.isNotBlank() || grateful.isNotBlank(),
            modifier = Modifier.fillMaxWidth(),
        )
    }
}
