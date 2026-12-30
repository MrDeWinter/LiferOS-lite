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
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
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
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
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
import app.liferos.relay.ActivityPage
import app.liferos.relay.FinishDraft
import app.liferos.relay.GearItem
import app.liferos.relay.LiveView
import app.liferos.relay.MoveActions
import app.liferos.relay.Moves
import app.liferos.relay.MovesUi
import app.liferos.relay.Polyline
import app.liferos.relay.RecentWorkout
import app.liferos.relay.Sensors
import app.liferos.relay.Sports
import app.liferos.relay.TrainingData
import kotlin.math.roundToInt

/** A sport's icon. */
fun sportIcon(sport: String): ImageVector = when (sport) {
    "ride" -> LucideIcons.Bike
    "hike" -> LucideIcons.Mountain
    "strength" -> LucideIcons.Dumbbell
    "intervals" -> LucideIcons.Zap
    "yoga" -> LucideIcons.Flower2
    "swim" -> LucideIcons.Waves
    "sport" -> LucideIcons.Trophy
    "cardio" -> LucideIcons.Gauge
    "other" -> LucideIcons.HeartPulse
    else -> LucideIcons.Footprints
}

@Composable
private fun Solid(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    val c = Lifer.colors
    val shape = RoundedCornerShape(18.dp)
    Column(modifier.fillMaxWidth().clip(shape).background(c.card).border(BorderStroke(1.dp, c.separator), shape).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp), content = content)
}

@Composable
private fun Big(label: String, value: String, unit: String? = null, modifier: Modifier = Modifier, size: Int = 40) {
    val c = Lifer.colors
    Column(modifier, horizontalAlignment = Alignment.CenterHorizontally) {
        Row(verticalAlignment = Alignment.Bottom) {
            Text(value, style = Lifer.type.largeTitle.copy(fontSize = size.sp, lineHeight = (size + 4).sp), color = c.label, maxLines = 1)
            if (unit != null) Text(" $unit", style = Lifer.type.subhead, color = c.secondary, modifier = Modifier.padding(bottom = 6.dp))
        }
        Text(label, style = Lifer.type.caption, color = c.secondary)
    }
}

@Composable
private fun Fact(label: String, value: String, modifier: Modifier = Modifier) {
    val c = Lifer.colors
    Column(modifier) {
        Text(value, style = Lifer.type.headline, color = c.label)
        Text(label, style = Lifer.type.caption, color = c.secondary)
    }
}

/** Facts two to a row. */
@Composable
private fun Facts(items: List<Pair<String, String>>) {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        items.chunked(2).forEach { row ->
            Row {
                row.forEach { (label, value) -> Fact(label, value, Modifier.weight(1f)) }
                if (row.size == 1) Spacer(Modifier.weight(1f))
            }
        }
    }
}

// ---- The record screen ----------------------------------------------------------------------------------------------------

/**
 * Recording a run, walk, hike or ride (ActivityModel, ActivityService): setting it up (the sport, indoors or out, GPS
 * finding itself, the sensors), then the numbers large with the map, Pause, Lap and Finish; then how it felt, the
 * gear and Save. Hiding it keeps it going (the notification, and the pill over the tabs, bring it back).
 */
@Composable
fun RecordScreen(ui: MovesUi, live: LiveView, data: TrainingData?, actions: MoveActions) {
    val c = Lifer.colors
    val r = live.recording
    var confirm by remember { mutableStateOf<String?>(null) }
    Box(Modifier.fillMaxSize().background(c.background)) {
        Column(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.statusBars).windowInsetsPadding(WindowInsets.navigationBars)) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(
                    Modifier.size(44.dp).clip(CircleShape).clickable(role = Role.Button, onClick = actions::closeRecorder).semantics { contentDescription = if (r?.started == true) "Hide (it keeps recording)" else "Close" },
                    contentAlignment = Alignment.Center,
                ) { Icon(LucideIcons.ChevronDown, null, tint = c.label, modifier = Modifier.size(24.dp)) }
                Column(Modifier.weight(1f).padding(horizontal = 4.dp)) {
                    Text(Sports.name(r?.sport ?: ui.sport) + if ((r?.indoor ?: ui.indoor) && !Sports.timed(r?.sport ?: ui.sport)) " indoors" else "", style = Lifer.type.headline, color = c.label)
                    Text(
                        when {
                            ui.finishing != null -> "Finished"
                            r == null || !r.started -> "Ready when you are"
                            r.state == "paused" -> "Paused"
                            r.state == "stopped" -> "Stopped: it carries on when you move"
                            else -> "Recording"
                        },
                        style = Lifer.type.footnote,
                        color = if (r?.going == true) c.green else c.secondary,
                    )
                }
                if (!(r?.indoor ?: ui.indoor) && ui.finishing == null) GpsChip(live)
            }
            when {
                ui.finishing != null -> FinishView(ui, ui.finishing, live, data, actions) { confirm = it }
                r != null && r.started -> Going(ui, live, actions) { confirm = it }
                else -> SetUp(ui, live, actions)
            }
        }
        when (confirm) {
            "finish" -> AlertDialog(
                onDismissRequest = { confirm = null },
                title = { Text("Finish the ${Sports.name(r?.sport ?: ui.sport).lowercase()}?") },
                text = { Text("Then say how it felt and save it to LiferOS.") },
                confirmButton = { TextButton({ confirm = null; actions.finishRecording() }) { Text("Finish") } },
                dismissButton = { TextButton({ confirm = null }) { Text("Keep going") } },
            )
            "discard" -> AlertDialog(
                onDismissRequest = { confirm = null },
                title = { Text("Throw it away?") },
                text = { Text("Nothing of it goes to LiferOS, and its route is deleted from this phone.") },
                confirmButton = { TextButton({ confirm = null; actions.discardRecording() }) { Text("Throw away", color = c.red) } },
                dismissButton = { TextButton({ confirm = null }) { Text("Keep it") } },
            )
        }
    }
}

@Composable
private fun GpsChip(live: LiveView) {
    val c = Lifer.colors
    val (words, tint) = when (live.gps) {
        "ok" -> "GPS ±${live.accuracy?.roundToInt() ?: 0} m" to c.green
        "weak" -> "Weak GPS" to c.amber
        "finding" -> "Finding GPS…" to c.amber
        else -> "GPS off" to c.secondary
    }
    Row(Modifier.clip(CircleShape).background(c.fill).padding(horizontal = 10.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(LucideIcons.Satellite, null, tint = tint, modifier = Modifier.size(14.dp))
        Spacer(Modifier.width(6.dp))
        Text(words, style = Lifer.type.caption, color = c.label)
    }
}

@Composable
private fun SetUp(ui: MovesUi, live: LiveView, actions: MoveActions) {
    val c = Lifer.colors
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        val clock = Sports.timed(ui.sport)
        Solid {
            Text("What are you doing?", style = Lifer.type.headline, color = c.label)
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for (s in Sports.ALL) ChoiceChip(Sports.name(s), ui.sport == s, { actions.chooseSport(s) })
            }
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for (s in Sports.TIMED) ChoiceChip(Sports.name(s), ui.sport == s, { actions.chooseSport(s) })
            }
            if (!clock) Segmented(listOf(false to "Outdoors, with GPS", true to "Indoors"), ui.indoor, actions::chooseIndoor)
            Text(
                when {
                    clock -> Sports.hint(ui.sport) + " No GPS. A paired heart-rate strap gives your heart, zones and calories; without one, how it felt gives the effort."
                    ui.indoor -> "No GPS: the time, and the distance from a footpod or bike sensor if you have one paired (or type it in afterwards)."
                    else -> "GPS every second. The phone’s barometer gives the climbing${if (ui.barometer) "" else " (this phone has none: GPS’s height instead)"}, its step sensor the cadence."
                },
                style = Lifer.type.footnote,
                color = c.secondary,
            )
        }
        if (!ui.indoor && !ui.canLocate) {
            Banner(LucideIcons.MapPin, "LiferCompanion needs your location to record a route. It's used only while recording.", c.amber, "Allow", actions::askPermissions)
        } else if (!ui.canCount && ui.stepSensor) {
            Banner(LucideIcons.Footprints, "Allow physical activity for your cadence (steps a minute).", c.secondary, "Allow", actions::askPermissions)
        }
        if (ui.paired.isNotEmpty()) {
            Solid {
                Text("Sensors", style = Lifer.type.headline, color = c.label)
                for (s in ui.paired) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(if (s.kind == "heart") LucideIcons.HeartPulse else LucideIcons.Bluetooth, null, tint = c.secondary, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(10.dp))
                        Text(s.name, style = Lifer.type.subhead, color = c.label, modifier = Modifier.weight(1f))
                        Text("Connects at Start", style = Lifer.type.caption, color = c.secondary)
                    }
                }
            }
        }
        Solid {
            if (!clock) {
                SettingRow("Pause by itself when I stop", ui.autoPause && !ui.indoor, !ui.indoor) { actions.moveSetting("autoPause", it) }
                SettingRow("Buzz at each ${if (live.unit == "mi") "mile" else "km"}", ui.buzz) { actions.moveSetting("buzz", it) }
                SettingRow("Say each ${if (live.unit == "mi") "mile" else "km"}'s time out loud", ui.spoken) { actions.moveSetting("spoken", it) }
            }
            SettingRow("Keep the screen on", ui.screenOn) { actions.moveSetting("screenOn", it) }
        }
        val ready = ui.indoor || (ui.canLocate && live.gps == "ok")
        PrimaryButton(if (ready || ui.indoor || !ui.canLocate) "Start" else "Start (GPS still finding itself)", actions::startRecording, Modifier.fillMaxWidth().heightIn(min = 64.dp), enabled = ui.indoor || ui.canLocate, icon = LucideIcons.Play)
        if (!ui.indoor && ui.canLocate && live.gps != "ok") Text("Starting now is fine: the route begins with the first good fix.", style = Lifer.type.caption, color = c.secondary, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
    }
}

@Composable
private fun SettingRow(text: String, on: Boolean, enabled: Boolean = true, onChange: (Boolean) -> Unit) {
    val c = Lifer.colors
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(text, style = Lifer.type.subhead, color = if (enabled) c.label else c.muted, modifier = Modifier.weight(1f))
        Switch(on, onChange, enabled = enabled)
    }
}

@Composable
private fun Going(ui: MovesUi, live: LiveView, actions: MoveActions, ask: (String) -> Unit) {
    val c = Lifer.colors
    val r = live.recording ?: return
    val unit = live.unit
    val ride = r.sport == "ride"
    Column(Modifier.fillMaxSize()) {
        if (!r.indoor) RouteMap(live.route, Modifier.fillMaxWidth().height(220.dp), position = live.position, follow = true)
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            if (r.pausedNow) Banner(LucideIcons.Pause, if (r.state == "stopped") "Stopped: the timer waits until you move again." else "Paused. The timer waits.", c.amber)
            Big("Time", Moves.clock(live.timer), modifier = Modifier.fillMaxWidth(), size = 56)
            // On the clock: the time, the heart and the rounds (Lap starts the next one); no distance or pace.
            if (Sports.timed(r.sport)) {
                Row {
                    Big("Heart rate", live.hr?.toString() ?: "—", "bpm", Modifier.weight(1f), size = 40)
                    Big("Round", "${r.laps.size + 1}", modifier = Modifier.weight(1f), size = 40)
                }
                if (r.laps.isNotEmpty()) Text("This round: ${Moves.clock(live.timer - live.lapTimer)}", style = Lifer.type.subhead, color = c.label)
                if (live.hr == null) Text(if (ui.paired.any { it.kind == "heart" }) "Waiting for your heart-rate strap…" else "No heart-rate strap paired: how it felt gives the effort when you finish.", style = Lifer.type.footnote, color = c.secondary)
                live.steps?.takeIf { it > 0 }?.let { Text("${"%,d".format(it)} steps", style = Lifer.type.footnote, color = c.secondary) }
                return@Column
            }
            Row {
                Big("Distance", Moves.distanceNumber(live.distance, unit), unit, Modifier.weight(1f))
                if (ride) Big("Speed", Moves.speed(live.paceNow), Moves.speedUnit(unit), Modifier.weight(1f))
                else Big("Pace now", Moves.pace(live.paceNow), "/$unit", Modifier.weight(1f))
            }
            Row {
                if (ride) Big("Average", Moves.speed(live.paceAvg), Moves.speedUnit(unit), Modifier.weight(1f), size = 28)
                else Big("Average pace", Moves.pace(live.paceAvg), "/$unit", Modifier.weight(1f), size = 28)
                Big("Climbed", "${live.ascent.roundToInt()}", "m", Modifier.weight(1f), size = 28)
            }
            if (live.hr != null || live.cad != null || live.pw != null) Row {
                live.hr?.let { Big("Heart rate", "$it", "bpm", Modifier.weight(1f), size = 28) }
                live.cad?.let { Big(if (ride) "Cadence" else "Steps a min", "$it", if (ride) "rpm" else "spm", Modifier.weight(1f), size = 28) }
                live.pw?.let { Big("Power", "$it", "W", Modifier.weight(1f), size = 28) }
            }
            if (r.laps.isNotEmpty()) {
                val lapTime = live.timer - live.lapTimer
                val lapDist = live.distance - live.lapDistance
                Text("Lap ${r.laps.size + 1}: ${Moves.clock(lapTime)} · ${Moves.distanceWords(lapDist, unit)}" + if (!ride && lapDist > 50) " · ${Moves.pace(lapTime / lapDist * Moves.unitM(unit))} /$unit" else "", style = Lifer.type.subhead, color = c.label)
            }
            if (live.splits.isNotEmpty()) {
                Solid {
                    Text("Splits", style = Lifer.type.headline, color = c.label)
                    for (s in live.splits.takeLast(4).reversed()) {
                        Row {
                            Text("${s.n} $unit", style = Lifer.type.subhead, color = c.secondary, modifier = Modifier.weight(1f))
                            Text(if (ride) "${Moves.speed(s.seconds / s.metres * Moves.unitM(unit))} ${Moves.speedUnit(unit)}" else "${Moves.pace(s.seconds / s.metres * Moves.unitM(unit))} /$unit", style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = c.label)
                        }
                    }
                }
            }
            live.steps?.takeIf { it > 0 }?.let { Text("${"%,d".format(it)} steps", style = Lifer.type.footnote, color = c.secondary) }
        }
        Row(Modifier.fillMaxWidth().padding(16.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            if (r.state == "going") {
                PrimaryButton("Pause", actions::pauseRecording, Modifier.weight(1f).heightIn(min = 60.dp), icon = LucideIcons.Pause)
                SecondaryButton(if (Sports.timed(r.sport)) "Next round" else "Lap", actions::lap, Modifier.heightIn(min = 60.dp), icon = LucideIcons.Flag)
            } else {
                PrimaryButton("Resume", actions::resumeRecording, Modifier.weight(1f).heightIn(min = 60.dp), icon = LucideIcons.Play)
                SecondaryButton("Finish", { ask("finish") }, Modifier.weight(1f).heightIn(min = 60.dp), icon = LucideIcons.Square)
            }
        }
    }
}

@Composable
private fun FinishView(ui: MovesUi, d: FinishDraft, live: LiveView, data: TrainingData?, actions: MoveActions, ask: (String) -> Unit) {
    val c = Lifer.colors
    val r = live.recording
    val unit = live.unit
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Solid {
            Facts(
                if (r != null && Sports.timed(r.sport)) listOfNotNull(
                    "Time" to Moves.clock(live.timer),
                    if (r.laps.isNotEmpty()) "Rounds" to "${r.laps.size + 1}" else null,
                )
                else listOfNotNull(
                    "Distance" to Moves.distanceWords(live.distance, unit),
                    "Time" to Moves.clock(live.timer),
                    if (r?.sport == "ride") "Average speed" to "${Moves.speed(live.paceAvg)} ${Moves.speedUnit(unit)}" else "Average pace" to "${Moves.pace(live.paceAvg)} /$unit",
                    "Climbed" to "${live.ascent.roundToInt()} m",
                ),
            )
        }
        Solid {
            Text("How did it feel?", style = Lifer.type.headline, color = c.label)
            // 1 to 10, five to a row, every one in reach of a thumb.
            for (row in listOf(1..5, 6..10)) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for (n in row) {
                    val on = d.felt == n
                    Box(
                        Modifier
                            .weight(1f)
                            .heightIn(min = 48.dp)
                            .clip(CircleShape)
                            .background(if (on) c.accent.copy(alpha = 0.22f) else c.fill)
                            .border(BorderStroke(if (on) 2.dp else 0.dp, if (on) c.accent else c.fill), CircleShape)
                            .clickable(role = Role.Button) { actions.editFinish { it.copy(felt = if (it.felt == n) null else n) } }
                            .semantics { contentDescription = "$n of 10, ${Moves.felt(n)}" },
                        contentAlignment = Alignment.Center,
                    ) { Text("$n", style = Lifer.type.headline, color = c.label) }
                }
            }
            Text(d.felt?.let { "$it of 10: ${Moves.felt(it)}" } ?: "1 is very easy, 10 all out. Without a heart rate, this gives its effort score.", style = Lifer.type.footnote, color = c.secondary)
        }
        val gear = data?.gear.orEmpty().filter { !it.retired && r != null && r.sport in it.sports }
        if (gear.isNotEmpty()) {
            Solid {
                Text(if (r?.sport == "ride") "Which bike?" else "Which shoes?", style = Lifer.type.headline, color = c.label)
                Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    ChoiceChip("None", d.gearId == null, { actions.editFinish { it.copy(gearId = null) } })
                    for (g in gear) ChoiceChip(g.title, d.gearId == g.id, { actions.editFinish { it.copy(gearId = g.id) } })
                }
            }
        }
        Solid {
            OutlinedTextField(d.title, { v -> actions.editFinish { it.copy(title = v) } }, Modifier.fillMaxWidth(), label = { Text("Title") }, singleLine = true)
            OutlinedTextField(d.notes, { v -> actions.editFinish { it.copy(notes = v) } }, Modifier.fillMaxWidth(), label = { Text("Notes (how it went, the weather…)") }, minLines = 2)
        }
        ui.problem?.let { Banner(LucideIcons.CircleAlert, it, c.amber) }
        PrimaryButton(if (ui.saving) "Saving…" else "Save", actions::saveRecording, Modifier.fillMaxWidth().heightIn(min = 60.dp), enabled = !ui.saving, icon = LucideIcons.Check)
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            SecondaryButton("Keep going", actions::keepRecording, Modifier.weight(1f), enabled = !ui.saving, icon = LucideIcons.Play)
            SecondaryButton("Throw away", { ask("discard") }, Modifier.weight(1f), enabled = !ui.saving, color = c.red, icon = LucideIcons.Trash)
        }
    }
}

// ---- An activity's page ---------------------------------------------------------------------------------------------------

/** A run, walk, hike or ride as LiferOS worked it out: the map, the numbers, the graphs, splits, zones and bests. */
@Composable
fun ActivityPageScreen(ui: MovesUi, page: ActivityPage, actions: MoveActions) {
    val c = Lifer.colors
    val unit = page.unit
    val ride = page.sport == "ride"
    var picked by remember(page.id) { mutableStateOf<Int?>(null) }
    var deleting by remember { mutableStateOf(false) }
    Box(Modifier.fillMaxSize().background(c.background)) {
        Column(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.statusBars).windowInsetsPadding(WindowInsets.navigationBars)) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(44.dp).clip(CircleShape).clickable(role = Role.Button, onClick = actions::closeActivity).semantics { contentDescription = "Back" }, contentAlignment = Alignment.Center) {
                    Icon(LucideIcons.ChevronLeft, null, tint = c.label, modifier = Modifier.size(24.dp))
                }
                Column(Modifier.weight(1f).padding(horizontal = 4.dp)) {
                    Text(page.title, style = Lifer.type.headline, color = c.label, maxLines = 1)
                    Text(listOfNotNull(page.day, page.startedAt.takeIf { it.length >= 16 }?.let { runCatching { java.time.Instant.parse(it).atZone(java.time.ZoneId.systemDefault()).toLocalTime().toString().take(5) }.getOrNull() }).joinToString(" · "), style = Lifer.type.footnote, color = c.secondary)
                }
                Icon(sportIcon(page.sport), null, tint = c.vitality, modifier = Modifier.padding(end = 12.dp).size(22.dp))
            }
            Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                if (page.waiting) Banner(LucideIcons.WifiOff, "Saved on this phone. It goes to LiferOS as soon as it can be reached, and its graphs come back then.", c.amber)
                if (page.trackMissing) Banner(LucideIcons.CircleAlert, "Its route couldn’t be read just now: its numbers are here, the map and graphs when it can be.", c.amber)
                ui.problem?.let { Banner(LucideIcons.CircleAlert, it, c.amber) }
                if (page.xp != null && page.xp > 0) Banner(LucideIcons.Sparkles, "+${page.xp} XP" + if (page.newBests.isNotEmpty()) ". New best: ${page.newBests.joinToString(", ")}!" else "", c.vitality)
                if (page.route.size >= 2) {
                    RouteMap(page.route, Modifier.fillMaxWidth().height(240.dp).clip(RoundedCornerShape(18.dp)), interactive = true)
                    Text("Map data © OpenStreetMap contributors · OpenFreeMap", style = Lifer.type.caption, color = c.muted)
                }
                val s = page
                val clock = Sports.timed(page.sport)
                Solid {
                    val moving = s.num("movingS") ?: 0.0
                    val dist = s.num("distanceM") ?: 0.0
                    Facts(
                        listOfNotNull(
                            if (clock) "Time" to Moves.clock(moving) else "Distance" to Moves.distanceWords(dist, unit),
                            if (clock) null else "Moving time" to Moves.clock(moving),
                            if (clock) null else if (ride) "Average speed" to "${Moves.speed(if (dist > 0) moving / dist * Moves.unitM(unit) else null)} ${Moves.speedUnit(unit)}" else "Average pace" to "${Moves.pace(if (dist > 0) moving / dist * Moves.unitM(unit) else null)} /$unit",
                            if (clock && (s.num("elapsedS") ?: moving) <= moving + 30) null else (if (clock) "With pauses" else "Elapsed time") to Moves.clock(s.num("elapsedS") ?: moving),
                            page.sets.takeIf { it.isNotEmpty() }?.let { "Sets" to "${page.setsDone}" + (page.volume?.let { v -> " · $v lifted" } ?: "") },
                            s.num("ascentM")?.let { "Climbed" to "${it.roundToInt()} m" + (s.num("descentM")?.let { d -> " (down ${d.roundToInt()} m)" } ?: "") },
                            s.num("gapS")?.takeIf { !ride && dist > 0 }?.let { "Grade-adjusted pace" to "${Moves.pace(it / dist * Moves.unitM(unit))} /$unit" },
                            s.num("avgHr")?.let { "Heart rate" to "${it.roundToInt()} bpm" + (s.num("maxHr")?.let { m -> ", up to ${m.roundToInt()}" } ?: "") },
                            s.num("avgCad")?.let { (if (ride) "Cadence" to "${it.roundToInt()} rpm" else "Cadence" to "${it.roundToInt()} steps a min") },
                            s.num("avgPw")?.let { "Power" to "${it.roundToInt()} W" + (if (s.s.optBoolean("pwEstimated")) " (estimated)" else "") },
                            s.num("kcal")?.let { "Calories" to "about ${it.roundToInt()} kcal" },
                            s.num("effort")?.let { "Effort score" to "${it.roundToInt()}" + if (s.s.optString("effortFrom") == "felt") " (from how it felt)" else "" },
                            s.num("felt")?.let { "How it felt" to "${it.roundToInt()} of 10, ${Moves.felt(it.roundToInt())}" },
                        ),
                    )
                    page.gear?.let { (title, metres) -> Text("${if (ride) "Bike" else "Shoes"}: $title, ${Moves.distanceWords(metres, unit)} in all", style = Lifer.type.footnote, color = c.secondary) }
                }
                // A strength session's sets, exercise by exercise.
                if (page.sets.isNotEmpty()) {
                    Solid {
                        Text("What you did", style = Lifer.type.headline, color = c.label)
                        page.sets.forEachIndexed { i, (name, words) ->
                            if (i > 0) Hairline()
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(name, style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = c.label, modifier = Modifier.weight(1f))
                                Text(words, style = Lifer.type.footnote, color = c.secondary, textAlign = TextAlign.End, modifier = Modifier.weight(1f))
                            }
                        }
                    }
                }
                if (page.samples.size >= 2 && (!clock || page.samples.any { it.hr != null })) {
                    Solid {
                        if (clock) Unit
                        else if (ride) MetricChart("Speed", page.samples, { it.speed?.let { v -> v * 3.6 * (if (unit == "mi") 1000 / Moves.MILE else 1.0) } }, { "%.1f ${Moves.speedUnit(unit)}".format(it) }, c.knowledge, picked, { picked = it }, unit)
                        else MetricChart("Pace", page.samples, { it.pace?.let { p -> p * Moves.unitM(unit) / 1000 } }, { "${Moves.pace(it)} /$unit" }, c.knowledge, picked, { picked = it }, unit, invert = true)
                        if (page.samples.any { it.hr != null }) MetricChart("Heart rate", page.samples, { it.hr?.toDouble() }, { "${it.roundToInt()} bpm" }, c.vitality, picked, { picked = it }, unit)
                        if (page.samples.any { it.alt != null }) MetricChart("Elevation", page.samples, { it.alt }, { "${it.roundToInt()} m" }, c.endurance, picked, { picked = it }, unit, area = true)
                        if (page.samples.any { it.cad != null }) MetricChart("Cadence", page.samples, { it.cad?.toDouble()?.takeIf { v -> v > 0 } }, { "${it.roundToInt()} ${if (ride) "rpm" else "spm"}" }, c.spirit, picked, { picked = it }, unit)
                        if (page.samples.any { it.pw != null }) MetricChart(if (s.s.optBoolean("pwEstimated")) "Power (estimated)" else "Power", page.samples, { it.pw?.toDouble() }, { "${it.roundToInt()} W" }, c.dexterity, picked, { picked = it }, unit)
                        Text("Tap or move a finger along a graph to read it.", style = Lifer.type.caption, color = c.muted)
                    }
                }
                page.world?.let { w ->
                    Solid {
                        Text("Weather, ground and way", style = Lifer.type.headline, color = c.label)
                        Facts(listOfNotNull(w.weather?.let { "Weather" to it }, w.surface?.let { "Underfoot" to it }, w.ways?.let { "Ways" to it }, if (w.ground) "Climbing" to "From a map of the ground" else null))
                        if (w.credit.isNotBlank()) Text(w.credit, style = Lifer.type.caption, color = c.muted)
                    }
                }
                val splits = page.splits
                if (splits.isNotEmpty()) {
                    Solid {
                        Text("Splits", style = Lifer.type.headline, color = c.label)
                        val fastest = splits.filter { it.m > 0 && it.s > 0 }.minOfOrNull { it.s / it.m } ?: 1.0
                        Row {
                            Text(unit, style = Lifer.type.caption, color = c.muted, modifier = Modifier.width(40.dp))
                            Text(if (ride) "Speed" else "Pace", style = Lifer.type.caption, color = c.muted, modifier = Modifier.weight(1f))
                            Text("Up/down", style = Lifer.type.caption, color = c.muted, modifier = Modifier.width(72.dp))
                            Text("HR", style = Lifer.type.caption, color = c.muted, modifier = Modifier.width(40.dp), textAlign = TextAlign.End)
                        }
                        for (sp in splits) {
                            val per = if (sp.m > 0) sp.s / sp.m * Moves.unitM(unit) else null
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(if (sp.m < Moves.unitM(unit) - 1) String.format(java.util.Locale.UK, "%.2f", sp.m / Moves.unitM(unit)) else "${sp.n}", style = Lifer.type.subhead, color = c.secondary, modifier = Modifier.width(40.dp))
                                Column(Modifier.weight(1f).padding(end = 8.dp)) {
                                    Text(if (ride) "${Moves.speed(per)} ${Moves.speedUnit(unit)}" else "${Moves.pace(per)} /$unit" + (sp.gap?.let { g -> if (sp.m > 0 && kotlin.math.abs(g - sp.s) > 3) " (${Moves.pace(g / sp.m * Moves.unitM(unit))} adjusted)" else "" } ?: ""), style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = c.label)
                                    if (sp.m > 0) SplitBar(((fastest * sp.m) / sp.s).toFloat(), Modifier.fillMaxWidth())
                                }
                                Text(listOfNotNull(sp.up?.let { "+$it" }, sp.down?.let { "−$it" }).joinToString(" ").ifBlank { "—" }, style = Lifer.type.footnote, color = c.secondary, modifier = Modifier.width(72.dp))
                                Text(sp.hr?.toString() ?: "—", style = Lifer.type.footnote, color = c.secondary, modifier = Modifier.width(40.dp), textAlign = TextAlign.End)
                            }
                        }
                    }
                }
                if (page.laps.size > 1) {
                    Solid {
                        Text(if (clock) "Rounds" else "Laps", style = Lifer.type.headline, color = c.label)
                        for (l in page.laps) Row {
                            Text("${if (clock) "Round" else "Lap"} ${l.n}", style = Lifer.type.subhead, color = c.secondary, modifier = Modifier.weight(1f))
                            Text(if (clock) Moves.clock(l.s) + (l.hr?.let { " · $it bpm" } ?: "") else "${Moves.distanceWords(l.m, unit)} · ${Moves.clock(l.s)}" + if (!ride && l.m > 0) " · ${Moves.pace(l.s / l.m * Moves.unitM(unit))} /$unit" else "", style = Lifer.type.subhead, color = c.label)
                        }
                    }
                }
                if (page.zones.isNotEmpty()) Solid {
                    Text("Heart-rate zones", style = Lifer.type.headline, color = c.label)
                    ZoneBars(page.zones)
                }
                if (page.bests.isNotEmpty()) Solid {
                    Text("Best times in it", style = Lifer.type.headline, color = c.label)
                    for (b in page.bests) Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(b.label, style = Lifer.type.subhead, color = c.label, modifier = Modifier.weight(1f))
                        if (b.best) TempleChipSolid("New best")
                        Spacer(Modifier.width(8.dp))
                        Text(Moves.clock(b.seconds), style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = c.label)
                    }
                }
                page.notes?.let { Solid { Text(it, style = Lifer.type.body, color = c.label) } }
                val sensors = page.sensors
                if (sensors.isNotEmpty()) Text("Recorded with " + sensors.joinToString(", ") { sensorWords(it) } + ".", style = Lifer.type.caption, color = c.muted)
                if (!page.waiting) SecondaryButton("Delete", { deleting = true }, Modifier.fillMaxWidth(), color = c.red, icon = LucideIcons.Trash)
            }
        }
        if (deleting) AlertDialog(
            onDismissRequest = { deleting = false },
            title = { Text("Delete ${page.title}?") },
            text = { Text("It goes from LiferOS with its route and the XP it earned, and from Health Connect.") },
            confirmButton = { TextButton({ deleting = false; actions.deleteActivity(page.id) }) { Text("Delete", color = c.red) } },
            dismissButton = { TextButton({ deleting = false }) { Text("Keep it") } },
        )
    }
}

@Composable
private fun TempleChipSolid(text: String) {
    val c = Lifer.colors
    Text(text, style = Lifer.type.caption, color = c.label, modifier = Modifier.clip(CircleShape).background(c.vitality.copy(alpha = 0.18f)).padding(horizontal = 8.dp, vertical = 3.dp))
}

private fun sensorWords(s: String) = when (s) {
    "gps" -> "GPS"
    "barometer" -> "the barometer"
    "steps" -> "the phone’s step sensor"
    "strap" -> "a heart-rate strap"
    "footpod" -> "a footpod"
    "bike" -> "a bike sensor"
    "meter" -> "a power meter"
    "watch" -> "a watch"
    else -> "a file"
}

// ---- In the Train view ---------------------------------------------------------------------------------------------------------

/** Strength from the Record card: the session going (its title), and starting one (a routine's id, or null for an empty workout or the one going). */
class StrengthStart(val going: String?, val start: (String?) -> Unit)

/** Record any workout (a run, walk, hike or ride; strength; one on the clock); the week's distance. Over the routines in the Train view. */
@Composable
fun MovesCard(ui: MovesUi, data: TrainingData, recording: Boolean, actions: MoveActions, strength: StrengthStart? = null) {
    val c = Lifer.colors
    val t = c.temple
    // One place to start any workout: what it is, then the one button for it.
    // Runs, walks, hikes and rides record with GPS; strength is the set-by-set workout; the rest are on the clock.
    val kind = if (recording) ui.sport else ui.sport.takeIf { it != "strength" || strength != null } ?: "walk"
    val going = strength?.going
    GlassCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconTile(sportIcon(if (going != null) "strength" else kind), c.vitality)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(
                    when {
                        recording -> "${Sports.name(ui.sport)} going"
                        going != null -> "$going is going"
                        else -> "Record a workout"
                    },
                    style = Lifer.type.headline,
                    color = t.label,
                )
                Text(if (recording) "It keeps recording with the screen off." else if (going != null) "Back to your sets." else Sports.hint(kind), style = Lifer.type.footnote, color = t.secondary)
            }
        }
        if (!recording && going == null) {
            Text("Out and about", style = Lifer.type.caption, color = t.secondary)
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for (s in Sports.ALL) ChoiceChip(Sports.name(s), kind == s, { actions.chooseSport(s) })
            }
            Text("On the clock", style = Lifer.type.caption, color = t.secondary)
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (strength != null) ChoiceChip(Sports.name("strength"), kind == "strength", { actions.chooseSport("strength") })
                for (s in Sports.TIMED) ChoiceChip(Sports.name(s), kind == s, { actions.chooseSport(s) })
            }
        }
        when {
            recording -> PrimaryButton("Back to it", { actions.openRecorder(null) }, Modifier.fillMaxWidth(), icon = LucideIcons.ArrowRight)
            going != null -> PrimaryButton("Back to it", { strength.start(null) }, Modifier.fillMaxWidth(), icon = LucideIcons.ArrowRight)
            kind == "strength" && strength != null -> {
                // The plan's next routine, or any routine below, or an empty workout to add exercises to as you go.
                val next = data.next
                if (next != null) {
                    Text("Up next: ${next.title}", style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = t.label)
                    Text(next.exercises.mapNotNull { it.name ?: app.liferos.relay.Library.find(it.ref)?.name }.take(4).joinToString(" · ").ifBlank { "${next.exercises.size} exercises" }, style = Lifer.type.footnote, color = t.secondary)
                    PrimaryButton("Start ${next.title}", { strength.start(next.id) }, Modifier.fillMaxWidth(), icon = LucideIcons.Play)
                    SecondaryButton("Start an empty workout", { strength.start(null) }, Modifier.fillMaxWidth(), icon = LucideIcons.Plus)
                } else {
                    PrimaryButton("Start an empty workout", { strength.start(null) }, Modifier.fillMaxWidth(), icon = LucideIcons.Play)
                }
                Text(if (data.routines.isEmpty()) "Add exercises as you go, or build a routine below." else "Or start any of your routines below.", style = Lifer.type.caption, color = t.secondary)
                if (data.doneToday) TempleChip(LucideIcons.Check, "Trained today", c.green)
            }
            else -> PrimaryButton(if (Sports.timed(kind)) "Start ${Sports.titleWord(kind)}" else "Record a ${Sports.name(kind).lowercase()}", { actions.openRecorder(kind) }, Modifier.fillMaxWidth(), icon = LucideIcons.Play)
        }
        if (data.recent.any { it.activity != null }) SecondaryButton("Your history: totals, bests, fitness, map", { actions.openHistory(true) }, Modifier.fillMaxWidth(), icon = LucideIcons.TrendingUp)
        data.week?.let { w ->
            val goal = w.goalKm
            Hairline()
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("This week: ${Moves.distanceWords(w.metres, data.distanceUnit)}" + (goal?.let { " of ${it.toString().removeSuffix(".0")} km" } ?: ""), style = Lifer.type.subhead, color = t.label)
                    Text(if (goal != null) "Reaching it earns 30 XP." else "Set a weekly distance: reaching it earns 30 XP.", style = Lifer.type.caption, color = t.secondary)
                }
                androidx.compose.material3.TextButton({ actions.openGoal(true) }) { Text(if (goal != null) "Change" else "Set", color = c.accent, style = Lifer.type.footnote) }
            }
            if (goal != null) Track((w.metres / 1000 / goal).toFloat().coerceIn(0f, 1f), androidx.compose.ui.graphics.Brush.horizontalGradient(listOf(c.vitality, c.dexterity)))
        }
    }
    if (ui.goalOpen) GoalSheet(data, actions)
    if (ui.gear != null) GearSheet(ui, actions)
    if (ui.sensorsOpen) SensorsSheet(ui, actions)
}

/** Shoes and bikes, with their distance and when to replace them; Bluetooth sensors; km or miles. */
@Composable
fun GearCard(ui: MovesUi, data: TrainingData, actions: MoveActions) {
    val c = Lifer.colors
    val t = c.temple
    GlassCard {
        Text("Shoes, bikes and sensors", style = Lifer.type.headline, color = t.label)
        if (data.gear.isEmpty()) Text("Add your shoes to see how far they’ve gone and when to replace them.", style = Lifer.type.footnote, color = t.secondary)
        data.gear.forEachIndexed { i, g ->
            if (i > 0) Hairline()
            GearRow(g, data.distanceUnit) { actions.openGear(g.id) }
        }
        SecondaryButton("Add shoes or a bike", { actions.openGear(null) }, Modifier.fillMaxWidth(), icon = LucideIcons.Plus)
        Hairline()
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(LucideIcons.Bluetooth, null, tint = t.secondary, modifier = Modifier.size(18.dp))
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text("Bluetooth sensors", style = Lifer.type.subhead, color = t.label)
                Text(if (ui.paired.isEmpty()) "Heart-rate straps, footpods, bike sensors, power meters" else ui.paired.joinToString(", ") { it.name }, style = Lifer.type.caption, color = t.secondary)
            }
            SecondaryButton(if (ui.paired.isEmpty()) "Add" else "Change", { actions.openSensors(true) })
        }
        Segmented(listOf("km" to "Kilometres", "mi" to "Miles"), data.distanceUnit, actions::setDistanceUnit)
        Hairline()
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("Runs from other apps", style = Lifer.type.subhead, color = t.label)
                Text("Ones a watch or another app saves in Health Connect come to LiferOS too, with their route where you allow it. A watch worn on a run you recorded here adds its heart rate to it.", style = Lifer.type.caption, color = t.secondary)
            }
            Switch(ui.fromHealth, { on -> actions.moveSetting("health", on) })
        }
    }
}

@Composable
private fun GearRow(g: GearItem, unit: String, onOpen: () -> Unit) {
    val c = Lifer.colors
    val t = c.temple
    Column(Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = onOpen).padding(vertical = 2.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(if (g.type == "bike") LucideIcons.Bike else LucideIcons.Footprints, null, tint = if (g.retired) c.muted else t.label, modifier = Modifier.size(18.dp))
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text(g.title + if (g.retired) " (retired)" else if (g.isDefault) " · default" else "", style = Lifer.type.subhead, color = if (g.retired) c.muted else t.label)
                Text(Moves.distanceWords(g.metres, unit) + (g.replaceAtM?.let { " of ${Moves.distanceWords(it, unit)}" } ?: ""), style = Lifer.type.caption, color = if (g.worn && !g.retired) c.amber else t.secondary)
            }
            Icon(LucideIcons.ChevronRight, null, tint = t.secondary, modifier = Modifier.size(18.dp))
        }
        g.replaceAtM?.takeIf { !g.retired }?.let { Track((g.metres / it).toFloat().coerceIn(0f, 1f), androidx.compose.ui.graphics.Brush.horizontalGradient(listOf(c.endurance, if (g.worn) c.amber else c.endurance))) }
        if (g.worn && !g.retired) Text("Time to think about new ones.", style = Lifer.type.caption, color = c.amber)
    }
}

/** A run, walk, hike or ride in the Train view's Lately: its shape, numbers and XP; a tap opens its page. */
@Composable
fun ActivityRow(w: RecentWorkout, onOpen: () -> Unit) {
    val c = Lifer.colors
    val t = c.temple
    val a = w.activity ?: return
    val ride = a.sport == "ride"
    Row(Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = onOpen), verticalAlignment = Alignment.CenterVertically) {
        val shape = a.preview?.let(Polyline::decodeRoute).orEmpty()
        if (shape.size >= 2) RouteShape(shape, Modifier.size(52.dp).clip(RoundedCornerShape(10.dp)).background(c.fill))
        else Box(Modifier.size(52.dp).clip(RoundedCornerShape(10.dp)).background(c.fill), contentAlignment = Alignment.Center) { Icon(sportIcon(a.sport), null, tint = c.vitality, modifier = Modifier.size(22.dp)) }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(w.title, style = Lifer.type.subhead, color = t.label, maxLines = 1)
            val rate = if (a.distanceM >= 100 && a.movingS > 0) (if (ride) "${Moves.speed(a.movingS / a.distanceM * Moves.unitM(a.unit))} ${Moves.speedUnit(a.unit)}" else "${Moves.pace(a.movingS / a.distanceM * Moves.unitM(a.unit))} /${a.unit}") else null
            // On the clock: its time and heart, no distance.
            val clock = Sports.timed(a.sport)
            Text(listOfNotNull(dayAndTime(w.day, w.startedAt), if (clock) null else Moves.distanceWords(a.distanceM, a.unit), Moves.clock(a.movingS), rate, if (clock) a.avgHr?.let { "$it bpm" } else null).joinToString(" · "), style = Lifer.type.caption, color = t.secondary)
        }
        if (w.xp > 0) Text("+${w.xp} XP", style = Lifer.type.subhead, color = c.vitality)
    }
}

// ---- Sheets ---------------------------------------------------------------------------------------------------------------------

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun GearSheet(ui: MovesUi, actions: MoveActions) {
    val c = Lifer.colors
    val g = ui.gear ?: return
    var deleting by remember { mutableStateOf(false) }
    ModalBottomSheet(onDismissRequest = actions::closeGear, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = c.card) {
        Column(Modifier.padding(horizontal = 16.dp).padding(bottom = 28.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(if (g.isNew) "New gear" else g.title, style = Lifer.type.headline, color = c.label)
            // Its distance month by month, the last 12 (from the history LiferOS sends).
            val history = ui.history
            history?.gear?.firstOrNull { it.id == g.id }?.takeIf { m -> m.months.any { it.second > 0 } }?.let { m ->
                val unit = history.unit
                fun month(k: String, pattern: String) = runCatching { java.time.YearMonth.parse(k).format(java.time.format.DateTimeFormatter.ofPattern(pattern)) }.getOrDefault(k)
                BarsCanvas(
                    parts = m.months.map { listOf(it.second / Moves.unitM(unit)) },
                    labels = listOf(month(m.months.first().first, "MMM yy"), month(m.months.last().first, "MMM yy")),
                    words = { i -> "${month(m.months[i].first, "MMMM yyyy")}: ${Moves.distanceWords(m.months[i].second, unit)}" },
                    shade = { c.endurance },
                    top = { v -> "${(v * 10).roundToInt() / 10.0} $unit" },
                    describe = "${g.title}: distance each month, the last 12. In all ${Moves.distanceWords(m.total, unit)}.",
                )
                m.wornOn?.let { day -> Text("Reached the distance you set on $day.", style = Lifer.type.footnote, color = c.amber) }
            }
            Segmented(listOf("shoes" to "Shoes", "bike" to "Bike", "other" to "Other"), g.type, { type -> actions.editGear { it.copy(type = type, sports = if (type == "bike") listOf("ride") else if (it.sports == listOf("ride")) listOf("run", "walk", "hike") else it.sports) } })
            OutlinedTextField(g.title, { v -> actions.editGear { it.copy(title = v) } }, Modifier.fillMaxWidth(), label = { Text("Name (“Trail shoes”)") }, singleLine = true)
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedTextField(g.brand, { v -> actions.editGear { it.copy(brand = v) } }, Modifier.weight(1f), label = { Text("Brand") }, singleLine = true)
                OutlinedTextField(g.model, { v -> actions.editGear { it.copy(model = v) } }, Modifier.weight(1f), label = { Text("Model") }, singleLine = true)
            }
            Text("Used for", style = Lifer.type.footnote, color = c.secondary)
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                for (s in Sports.ALL) ChoiceChip(Sports.name(s), s in g.sports, { actions.editGear { d -> d.copy(sports = if (s in d.sports) (d.sports - s).ifEmpty { d.sports } else d.sports + s) } })
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Picked by itself for these", style = Lifer.type.subhead, color = c.label, modifier = Modifier.weight(1f))
                Switch(g.isDefault, { on -> actions.editGear { it.copy(isDefault = on) } })
            }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedTextField(g.startKm, { v -> actions.editGear { it.copy(startKm = v) } }, Modifier.weight(1f), label = { Text("km before LiferOS") }, singleLine = true, keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = androidx.compose.ui.text.input.KeyboardType.Decimal))
                OutlinedTextField(g.replaceKm, { v -> actions.editGear { it.copy(replaceKm = v) } }, Modifier.weight(1f), label = { Text("Replace at km") }, singleLine = true, keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = androidx.compose.ui.text.input.KeyboardType.Decimal))
            }
            if (!g.isNew) Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Retired", style = Lifer.type.subhead, color = c.label, modifier = Modifier.weight(1f))
                Switch(g.retired, { on -> actions.editGear { it.copy(retired = on) } })
            }
            OutlinedTextField(g.notes, { v -> actions.editGear { it.copy(notes = v) } }, Modifier.fillMaxWidth(), label = { Text("Notes") })
            g.problem?.let { Text(it, style = Lifer.type.footnote, color = c.red) }
            PrimaryButton("Save", actions::saveGear, Modifier.fillMaxWidth(), icon = LucideIcons.Check)
            if (!g.isNew) SecondaryButton("Delete", { deleting = true }, Modifier.fillMaxWidth(), color = c.red, icon = LucideIcons.Trash)
        }
    }
    if (deleting) AlertDialog(
        onDismissRequest = { deleting = false },
        title = { Text("Delete ${g.title}?") },
        text = { Text("Your activities keep their distances; they just won’t name it any more. Retiring keeps it in your list.") },
        confirmButton = { TextButton({ deleting = false; actions.deleteGear(g.id) }) { Text("Delete", color = c.red) } },
        dismissButton = { TextButton({ deleting = false }) { Text("Keep it") } },
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SensorsSheet(ui: MovesUi, actions: MoveActions) {
    val c = Lifer.colors
    val status by Sensors.status.collectAsState()
    ModalBottomSheet(onDismissRequest = { actions.openSensors(false) }, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = c.card) {
        Column(Modifier.padding(horizontal = 16.dp).padding(bottom = 28.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("Bluetooth sensors", style = Lifer.type.headline, color = c.label)
            Text("Heart-rate straps (and watches that send heart rate), running footpods, bike speed and cadence sensors and power meters. They connect by themselves when you start recording.", style = Lifer.type.footnote, color = c.secondary)
            for (s in ui.paired) Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(s.name, style = Lifer.type.subhead, color = c.label)
                    Text(listOfNotNull(Sensors.kindWords(s.kind), status[s.address]).joinToString(" · "), style = Lifer.type.caption, color = c.secondary)
                }
                TextButton({ actions.forgetSensor(s.address) }) { Text("Forget", color = c.red) }
            }
            if (ui.found.isNotEmpty()) {
                Hairline()
                Text("Found nearby", style = Lifer.type.footnote, color = c.secondary)
                for (s in ui.found) Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(s.name, style = Lifer.type.subhead, color = c.label)
                        Text(Sensors.kindWords(s.kind), style = Lifer.type.caption, color = c.secondary)
                    }
                    SecondaryButton("Pair", { actions.pairSensor(s) })
                }
            }
            if (ui.searching) Text("Looking… Wake your sensor (put a strap on, or spin the pedals).", style = Lifer.type.footnote, color = c.secondary)
            PrimaryButton(if (ui.searching) "Looking…" else "Look for sensors", actions::searchSensors, Modifier.fillMaxWidth(), enabled = !ui.searching, icon = LucideIcons.Bluetooth)
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun GoalSheet(data: TrainingData, actions: MoveActions) {
    val c = Lifer.colors
    val w = data.week
    var km by remember { mutableStateOf(w?.goalKm?.toString()?.removeSuffix(".0") ?: "") }
    var sports by remember { mutableStateOf(w?.sports ?: listOf("run", "walk", "hike")) }
    ModalBottomSheet(onDismissRequest = { actions.openGoal(false) }, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = c.card) {
        Column(Modifier.padding(horizontal = 16.dp).padding(bottom = 28.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("Your weekly distance", style = Lifer.type.headline, color = c.label)
            Text("Reaching it in a week earns 30 XP, on the day you pass it.", style = Lifer.type.footnote, color = c.secondary)
            OutlinedTextField(km, { km = it }, Modifier.fillMaxWidth(), label = { Text("km a week") }, singleLine = true, keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = androidx.compose.ui.text.input.KeyboardType.Decimal))
            Text("What counts toward it", style = Lifer.type.footnote, color = c.secondary)
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                for (s in Sports.ALL) ChoiceChip(Sports.name(s), s in sports, { sports = if (s in sports) (sports - s).ifEmpty { sports } else sports + s })
            }
            val value = km.replace(',', '.').toDoubleOrNull()?.takeIf { it in 0.5..2000.0 }
            PrimaryButton("Save", { actions.setWeekGoal(value, sports) }, Modifier.fillMaxWidth(), enabled = value != null, icon = LucideIcons.Check)
            if (w?.goalKm != null) SecondaryButton("No weekly distance", { actions.setWeekGoal(null, sports) }, Modifier.fillMaxWidth())
        }
    }
}

/** Over the tabs while an activity records and its screen is hidden. */
@Composable
fun RecordingPill(live: LiveView, onOpen: () -> Unit) {
    val c = Lifer.colors
    val t = c.temple
    val r = live.recording ?: return
    Box(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), contentAlignment = Alignment.Center) {
        Row(
            Modifier
                .heightIn(min = 40.dp)
                .clip(CircleShape)
                .background(t.glass)
                .border(BorderStroke(1.dp, t.glassBorder), CircleShape)
                .background(c.card.copy(alpha = 0.6f))
                .clickable(role = Role.Button, onClick = onOpen)
                .padding(horizontal = 16.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(sportIcon(r.sport), null, tint = if (r.going) c.green else c.amber, modifier = Modifier.size(16.dp))
            Spacer(Modifier.width(8.dp))
            Text(Sports.name(r.sport), style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.label)
            Spacer(Modifier.width(8.dp))
            Text(if (r.state == "finished") "Finished: save it" else "${Moves.clock(live.timer)} · ${Moves.distanceWords(live.distance, live.unit)}" + if (r.pausedNow) " · paused" else "", style = Lifer.type.footnote, color = c.muted)
        }
    }
}

/**
 * Sharing with the others in this LiferOS: crossed paths and the shared heatmap
 * switched on or off, the privacy zones (names and sizes; the places stay with the person), who else shares, and the
 * paths crossed lately. Online only; the computer's Activities have the same.
 */
@Composable
fun SharingCard(ui: MovesUi, data: TrainingData, actions: MoveActions) {
    val c = Lifer.colors
    val t = c.temple
    val s = data.sharing ?: return
    GlassCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(LucideIcons.Users, null, tint = t.secondary, modifier = Modifier.size(18.dp))
            Spacer(Modifier.width(10.dp))
            Text("Sharing with others", style = Lifer.type.headline, color = t.label)
        }
        if (!s.online) {
            Text(if (s.missing) "Sharing needs its setup run online first (on the computer: Settings → Online setup)." else "Crossed paths and a shared heatmap work when LiferOS is online with the others. Your activities stay yours either way.", style = Lifer.type.footnote, color = t.secondary)
            return@GlassCard
        }
        @Composable
        fun switchRow(title: String, words: String, on: Boolean, key: String) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(title, style = Lifer.type.subhead, color = t.label)
                    Text(words, style = Lifer.type.caption, color = t.secondary)
                }
                Switch(on, { v -> actions.shareSet(org.json.JSONObject().put(key, v)) }, enabled = !ui.sharingBusy)
            }
        }
        switchRow("Crossed paths", "When you and someone else who shares pass the same place within a minute, you’re both told. Only a 100 m square and the minute are compared, never your route.", s.crossed, "crossed")
        switchRow("Shared heatmap", "Your routes, outside your privacy zones, join the heatmap of the others who share it, and you see theirs.", s.heatmap, "heatmap")
        Text(if (s.others.isEmpty()) "Nobody else shares yet: it works between people who each switch it on." else "Sharing now: " + s.others.joinToString(" · ") { o -> o.name + " (" + listOfNotNull(if (o.crossed) "crossed paths" else null, if (o.heatmap) "heatmap" else null).joinToString(", ") + ")" }, style = Lifer.type.caption, color = t.secondary)
        Hairline()
        Text("Privacy zones", style = Lifer.type.subhead, color = t.label)
        Text("Nothing inside these is shared. Each circle’s middle is moved a little from the place itself.", style = Lifer.type.caption, color = t.secondary)
        s.zones.forEach { z ->
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(LucideIcons.MapPin, null, tint = c.vitality, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(8.dp))
                    Text(z.name, style = Lifer.type.subhead, color = t.label, modifier = Modifier.weight(1f), maxLines = 1)
                    androidx.compose.material3.TextButton({ actions.shareSet(org.json.JSONObject().put("removeZone", z.id)) }) { Text("Remove", color = c.red, style = Lifer.type.footnote, maxLines = 1) }
                }
                // How far round it: under the name, so a long name keeps its line.
                Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(start = 24.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    for (r in s.radii) ChoiceChip(if (r >= 1000) "${r / 1000} km" else "$r m", z.radiusM == r, { actions.shareSet(org.json.JSONObject().put("zone", org.json.JSONObject().put("id", z.id).put("radiusM", r))) })
                }
            }
        }
        s.homeCount?.let { n -> SecondaryButton("Hide where most of your activities start ($n)", { actions.shareSet(org.json.JSONObject().put("addHome", true)) }, Modifier.fillMaxWidth(), enabled = !ui.sharingBusy, icon = LucideIcons.MapPin) }
        SecondaryButton("Hide where you are now", actions::hideHere, Modifier.fillMaxWidth(), enabled = !ui.sharingBusy, icon = LucideIcons.LocateFixed)
        if (s.crossings.isNotEmpty()) {
            Hairline()
            Text("Crossed paths lately", style = Lifer.type.subhead, color = t.label)
            s.crossings.take(6).forEach { x ->
                Text(x.line, style = Lifer.type.footnote, color = c.accent, modifier = Modifier.fillMaxWidth().clickable(role = Role.Button) { actions.openActivity(x.activityId) }.padding(vertical = 4.dp))
            }
        }
        (ui.sharingProblem ?: s.problem)?.let { Text(it, style = Lifer.type.footnote, color = c.amber) }
    }
}
