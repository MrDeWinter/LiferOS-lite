package app.liferos.relay.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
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
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.liferos.relay.DoneSet
import app.liferos.relay.Library
import app.liferos.relay.Training
import app.liferos.relay.TrainingActions
import app.liferos.relay.TrainingUi

/**
 * A past workout changed on the phone (TrainingModel's EditDraft): its title, notes, exercises and every set, with the
 * workout's own steppers, on solid cards. Its day and times stay as they were (change those on the computer). Saving
 * sends it to LiferOS, which works its XP, bests and the week's muscles out again; away from LiferOS it waits here.
 */
@Composable
fun WorkoutEditScreen(ui: TrainingUi, actions: TrainingActions) {
    val c = Lifer.colors
    val d = ui.editing ?: return
    val unit = ui.data?.unit ?: "kg"
    Box(Modifier.fillMaxSize().background(c.background)) {
        Column(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.statusBars).windowInsetsPadding(WindowInsets.navigationBars)) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                TextButton(actions::closeEdit) { Text("Cancel", color = c.secondary) }
                Text("Change workout", style = Lifer.type.headline, color = c.label, modifier = Modifier.weight(1f), textAlign = TextAlign.Center)
                PrimaryButton(if (d.saving) "Saving…" else "Save", actions::saveEdit, enabled = !d.saving)
            }
            Column(
                Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(bottom = 24.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                d.problem?.let { Banner(LucideIcons.CircleAlert, it, c.amber) }
                OutlinedTextField(d.title, actions::editTitle, singleLine = true, label = { Text("Title") }, modifier = Modifier.fillMaxWidth())
                d.exercises.forEachIndexed { i, e ->
                    val measure = Library.find(e.ref)?.measure ?: when {
                        e.sets.any { it.metres != null } -> "distance"
                        e.sets.any { it.seconds != null && it.reps == null } -> "time"
                        else -> "reps"
                    }
                    Card {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(e.name, style = Lifer.type.headline, color = c.label, modifier = Modifier.weight(1f))
                            TextButton({ actions.editRemoveExercise(i) }) { Text("Take out", color = c.red, style = Lifer.type.footnote) }
                        }
                        e.sets.forEachIndexed { k, s -> SetRow(i, k, s, measure, e.category, unit, actions) }
                        SecondaryButton("Add a set", { actions.editAddSet(i) }, Modifier.fillMaxWidth(), icon = LucideIcons.Plus)
                    }
                }
                SecondaryButton("Add an exercise", { actions.trainSheet("edit-add") }, Modifier.fillMaxWidth(), icon = LucideIcons.Plus)
                OutlinedTextField(d.notes, actions::editNotes, label = { Text("Notes") }, minLines = 2, modifier = Modifier.fillMaxWidth())
                Text("Its XP, bests and the week’s muscles are worked out again. Its day and times stay as they were; change those in LiferOS on your computer. Its copy in Health Connect isn’t changed.", style = Lifer.type.footnote, color = c.secondary)
            }
        }
        if (ui.sheet == "edit-add") FindSheet(ui, actions)
    }
}

@Composable
private fun Card(content: @Composable androidx.compose.foundation.layout.ColumnScope.() -> Unit) {
    val c = Lifer.colors
    val shape = RoundedCornerShape(18.dp)
    Column(Modifier.fillMaxWidth().clip(shape).background(c.card).border(BorderStroke(1.dp, c.separator), shape).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp), content = content)
}

@Composable
private fun SetRow(exercise: Int, set: Int, s: DoneSet, measure: String, category: String?, unit: String, actions: TrainingActions) {
    val c = Lifer.colors
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Set ${set + 1}", style = Lifer.type.subhead.copy(fontWeight = FontWeight.SemiBold), color = c.label, modifier = Modifier.weight(1f))
            ChoiceChip(when (s.kind) { "warmup" -> "Warm-up"; "drop" -> "Drop set"; else -> "Work set" }, s.kind != "work", { actions.editAdjust(exercise, set, "kind", 1) })
            TextButton({ actions.editRemoveSet(exercise, set) }) { Text("Remove", color = c.red, style = Lifer.type.footnote) }
        }
        when {
            measure == "distance" || category == "cardio" -> {
                Small("Time", Training.secondsWords(s.seconds ?: 0), { actions.editAdjust(exercise, set, "seconds", -1) }, { actions.editAdjust(exercise, set, "seconds", 1) })
                Small("Distance", s.metres?.let { Training.metresWords(it) } ?: "—", { actions.editAdjust(exercise, set, "metres", -1) }, { actions.editAdjust(exercise, set, "metres", 1) })
            }
            measure == "time" -> Small("Time", Training.secondsWords(s.seconds ?: 0), { actions.editAdjust(exercise, set, "seconds", -1) }, { actions.editAdjust(exercise, set, "seconds", 1) })
            else -> {
                Small("Weight", s.weightKg?.let { Training.shown(it, unit) } ?: "Bodyweight", { actions.editAdjust(exercise, set, "weight", -1) }, { actions.editAdjust(exercise, set, "weight", 1) })
                Small("Reps", "${s.reps ?: 0}", { actions.editAdjust(exercise, set, "reps", -1) }, { actions.editAdjust(exercise, set, "reps", 1) })
            }
        }
        Hairline()
    }
}

/** The workout's stepper, a little smaller (a past workout has many sets on one screen). */
@Composable
private fun Small(label: String, value: String, onLess: () -> Unit, onMore: () -> Unit) {
    val c = Lifer.colors
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(label, style = Lifer.type.subhead, color = c.secondary, modifier = Modifier.width(76.dp))
        Round(LucideIcons.Minus, "Less $label", onLess)
        Text(value, style = Lifer.type.title.copy(fontSize = 22.sp), color = c.label, textAlign = TextAlign.Center, modifier = Modifier.weight(1f).semantics { contentDescription = "$label: $value" })
        Round(LucideIcons.Plus, "More $label", onMore)
    }
}

@Composable
private fun Round(icon: ImageVector, label: String, onClick: () -> Unit) {
    val c = Lifer.colors
    Box(
        Modifier.size(48.dp).clip(CircleShape).background(c.fill).clickable(role = Role.Button, onClick = onClick).semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) { Icon(icon, null, tint = c.label, modifier = Modifier.size(22.dp)) }
}
