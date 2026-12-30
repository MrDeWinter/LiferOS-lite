package app.liferos.relay.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import app.liferos.relay.OwnDraft
import app.liferos.relay.TrainingActions
import app.liferos.relay.TrainingData
import app.liferos.relay.TrainingUi

/**
 * One of the person's own exercises, made or changed on the phone as on the computer: its name, kind, what it's
 * counted in, body part, main muscle, equipment, one side at a time, notes and a link (https). Deleting asks first;
 * routines that had it show it as deleted and workouts keep its name.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun OwnExerciseScreen(ui: TrainingUi, actions: TrainingActions) {
    val c = Lifer.colors
    val d = ui.own ?: return
    val data = ui.data
    var deleting by remember { mutableStateOf(false) }
    var picking by remember { mutableStateOf<String?>(null) }
    Box(Modifier.fillMaxSize().background(c.background)) {
        Column(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.statusBars).windowInsetsPadding(WindowInsets.navigationBars)) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                TextButton(actions::closeOwn) { Text("Cancel", color = c.secondary) }
                Text(if (d.isNew) "Your own exercise" else "Change exercise", style = Lifer.type.headline, color = c.label, modifier = Modifier.weight(1f), textAlign = TextAlign.Center)
                PrimaryButton(if (d.saving) "Saving…" else "Save", actions::saveOwn, enabled = !d.saving && d.title.isNotBlank())
            }
            Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                d.problem?.let { Banner(LucideIcons.CircleAlert, it, c.amber) }
                Text("One RepDB doesn’t have, or one you do your own way. It’s yours alone.", style = Lifer.type.footnote, color = c.secondary)
                OutlinedTextField(d.title, { t -> actions.editOwn { it.copy(title = t.take(120)) } }, singleLine = true, label = { Text("Name") }, placeholder = { Text("Sled push") }, modifier = Modifier.fillMaxWidth())
                Label("Kind")
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    for ((id, words) in (data?.kinds ?: emptyMap()).ifEmpty { mapOf("strength" to "Strength", "cardio" to "Cardio", "stretching" to "Stretching") }) ChoiceChip(words, d.category == id, { actions.editOwn { it.copy(category = id) } })
                }
                Label("Counted in")
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    for ((id, words) in OwnDraft.MEASURES) ChoiceChip(words, d.measure == id, { actions.editOwn { it.copy(measure = id) } })
                }
                Choice("Body part", d.bodyPart?.let { data?.parts?.get(it) ?: app.liferos.relay.words(it) } ?: "Not set") { picking = "part" }
                Choice("Main muscle", d.muscle?.let { data?.muscle(it) } ?: "Not set") { picking = "muscle" }
                Choice("Equipment", d.equipment?.let { data?.equipmentName(it) } ?: "None (bodyweight)") { picking = "equipment" }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("One side at a time", style = Lifer.type.subhead, color = c.label, modifier = Modifier.weight(1f))
                    Switch(d.unilateral, { on -> actions.editOwn { it.copy(unilateral = on) } })
                }
                OutlinedTextField(d.notes, { t -> actions.editOwn { it.copy(notes = t.take(2000)) } }, label = { Text("How you do it") }, minLines = 2, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(d.link, { t -> actions.editOwn { it.copy(link = t.take(500)) } }, singleLine = true, label = { Text("A video or guide (https://…)") }, modifier = Modifier.fillMaxWidth())
                if (!d.isNew) TextButton({ deleting = true }, Modifier.fillMaxWidth()) { Text("Delete this exercise", color = c.red) }
            }
        }
        picking?.let { what -> PickSheet(what, d, data, actions) { picking = null } }
        if (deleting) AlertDialog(
            onDismissRequest = { deleting = false },
            title = { Text("Delete ${d.title.ifBlank { "this exercise" }}?") },
            text = { Text("It goes from your library. Routines that have it show it as deleted; workouts you did keep its name.") },
            confirmButton = { TextButton({ deleting = false; actions.deleteOwn(d.id) }) { Text("Delete", color = c.red) } },
            dismissButton = { TextButton({ deleting = false }) { Text("Keep it") } },
        )
    }
}

@Composable
private fun Label(text: String) = Text(text, style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = Lifer.colors.label)

@Composable
private fun Choice(label: String, value: String, onClick: () -> Unit) {
    val c = Lifer.colors
    Row(verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(label, style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.label)
            Text(value, style = Lifer.type.subhead, color = c.secondary)
        }
        SecondaryButton("Choose", onClick)
    }
}

/** Picking a body part, a main muscle or the equipment, from LiferOS's own words for RepDB's. */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
private fun PickSheet(what: String, d: OwnDraft, data: TrainingData?, actions: TrainingActions, onClose: () -> Unit) {
    val c = Lifer.colors
    val pick: (OwnDraft.(String?) -> OwnDraft) = when (what) {
        "part" -> { v -> copy(bodyPart = v) }
        "muscle" -> { v -> copy(muscle = v) }
        else -> { v -> copy(equipment = v) }
    }
    val current = when (what) { "part" -> d.bodyPart; "muscle" -> d.muscle; else -> d.equipment }
    ModalBottomSheet(onDismissRequest = onClose, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = c.card) {
        Column(Modifier.padding(horizontal = 16.dp).padding(bottom = 28.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(when (what) { "part" -> "Body part"; "muscle" -> "Main muscle"; else -> "Equipment" }, style = Lifer.type.headline, color = c.label)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                ChoiceChip(if (what == "equipment") "None (bodyweight)" else "Not set", current == null, { actions.editOwn { it.pick(null) }; onClose() })
            }
            when (what) {
                "part" -> FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    for ((id, words) in data?.parts.orEmpty()) ChoiceChip(words, current == id, { actions.editOwn { it.pick(id) }; onClose() })
                }
                "muscle" -> FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    for ((id, words) in data?.muscles.orEmpty().entries.sortedBy { it.value }) ChoiceChip(words, current == id, { actions.editOwn { it.pick(id) }; onClose() })
                }
                else -> for (g in data?.equipmentGroups.orEmpty()) {
                    Text(g.label, style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.secondary)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        for (id in g.items) ChoiceChip(data?.equipmentName(id) ?: id, current == id, { actions.editOwn { it.pick(id) }; onClose() })
                    }
                }
            }
        }
    }
}

/** The equipment the person has, as the computer's equipment dialog: a full gym, or what they tick. */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun EquipmentSheet(data: TrainingData, actions: TrainingActions, onClose: () -> Unit) {
    val c = Lifer.colors
    var full by remember { mutableStateOf(data.have == null) }
    var have by remember { mutableStateOf(data.have.orEmpty().toSet()) }
    ModalBottomSheet(onDismissRequest = onClose, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = c.card) {
        Column(Modifier.padding(horizontal = 16.dp).padding(bottom = 28.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("Your equipment", style = Lifer.type.headline, color = c.label)
            Text("What you train with, so the library and swaps show what you can do. Bodyweight exercises always count.", style = Lifer.type.footnote, color = c.secondary)
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("A full gym (everything)", style = Lifer.type.subhead, color = c.label, modifier = Modifier.weight(1f))
                Switch(full, { full = it })
            }
            if (!full) for (g in data.equipmentGroups.filter { it.id != "other" }) {
                Text(g.label, style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.secondary)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (id in g.items) ChoiceChip(data.equipmentName(id), id in have, { have = if (id in have) have - id else have + id })
                }
            }
            PrimaryButton("Save", { actions.setEquipment(if (full) null else have.toList()); onClose() }, Modifier.fillMaxWidth())
        }
    }
}
