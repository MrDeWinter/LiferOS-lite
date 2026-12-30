package app.liferos.relay.ui

import android.provider.Settings
import androidx.compose.foundation.Canvas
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
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.liferos.relay.RitualPreset
import app.liferos.relay.Rituals
import app.liferos.relay.RunningRitual
import app.liferos.relay.TempleActions
import org.json.JSONObject
import kotlin.math.PI
import kotlin.math.cos

/** "07:42" */
private fun clock(ms: Long): String {
    val total = (ms + 999) / 1000
    return "%02d:%02d".format(total / 60, total % 60)
}

/** Android's Remove animations (the phone's Reduce Motion): the breathing circle stands still. */
@Composable
private fun reduceMotion(): Boolean {
    val context = LocalContext.current
    return remember { Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f }
}

/**
 * The ritual on the phone, on the Temple's sky: set up (or start one of the person's saved rituals), then a
 * breathing circle and the time left, then what it earned and how it felt. Closing it while it runs keeps it going;
 * its bells and end ring with the screen off (RitualService).
 */
@Composable
fun RitualScreen(ritual: RunningRitual?, presets: List<RitualPreset>, setup: JSONObject?, sent: Boolean?, actions: TempleActions) {
    Box(Modifier.fillMaxSize().templeSkyFill()) {
        Column(
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .windowInsetsPadding(WindowInsets.statusBars)
                .windowInsetsPadding(WindowInsets.navigationBars)
                .padding(horizontal = 20.dp)
                .padding(top = 8.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Spacer(Modifier.weight(1f))
                Box(
                    Modifier
                        .size(40.dp)
                        .clip(CircleShape)
                        .clickable(role = Role.Button) { actions.openRitual(false) }
                        .semantics { contentDescription = if (ritual != null && !ritual.finished) "Hide the ritual (it keeps going)" else "Close" },
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(LucideIcons.X, null, tint = Lifer.colors.temple.label, modifier = Modifier.size(22.dp))
                }
            }
            when {
                ritual == null -> Setup(presets, setup, actions)
                ritual.finished -> Done(ritual, sent, actions)
                else -> Running(ritual, actions)
            }
        }
    }
}

@Composable
private fun Setup(presets: List<RitualPreset>, setup: JSONObject?, actions: TempleActions) {
    val c = Lifer.colors
    val t = c.temple
    var style by rememberSaveable { mutableStateOf(setup?.optString("style")?.takeIf { s -> Rituals.STYLES.any { it.first == s } } ?: "meditation") }
    var minutes by rememberSaveable { mutableStateOf(setup?.optInt("minutes", 10) ?: 10) }
    var pattern by rememberSaveable { mutableStateOf(setup?.optString("pattern")?.takeIf { it in Rituals.PATTERNS } ?: "none") }
    var interval by rememberSaveable { mutableStateOf(setup?.optInt("interval", 0) ?: 0) }
    var sound by rememberSaveable { mutableStateOf(setup?.optBoolean("sound", true) ?: true) }
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text("A ritual", style = Lifer.type.largeTitle, color = t.label)
        Text("Meditation, breathwork or quiet, for as long as you choose. It locks nothing: open your own guided session alongside if you like.", style = Lifer.type.subhead, color = t.secondary)
    }
    if (presets.isNotEmpty()) {
        GlassCard(padding = 14.dp) {
            Text("Your rituals", style = Lifer.type.headline, color = t.label)
            for (p in presets) {
                Row(
                    Modifier.fillMaxWidth().clip(androidx.compose.foundation.shape.RoundedCornerShape(12.dp)).clickable(role = Role.Button) { actions.startRitual(p.title, p.style, p.minutes, p.pattern, p.interval, sound) }.padding(vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    IconTile(LucideIcons.Wind, c.spirit, size = 30.dp)
                    Spacer(Modifier.width(12.dp))
                    Column(Modifier.weight(1f)) {
                        Text(p.title.ifBlank { Rituals.styleLabel(p.style) }, style = Lifer.type.body, color = t.label)
                        Text("${Rituals.styleLabel(p.style)} · ${p.minutes} min${if (p.pattern != "none") " · ${Rituals.PATTERNS[p.pattern]?.first?.substringBefore(" (")}" else ""}", style = Lifer.type.caption, fontWeight = FontWeight.Normal, color = t.secondary)
                    }
                    Icon(LucideIcons.Play, "Start", tint = t.violet, modifier = Modifier.size(18.dp))
                }
            }
        }
    }
    GlassCard(padding = 16.dp) {
        Segmented(Rituals.STYLES, style, { s ->
            style = s
            if (s == "breathwork" && pattern == "none") pattern = "box"
        })
        Text("How long", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = t.label)
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for (m in Rituals.MINUTES) ChoiceChip("$m min", minutes == m, { minutes = m }, t.violet)
        }
        Text("Breathing guide", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = t.label)
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for ((key, value) in Rituals.PATTERNS) ChoiceChip(value.first.substringBefore(" ("), pattern == key, { pattern = key }, t.violet)
        }
        Text("A soft bell along the way", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = t.label)
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for ((value, label) in Rituals.INTERVALS) ChoiceChip(label, interval == value, { interval = value }, t.violet)
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("Bells", style = Lifer.type.body, color = t.label)
                Text("They ring as alarm sounds, so they’re heard with the phone on silent.", style = Lifer.type.caption, fontWeight = FontWeight.Normal, color = t.secondary)
            }
            Switch(checked = sound, onCheckedChange = { sound = it }, colors = SwitchDefaults.colors(checkedTrackColor = t.fillA, checkedThumbColor = Color.White, checkedBorderColor = t.fillA))
        }
    }
    PrimaryButton("Start ${minutes} minutes", onClick = { actions.startRitual("", style, minutes, pattern, interval, sound) }, modifier = Modifier.fillMaxWidth(), icon = LucideIcons.Play)
    Text("2 XP a minute from 3 minutes, to Spirit · Stillness.", style = Lifer.type.caption, fontWeight = FontWeight.Normal, color = t.secondary, modifier = Modifier.fillMaxWidth(), textAlign = TextAlign.Center)
}

@Composable
private fun Running(r: RunningRitual, actions: TempleActions) {
    val c = Lifer.colors
    val t = c.temple
    val still = reduceMotion()
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    val phases = Rituals.PATTERNS[r.pattern]?.second.orEmpty()
    // Only while it runs and is on screen: every frame for the breathing circle, else once a second.
    LaunchedEffect(r.paused, r.startedAt, r.pausedMs) {
        if (r.paused) {
            now = System.currentTimeMillis()
            return@LaunchedEffect
        }
        while (true) {
            if (phases.isNotEmpty() && !still) androidx.compose.runtime.withFrameMillis { } else kotlinx.coroutines.delay(250)
            now = System.currentTimeMillis()
        }
    }
    var confirmEnd by remember { mutableStateOf(false) }
    val remaining = r.remaining(now)
    // Where the breath is: the phase, and how far into it (0–1).
    val seconds = r.elapsed(now) / 1000.0
    var say = ""
    var scale = 0.82f
    if (phases.isNotEmpty()) {
        val cycle = phases.sumOf { it.seconds }
        var at = seconds % cycle
        var level = 0.62f
        for ((i, p) in phases.withIndex()) {
            val prev = if (i == 0) phases.last().move else phases[i - 1].move
            if (at < p.seconds) {
                val f = (at / p.seconds).toFloat()
                val ease = (0.5 - 0.5 * cos(PI * f)).toFloat()
                say = p.say
                scale = when (p.move) {
                    'i' -> 0.62f + 0.38f * if (still) 1f else ease
                    'o' -> 1f - 0.38f * if (still) 1f else ease
                    else -> if (prev == 'i') 1f else level
                }
                break
            }
            at -= p.seconds
            level = if (p.move == 'i') 1f else if (p.move == 'o') 0.62f else level
        }
    }
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(r.title.ifBlank { Rituals.styleLabel(r.style) }, style = Lifer.type.title, color = t.label)
        Text(if (r.paused) "Paused" else "${r.minutes} minutes", style = Lifer.type.subhead, color = t.secondary)
    }
    Box(Modifier.fillMaxWidth().height(300.dp), contentAlignment = Alignment.Center) {
        Canvas(Modifier.size(280.dp)) {
            val full = size.minDimension / 2
            drawCircle(t.track, radius = full, style = Stroke(2.dp.toPx()))
            drawCircle(Brush.radialGradient(listOf(t.fillA.copy(alpha = 0.55f), t.fillB.copy(alpha = 0.18f)), center = Offset(size.width / 2, size.height / 2), radius = full * scale), radius = full * scale)
            // The ring fills as the time goes.
            drawArc(Brush.sweepGradient(listOf(t.violet, t.pink, t.violet)), -90f, 360f * (1f - remaining.toFloat() / r.plannedMs.coerceAtLeast(1)), false, style = Stroke(4.dp.toPx(), cap = androidx.compose.ui.graphics.StrokeCap.Round))
        }
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text(clock(remaining), style = Lifer.type.number.copy(fontSize = 52.sp), color = t.label)
            if (say.isNotEmpty() && !r.paused) Text(say, style = Lifer.type.headline, color = t.label)
        }
    }
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterHorizontally)) {
        if (r.paused) PrimaryButton("Go on", onClick = actions::resumeRitual, icon = LucideIcons.Play) else SecondaryButton("Pause", onClick = actions::pauseRitual, icon = LucideIcons.Pause)
        SecondaryButton("End", onClick = { if (remaining > 0) confirmEnd = true else actions.endRitual() }, icon = LucideIcons.Square)
    }
    Text("Close it and it keeps going: the bells and the end ring with the screen off.", style = Lifer.type.caption, fontWeight = FontWeight.Normal, color = t.secondary, modifier = Modifier.fillMaxWidth(), textAlign = TextAlign.Center)
    if (confirmEnd) {
        val minutes = (r.elapsed(now) / 60_000).toInt()
        AlertDialog(
            onDismissRequest = { confirmEnd = false },
            title = { Text("End the ritual now?") },
            text = { Text(if (minutes >= Rituals.MIN_MINUTES) "Its $minutes minutes count." else "It’s shorter than ${Rituals.MIN_MINUTES} minutes, so it won’t count.") },
            confirmButton = {
                TextButton(onClick = {
                    confirmEnd = false
                    actions.endRitual()
                }) { Text("End it") }
            },
            dismissButton = { TextButton(onClick = { confirmEnd = false }) { Text("Keep going") } },
        )
    }
}

@Composable
private fun Done(r: RunningRitual, sent: Boolean?, actions: TempleActions) {
    val c = Lifer.colors
    val t = c.temple
    val minutes = r.minutesDone ?: 0
    val counts = minutes >= Rituals.MIN_MINUTES
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Spacer(Modifier.height(24.dp))
        IconTile(if (counts) LucideIcons.Sparkles else LucideIcons.Wind, t.violet, size = 64.dp)
        Text("Ritual done", style = Lifer.type.largeTitle, color = t.label)
        Text(
            if (counts) "$minutes min · +${minutes * Rituals.XP_PER_MINUTE} XP to Spirit · Stillness" else "Shorter than ${Rituals.MIN_MINUTES} minutes, so it isn’t counted.",
            style = Lifer.type.subhead,
            color = t.secondary,
            textAlign = TextAlign.Center,
        )
        if (counts && sent != null) {
            Text(if (sent) "On your Temple." else "Kept on this phone until LiferOS can be reached.", style = Lifer.type.footnote, color = if (sent) c.green else t.cyan)
        }
    }
    if (counts) {
        GlassCard(padding = 16.dp) {
            Text("How do you feel?", style = Lifer.type.headline, color = t.label)
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for ((value, label) in Rituals.FEELINGS) ChoiceChip(label, r.feel == value, { actions.feelRitual(value) }, t.violet)
            }
        }
    }
    PrimaryButton("Done", onClick = { actions.openRitual(false) }, modifier = Modifier.fillMaxWidth())
}
