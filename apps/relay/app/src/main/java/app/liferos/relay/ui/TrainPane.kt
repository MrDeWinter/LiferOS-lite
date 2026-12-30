package app.liferos.relay.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.liferos.relay.Library
import app.liferos.relay.PlanRoutine
import app.liferos.relay.TrainingActions
import app.liferos.relay.TrainingData
import app.liferos.relay.TrainingUi
import app.liferos.relay.Trouble
import java.text.DateFormatSymbols
import java.util.Calendar

/**
 * The Temple's Train view on the phone: the workout running (if one is), the routine up next with Start, the person's
 * routines, this phone's exercise library (downloaded once), recent workouts with what they earned (each can be
 * changed or deleted), and a few settings with the bar and plates; and Progress (TrainProgress.kt). Routines are
 * built here (RoutineEditScreen.kt) or on the computer (the Temple's Training tab).
 */
@Composable
fun TrainPane(ui: TrainingUi, actions: TrainingActions, connectHealth: () -> Unit, moves: app.liferos.relay.MovesUi? = null, moveActions: app.liferos.relay.MoveActions? = null, recording: Boolean = false) {
    val c = Lifer.colors
    val t = c.temple
    val data = ui.data
    // A recent workout to delete (finished by mistake, or not done): asked first, with what goes with it.
    var deleting by androidx.compose.runtime.remember { androidx.compose.runtime.mutableStateOf<app.liferos.relay.RecentWorkout?>(null) }
    deleting?.let { w ->
        androidx.compose.material3.AlertDialog(
            onDismissRequest = { deleting = null },
            title = { Text("Delete ${w.title}?") },
            text = { Text("The workout of ${w.day} goes${if (w.xp > 0) ", and the ${w.xp} XP it earned with it" else ""}. Its copy in Health Connect goes too.") },
            confirmButton = { androidx.compose.material3.TextButton({ actions.deleteWorkout(w.id); deleting = null }) { Text("Delete", color = c.red) } },
            dismissButton = { androidx.compose.material3.TextButton({ deleting = null }) { Text("Keep it") } },
        )
    }
    ui.trouble?.let { trouble ->
        Banner(if (trouble.kind == Trouble.Kind.Unreachable) LucideIcons.WifiOff else LucideIcons.CircleAlert, if (data != null) "${trouble.text} This is your plan as it was last." else trouble.text, c.amber, "Try again", actions::refreshTraining)
    }
    // With the Record card (below) the session going shows there; without it, here.
    if (moves == null || moveActions == null) ui.session?.let { s ->
        GlassCard {
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconTile(LucideIcons.Dumbbell, c.vitality)
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text("${s.title} is going", style = Lifer.type.headline, color = t.label)
                    Text("${s.setsDone} ${if (s.setsDone == 1) "set" else "sets"} done", style = Lifer.type.footnote, color = t.secondary)
                }
            }
            PrimaryButton("Back to it", { actions.openWorkout(true) }, Modifier.fillMaxWidth())
        }
    }
    if (ui.platesAt != null) PlatesSheet(ui, actions)
    // Train, or Progress (the week's muscles, bests over time, bodyweight).
    if (data?.progress != null) Segmented(listOf(false to "Train", true to "Progress"), ui.progressOpen, actions::showProgress)
    if (ui.progressOpen && data?.progress != null) {
        TrainProgress(data.progress, data.unit)
        Text("Weights in ${data.unit}. Body drawings from MuscleMap (MIT).", style = Lifer.type.caption, color = t.secondary)
        return
    }
    if (data == null) {
        GlassCard {
            Text(if (ui.loading) "Asking LiferOS for your plan…" else "Your plan comes from LiferOS on your computer.", style = Lifer.type.subhead, color = t.secondary)
            if (!ui.loading) SecondaryButton("Ask again", actions::refreshTraining)
        }
        return
    }
    // Record any workout: runs, walks, hikes and rides with GPS; strength set by set
    // (the plan's next routine, or an empty workout); and the rest on the clock.
    if (moves != null && moveActions != null) MovesCard(moves, data, recording, moveActions, StrengthStart(ui.session?.title, actions::startWorkout))
    // Without the Record card: the plan's next routine on its own card.
    if (ui.session == null && (moves == null || moveActions == null)) {
        val next = data.next
        GlassCard {
            Text(if (next != null) "Up next" else "No routine today", style = Lifer.type.caption, color = t.secondary)
            if (next != null) {
                Text(next.title, style = Lifer.type.largeTitle.copy(fontSize = 26.sp), color = t.label)
                Text(next.exercises.mapNotNull { it.name ?: Library.find(it.ref)?.name }.take(4).joinToString(" · ").ifBlank { "${next.exercises.size} exercises" }, style = Lifer.type.footnote, color = t.secondary)
                PrimaryButton("Start ${next.title}", { actions.startWorkout(next.id) }, Modifier.fillMaxWidth(), icon = LucideIcons.Play)
            } else {
                Text(if (data.routines.isEmpty()) "Build a routine below (or on your computer), or start an empty workout and add exercises as you go." else "Today isn’t one of your planned days. Start any routine, or an empty workout.", style = Lifer.type.footnote, color = t.secondary)
            }
            if (data.doneToday) TempleChip(LucideIcons.Check, "Trained today", c.green)
            SecondaryButton("Start an empty workout", { actions.startWorkout(null) }, Modifier.fillMaxWidth(), icon = LucideIcons.Plus)
        }
    }
    LibraryCard(ui, actions)
    // Routines and changes an agent suggested: nothing in the plan changes until one is accepted.
    if (data.suggestions.isNotEmpty()) {
        GlassCard {
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconTile(LucideIcons.Sparkles, t.violet)
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text("Suggested for you", style = Lifer.type.headline, color = t.label)
                    Text("Nothing in your plan changes until you accept one.", style = Lifer.type.footnote, color = t.secondary)
                }
            }
            data.suggestions.forEachIndexed { i, s ->
                if (i > 0) Hairline()
                SuggestionRow(s, ui.planBusy, { actions.acceptSuggestion(s.id) }, { actions.dismissSuggestion(s.id) })
            }
        }
    }
    // The person's routines, built and changed here or on the computer (RoutineEditScreen.kt).
    var starters by androidx.compose.runtime.remember { androidx.compose.runtime.mutableStateOf(false) }
    GlassCard {
        Text("Your routines", style = Lifer.type.headline, color = t.label)
        if (data.routines.isEmpty()) Text("None yet. Build one here, or start from a plan and change anything in it.", style = Lifer.type.footnote, color = t.secondary)
        data.routines.forEachIndexed { i, r ->
            if (i > 0) Hairline()
            RoutineRow(
                r, i, data, enabled = ui.session == null,
                onStart = { actions.startWorkout(r.id) },
                onEdit = { actions.openRoutine(r.id) },
                onUndo = { actions.undoRoutine(r.id) },
                onMove = { by -> data.routines.map { it.id }.toMutableList().let { ids -> ids.add(i + by, ids.removeAt(i)); actions.orderRoutines(ids) } },
                last = i == data.routines.lastIndex,
                busy = ui.planBusy,
            )
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            SecondaryButton("New routine", { actions.openRoutine(null) }, Modifier.weight(1f), icon = LucideIcons.Plus, enabled = !ui.planBusy)
            if (data.starters.isNotEmpty()) SecondaryButton("Starter plans", { starters = true }, Modifier.weight(1f), enabled = !ui.planBusy)
        }
    }
    if (starters) StarterSheet(data, { starters = false }) { id -> starters = false; actions.addStarter(id) }
    // The person's own exercises (RepDB doesn't have them, or they do them their own way), made here or on the computer.
    GlassCard {
        Text("Your exercises", style = Lifer.type.headline, color = t.label)
        if (data.own.isEmpty()) Text("Add one RepDB doesn’t have, or one you do your own way.", style = Lifer.type.footnote, color = t.secondary)
        data.own.sortedBy { it.name.lowercase() }.forEachIndexed { i, o ->
            if (i > 0) Hairline()
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(o.name, style = Lifer.type.subhead, color = t.label)
                    Text(listOfNotNull(data.kinds[o.category] ?: o.category, o.muscles.firstOrNull(), o.equipment.ifBlank { null }).joinToString(" · "), style = Lifer.type.caption, color = t.secondary)
                }
                androidx.compose.material3.TextButton({ actions.openOwn(o.id) }, enabled = !ui.planBusy) { Text("Change", color = c.accent, style = Lifer.type.footnote) }
            }
        }
        SecondaryButton("New exercise", { actions.openOwn(null) }, Modifier.fillMaxWidth(), icon = LucideIcons.Plus, enabled = !ui.planBusy)
    }
    // Shoes and bikes with their distance, the Bluetooth sensors, km or miles.
    if (moves != null && moveActions != null) GearCard(moves, data, moveActions)
    if (moves != null && moveActions != null) app.liferos.relay.ui.SharingCard(moves, data, moveActions)
    if (data.recent.isNotEmpty()) {
        GlassCard {
            Text("Lately", style = Lifer.type.headline, color = t.label)
            data.recent.take(8).forEach { w ->
                // A run, walk, hike or ride, or a workout on the clock, opens its page (map, graphs, splits).
                if (w.activity != null && w.activity.sport != "strength" && moveActions != null) {
                    ActivityRow(w) { moveActions.openActivity(w.id) }
                    return@forEach
                }
                // Strength recorded with its clock and heart opens its page too; Change still changes its sets.
                val page = if (w.activity != null && moveActions != null) Modifier.clickable(role = androidx.compose.ui.semantics.Role.Button) { moveActions.openActivity(w.id) } else Modifier
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f).then(page)) {
                        Text(w.title, style = Lifer.type.subhead, color = t.label)
                        Text(listOfNotNull("${dayAndTime(w.day, w.startedAt)} · ${w.minutes} min · ${w.sets} sets", w.activity?.avgHr?.let { "$it bpm" }, w.came).joinToString(" · "), style = Lifer.type.caption, color = t.secondary)
                    }
                    if (w.xp > 0) Text("+${w.xp} XP", style = Lifer.type.subhead, color = c.vitality)
                    if (w.exercises.isNotEmpty() && ui.session == null) androidx.compose.material3.TextButton({ actions.openEdit(w.id) }) { Text("Change", color = c.accent, style = Lifer.type.footnote) }
                    androidx.compose.material3.TextButton({ deleting = w }) { Text("Delete", color = c.red, style = Lifer.type.footnote) }
                }
            }
        }
    }
    GlassCard {
        Text("Your plan", style = Lifer.type.headline, color = t.label)
        Segmented(listOf("weekly" to "On set days", "rotation" to "In turn"), data.schedule, { actions.setTraining(it, null, null) })
        Segmented(listOf("kg" to "kg", "lb" to "lb"), data.unit, { actions.setTraining(null, it, null) })
        var equipment by androidx.compose.runtime.remember { androidx.compose.runtime.mutableStateOf(false) }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("Your equipment", style = Lifer.type.subhead, color = t.label)
                Text(data.have?.let { "${it.size} ${if (it.size == 1) "thing" else "things"}" } ?: "A full gym", style = Lifer.type.caption, color = t.secondary)
            }
            SecondaryButton("Choose", { equipment = true })
        }
        if (equipment) EquipmentSheet(data, actions) { equipment = false }
        Text("Rest between sets (when a routine doesn’t say)", style = Lifer.type.footnote, color = t.secondary)
        Row(Modifier.fillMaxWidth().horizontalScroll(androidx.compose.foundation.rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            for (secs in app.liferos.relay.Routines.REST) ChoiceChip(if (secs == 0) "No timer" else if (secs < 60) "$secs s" else if (secs % 60 == 0) "${secs / 60} min" else "${secs / 60} min ${secs % 60} s", data.restSeconds == secs, { actions.setTraining(null, null, secs) })
        }
    }
    GlassCard {
        Text("While you train", style = Lifer.type.headline, color = t.label)
        SwitchRow("Ring when rest is over", ui.restSound, actions::restSound)
        SwitchRow("Keep the screen on", ui.screenOn, actions::screenOn)
        data.plates?.let { gym ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Bar and plates", style = Lifer.type.subhead, color = t.label)
                    Text("${app.liferos.relay.Training.shown(gym.barKg, data.unit)} bar · ${gym.platesKg.size} plate sizes", style = Lifer.type.caption, color = t.secondary)
                }
                SecondaryButton("Plates", { actions.showPlates(null) })
            }
        }
        if (!ui.healthWrite) {
            Text("Send workouts to Health Connect too, so Fitbit and Google’s apps see them. LiferOS counts each workout once.", style = Lifer.type.footnote, color = t.secondary)
            SecondaryButton("Allow in Health Connect", connectHealth)
        }
    }
    Text("Weights in ${data.unit}. Exercise data by RepDB (repdb.co).", style = Lifer.type.caption, color = t.secondary)
}

@Composable
private fun SwitchRow(text: String, on: Boolean, onChange: (Boolean) -> Unit) {
    val t = Lifer.colors.temple
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(text, style = Lifer.type.subhead, color = t.label, modifier = Modifier.weight(1f))
        Switch(on, onChange)
    }
}

/** Weekday names in the phone's own order (0 Sunday … 6 Saturday, as LiferOS keeps them). */
private fun dayNames(days: List<Int>): String {
    val names = DateFormatSymbols.getInstance().shortWeekdays
    val first = Calendar.getInstance().firstDayOfWeek - 1
    return days.sortedBy { (it - first + 7) % 7 }.joinToString(" ") { names[it + 1] }
}

@Composable
private fun RoutineRow(r: PlanRoutine, index: Int, data: TrainingData, enabled: Boolean, onStart: () -> Unit, onEdit: () -> Unit, onUndo: () -> Unit, onMove: (Int) -> Unit, last: Boolean, busy: Boolean) {
    val c = Lifer.colors
    val t = c.temple
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(r.title, style = Lifer.type.subhead, color = t.label)
                val planned = if (data.schedule == "rotation") "In turn: ${'A' + (index % 26)}" else if (r.days.isEmpty()) "No days set" else dayNames(r.days)
                Text("$planned · ${r.exercises.size} ${if (r.exercises.size == 1) "exercise" else "exercises"}", style = Lifer.type.caption, color = t.secondary)
            }
            if (enabled) SecondaryButton("Start", onStart)
        }
        // An agent changed it itself (the person let it): who, when and why, with Undo.
        r.changedBy?.let { ch ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Changed by ${ch.by}, ${ch.at.take(10)}${ch.why?.let { ": $it" } ?: ""}", style = Lifer.type.caption, color = t.secondary, modifier = Modifier.weight(1f))
                if (ch.undo) androidx.compose.material3.TextButton(onUndo, enabled = !busy) { Text("Undo", color = c.accent, style = Lifer.type.footnote) }
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            androidx.compose.material3.TextButton(onEdit, enabled = !busy) { Text("Change", color = c.accent, style = Lifer.type.footnote) }
            androidx.compose.material3.TextButton({ onMove(-1) }, enabled = index > 0 && !busy) { Text("Move up", color = if (index > 0) t.secondary else c.muted, style = Lifer.type.footnote) }
            androidx.compose.material3.TextButton({ onMove(1) }, enabled = !last && !busy) { Text("Move down", color = if (!last) t.secondary else c.muted, style = Lifer.type.footnote) }
        }
    }
}

/** One suggestion: what it is, who suggested it and why, what it changes, and Accept / Not now. */
@Composable
private fun SuggestionRow(s: app.liferos.relay.RoutineSuggestion, busy: Boolean, onAccept: () -> Unit, onDismiss: () -> Unit) {
    val c = Lifer.colors
    val t = c.temple
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(if (s.replacesTitle != null) "A change to ${s.replacesTitle}" else s.title, style = Lifer.type.subhead, fontWeight = androidx.compose.ui.text.font.FontWeight.SemiBold, color = t.label)
        Text(
            listOfNotNull(
                if (s.replacesTitle != null) (if (s.title != s.replacesTitle) "Renamed ${s.title}" else null) else "A new routine",
                s.days,
                "Suggested by ${s.by}",
            ).joinToString(" · "),
            style = Lifer.type.caption,
            color = t.secondary,
        )
        if (s.why.isNotBlank()) Text(s.why, style = Lifer.type.footnote, color = t.secondary)
        for (line in s.lines.take(12)) Text("• $line", style = Lifer.type.footnote, color = t.label)
        if (s.lines.size > 12) Text("…and ${s.lines.size - 12} more", style = Lifer.type.caption, color = t.secondary)
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            PrimaryButton("Accept", onAccept, Modifier.weight(1f), enabled = !busy, icon = LucideIcons.Check)
            SecondaryButton("Not now", onDismiss, Modifier.weight(1f), enabled = !busy)
        }
    }
}

/** The starter plans, as the computer offers them: added after the person's own routines, to change as they like. */
@OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)
@Composable
private fun StarterSheet(data: TrainingData, onClose: () -> Unit, onAdd: (String) -> Unit) {
    val c = Lifer.colors
    androidx.compose.material3.ModalBottomSheet(onDismissRequest = onClose, sheetState = androidx.compose.material3.rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = c.card) {
        Column(Modifier.padding(horizontal = 16.dp).padding(bottom = 28.dp).verticalScroll(androidx.compose.foundation.rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("Start from a plan", style = Lifer.type.headline, color = c.label)
            Text("Its routines are added after yours; change anything in them.", style = Lifer.type.footnote, color = c.secondary)
            for (p in data.starters) {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(p.title, style = Lifer.type.subhead, fontWeight = androidx.compose.ui.text.font.FontWeight.SemiBold, color = c.label)
                    Text(p.about, style = Lifer.type.footnote, color = c.secondary)
                    Text(p.routines.joinToString(" · "), style = Lifer.type.caption, color = c.muted)
                    SecondaryButton("Add ${p.title}", { onAdd(p.id) }, Modifier.fillMaxWidth(), icon = LucideIcons.Plus)
                }
                Hairline()
            }
        }
    }
}

/** This phone's copy of RepDB: download it once (best on Wi‑Fi), with how far it is, or that it's ready. */
@Composable
private fun LibraryCard(ui: TrainingUi, actions: TrainingActions) {
    val c = Lifer.colors
    val t = c.temple
    val release = ui.data?.repdb
    when (val state = ui.library) {
        is Library.State.Ready -> Unit
        is Library.State.Downloading -> GlassCard {
            Text("Downloading the exercise library…", style = Lifer.type.subhead, color = t.label)
            Track(state.share, Brush.horizontalGradient(listOf(t.violet, t.pink)))
            Text("${(state.share * 100).toInt()}% of ${((release?.bytes ?: 30_000_000) / 1_000_000)} MB", style = Lifer.type.caption, color = t.secondary)
        }
        is Library.State.Failed -> GlassCard {
            Text(state.reason, style = Lifer.type.subhead, color = t.label)
            if (release != null) SecondaryButton("Try again", actions::downloadLibrary)
        }
        Library.State.Missing -> if (release != null) GlassCard {
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconTile(LucideIcons.Download, t.violet)
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text("The exercise library", style = Lifer.type.headline, color = t.label)
                    Text("Every exercise with its pictures, on this phone for the gym with no signal: ${release.bytes / 1_000_000} MB, once. Best on Wi‑Fi.", style = Lifer.type.footnote, color = t.secondary)
                }
            }
            PrimaryButton("Download it", actions::downloadLibrary, Modifier.fillMaxWidth())
        }
    }
}
