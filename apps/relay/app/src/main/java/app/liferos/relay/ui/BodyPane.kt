package app.liferos.relay.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.liferos.relay.BodyData
import app.liferos.relay.BodyDayView
import app.liferos.relay.BodyUi
import app.liferos.relay.Health
import app.liferos.relay.TempleActions
import app.liferos.relay.Trouble
import app.liferos.relay.clockOf
import app.liferos.relay.hoursAndMinutes

/**
 * The Temple's Body tab on the phone: Energy with why, today against the person's own normal, last night, workouts and
 * the last two weeks, as LiferOS works them out from what this phone reads in Health Connect (the same numbers as the
 * computer's Body tab); before that, connecting Health Connect and what happens to the data.
 */
@Composable
fun BodyPane(body: BodyUi, actions: TempleActions) {
    val c = Lifer.colors
    body.trouble?.let { trouble ->
        Banner(if (trouble.kind == Trouble.Kind.Unreachable) LucideIcons.WifiOff else LucideIcons.CircleAlert, if (body.data != null) "${trouble.text} This is what it said last." else trouble.text, c.amber, "Try again", actions::refreshBody)
    }
    when {
        body.health == Health.Availability.NotInstalled -> Notice(
            "Health Connect isn’t on this phone",
            "Android keeps your steps, workouts and sleep in Health Connect. On Android 13 and older it’s an app from the Play Store.",
            "Get Health Connect",
            actions::installHealth,
        )
        body.health == Health.Availability.NeedsUpdate -> Notice("Health Connect needs an update", "Update it in the Play Store, then come back here.", "Update Health Connect", actions::installHealth)
        body.kinds.isEmpty() -> Connect(body, actions)
    }
    val data = body.data
    if (data != null && data.connected) {
        Energy(data)
        Tiles(data)
        History(data)
        Workouts(data)
        More(data)
        data.you?.let { You(it, actions) }
    } else if (body.kinds.isNotEmpty()) {
        GlassCard {
            Text(if (body.loading) "Reading Health Connect and sending it to LiferOS…" else "Nothing from Health Connect yet. Pull down to read it again.", style = Lifer.type.subhead, color = c.temple.secondary)
        }
    }
    // Before anything from the phone: the body still gives BMI and resting calories.
    if (data != null && !data.connected) data.you?.let { You(it, actions) }
    if (body.kinds.isNotEmpty()) Source(body, data, actions)
}

// ---- You: height, weight, sex, birth year ----------------------------------------------------------------------------

private val SEXES = listOf("female" to "Female", "male" to "Male", "other" to "Rather not say")

@Composable
private fun You(you: app.liferos.relay.BodyYou, actions: TempleActions) {
    val c = Lifer.colors
    val t = c.temple
    var editing by remember { mutableStateOf(false) }
    GlassCard(padding = 16.dp) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("You", style = Lifer.type.headline, color = t.label)
                Text("Kept with your Temple, for you alone", style = Lifer.type.footnote, color = t.secondary)
            }
            SecondaryButton(if (you.heightCm == null && you.birthYear == null) "Add" else "Edit", { editing = true })
        }
        val rows = listOf(
            "Height" to (you.heightCm?.let { "%.0f cm".format(it) } ?: "–"),
            "Weight" to (you.weightKg?.let { "%.1f kg".format(it) + if (you.weightFrom == "health") " (Health Connect)" else "" } ?: "–"),
            "BMI" to (you.bmi?.let { "%.1f, ".format(it) + (you.bmiWords ?: "") } ?: "–"),
            "At rest" to (you.restingKcal?.let { "about ${number.format(it)} kcal a day" } ?: "–"),
            "Effort bonus" to (if (you.missing.isEmpty()) "×%.2f on steps and workouts".format(you.effort) else "–"),
        )
        for ((k, v) in rows) {
            Row {
                Text(k, style = Lifer.type.subhead, color = t.secondary, modifier = Modifier.weight(1f))
                Text(v, style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = t.label, textAlign = TextAlign.End, modifier = Modifier.weight(1.4f))
            }
        }
        Text(
            if (you.missing.isNotEmpty()) "Add ${you.missing.joinToString(", ")} for your effort bonus."
            else "The same steps take more out of some bodies than others; the 2024 Compendium of Physical Activities corrects for it with your own resting rate. Minutes at vigorous effort in a workout count double. BMI and resting calories are rough guides, not measures.",
            style = Lifer.type.caption,
            color = t.secondary,
        )
    }
    if (editing) YouSheet(you, actions) { editing = false }
}

@OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)
@Composable
private fun YouSheet(you: app.liferos.relay.BodyYou, actions: TempleActions, onClose: () -> Unit) {
    val c = Lifer.colors
    var height by remember { mutableStateOf(you.heightCm?.let { "%.0f".format(it) } ?: "") }
    val typedWeight = you.weightFrom == "you"
    var weight by remember { mutableStateOf(if (typedWeight) you.weightKg?.let { "%.1f".format(it) } ?: "" else "") }
    var year by remember { mutableStateOf(you.birthYear?.toString() ?: "") }
    var sex by remember { mutableStateOf(you.sex) }
    val num = { s: String -> s.replace(',', '.').trim().toDoubleOrNull() }
    androidx.compose.material3.ModalBottomSheet(onDismissRequest = onClose, sheetState = androidx.compose.material3.rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = c.card) {
        Column(
            Modifier
                .fillMaxWidth()
                .imePadding()
                .padding(horizontal = 20.dp)
                .padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text("You", style = Lifer.type.title, color = c.label)
            Text("For your BMI, resting calories and effort bonus. Only you see it.", style = Lifer.type.footnote, color = c.muted)
            NumberField(height, { height = it }, "Height (cm)")
            NumberField(weight, { weight = it }, if (you.weightFrom == "health") "Weight (kg): Health Connect’s %.1f until you type one".format(you.weightKg ?: 0.0) else "Weight (kg)")
            NumberField(year, { year = it }, "Born in (year)")
            Text("Sex", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.label)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for ((key, label) in SEXES) ChoiceChip(label, sex == key, { sex = if (sex == key) null else key })
            }
            PrimaryButton("Save", {
                actions.saveBody(num(height), num(weight), sex, year.trim().toIntOrNull(), weightTyped = weight.isNotBlank() || typedWeight)
                onClose()
            })
        }
    }
}

@Composable
private fun NumberField(value: String, onChange: (String) -> Unit, label: String) {
    androidx.compose.material3.OutlinedTextField(
        value = value,
        onValueChange = onChange,
        label = { Text(label) },
        singleLine = true,
        modifier = Modifier.fillMaxWidth(),
        shape = androidx.compose.foundation.shape.RoundedCornerShape(12.dp),
        keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = androidx.compose.ui.text.input.KeyboardType.Decimal),
        colors = androidx.compose.material3.OutlinedTextFieldDefaults.colors(focusedBorderColor = Lifer.colors.accent, focusedLabelColor = Lifer.colors.accent, cursorColor = Lifer.colors.accent),
    )
}

@Composable
private fun Notice(title: String, text: String, action: String, onAction: () -> Unit) {
    val t = Lifer.colors.temple
    GlassCard(padding = 18.dp) {
        Text(title, style = Lifer.type.headline, color = t.label)
        Text(text, style = Lifer.type.subhead, color = t.secondary)
        PrimaryButton(action, onAction)
    }
}

@Composable
private fun Connect(body: BodyUi, actions: TempleActions) {
    val c = Lifer.colors
    val t = c.temple
    GlassCard(padding = 18.dp) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconTile(LucideIcons.HeartPulse, c.vitality)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text("Bring in your health", style = Lifer.type.headline, color = t.label)
                Text("From Health Connect: steps, workouts, sleep, heart, body and more", style = Lifer.type.footnote, color = t.secondary)
            }
        }
        Text(
            "LiferCompanion reads them and sends them to LiferOS on your computer, which turns them into Vitality XP and your Energy. The first time it brings the last month, for your own normal; XP counts from the last 7 days. Only daily totals go online.",
            style = Lifer.type.subhead,
            color = t.label,
        )
        Rule(LucideIcons.Footprints, "1 XP for every 250 steps past 2,000, more for beating your own normal")
        Rule(LucideIcons.Dumbbell, "2 XP a minute for workouts of 10 minutes or more")
        Rule(LucideIcons.Moon, "40 XP for 7 to 9 hours asleep, 10 for your usual bedtime")
        if (body.declined) Text("Health Connect allowed nothing yet. You can choose what it may read there.", style = Lifer.type.footnote, color = c.amber)
        PrimaryButton(if (body.declined) "Ask Health Connect again" else "Connect Health Connect", actions::connectHealth, icon = LucideIcons.HeartPulse)
        if (body.declined) SecondaryButton("Open Health Connect", actions::manageHealth)
    }
}

@Composable
private fun Rule(icon: ImageVector, text: String) {
    val c = Lifer.colors
    Row(verticalAlignment = Alignment.CenterVertically) {
        Icon(icon, null, tint = c.vitality, modifier = Modifier.size(16.dp))
        Spacer(Modifier.width(10.dp))
        Text(text, style = Lifer.type.footnote, color = c.temple.secondary)
    }
}

// ---- Energy -------------------------------------------------------------------------------------------------------

@Composable
private fun Energy(data: BodyData) {
    val c = Lifer.colors
    val t = c.temple
    val e = data.energy
    val context = LocalContext.current
    GlassCard(padding = 18.dp) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            EnergyRing(e.now)
            Spacer(Modifier.width(16.dp))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(if (e.now == null) "Not enough to go on yet" else e.label, style = Lifer.type.title, color = t.label)
                if (e.morning != null && e.wokeAt != null) Text("${e.morning} when you woke at ${clockOf(e.wokeAt, context)}", style = Lifer.type.footnote, color = t.secondary)
            }
        }
        if (e.curve.size > 1) EnergyCurve(e.curve)
        for (r in e.reasons) {
            Row(verticalAlignment = Alignment.Top) {
                val (icon, tint) = when (r.effect) {
                    "up" -> LucideIcons.ArrowUpRight to c.green
                    "down" -> LucideIcons.ArrowDownRight to c.amber
                    else -> LucideIcons.Minus to t.secondary
                }
                Icon(icon, null, tint = tint, modifier = Modifier.padding(top = 2.dp).size(15.dp))
                Spacer(Modifier.width(8.dp))
                Text(r.text, style = Lifer.type.subhead, color = t.label)
            }
        }
        for (m in e.missing) Text(m, style = Lifer.type.footnote, color = t.secondary)
        Text("An estimate from your sleep, heart and activity against your own normal; not a medical measure.", style = Lifer.type.caption, color = t.secondary)
    }
}

@Composable
private fun EnergyRing(value: Int?) {
    val c = Lifer.colors
    val t = c.temple
    Box(Modifier.size(92.dp).semantics { contentDescription = if (value == null) "No Energy yet" else "Energy $value of 100" }, contentAlignment = Alignment.Center) {
        Canvas(Modifier.size(92.dp)) {
            val stroke = 9.dp.toPx()
            val inset = stroke / 2
            val arc = Size(size.width - stroke, size.height - stroke)
            drawArc(t.track, -90f, 360f, false, Offset(inset, inset), arc, style = Stroke(stroke))
            if (value != null) drawArc(c.vitality, -90f, 360f * (value.coerceIn(0, 100) / 100f), false, Offset(inset, inset), arc, style = Stroke(stroke, cap = StrokeCap.Round))
        }
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text(value?.toString() ?: "–", style = Lifer.type.title, fontWeight = FontWeight.Bold, color = t.label)
            Text("Energy", style = Lifer.type.caption, color = t.secondary)
        }
    }
}

/** Energy from waking to now. */
@Composable
private fun EnergyCurve(points: List<Pair<Int, Int>>) {
    val c = Lifer.colors
    val t = c.temple
    val context = LocalContext.current
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Canvas(Modifier.fillMaxWidth().height(64.dp).semantics { contentDescription = "Energy through today, from ${points.first().second} to ${points.last().second}" }) {
            val from = points.first().first.toFloat()
            val to = points.last().first.toFloat().coerceAtLeast(from + 1)
            val x = { m: Int -> (m - from) / (to - from) * size.width }
            val y = { v: Int -> size.height - v.coerceIn(0, 100) / 100f * size.height }
            drawLine(t.track, Offset(0f, size.height), Offset(size.width, size.height), strokeWidth = 1.dp.toPx())
            for (i in 1 until points.size) {
                drawLine(c.vitality, Offset(x(points[i - 1].first), y(points[i - 1].second)), Offset(x(points[i].first), y(points[i].second)), strokeWidth = 3.dp.toPx(), cap = StrokeCap.Round)
            }
            drawCircle(c.vitality, 4.5.dp.toPx(), Offset(x(points.last().first), y(points.last().second)))
        }
        Row {
            Text(clockOf(points.first().first, context), style = Lifer.type.caption, color = t.secondary, modifier = Modifier.weight(1f))
            Text("Now", style = Lifer.type.caption, color = t.secondary)
        }
    }
}

// ---- Today ------------------------------------------------------------------------------------------------------------

@Composable
private fun Tiles(data: BodyData) {
    val context = LocalContext.current
    val d = data.today
    val tiles = listOf(
        Triple(LucideIcons.Footprints, "Steps", (d.steps?.let(number::format) ?: "–") to when {
            d.steps == null -> "None from today yet"
            d.stepsNormal == null -> "Your normal shows after a week"
            d.steps >= d.stepsNormal -> "Above your normal of ${number.format(d.stepsNormal)}"
            else -> "${number.format(d.stepsNormal - d.steps)} to your normal"
        }),
        Triple(LucideIcons.Moon, if (data.sleep?.day == data.day || data.sleep == null) "Last night" else "The night before", (data.sleep?.let { hoursAndMinutes(it.asleepMin) } ?: "–") to (data.sleep?.let { "Asleep ${clockOf(it.bedtime, context)} to ${clockOf(it.wake, context)}" } ?: "Wear your watch or ring to bed")),
        Triple(LucideIcons.Dumbbell, "Workouts this week", hoursAndMinutes(data.weekMinutes) to when {
            data.lastWeekMinutes == 0 -> "10 minutes or more count"
            data.weekMinutes > data.lastWeekMinutes -> "More than last week"
            else -> "${hoursAndMinutes(data.lastWeekMinutes - data.weekMinutes)} to beat last week"
        }),
        Triple(LucideIcons.HeartPulse, "Resting heart", (d.restingHr?.let { "$it bpm" } ?: "–") to (listOfNotNull(d.restingNormal?.let { "normal $it" }, d.hrv?.let { "HRV ${Math.round(it)} ms" }).joinToString(" · ").ifBlank { "A watch measures it" })),
    )
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        for (pair in tiles.chunked(2)) {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                for ((icon, title, value) in pair) {
                    GlassCard(Modifier.weight(1f), padding = 14.dp) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(title, style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = Lifer.colors.temple.label, modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Icon(icon, null, tint = Lifer.colors.vitality, modifier = Modifier.size(17.dp))
                        }
                        Column {
                            Text(value.first, style = Lifer.type.title, color = Lifer.colors.temple.label, maxLines = 1)
                            Text(value.second, style = Lifer.type.caption, fontWeight = FontWeight.Normal, color = Lifer.colors.temple.secondary, maxLines = 2)
                        }
                    }
                }
            }
        }
    }
}

// ---- The last two weeks -------------------------------------------------------------------------------------------

private enum class Metric(val label: String) { Steps("Steps"), Sleep("Sleep"), Energy("Energy"), Heart("Heart") }

private fun valueOf(d: BodyDayView, m: Metric): Float? = when (m) {
    Metric.Steps -> d.steps?.toFloat()
    Metric.Sleep -> d.asleepMin?.let { it / 60f }
    Metric.Energy -> d.energy?.toFloat()
    Metric.Heart -> d.restingHr?.toFloat()
}

@Composable
private fun History(data: BodyData) {
    val c = Lifer.colors
    val t = c.temple
    val days = data.days.takeLast(14)
    val available = Metric.entries.filter { m -> days.any { valueOf(it, m) != null } }
    if (available.isEmpty()) return
    var metric by remember { mutableStateOf(available.first()) }
    if (metric !in available) metric = available.first()
    val values = days.map { valueOf(it, metric) }
    val known = values.filterNotNull()
    val top = (known.maxOrNull() ?: 1f).coerceAtLeast(1f) * 1.1f
    val average = if (known.isEmpty()) null else known.average().toFloat()
    GlassCard(padding = 16.dp) {
        Text("The last two weeks", style = Lifer.type.headline, color = t.label)
        Segmented(available.map { it to it.label }, metric, { metric = it })
        Canvas(
            Modifier
                .fillMaxWidth()
                .height(110.dp)
                .semantics { contentDescription = "${metric.label}, the last two weeks" + (average?.let { ", about ${Math.round(it)} on average" } ?: "") },
        ) {
            val gap = 4.dp.toPx()
            val w = (size.width - gap * (values.size - 1)) / values.size
            values.forEachIndexed { i, v ->
                if (v == null) return@forEachIndexed
                val h = v / top * size.height
                drawRoundRect(if (i == values.lastIndex) c.vitality else c.vitality.copy(alpha = 0.55f), Offset(i * (w + gap), size.height - h), Size(w, h), CornerRadius(4.dp.toPx()))
            }
            if (metric == Metric.Sleep) {
                // The healthy range: 7 to 9 hours.
                for (hours in listOf(7f, 9f)) {
                    val y = size.height - hours / top * size.height
                    drawLine(t.secondary.copy(alpha = 0.6f), Offset(0f, y), Offset(size.width, y), strokeWidth = 1.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(8f, 8f)))
                }
            } else if (average != null) {
                val y = size.height - average / top * size.height
                drawLine(t.secondary.copy(alpha = 0.6f), Offset(0f, y), Offset(size.width, y), strokeWidth = 1.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(8f, 8f)))
            }
        }
        Text(
            when (metric) {
                Metric.Sleep -> "Dashed: 7 and 9 hours, the healthy range"
                Metric.Steps -> "Dashed: your average of ${number.format(Math.round(average ?: 0f))}"
                Metric.Energy -> "Energy when you woke; dashed: your average"
                Metric.Heart -> "Lower is more rested; dashed: your average"
            },
            style = Lifer.type.caption,
            color = t.secondary,
        )
    }
}

@Composable
private fun Workouts(data: BodyData) {
    val c = Lifer.colors
    val t = c.temple
    GlassCard(padding = 16.dp) {
        Text("Workouts, the last 7 days", style = Lifer.type.headline, color = t.label)
        if (data.workouts.isEmpty()) Text("None yet. Workouts your watch or an app records come in by themselves.", style = Lifer.type.subhead, color = t.secondary)
        data.workouts.take(8).forEachIndexed { i, w ->
            if (i > 0) Hairline(color = t.glassBorder)
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.heightIn(min = 40.dp)) {
                IconTile(LucideIcons.Dumbbell, c.vitality, size = 28.dp)
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text(w.label, style = Lifer.type.subhead, color = t.label)
                    Text("${dayAndTime(w.day, w.start, data.day)} · ${hoursAndMinutes(w.minutes)}${if (w.vigorous > 0) " · ${w.vigorous} min vigorous" else ""}${if (w.manual) " · added by hand" else ""}", style = Lifer.type.caption, fontWeight = FontWeight.Normal, color = t.secondary)
                }
                Text(if (w.xp > 0) "+${number.format(w.xp)} XP" else "Under 10 min", style = Lifer.type.footnote, fontWeight = FontWeight.Bold, color = t.label, textAlign = TextAlign.End)
            }
        }
    }
}

@Composable
private fun More(data: BodyData) {
    val t = Lifer.colors.temple
    val d = data.today
    val rows = listOfNotNull(
        d.distanceM?.let { "Distance" to "%.1f km".format(it / 1000.0) },
        d.floors?.let { "Floors climbed" to number.format(it) },
        data.calories?.total?.let { "Calories burned" to (if (data.calories.totalEstimated) "about " else "") + number.format(it) + " so far" },
        data.calories?.active?.let { "Active calories" to (if (data.calories.activeEstimated) "about " else "") + number.format(it) },
        d.weightKg?.let { w -> "Weight" to ("%.1f kg".format(w) + (d.weightChange?.takeIf { it != 0.0 }?.let { " (%+.1f in 30 days)".format(it) } ?: "")) },
        d.bodyFatPct?.let { "Body fat" to "%.1f%%".format(it) },
        d.waterMl?.let { "Water" to "%.1f L".format(it / 1000.0) },
        d.kcalEaten?.let { k -> "Food" to (number.format(k) + " kcal" + (d.proteinG?.let { ", $it g protein" } ?: "")) },
        d.spo2?.let { "Blood oxygen" to "%.0f%%".format(it) },
        d.respiratoryRate?.let { "Breathing rate" to "%.0f a minute".format(it) },
        d.vo2max?.let { "VO2 max" to "%.1f".format(it) },
    )
    val sleep = data.sleep
    if (rows.isEmpty() && sleep?.deepMin == null) return
    GlassCard(padding = 16.dp) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Today", style = Lifer.type.headline, color = t.label, modifier = Modifier.weight(1f))
            if (data.xpToday > 0) Text("+${number.format(data.xpToday)} XP from your body", style = Lifer.type.caption, color = t.secondary)
        }
        if (sleep != null && (sleep.deepMin != null || sleep.remMin != null)) {
            Text(
                "Last night: " + listOfNotNull(sleep.deepMin?.let { "${hoursAndMinutes(it)} deep" }, sleep.lightMin?.let { "${hoursAndMinutes(it)} light" }, sleep.remMin?.let { "${hoursAndMinutes(it)} dream (REM)" }, sleep.awakeMin?.let { "awake ${hoursAndMinutes(it)}" }).joinToString(", "),
                style = Lifer.type.footnote,
                color = t.secondary,
            )
        }
        for ((k, v) in rows) {
            Row {
                Text(k, style = Lifer.type.subhead, color = t.secondary, modifier = Modifier.weight(1f))
                Text(v, style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = t.label)
            }
        }
    }
}

@Composable
private fun Source(body: BodyUi, data: BodyData?, actions: TempleActions) {
    val t = Lifer.colors.temple
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(
            "Reads ${if (body.kinds.size == 1) "1 kind" else "${body.kinds.size} kinds"} from Health Connect" + if (body.background) ", also in the background." else ", when LiferCompanion is open (allow reading in the background in Health Connect for the rest).",
            style = Lifer.type.caption,
            color = t.secondary,
        )
        if (data?.phone != null && data.phone.name.isNotBlank()) Text("LiferOS has it from ${data.phone.name}. Only daily totals go online.", style = Lifer.type.caption, color = t.secondary)
        SecondaryButton("Choose what it may read", actions::manageHealth, icon = LucideIcons.Settings)
    }
}
