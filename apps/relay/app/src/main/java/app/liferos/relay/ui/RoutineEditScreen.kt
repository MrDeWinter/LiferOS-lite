package app.liferos.relay.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.liferos.relay.PlanExercise
import app.liferos.relay.Routines
import app.liferos.relay.Training
import app.liferos.relay.TrainingActions
import app.liferos.relay.TrainingUi
import java.text.DateFormatSymbols
import java.util.Calendar

/**
 * A routine built or changed on the phone (RoutineDraft.kt), as the computer's routine editor does it: its name, its
 * days (on set days) or its turn, its exercises in order with their sets, weights, goals, rest, warm-ups and how they
 * move on next time, supersets with the next one, and notes. Solid cards and the workout's steppers, for one hand.
 */
@Composable
fun RoutineEditScreen(ui: TrainingUi, actions: TrainingActions) {
    val c = Lifer.colors
    val d = ui.routine ?: return
    val data = ui.data
    val unit = data?.unit ?: "kg"
    var deleting by remember { mutableStateOf(false) }
    Box(Modifier.fillMaxSize().background(c.background)) {
        Column(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.statusBars).windowInsetsPadding(WindowInsets.navigationBars)) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                TextButton(actions::closeRoutine) { Text("Cancel", color = c.secondary) }
                Text(if (d.isNew) "New routine" else "Change routine", style = Lifer.type.headline, color = c.label, modifier = Modifier.weight(1f), textAlign = TextAlign.Center)
                PrimaryButton(if (d.saving) "Saving…" else "Save", actions::saveRoutine, enabled = !d.saving && d.title.isNotBlank())
            }
            Column(
                Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(bottom = 24.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                d.problem?.let { Banner(LucideIcons.CircleAlert, it, c.amber) }
                OutlinedTextField(d.title, { t -> actions.editRoutine { it.copy(title = t.take(80)) } }, singleLine = true, label = { Text("Name") }, placeholder = { Text("Push day") }, modifier = Modifier.fillMaxWidth())
                if (data?.schedule == "rotation") {
                    Text("In turn with your other routines, in the order of your list.", style = Lifer.type.footnote, color = c.secondary)
                } else {
                    Text("Days", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.label)
                    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        for ((day, name) in weekInOrder()) {
                            val on = day in d.days
                            ChoiceChip(name, on, { actions.editRoutine { r -> r.copy(days = if (on) r.days - day else r.days + day) } })
                        }
                    }
                }
                if (d.exercises.isEmpty()) Text("No exercises yet. Add the ones you do, in the order you do them.", style = Lifer.type.footnote, color = c.secondary)
                d.exercises.forEachIndexed { i, e ->
                    ExerciseCard(i, e, d.exercises, unit, actions)
                }
                SecondaryButton("Add an exercise", { actions.trainSheet("routine-add") }, Modifier.fillMaxWidth(), icon = LucideIcons.Plus)
                OutlinedTextField(d.notes, { t -> actions.editRoutine { it.copy(notes = t.take(1000)) } }, label = { Text("Notes") }, placeholder = { Text("Warm up on the bike first") }, minLines = 2, modifier = Modifier.fillMaxWidth())
                Text("LiferCompanion fills in your last weights when you start it, and LiferOS suggests what’s next.", style = Lifer.type.footnote, color = c.secondary)
                if (!d.isNew) TextButton({ deleting = true }, Modifier.fillMaxWidth()) { Text("Delete this routine", color = c.red) }
            }
        }
        if (ui.sheet == "routine-add") FindSheet(ui, actions)
        if (deleting) AlertDialog(
            onDismissRequest = { deleting = false },
            title = { Text("Delete ${d.title.ifBlank { "this routine" }}?") },
            text = { Text("The routine goes. Workouts you did with it stay in your history.") },
            confirmButton = { TextButton({ deleting = false; actions.deleteRoutine(d.id) }) { Text("Delete", color = c.red) } },
            dismissButton = { TextButton({ deleting = false }) { Text("Keep it") } },
        )
    }
}

/** Weekdays in the phone's own week order: (0 Sunday … 6 Saturday, as LiferOS keeps them) to their short names. */
private fun weekInOrder(): List<Pair<Int, String>> {
    val names = DateFormatSymbols.getInstance().shortWeekdays
    val first = Calendar.getInstance().firstDayOfWeek - 1
    return (0 until 7).map { (first + it) % 7 }.map { it to names[it + 1] }
}

@Composable
private fun Card(content: @Composable ColumnScope.() -> Unit) {
    val c = Lifer.colors
    val shape = RoundedCornerShape(18.dp)
    Column(Modifier.fillMaxWidth().clip(shape).background(c.card).border(BorderStroke(1.dp, c.separator), shape).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp), content = content)
}

@Composable
private fun ExerciseCard(i: Int, e: PlanExercise, all: List<PlanExercise>, unit: String, actions: TrainingActions) {
    val c = Lifer.colors
    val work = e.sets.filter { it.kind == "work" }
    val sample = work.firstOrNull() ?: e.sets.firstOrNull()
    val cardio = e.category == "cardio"
    val measure = e.measure ?: "reps"
    val joined = e.group != null && all.getOrNull(i + 1)?.group == e.group
    val change: (PlanExercise.() -> PlanExercise) -> Unit = { update -> actions.editRoutine { d -> Routines.change(d, i) { it.update() } } }
    Card {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(e.name ?: "Exercise", style = Lifer.type.headline, color = c.label)
                if (e.group != null) Text(if (joined) "Superset with the next one" else "Superset", style = Lifer.type.caption, color = c.temple.pink)
            }
            Tool(LucideIcons.ChevronUp, "Move ${e.name} up", i > 0) { actions.editRoutine { Routines.move(it, i, -1) } }
            Tool(LucideIcons.ChevronDown, "Move ${e.name} down", i < all.size - 1) { actions.editRoutine { Routines.move(it, i, 1) } }
        }
        if (cardio) {
            Small("Minutes", sample?.seconds?.let { "${it / 60}" } ?: "—", { change { Routines.work(this) { s -> s.copy(seconds = ((s.seconds ?: 0) - 300).takeIf { it > 0 }) } } }, { change { Routines.work(this) { s -> s.copy(seconds = (s.seconds ?: 0) + 300) } } })
            Small("Km", sample?.metres?.let { Training.metresWords(it) } ?: "—", { change { Routines.work(this) { s -> s.copy(metres = ((s.metres ?: 0) - 500).takeIf { it > 0 }) } } }, { change { Routines.work(this) { s -> s.copy(metres = (s.metres ?: 0) + 500) } } })
            Text("A time goal, a distance goal or both, done here or in your running app.", style = Lifer.type.caption, color = c.secondary)
        } else {
            Small("Sets", "${work.size.coerceAtLeast(1)}", { change { Routines.work(this, work.size - 1) } }, { change { Routines.work(this, work.size + 1) } })
            when (measure) {
                "time" -> Small("Seconds", "${sample?.seconds ?: 30}", { change { Routines.work(this) { s -> s.copy(seconds = ((s.seconds ?: 30) - 5).coerceAtLeast(5)) } } }, { change { Routines.work(this) { s -> s.copy(seconds = (s.seconds ?: 30) + 5) } } })
                "distance" -> Small("Metres", "${sample?.metres ?: 1000}", { change { Routines.work(this) { s -> s.copy(metres = ((s.metres ?: 1000) - 50).coerceAtLeast(10)) } } }, { change { Routines.work(this) { s -> s.copy(metres = (s.metres ?: 1000) + 50) } } })
                else -> {
                    val reps = sample?.reps ?: 8
                    Small("Reps", "$reps", { change { Routines.work(this) { s -> (reps - 1).coerceAtLeast(1).let { r -> s.copy(reps = r, repsTop = s.repsTop?.takeIf { it > r }) } } } }, { change { Routines.work(this) { s -> (reps + 1).coerceAtMost(100).let { r -> s.copy(reps = r, repsTop = s.repsTop?.takeIf { it > r }) } } } })
                    Small("Up to", sample?.repsTop?.toString() ?: "—", { change { Routines.work(this) { s -> s.copy(repsTop = s.repsTop?.minus(1)?.takeIf { it > reps }) } } }, { change { Routines.work(this) { s -> s.copy(repsTop = ((s.repsTop ?: reps) + 1).coerceAtMost(100)) } } })
                    Small(
                        "Start at",
                        sample?.weightKg?.let { Training.shown(it, unit) } ?: "Last time’s",
                        { change { Routines.work(this) { s -> s.copy(weightKg = s.weightKg?.minus(Training.stepKg(unit))?.takeIf { it > 0.01 }?.let { Math.round(it * 100) / 100.0 }) } } },
                        { change { Routines.work(this) { s -> s.copy(weightKg = Math.round(((s.weightKg ?: 0.0) + Training.stepKg(unit)) * 100) / 100.0) } } },
                    )
                    val warm = e.sets.count { it.kind == "warmup" }
                    Small("Warm-ups", "$warm", { change { Routines.warmups(this, warm - 1) } }, { change { Routines.warmups(this, warm + 1) } })
                }
            }
        }
        Text("Rest after each set", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.label)
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            for (secs in Routines.REST) ChoiceChip(restText(secs), e.restSeconds == secs, { change { copy(restSeconds = secs) } })
        }
        if (measure == "reps" && !cardio) {
            Text("Next time", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.label)
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                for ((p, words) in Routines.PROGRESSIONS) ChoiceChip(words, e.progression == p, { change { copy(progression = p, stepKg = if (p == "none") null else stepKg ?: 2.5) } })
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (i < all.size - 1) SecondaryButton(if (joined) "Not a superset" else "Superset with next", { actions.editRoutine { Routines.superset(it, i) } }, Modifier.weight(1f), icon = LucideIcons.Link2)
            SecondaryButton("Take out", { actions.editRoutine { Routines.remove(it, i) } }, Modifier.weight(1f), color = c.red, icon = LucideIcons.Trash)
        }
    }
}

private fun restText(s: Int) = when {
    s == 0 -> "No timer"
    s < 60 -> "$s s"
    s % 60 == 0 -> "${s / 60} min"
    else -> "${s / 60} min ${s % 60} s"
}

@Composable
private fun Tool(icon: ImageVector, label: String, enabled: Boolean, onClick: () -> Unit) {
    val c = Lifer.colors
    Box(
        Modifier.size(44.dp).clip(CircleShape).background(if (enabled) c.fill else Color.Transparent).clickable(enabled = enabled, role = Role.Button, onClick = onClick).semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) { Icon(icon, null, tint = if (enabled) c.label else c.muted, modifier = Modifier.size(20.dp)) }
}

/** The workout's stepper, a little smaller (a routine has many on one screen). */
@Composable
private fun Small(label: String, value: String, onLess: () -> Unit, onMore: () -> Unit) {
    val c = Lifer.colors
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(label, style = Lifer.type.subhead, color = c.secondary, modifier = Modifier.width(84.dp))
        Tool(LucideIcons.Minus, "Less $label", true, onLess)
        Text(value, style = Lifer.type.title.copy(fontSize = 21.sp), color = c.label, textAlign = TextAlign.Center, modifier = Modifier.weight(1f).semantics { contentDescription = "$label: $value" })
        Tool(LucideIcons.Plus, "More $label", true, onMore)
    }
}
