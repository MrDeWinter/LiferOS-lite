package app.liferos.relay.ui

import android.text.format.DateUtils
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
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.liferos.relay.BodyUi
import app.liferos.relay.GoalView
import app.liferos.relay.HabitView
import app.liferos.relay.JournalUi
import app.liferos.relay.QuestView
import app.liferos.relay.RunningRitual
import app.liferos.relay.TempleActions
import app.liferos.relay.TempleData
import app.liferos.relay.TempleTab
import app.liferos.relay.TempleUi
import app.liferos.relay.TodayPerson
import app.liferos.relay.Trouble
import app.liferos.relay.ViceView
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * The Temple on the phone: its own skin (the sky as the page, see-through glass on it), the status window with
 * the attributes that open to their parts, a Today strip (the ritual, the morning preview and evening review, the
 * journal), habits and things to avoid for today or yesterday, quests, the latest XP; the journal; and goals.
 * Pull down to ask LiferOS again.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TempleScreen(ui: TempleUi, journal: JournalUi, person: TodayPerson?, ritual: RunningRitual?, lockHint: Boolean, actions: TempleActions, body: BodyUi = BodyUi(), training: app.liferos.relay.TrainingUi = app.liferos.relay.TrainingUi(), trainingActions: app.liferos.relay.TrainingActions? = null, food: app.liferos.relay.FoodUi = app.liferos.relay.FoodUi(), foodActions: app.liferos.relay.FoodActions? = null, mealPhoto: (String) -> java.io.File? = { null }, moves: app.liferos.relay.MovesUi? = null, moveActions: app.liferos.relay.MoveActions? = null, recording: Boolean = false, reading: app.liferos.relay.RunningReading? = null) {
    val t = Lifer.colors.temple
    val onBody = ui.tab == TempleTab.Body
    val onTrain = ui.tab == TempleTab.Train
    val onFood = ui.tab == TempleTab.Food
    // Training's plan is asked for when its view opens, and the food log too.
    androidx.compose.runtime.LaunchedEffect(onTrain) { if (onTrain) trainingActions?.refreshTraining() }
    androidx.compose.runtime.LaunchedEffect(onFood) { if (onFood) foodActions?.refreshFood() }
    PullToRefreshBox(
        isRefreshing = if (onBody) body.loading && body.data != null else if (onTrain) training.loading && training.data != null else if (onFood) food.loading && food.data != null else ui.loading && ui.data != null,
        onRefresh = if (onBody) actions::refreshBody else if (onTrain) ({ trainingActions?.refreshTraining(); Unit }) else if (onFood) ({ foodActions?.refreshFood(); Unit }) else actions::refreshTemple,
        modifier = Modifier.fillMaxSize().templeSkyFill(),
    ) {
        Column(
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .windowInsetsPadding(WindowInsets.statusBars)
                .padding(horizontal = 16.dp)
                .padding(top = 12.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Column {
                // The title in the Temple's violet to pink, as on the computer.
                Text("The Temple", style = Lifer.type.largeTitle.merge(TextStyle(brush = Brush.horizontalGradient(listOf(t.violet, t.pink)))))
                Text("Your real life, played as a game.", style = Lifer.type.subhead, color = t.secondary)
            }
            Segmented(listOf(TempleTab.Overview to "Status", TempleTab.Body to "Body", TempleTab.Food to "Food", TempleTab.Train to "Train", TempleTab.Journal to "Journal", TempleTab.Goals to "Goals"), ui.tab, actions::tab)
            if (!onBody && !onTrain && !onFood) ui.trouble?.let { trouble ->
                Banner(if (trouble.kind == Trouble.Kind.Unreachable) LucideIcons.WifiOff else LucideIcons.CircleAlert, if (ui.data != null && trouble.kind != Trouble.Kind.Off) "${trouble.text} This is what it said last." else trouble.text, Lifer.colors.amber, "Try again", actions::refreshTemple)
            }
            ui.note?.let { Banner(LucideIcons.CircleAlert, it, Lifer.colors.red) }
            if (ui.waiting > 0) {
                Banner(LucideIcons.Clock, if (ui.waiting == 1) "One thing you did here waits on this phone. It goes to LiferOS as soon as it can be reached." else "${ui.waiting} things you did here wait on this phone. They go to LiferOS as soon as it can be reached.", t.cyan)
            }
            val data = ui.data
            when (ui.tab) {
                TempleTab.Overview -> if (data == null) Waiting(ui.loading) else Overview(data, ui, person, ritual, actions, reading)
                TempleTab.Body -> BodyPane(body, actions)
                TempleTab.Food -> if (foodActions != null) FoodPane(food, foodActions, mealPhoto, actions::connectHealth)
                TempleTab.Train -> if (trainingActions != null) TrainPane(training, trainingActions, actions::connectHealth, moves, moveActions, recording)
                TempleTab.Journal -> JournalPane(journal, lockHint, actions)
                TempleTab.Goals -> if (data == null) Waiting(ui.loading) else Goals(data, ui, actions)
            }
            if (onFood) {
                food.data?.let { Text("From your computer, ${DateUtils.formatDateTime(androidx.compose.ui.platform.LocalContext.current, it.fetchedAt, DateUtils.FORMAT_SHOW_TIME)}", style = Lifer.type.caption, color = t.secondary) }
            } else if (onTrain) {
                training.data?.let { Text("From your computer, ${DateUtils.formatDateTime(androidx.compose.ui.platform.LocalContext.current, it.fetchedAt, DateUtils.FORMAT_SHOW_TIME)}", style = Lifer.type.caption, color = t.secondary) }
            } else if (onBody) {
                body.data?.let { Text("From your computer, ${DateUtils.formatDateTime(androidx.compose.ui.platform.LocalContext.current, it.fetchedAt, DateUtils.FORMAT_SHOW_TIME)}", style = Lifer.type.caption, color = t.secondary) }
            } else if (data != null) {
                Text("From your computer, ${DateUtils.formatDateTime(androidx.compose.ui.platform.LocalContext.current, data.fetchedAt, DateUtils.FORMAT_SHOW_TIME)}", style = Lifer.type.caption, color = t.secondary)
            }
        }
    }
}

@Composable
private fun Waiting(loading: Boolean) {
    GlassCard {
        Text(if (loading) "Asking LiferOS on your computer…" else "Your Temple shows here once LiferOS on your computer answers. Pull down to ask again.", style = Lifer.type.subhead, color = Lifer.colors.temple.secondary)
    }
}

@Composable
private fun Overview(data: TempleData, ui: TempleUi, person: TodayPerson?, ritual: RunningRitual?, actions: TempleActions, reading: app.liferos.relay.RunningReading? = null) {
    StatusCard(
        person,
        data.character,
        data.xpToday,
        data.streak,
        data.attributes.map { AttributeLine(it.key, it.label, it.level, it.xpToday, it.subs) },
        open = ui.open,
        onAttribute = actions::openAttribute,
        glass = true,
    )
    Stats(data)
    TodayStrip(data, ritual, actions, reading, ui.learning)
    if (ui.learning.open) LearningSheet(ui.learning, actions)
    Habits(data, ui, actions)
    if (data.vices.isNotEmpty()) Avoid(data.vices, ui, actions)
    Quests(data.quests, ui, actions)
    Latest(data)
}

/** Four tiles, as the Temple's overview has them under its status window. */
@Composable
private fun Stats(data: TempleData) {
    val c = Lifer.colors
    val t = c.temple
    val due = data.habits.filter { it.todayDue }
    val tiles = listOf(
        Triple(LucideIcons.Flame to c.amber, "Streak", (if (data.streak == 1) "1 day" else "${data.streak} days") to "Days in a row with XP"),
        Triple(LucideIcons.TrendingUp to t.cyan, "This week", "${number.format(data.xpWeek)} XP" to "XP since the week began"),
        Triple(LucideIcons.Repeat to t.violet, "Habits today", "${due.count { it.todayDone }} of ${due.size}" to if (due.all { it.todayDone }) "All done" else "${due.count { !it.todayDone }} to go"),
        Triple(LucideIcons.Gem to t.pink, "Quests done", "${data.questsDone30}" to "In the last 30 days"),
    )
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        for (pair in tiles.chunked(2)) {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                for ((icon, title, value) in pair) {
                    GlassCard(Modifier.weight(1f), padding = 14.dp) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(title, style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = t.label, modifier = Modifier.weight(1f))
                            Icon(icon.first, null, tint = icon.second, modifier = Modifier.size(17.dp))
                        }
                        Column {
                            Text(value.first, style = Lifer.type.title, color = t.label)
                            Text(value.second, style = Lifer.type.caption, fontWeight = FontWeight.Normal, color = t.secondary)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun TodayStrip(data: TempleData, ritual: RunningRitual?, actions: TempleActions, reading: app.liferos.relay.RunningReading? = null, learning: app.liferos.relay.LearningUi = app.liferos.relay.LearningUi()) {
    val c = Lifer.colors
    val ritualLine = when {
        ritual == null -> "Breathwork, meditation, quiet"
        ritual.finished -> "Done · ${ritual.minutesDone ?: 0} min"
        ritual.paused -> "Paused"
        else -> "${(ritual.remaining() + 59_999) / 60_000} min left"
    }
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        StripTile(LucideIcons.Wind, c.spirit, "Ritual", ritualLine, if (ritual != null && !ritual.finished) "Open" else "Start") { actions.openRitual(true) }
        val readingLine = when {
            reading == null -> "On this phone or an e-reader"
            reading.finished -> "Done"
            reading.paused -> "Paused"
            else -> "${reading.elapsed() / 60_000} min so far"
        }
        StripTile(LucideIcons.BookOpen, c.knowledge, "Reading", readingLine, if (reading != null) "Open" else "Start") { actions.openReading(true) }
        // Learning apps (Duolingo and others) count by themselves; the tile says today's and opens the switches.
        val learningLine = when (val m = learning.today) {
            null -> "Duolingo and others"
            0 -> "Nothing yet today"
            else -> "$m min today"
        }
        StripTile(LucideIcons.GraduationCap, c.knowledge, "Learning apps", learningLine, if (learning.today == null) "Set up" else "See") { actions.openLearning(true) }
        StripTile(LucideIcons.Sunrise, c.dexterity, "Morning preview", if (data.journalMorning) "Planned" else "Plan the day", if (data.journalMorning) "See" else "Plan") {
            actions.tab(TempleTab.Journal)
            actions.sheet("morning")
        }
        StripTile(LucideIcons.Sunset, c.spirit, "Evening review", if (data.journalEvening) "Reviewed" else "Look back on today", if (data.journalEvening) "See" else "Review") {
            actions.tab(TempleTab.Journal)
            actions.sheet("evening")
        }
        StripTile(LucideIcons.NotebookPen, c.spirit, "Journal", if (data.journalWords > 0) "${number.format(data.journalWords)} words today" else "Write it out", "Write") { actions.tab(TempleTab.Journal) }
    }
}

@Composable
private fun StripTile(icon: ImageVector, tint: Color, title: String, line: String, action: String, onClick: () -> Unit) {
    val t = Lifer.colors.temple
    val shape = RoundedCornerShape(18.dp)
    Column(
        Modifier
            .width(158.dp)
            .clip(shape)
            .background(t.glass)
            .border(BorderStroke(1.dp, t.glassBorder), shape)
            .clickable(role = Role.Button, onClick = onClick)
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        IconTile(icon, tint, size = 30.dp)
        Column {
            Text(title, style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = t.label, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(line, style = Lifer.type.caption, fontWeight = FontWeight.Normal, color = t.secondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Text(action, style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = t.violet)
    }
}

@Composable
private fun Habits(data: TempleData, ui: TempleUi, actions: TempleActions) {
    val t = Lifer.colors.temple
    val yesterday = ui.habitsDay == 1
    GlassCard(padding = 16.dp) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("Habits", style = Lifer.type.headline, color = t.label)
                Text("Each day in a row is worth more.", style = Lifer.type.footnote, color = t.secondary)
            }
            Segmented(listOf(0 to "Today", 1 to "Yesterday"), ui.habitsDay, actions::habitsDay, Modifier.width(172.dp))
        }
        if (data.habits.isEmpty()) {
            Text("No habits yet. Add them in the Temple on your computer.", style = Lifer.type.subhead, color = t.secondary)
        }
        Column {
            data.habits.forEachIndexed { i, h ->
                if (i > 0) Hairline(Modifier.padding(start = 44.dp), color = t.glassBorder)
                HabitLine(h, yesterday, ui.busy == h.id) { actions.habit(h.id, !(if (yesterday) h.yesterdayDone else h.todayDone)) }
            }
        }
    }
}

@Composable
private fun HabitLine(h: HabitView, yesterday: Boolean, busy: Boolean, onToggle: () -> Unit) {
    val due = if (yesterday) h.yesterdayDue else h.todayDue
    val done = if (yesterday) h.yesterdayDone else h.todayDone
    val line = when {
        busy -> "Saving…"
        !due -> if (yesterday) "Wasn’t due yesterday" else "Not due today"
        h.streak > 1 -> "${h.part} · ${h.streak} days in a row${if (h.best > h.streak) " (best ${h.best})" else ""}"
        h.streak == 1 -> "${h.part} · 1 day in a row"
        else -> h.part
    }
    HabitCheckRow(h.title, h.attribute, done, line, enabled = due && !busy, onToggle = onToggle)
}

@Composable
private fun Avoid(vices: List<ViceView>, ui: TempleUi, actions: TempleActions) {
    val c = Lifer.colors
    val t = c.temple
    val yesterday = ui.habitsDay == 1
    GlassCard(padding = 16.dp) {
        Text("Things to avoid", style = Lifer.type.headline, color = t.label)
        vices.forEachIndexed { i, v ->
            if (i > 0) Hairline(color = t.glassBorder)
            val mark = if (yesterday) v.yesterday else v.today
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconTile(LucideIcons.Ban, c.endurance, size = 30.dp)
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text("Staying away from ${v.title}", style = Lifer.type.body, color = t.label, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    Text(
                        when {
                            ui.busy == v.id -> "Saving…"
                            v.run > 1 -> "${v.run} clean days in a row${if (v.best > v.run) " (best ${v.best})" else ""}"
                            v.run == 1 -> "1 clean day"
                            else -> "Each clean day counts"
                        },
                        style = Lifer.type.footnote,
                        color = t.secondary,
                    )
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(start = 42.dp)) {
                ChoiceChip(if (yesterday) "Clean yesterday" else "Clean today", mark == 'c', { actions.vice(v.id, if (mark == 'c') '.' else 'c') }, c.endurance)
                ChoiceChip("I slipped", mark == 's', { actions.vice(v.id, if (mark == 's') '.' else 's') }, c.red)
            }
        }
    }
}

@Composable
internal fun Quests(quests: List<QuestView>, ui: TempleUi, actions: TempleActions) {
    val c = Lifer.colors
    val t = c.temple
    val suggested = quests.filter { it.suggestedBy != null }
    val taken = quests.filter { it.suggestedBy == null }
    if (suggested.isNotEmpty()) {
        GlassCard(padding = 16.dp) {
            Text("Suggested for you", style = Lifer.type.headline, color = t.label)
            Text("Nothing counts until you accept one.", style = Lifer.type.caption, fontWeight = FontWeight.Normal, color = t.secondary)
            suggested.forEachIndexed { i, q ->
                if (i > 0) Hairline(color = t.glassBorder)
                SuggestionLine(q, ui.busy == q.id, actions)
            }
        }
    }
    // To do and Done, as the computer's Quests: finished one-off quests out of the way (the last week's).
    val open = taken.filterNot { it.behind }
    val finished = taken.filter { it.behind }
    var showDone by rememberSaveable { mutableStateOf(false) }
    val shown = if (showDone && finished.isNotEmpty()) finished else open
    GlassCard(padding = 16.dp) {
        Text("Quests", style = Lifer.type.headline, color = t.label)
        if (taken.isEmpty()) Text("No quests yet. Set them in the Temple on your computer.", style = Lifer.type.subhead, color = t.secondary)
        if (finished.isNotEmpty()) Segmented(listOf(false to "To do · ${open.size}", true to "Done · ${finished.size}"), showDone, { showDone = it })
        if (shown.isEmpty() && taken.isNotEmpty()) Text("Nothing left to do. Set new quests in the Temple on your computer.", style = Lifer.type.subhead, color = t.secondary)
        shown.forEachIndexed { i, q ->
            if (i > 0) Hairline(color = t.glassBorder)
            QuestLine(q, ui.busy == q.id, actions)
        }
    }
}

/** A quest an agent suggested: what it is, why, and Accept or Not now. */
@Composable
private fun SuggestionLine(q: QuestView, busy: Boolean, actions: TempleActions) {
    val c = Lifer.colors
    val t = c.temple
    val color = c.attribute(q.attribute)
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconTile(attributeIcon(q.attribute), color, size = 30.dp)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(q.title, style = Lifer.type.body, color = t.label, maxLines = 2, overflow = TextOverflow.Ellipsis)
                Text("${q.line} · ${number.format(q.target)} ${q.unit} · +${q.xp} XP", style = Lifer.type.caption, fontWeight = FontWeight.Normal, color = t.secondary)
            }
        }
        Column(Modifier.padding(start = 42.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (!q.why.isNullOrBlank()) Text(q.why, style = Lifer.type.footnote, color = t.label)
            Text("Suggested by ${q.suggestedBy}", style = Lifer.type.caption, color = t.secondary)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                PrimaryButton(if (busy) "…" else "Accept", onClick = { actions.answerSuggestion(q.id, true) }, enabled = !busy)
                SecondaryButton("Not now", onClick = { actions.answerSuggestion(q.id, false) }, enabled = !busy)
            }
        }
    }
}

@Composable
private fun QuestLine(q: QuestView, busy: Boolean, actions: TempleActions) {
    val c = Lifer.colors
    val t = c.temple
    val color = c.attribute(q.attribute)
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconTile(if (q.done) LucideIcons.Trophy else attributeIcon(q.attribute), color, size = 30.dp)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(q.title, style = Lifer.type.body, color = t.label, maxLines = 2, overflow = TextOverflow.Ellipsis)
                Text("${q.line} · +${q.xp} XP", style = Lifer.type.caption, fontWeight = FontWeight.Normal, color = t.secondary)
            }
            when {
                q.done -> Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(LucideIcons.CircleCheck, null, tint = c.green, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(4.dp))
                    Text(when (q.repeat) { "week" -> "Done this week"; "month" -> "Done this month"; else -> "Done" }, style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.green)
                }
                q.claim -> PrimaryButton(if (busy) "…" else "Claim", onClick = { actions.claim(q.id) }, enabled = !busy)
            }
        }
        Row(Modifier.padding(start = 42.dp), verticalAlignment = Alignment.CenterVertically) {
            Track(q.count.toFloat() / q.target.coerceAtLeast(1), Brush.horizontalGradient(listOf(color, color)), Modifier.weight(1f), height = 5.dp, track = t.track)
            Spacer(Modifier.width(10.dp))
            Text("${number.format(q.count)} of ${number.format(q.target)} ${q.unit}", style = Lifer.type.caption, color = t.secondary)
        }
        if (q.late || (q.claimedToday && !q.done)) {
            Row(Modifier.padding(start = 42.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                if (q.late) Text("Its last day has passed", style = Lifer.type.caption, color = c.amber)
                if (q.claimedToday && !q.done) {
                    Row(
                        Modifier.clip(CircleShape).clickable(role = Role.Button, enabled = !busy) { actions.undo(q.id) }.padding(horizontal = 6.dp, vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(LucideIcons.RotateCcw, null, tint = t.secondary, modifier = Modifier.size(13.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("Take back today’s", style = Lifer.type.caption, color = t.secondary)
                    }
                }
            }
        }
    }
}

/** A clock time from an ISO time in the phone's own way ("14:32"), or "" when there's none. */
fun clockOf(iso: String): String = runCatching {
    val at = runCatching { java.time.Instant.parse(iso) }.getOrElse { java.time.OffsetDateTime.parse(iso).toInstant() }
    at.atZone(java.time.ZoneId.systemDefault()).toLocalTime().format(DateTimeFormatter.ofLocalizedTime(java.time.format.FormatStyle.SHORT))
}.getOrDefault("")

/** "Today · 14:32", "Mon 8 Dec · 07:10" (the day alone when there's no time). */
fun dayAndTime(day: String, iso: String, today: String = LocalDate.now().toString()): String =
    listOf(dayWords(day, today), clockOf(iso)).filter { it.isNotEmpty() }.joinToString(" · ")

/** "Today", "Yesterday", or the day in the phone's own words. */
fun dayWords(day: String, today: String): String = when (day) {
    today -> "Today"
    runCatching { LocalDate.parse(today).minusDays(1).toString() }.getOrNull() -> "Yesterday"
    else -> runCatching {
        val locale = Locale.getDefault()
        LocalDate.parse(day).format(DateTimeFormatter.ofPattern(android.text.format.DateFormat.getBestDateTimePattern(locale, "EEEdMMM"), locale))
    }.getOrDefault(day)
}

@Composable
private fun Latest(data: TempleData) {
    val c = Lifer.colors
    val t = c.temple
    if (data.latest.isEmpty()) return
    GlassCard(padding = 16.dp) {
        Column {
            Text("Latest XP", style = Lifer.type.headline, color = t.label)
            Text("What earned it", style = Lifer.type.footnote, color = t.secondary)
        }
        data.latest.forEachIndexed { i, l ->
            if (i > 0) Hairline(color = t.glassBorder)
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.heightIn(min = 40.dp)) {
                IconTile(attributeIcon(l.attribute ?: ""), c.attribute(l.attribute ?: ""), size = 28.dp)
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text(l.label, style = Lifer.type.subhead, color = t.label, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(listOf(dayWords(l.day, data.day), l.time).filter { it.isNotEmpty() }.joinToString(" · "), style = Lifer.type.caption, fontWeight = FontWeight.Normal, color = t.secondary)
                }
                Text("+${number.format(l.xp)} XP", style = Lifer.type.footnote, fontWeight = FontWeight.Bold, color = t.label)
            }
        }
    }
}

@Composable
private fun Goals(data: TempleData, ui: TempleUi, actions: TempleActions) {
    val t = Lifer.colors.temple
    if (data.goals.isEmpty()) {
        GlassCard {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(LucideIcons.Flag, null, tint = t.violet, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(10.dp))
                Text("No goals yet. Set them in the Temple on your computer: why, by when, and the steps to get there.", style = Lifer.type.subhead, color = t.secondary)
            }
        }
        return
    }
    for (g in data.goals) Goal(g, data, ui, actions)
}

@Composable
private fun Goal(g: GoalView, data: TempleData, ui: TempleUi, actions: TempleActions) {
    val c = Lifer.colors
    val t = c.temple
    val color = c.attribute(g.attribute)
    val done = g.status == "done"
    GlassCard(padding = 16.dp) {
        Row(verticalAlignment = Alignment.Top) {
            IconTile(if (done) LucideIcons.Trophy else LucideIcons.Flag, color, size = 32.dp)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(g.title, style = Lifer.type.headline, color = t.label)
                if (g.why.isNotBlank()) Text(g.why, style = Lifer.type.footnote, color = t.secondary)
                g.target?.let { Text("Reached by itself: $it", style = Lifer.type.footnote, color = t.label) }
                val by = g.by?.let { "By ${dayWords(it, data.day)}" }
                val left = g.daysLeft?.let { if (it > 1) "$it days left" else if (it == 1) "1 day left" else if (it == 0) "Today’s the day" else "Its date has passed" }
                val line = if (done) "Reached it" else listOfNotNull(by, left).joinToString(" · ")
                if (line.isNotEmpty()) Text(line, style = Lifer.type.caption, color = if (!done && (g.daysLeft ?: 1) < 0) c.amber else t.secondary)
            }
        }
        Track(g.share, Brush.horizontalGradient(listOf(color, color)), height = 6.dp, track = t.track)
        if (g.steps.isNotEmpty()) {
            Column {
                for (s in g.steps) {
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .heightIn(min = 44.dp)
                            .clip(RoundedCornerShape(10.dp))
                            .clickable(enabled = !done && ui.busy != s.id, role = Role.Checkbox) { actions.step(g.id, s.id, !s.done) }
                            .padding(vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Box(
                            Modifier
                                .size(22.dp)
                                .clip(RoundedCornerShape(7.dp))
                                .background(if (s.done) color else Color.Transparent)
                                .border(BorderStroke(2.dp, if (s.done) color else t.secondary.copy(alpha = 0.6f)), RoundedCornerShape(7.dp)),
                            contentAlignment = Alignment.Center,
                        ) {
                            if (s.done) Icon(LucideIcons.Check, null, tint = Color.White, modifier = Modifier.size(14.dp))
                        }
                        Spacer(Modifier.width(12.dp))
                        Text(s.text, style = Lifer.type.subhead, color = if (s.done) t.secondary else t.label, modifier = Modifier.weight(1f))
                        if (ui.busy == s.id) Text("Saving…", style = Lifer.type.caption, color = t.secondary)
                    }
                }
            }
        }
        val linked = data.quests.filter { it.id in g.quests }
        if (linked.isNotEmpty()) {
            Hairline(color = t.glassBorder)
            for (q in linked) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(if (q.done) LucideIcons.CircleCheck else LucideIcons.Gem, null, tint = if (q.done) c.green else t.pink, modifier = Modifier.size(15.dp))
                    Spacer(Modifier.width(8.dp))
                    Text(q.title, style = Lifer.type.footnote, color = t.label, modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text("${q.count} of ${q.target}", style = Lifer.type.caption, color = t.secondary)
                }
            }
        }
    }
}
