package app.liferos.relay.ui

import android.text.format.DateFormat
import android.text.format.DateUtils
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.foundation.layout.height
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
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.liferos.relay.FocusNow
import app.liferos.relay.HabitToday
import app.liferos.relay.PhoneLine
import app.liferos.relay.TempleToday
import app.liferos.relay.Today
import app.liferos.relay.TodayUi
import app.liferos.relay.Trouble
import kotlinx.coroutines.delay
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale

/** What Today's screen can do. */
interface TodayActions {
    fun refresh()
    fun markHabit(id: String, done: Boolean)
    fun openPhone()
    fun openNotices()
    /** The Temple's Body tab. */
    fun openBody()
    /** A workout: the routine up next (null: the Temple's Train view). */
    fun startTraining(routineId: String?)
    /** The Temple's Food view. */
    fun openFood()
    /** The Games tab, on one of its games. */
    fun openGames(tab: String)
}

/** Today's food at a glance: calories and protein against the targets, and water. */
@Composable
private fun FoodTodayCard(food: app.liferos.relay.FoodGlance, actions: TodayActions) {
    val c = Lifer.colors
    LiferCard(onClick = actions::openFood) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconTile(LucideIcons.Flame, c.vitality)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text("${"%,d".format(food.kcal)} of ${"%,d".format(food.kcalTarget)} kcal", style = Lifer.type.headline, color = c.label)
                Text(listOfNotNull("${food.protein} of ${food.proteinTarget} g protein", food.waterMl?.let { "${"%.1f".format(it / 1000.0)} of ${"%.1f".format(food.waterTarget / 1000.0)} L water" }, food.fastGoal?.let { "fasting, goal ${it} h" }).joinToString(" · "), style = Lifer.type.footnote, color = c.secondary)
            }
            SecondaryButton(if (food.meals == 0) "Log a meal" else "Food", actions::openFood)
        }
        Track(if (food.kcalTarget > 0) food.kcal.toFloat() / food.kcalTarget else 0f, androidx.compose.ui.graphics.Brush.horizontalGradient(listOf(c.vitality, c.vitality)))
    }
}

/** Training at a glance: the routine up next with Start, or that today's is done. */
@Composable
private fun TrainingCard(training: app.liferos.relay.TrainingGlance, actions: TodayActions) {
    val c = Lifer.colors
    LiferCard(onClick = { actions.startTraining(null) }) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconTile(LucideIcons.Dumbbell, c.vitality)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(if (training.doneToday) "Trained today" else training.nextTitle?.let { "Up next: $it" } ?: "Training", style = Lifer.type.headline, color = c.label)
                Text(if (training.doneToday) "Well done. Your workout is in the Temple." else if (training.nextId != null) "Start it when you get to the gym." else "No routine planned today.", style = Lifer.type.footnote, color = c.secondary)
            }
            if (!training.doneToday && training.nextId != null) PrimaryButton("Start", { actions.startTraining(training.nextId) })
        }
    }
}

/** Health from this phone at a glance: Energy, steps against the person's normal, last night. */
@Composable
private fun BodyCard(body: app.liferos.relay.BodyGlance, actions: TodayActions) {
    val c = Lifer.colors
    val parts = listOfNotNull(
        body.steps?.let { s -> "${java.text.NumberFormat.getIntegerInstance().format(s)} steps" + (body.stepsNormal?.let { n -> if (s >= n) " (above your normal)" else "" } ?: "") },
        body.asleepMin?.let { "slept ${app.liferos.relay.hoursAndMinutes(it)}" },
    )
    LiferCard(onClick = actions::openBody) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconTile(LucideIcons.BatteryCharging, c.vitality)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(if (body.energy != null) "Energy ${body.energy} · ${body.label}" else "Your body today", style = Lifer.type.headline, color = c.label)
                Text(parts.joinToString(" · ").replaceFirstChar { it.uppercase() }.ifBlank { "From Health Connect on this phone" }, style = Lifer.type.footnote, color = c.muted)
            }
            Icon(LucideIcons.ChevronRight, null, tint = c.muted, modifier = Modifier.size(18.dp))
        }
    }
}

/** "Tuesday 13 October", in the phone's own language and order. */
private fun dayTitle(day: String): String = runCatching {
    val locale = Locale.getDefault()
    LocalDate.parse(day).format(DateTimeFormatter.ofPattern(DateFormat.getBestDateTimePattern(locale, "EEEEdMMMM"), locale))
}.getOrDefault(day)

/**
 * Today: your day at a glance, as LiferOS on your computer has it. The Temple's part wears the Temple's own skin
 * (neon on glass over its night sky, a lavender dawn in the light look), as it does on the computer; the rest is
 * LiferOS's grouped cards. Pull down to ask again.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TodayScreen(ui: TodayUi, phone: PhoneLine?, actions: TodayActions) {
    val c = Lifer.colors
    val today = ui.today
    PullToRefreshBox(isRefreshing = ui.loading && today != null, onRefresh = actions::refresh, modifier = Modifier.fillMaxSize().background(c.background)) {
        Column(
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .windowInsetsPadding(WindowInsets.statusBars)
                .padding(horizontal = 16.dp)
                .padding(top = 12.dp, bottom = 20.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Today", style = Lifer.type.largeTitle, color = c.label)
                    Text(today?.let { dayTitle(it.day) } ?: " ", style = Lifer.type.subhead, color = c.muted)
                }
                today?.notices?.let { n -> Bell(n.unread, n.waiting, actions::openNotices) }
                if (today != null) {
                    Spacer(Modifier.width(10.dp))
                    Avatar(
                        today.person.avatar,
                        today.person.color,
                        today.person.colorDark,
                        size = 40.dp,
                        modifier = Modifier
                            .clip(CircleShape)
                            .clickable(role = Role.Button, onClick = actions::openPhone)
                            .semantics { contentDescription = "LiferCompanion and your phone" },
                        picture = app.liferos.relay.rememberPicture(null, today.person.pictureId),
                    )
                }
            }
            ui.trouble?.let { TroubleBanner(it, today, actions) }
            when {
                today == null && ui.loading -> Waiting()
                today == null -> Unless(ui.trouble)
                else -> {
                    today.temple?.let { t -> StatusCard(today.person, t.character, t.xpToday, t.streak, t.attributes.map { AttributeLine(it.key, it.label, it.level, it.xpToday) }) }
                    today.training?.let { TrainingCard(it, actions) }
                    today.food?.let { FoodTodayCard(it, actions) }
                    today.games?.let { GamesGlanceCard(it, actions::openGames) }
                    today.body?.let { BodyCard(it, actions) }
                    today.focus?.let { FocusCard(it, today.fetchedAt) }
                    today.temple?.let { HabitsCard(it.habits, ui.marking, actions) }
                    if (today.temple == null) TempleAway(today.templeProblem)
                }
            }
            phone?.let { PhoneCard(it, actions) }
            if (today != null) {
                Text(
                    "From your computer, ${DateUtils.formatDateTime(LocalContext.current, today.fetchedAt, DateUtils.FORMAT_SHOW_TIME)}",
                    style = Lifer.type.caption,
                    color = c.muted,
                    modifier = Modifier.fillMaxWidth().padding(top = 2.dp),
                )
            }
        }
    }
}

@Composable
private fun TroubleBanner(trouble: Trouble, today: Today?, actions: TodayActions) {
    val c = Lifer.colors
    val icon = if (trouble.kind == Trouble.Kind.Unreachable) LucideIcons.WifiOff else LucideIcons.CircleAlert
    val tint = if (trouble.kind == Trouble.Kind.Other) c.red else c.amber
    val text = if (today != null && trouble.kind != Trouble.Kind.Off) "${trouble.text} This is what it said last." else trouble.text
    Banner(icon, text, tint, action = if (trouble.kind == Trouble.Kind.Off) null else "Try again", onAction = actions::refresh)
}

/** The bell: notifications not read yet, red; a request waiting for the person's answer makes it amber-ringed. */
@Composable
private fun Bell(unread: Int, waiting: Int, onOpen: () -> Unit) {
    val c = Lifer.colors
    val said = when {
        waiting > 0 -> "Notifications: $waiting waiting for your answer"
        unread > 0 -> "Notifications: $unread new"
        else -> "Notifications"
    }
    Box(
        Modifier
            .size(40.dp)
            .clip(CircleShape)
            .background(if (waiting > 0) c.amber.copy(alpha = if (c.dark) 0.22f else 0.14f) else c.fill)
            .clickable(role = Role.Button, onClick = onOpen)
            .semantics { contentDescription = said },
        contentAlignment = Alignment.Center,
    ) {
        Icon(LucideIcons.Bell, null, tint = if (waiting > 0) c.amber else c.label, modifier = Modifier.size(20.dp))
        if (unread > 0) {
            Box(
                Modifier.align(Alignment.TopEnd).size(17.dp).clip(CircleShape).background(c.red),
                contentAlignment = Alignment.Center,
            ) {
                Text(if (unread > 9) "9+" else "$unread", style = Lifer.type.caption.copy(fontSize = androidx.compose.ui.unit.TextUnit(10f, androidx.compose.ui.unit.TextUnitType.Sp)), fontWeight = FontWeight.Bold, color = Color.White)
            }
        }
    }
}

@Composable
private fun Waiting() {
    LiferCard {
        Text("Asking LiferOS on your computer…", style = Lifer.type.subhead, color = Lifer.colors.muted)
    }
}

/** Nothing from LiferOS yet, and it can't be asked: what to do. */
@Composable
private fun Unless(trouble: Trouble?) {
    LiferCard {
        Text("Your day shows here", style = Lifer.type.headline, color = Lifer.colors.label)
        Text(
            when (trouble?.kind) {
                Trouble.Kind.Closed -> "Open LiferOS on your computer, in any window, and pull down to ask again."
                Trouble.Kind.Unreachable -> "Your phone reaches LiferOS on your home Wi‑Fi, and from anywhere with Tailscale on this phone and your computer."
                else -> "Pull down to ask LiferOS on your computer again."
            },
            style = Lifer.type.subhead,
            color = Lifer.colors.muted,
        )
    }
}

/** A focus session running on the computer: how long is left (or how long so far), counting on the phone. */
@Composable
private fun FocusCard(focus: FocusNow, fetchedAt: Long) {
    val c = Lifer.colors
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    // Counts only while a session is running and this is on screen.
    LaunchedEffect(focus, fetchedAt) {
        if (focus.paused) return@LaunchedEffect
        while (true) {
            now = System.currentTimeMillis()
            delay(1000)
        }
    }
    val moved = if (focus.paused) 0L else (now - fetchedAt).coerceAtLeast(0)
    val deep = focus.kind == "deep"
    val color = if (deep) c.accent else c.dexterity
    val remaining = focus.remainingMs?.let { (it - moved).coerceAtLeast(0) }
    val elapsed = focus.elapsedMs + moved
    val minutes = { ms: Long -> val m = (ms + 59_999) / 60_000; if (m == 1L) "1 min" else "$m min" }
    LiferCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconTile(LucideIcons.Timer, color)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(if (deep) "Deep focus" else "Work", style = Lifer.type.headline, color = c.label)
                Text(
                    when {
                        focus.paused -> "Paused on your computer"
                        remaining != null -> "${minutes(remaining)} left"
                        else -> "${minutes(elapsed)} so far"
                    },
                    style = Lifer.type.footnote,
                    color = c.muted,
                )
            }
            if (focus.paused) Icon(LucideIcons.Pause, "Paused", tint = c.muted, modifier = Modifier.size(18.dp))
        }
        focus.minutes?.let { total -> Track(elapsed / (total * 60_000f), Brush.horizontalGradient(listOf(color, color)), height = 5.dp) }
    }
}

@Composable
private fun HabitsCard(habits: List<HabitToday>, marking: String?, actions: TodayActions) {
    val c = Lifer.colors
    val done = habits.count { it.done }
    LiferCard(padding = PaddingValues(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 6.dp)) {
        CardTitle("Habits today", if (habits.isEmpty()) null else if (done == habits.size) "All done" else "$done of ${habits.size} done")
        if (habits.isEmpty()) {
            Text("No habits for today. Add them in the Temple on your computer.", style = Lifer.type.subhead, color = c.muted, modifier = Modifier.padding(bottom = 10.dp))
        }
        Column {
            habits.forEachIndexed { i, habit ->
                if (i > 0) Hairline(Modifier.padding(start = 44.dp))
                val streak = if (habit.done) habit.streak.coerceAtLeast(1) else habit.streak
                val line = when {
                    marking == habit.id -> "Saving…"
                    streak <= 0 -> "Not started yet"
                    streak == 1 -> "1 day in a row"
                    else -> "$streak days in a row"
                }
                HabitCheckRow(habit.title, habit.attribute, habit.done, line, enabled = marking != habit.id) { actions.markHabit(habit.id, !habit.done) }
            }
        }
    }
}

@Composable
private fun TempleAway(problem: String?) {
    LiferCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconTile(LucideIcons.Sparkles, Lifer.colors.temple.violet)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text("The Temple", style = Lifer.type.headline, color = Lifer.colors.label)
                Text(problem ?: "Turned off for this phone in LiferOS (Settings → Phone).", style = Lifer.type.footnote, color = Lifer.colors.muted)
            }
        }
    }
}

@Composable
private fun PhoneCard(phone: PhoneLine, actions: TodayActions) {
    val c = Lifer.colors
    LiferCard(onClick = actions::openPhone) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconTile(LucideIcons.Smartphone, if (phone.ok) c.green else c.amber)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(phone.title, style = Lifer.type.headline, color = c.label)
                Text(phone.detail, style = Lifer.type.footnote, color = c.muted)
            }
            Icon(LucideIcons.ChevronRight, null, tint = c.muted, modifier = Modifier.size(18.dp))
        }
    }
}
