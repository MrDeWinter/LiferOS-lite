package app.liferos.relay.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.liferos.relay.Training
import app.liferos.relay.TrainingActions
import app.liferos.relay.TrainingUi

/**
 * The plate calculator on the phone (the computer's PlateCalculator.tsx): which plates go on each side of the bar for
 * a weight, with the person's bar and the plates their gym has (kept in LiferOS for every device).
 */
@OptIn(ExperimentalMaterial3Api::class, androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
fun PlatesSheet(ui: TrainingUi, actions: TrainingActions) {
    val c = Lifer.colors
    val start = ui.platesAt ?: return
    val gym = ui.data?.plates ?: return
    val unit = ui.data.unit
    val state = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var kg by remember(start) { mutableDoubleStateOf(start) }
    val (load, line) = Training.plateWords(kg, gym, unit)
    ModalBottomSheet(onDismissRequest = actions::closePlates, sheetState = state, containerColor = c.card) {
        Column(Modifier.padding(horizontal = 16.dp).padding(bottom = 28.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Text("Plates", style = Lifer.type.headline, color = c.label)
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Weight", style = Lifer.type.subhead, color = c.secondary, modifier = Modifier.width(76.dp))
                PlateStep("−", "Less weight") { kg = (kg - Training.stepKg(unit)).coerceAtLeast(0.0) }
                Text(Training.shown(kg, unit), style = Lifer.type.largeTitle.copy(fontSize = 28.sp), color = c.label, modifier = Modifier.weight(1f).semantics { contentDescription = "Weight: ${Training.shown(kg, unit)}" }, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
                PlateStep("+", "More weight") { kg += Training.stepKg(unit) }
            }
            Bar(load.side, unit)
            Text(line, style = Lifer.type.body, color = if (load.exact) c.label else c.secondary)
            Hairline()
            Text("Your bar", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.label)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.horizontalScroll(rememberScrollState())) {
                for (b in if (unit == "lb") listOf(45, 35, 15, 0) else listOf(20, 15, 10, 0)) {
                    val value = if (unit == "lb") b / 2.2046226218 else b.toDouble()
                    ChoiceChip(if (b == 0) "No bar" else "$b $unit", Math.abs(gym.barKg - value) < 0.02, { actions.setPlates(value, null) }, c.vitality)
                }
            }
            Text("Plates your gym has", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.label)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                for (p in gym.choicesKg) {
                    val has = gym.platesKg.any { Math.abs(it - p) < 0.01 }
                    ChoiceChip("${Training.plateText(p, unit)} $unit", has, {
                        val next = if (has) gym.platesKg.filter { Math.abs(it - p) >= 0.01 } else gym.platesKg + p
                        if (next.isNotEmpty()) actions.setPlates(null, next)
                    }, c.vitality)
                }
            }
            if (gym.own) TextButton({ actions.setPlates(null, null) }) { Text("Back to the usual bar and plates", color = c.secondary) }
        }
    }
}

@Composable
private fun PlateStep(text: String, label: String, onClick: () -> Unit) {
    val c = Lifer.colors
    TextButton(onClick, Modifier.semantics { contentDescription = label }) { Text(text, style = Lifer.type.largeTitle.copy(fontSize = 28.sp), color = c.label) }
}

/** One side of the bar as it's loaded: the collar, then each plate (heavier ones taller), then the sleeve. */
@Composable
private fun Bar(side: List<Double>, unit: String) {
    val c = Lifer.colors
    val heaviest = maxOf(25.0, side.maxOrNull() ?: 0.0)
    Row(
        Modifier.fillMaxWidth().height(96.dp).semantics { contentDescription = if (side.isEmpty()) "The bar alone" else "Each side: " + side.joinToString(" + ") { Training.plateText(it, unit) } + " $unit" },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Spacer(Modifier.width(9.dp).fillMaxHeight(0.38f).clip(RoundedCornerShape(2.dp)).background(c.muted))
        Spacer(Modifier.width(2.dp))
        for (p in side) {
            Box(
                Modifier.width(26.dp).fillMaxHeight((0.28 + 0.72 * Math.sqrt(p / heaviest)).toFloat()).clip(RoundedCornerShape(4.dp)).background(c.vitality),
                contentAlignment = Alignment.Center,
            ) { Text(Training.plateText(p, unit), style = Lifer.type.caption.copy(fontSize = 10.sp), fontWeight = FontWeight.Bold, color = Color.White, maxLines = 1) }
            Spacer(Modifier.width(2.dp))
        }
        Spacer(Modifier.width(80.dp).fillMaxHeight(0.12f).clip(RoundedCornerShape(topEnd = 3.dp, bottomEnd = 3.dp)).background(c.muted.copy(alpha = 0.6f)))
    }
}
