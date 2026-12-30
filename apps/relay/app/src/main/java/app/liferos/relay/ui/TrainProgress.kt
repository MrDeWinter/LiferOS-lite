package app.liferos.relay.ui

import android.content.Context
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.background
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import app.liferos.relay.MuscleWeekView
import app.liferos.relay.R
import app.liferos.relay.Training
import app.liferos.relay.TrainingProgress
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

/**
 * Training's progress on the phone, the same as the computer's (src/components/temple/TrainingProgress.tsx, numbers
 * worked out by LiferOS): the week's muscles on a body (MuscleMap's drawings, MIT, res/raw/muscle_map.json; the
 * person's own photo as the face), best lifts over time (the estimated one-rep max, session by session) and
 * bodyweight, each with a table view beside the chart. Nothing moves.
 */
@Composable
fun TrainProgress(p: TrainingProgress, unit: String) {
    MuscleWeek(p)
    Bests(p, unit)
    Weight(p, unit)
}

// ---- The drawings -------------------------------------------------------------------------------------------------

internal class Drawing(val width: Float, val height: Float, val body: Path, val muscles: List<Pair<String, Path>>, val head: Rect)

/** MuscleMap's four drawings, read once from the app's own copy (the gear screen's figure uses them too). */
internal object Drawings {
    @Volatile private var all: Map<String, Drawing>? = null

    fun get(context: Context): Map<String, Drawing> = all ?: synchronized(this) {
        all ?: read(context).also { all = it }
    }

    private fun read(context: Context): Map<String, Drawing> {
        val json = JSONObject(context.resources.openRawResource(R.raw.muscle_map).bufferedReader().use { it.readText() })
        val out = mutableMapOf<String, Drawing>()
        for (sex in listOf("male", "female")) {
            val views = json.optJSONObject(sex) ?: continue
            for (view in listOf("front", "back")) {
                val d = views.optJSONObject(view) ?: continue
                val box = d.optString("viewBox", "0 0 1024 1536").split(" ").mapNotNull { it.toFloatOrNull() }
                val m = d.optJSONArray("muscles")
                val muscles = (0 until (m?.length() ?: 0)).mapNotNull { i -> m?.optJSONArray(i)?.let { it.optString(0) to path(it.optString(1)) } }
                val h = d.optJSONObject("head")
                val head = if (h == null) Rect.Zero else {
                    val cx = h.optDouble("cx").toFloat()
                    val cy = h.optDouble("cy").toFloat()
                    val rx = h.optDouble("rx").toFloat()
                    val ry = h.optDouble("ry").toFloat()
                    Rect(cx - rx, cy - ry, cx + rx, cy + ry)
                }
                out["$sex-$view"] = Drawing(box.getOrElse(2) { 1024f }, box.getOrElse(3) { 1536f }, path(d.optString("body")), muscles, head)
            }
        }
        return out
    }

    private fun path(d: String): Path = PathParser().parsePathString(d).toPath()
}

/** One colour in three strengths (under, within and over the guide), the computer's own. */
private fun fillOf(mark: String, vitality: Color, base: Color): Color = when (mark) {
    "under" -> vitality.copy(alpha = 0.38f)
    "within" -> vitality.copy(alpha = 0.72f)
    "over" -> vitality
    else -> base
}

private fun DrawScope.figure(d: Drawing, marks: Map<String, String>, vitality: Color, ink: Color, face: ImageBitmap?) {
    val s = minOf(size.width / d.width, size.height / d.height)
    translate((size.width - d.width * s) / 2, 0f) {
        scale(s, s, pivot = Offset.Zero) {
            drawPath(d.body, ink.copy(alpha = 0.07f))
            drawPath(d.body, ink.copy(alpha = 0.16f), style = Stroke(3f))
            for ((group, path) in d.muscles) {
                val mark = marks[group] ?: "none"
                drawPath(path, fillOf(mark, vitality, ink.copy(alpha = 0.1f)))
                drawPath(path, if (mark == "over") ink else ink.copy(alpha = 0.12f), style = Stroke(if (mark == "over") 3f else 1.5f))
            }
            if (face != null && d.head != Rect.Zero) {
                val oval = Path().apply { addOval(d.head) }
                clipPath(oval) {
                    // The photo's middle, filling the head (as the computer's "slice").
                    val box = d.head
                    val ratio = maxOf(box.width / face.width, box.height / face.height)
                    val w = face.width * ratio
                    val h = face.height * ratio
                    drawImage(face, dstOffset = IntOffset((box.center.x - w / 2).toInt(), (box.center.y - h / 2).toInt()), dstSize = IntSize(w.toInt(), h.toInt()))
                }
                drawPath(oval, ink.copy(alpha = 0.22f), style = Stroke(3f))
            }
        }
    }
}

@Composable
private fun MuscleWeek(p: TrainingProgress) {
    val c = Lifer.colors
    val t = c.temple
    val context = LocalContext.current
    var last by rememberSaveable { mutableStateOf(false) }
    var table by rememberSaveable { mutableStateOf(false) }
    val week: MuscleWeekView = if (last) p.lastWeek else p.week
    val drawings by produceState<Map<String, Drawing>?>(null) { value = withContext(Dispatchers.IO) { runCatching { Drawings.get(context) }.getOrNull() } }
    val face = app.liferos.relay.rememberPicture(null, p.pictureId.ifBlank { null })
    val marks = week.groups.associate { it.id to it.mark }
    val trained = week.groups.filter { it.sets > 0 }.sortedByDescending { it.sets }
    GlassCard {
        Text("Your muscles this week", style = Lifer.type.headline, color = t.label)
        Text("Work sets for each muscle: 1 for a muscle an exercise mainly works, ½ for one it works besides. A common guide for a muscle you train is ${p.guideLow} to ${p.guideHigh} sets a week.", style = Lifer.type.footnote, color = t.secondary)
        Segmented(listOf(false to "This week", true to "Last week"), last, { last = it })
        Segmented(listOf(false to "Body", true to "Table"), table, { table = it })
        if (!table) {
            val all = drawings
            if (all != null) {
                Row(
                    Modifier.fillMaxWidth().semantics { contentDescription = if (trained.isEmpty()) "No strength sets this week" else "Your muscles: " + trained.joinToString(", ") { "${it.label} ${setsText(it.sets)}, ${it.words.lowercase()}" } },
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    for (view in listOf("front", "back")) {
                        val d = all["${p.figure}-$view"] ?: continue
                        Canvas(Modifier.weight(1f).aspectRatio(d.width / d.height)) { figure(d, marks, c.vitality, t.label, if (view == "front") face else null) }
                    }
                }
            } else Spacer(Modifier.fillMaxWidth().height(260.dp))
            Key(p)
            if (trained.isEmpty()) Text("No strength sets ${if (last) "last week" else "this week yet"}.", style = Lifer.type.subhead, color = t.secondary)
            for (g in trained) MuscleRow(g.label, setsText(g.sets), g.mark, null)
        } else {
            for (g in week.groups) MuscleRow(g.label + if (!g.drawn) " (not drawn)" else "", setsText(g.sets), g.mark, g.words)
        }
        if (week.unknown > 0) Text("${week.unknown} ${if (week.unknown == 1) "set isn’t" else "sets aren’t"} counted: the exercise isn’t in LiferOS’s library on the computer yet, so its muscles aren’t known.", style = Lifer.type.caption, color = t.secondary)
    }
}

private fun setsText(n: Double) = if (n % 1.0 == 0.0) n.toLong().toString() else n.toString()

@Composable
private fun MuscleRow(label: String, value: String, mark: String, words: String?) {
    val c = Lifer.colors
    val t = c.temple
    Row(verticalAlignment = Alignment.CenterVertically) {
        Spacer(Modifier.width(3.dp).height(22.dp).background(fillOf(mark, c.vitality, Color.Transparent)))
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f)) {
            Text(label, style = Lifer.type.subhead, color = t.label)
            if (words != null) Text(words, style = Lifer.type.caption, color = t.secondary)
        }
        Text(value, style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = t.label)
    }
}

@Composable
private fun Key(p: TrainingProgress) {
    val c = Lifer.colors
    val t = c.temple
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
        for ((mark, words) in listOf("none" to "Not trained", "under" to "Under ${p.guideLow}", "within" to "${p.guideLow}–${p.guideHigh}", "over" to "Over ${p.guideHigh}")) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Spacer(Modifier.size(11.dp).clip(RoundedCornerShape(3.dp)).background(fillOf(mark, c.vitality, t.label.copy(alpha = 0.12f))))
                Spacer(Modifier.width(5.dp))
                Text(words, style = Lifer.type.caption, color = t.secondary)
            }
        }
    }
}

// ---- Bests and bodyweight -----------------------------------------------------------------------------------------

private val shortDay = DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM)
private fun dayText(day: String) = runCatching { LocalDate.parse(day).format(shortDay) }.getOrDefault(day)
private fun inUnit(kg: Double, unit: String) = if (unit == "lb") kg * 2.2046226218 else kg
private fun whole(kg: Double, unit: String) = "≈ ${Math.round(inUnit(kg, unit))} $unit"

@Composable
private fun Bests(p: TrainingProgress, unit: String) {
    val c = Lifer.colors
    val t = c.temple
    if (p.bests.isEmpty()) {
        GlassCard {
            Text("Best lifts over time", style = Lifer.type.headline, color = t.label)
            Text("Lifts with a weight show here, session by session.", style = Lifer.type.footnote, color = t.secondary)
        }
        return
    }
    var chosen by rememberSaveable { mutableStateOf(p.bests.first().ref) }
    var table by rememberSaveable { mutableStateOf(false) }
    val series = p.bests.firstOrNull { it.ref == chosen } ?: p.bests.first()
    val best = series.points.maxByOrNull { it.max }
    GlassCard {
        Text("Best lifts over time", style = Lifer.type.headline, color = t.label)
        Text("Your estimated one-rep max each session, from your best set." + (best?.let { " Best: ${whole(it.max, unit)} (${Training.shown(it.kg, unit)} × ${it.reps}), ${dayText(it.day)}." } ?: ""), style = Lifer.type.footnote, color = t.secondary)
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for (b in p.bests) ChoiceChip("${b.name} (${b.sessions})", b.ref == series.ref, { chosen = b.ref }, c.vitality)
        }
        Segmented(listOf(false to "Chart", true to "Table"), table, { table = it })
        val points = series.points.map { it.day to inUnit(it.max, unit) }
        if (table) {
            for (x in series.points.asReversed()) Fact2(dayText(x.day), "${whole(x.max, unit)} (${Training.shown(x.kg, unit)} × ${x.reps})")
        } else LineChart(points, "${series.name}: estimated one-rep max by session") { i -> "${dayText(series.points[i].day)}: ${whole(series.points[i].max, unit)} (${Training.shown(series.points[i].kg, unit)} × ${series.points[i].reps})" }
    }
}

@Composable
private fun Weight(p: TrainingProgress, unit: String) {
    val t = Lifer.colors.temple
    var table by rememberSaveable { mutableStateOf(false) }
    GlassCard {
        Text("Bodyweight", style = Lifer.type.headline, color = t.label)
        if (p.weight.isEmpty()) {
            Text("Your weight shows here from Health Connect (a scale that writes to it), or from what you give in Body → You.", style = Lifer.type.footnote, color = t.secondary)
            return@GlassCard
        }
        Text("The last 120 days, from Health Connect and what you gave.", style = Lifer.type.footnote, color = t.secondary)
        Segmented(listOf(false to "Chart", true to "Table"), table, { table = it })
        if (table) {
            for (x in p.weight.asReversed()) Fact2(dayText(x.day), Training.shown(x.kg, unit) + if (x.typed) " (you gave it)" else "")
        } else LineChart(p.weight.map { it.day to inUnit(it.kg, unit) }, "Bodyweight over the last 120 days") { i -> "${dayText(p.weight[i].day)}: ${Training.shown(p.weight[i].kg, unit)}" }
    }
}

@Composable
private fun Fact2(label: String, value: String) {
    val t = Lifer.colors.temple
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(label, style = Lifer.type.subhead, color = t.secondary, modifier = Modifier.weight(1f))
        Text(value, style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = t.label)
    }
}

/**
 * A line through the points (oldest first) on a scale that starts a little under the lowest; a tap picks the nearest
 * point and says it above the chart (the computer's tooltip); the table view says every one.
 */
@Composable
private fun LineChart(points: List<Pair<String, Double>>, label: String, describe: (Int) -> String) {
    val c = Lifer.colors
    val t = c.temple
    if (points.isEmpty()) return
    var picked by remember(points) { mutableStateOf(points.lastIndex) }
    val low = points.minOf { it.second } * 0.95
    val high = points.maxOf { it.second } * 1.03
    Text(describe(picked), style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = t.label)
    Canvas(
        Modifier
            .fillMaxWidth()
            .height(140.dp)
            .padding(vertical = 4.dp)
            .semantics { contentDescription = "$label. ${describe(points.lastIndex)}" }
            .pointerInput(points) {
                detectTapGestures { at ->
                    val n = points.size
                    picked = if (n <= 1) 0 else Math.round(at.x / size.width * (n - 1)).coerceIn(0, n - 1)
                }
            },
    ) {
        val n = points.size
        val x = { i: Int -> if (n <= 1) size.width / 2 else i * size.width / (n - 1) }
        val y = { v: Double -> (size.height - ((v - low) / (high - low).coerceAtLeast(1e-6)) * size.height).toFloat() }
        drawLine(t.track, Offset(0f, size.height), Offset(size.width, size.height), strokeWidth = 1.dp.toPx())
        for (i in 1 until n) drawLine(c.vitality, Offset(x(i - 1), y(points[i - 1].second)), Offset(x(i), y(points[i].second)), strokeWidth = 3.dp.toPx(), cap = StrokeCap.Round)
        for (i in 0 until n) drawCircle(if (i == picked) c.vitality else c.vitality.copy(alpha = 0.45f), (if (i == picked) 5.5.dp else 3.dp).toPx(), Offset(x(i), y(points[i].second)))
    }
    Row {
        Text(dayText(points.first().first), style = Lifer.type.caption, color = t.secondary, modifier = Modifier.weight(1f))
        if (points.size > 1) Text(dayText(points.last().first), style = Lifer.type.caption, color = t.secondary)
    }
}
