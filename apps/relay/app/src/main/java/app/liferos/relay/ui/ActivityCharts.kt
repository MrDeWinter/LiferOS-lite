package app.liferos.relay.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Spacer
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import app.liferos.relay.ActivityPage
import app.liferos.relay.Moves

/**
 * An activity's graphs on the phone (the computer draws the same, ActivityPage.tsx): one measure each over the
 * distance, a 2-wide line (elevation with a light wash under it), hairline guides, and one place picked on all of them
 * at once by a tap or a finger moving along, said above each graph in words. The splits table is their table view.
 */
@Composable
fun MetricChart(
    title: String,
    samples: List<ActivityPage.Sample>,
    value: (ActivityPage.Sample) -> Double?,
    words: (Double) -> String,
    color: Color,
    picked: Int?,
    onPick: (Int?) -> Unit,
    unit: String,
    /** Smaller is better and drawn higher (pace). */
    invert: Boolean = false,
    area: Boolean = false,
) {
    val c = Lifer.colors
    val values = samples.map(value)
    val known = values.filterNotNull()
    if (known.size < 2) return
    // A pace's slowest moments (a stop) would flatten everything else: the scale leaves out the slowest 5%.
    val sorted = known.sorted()
    val low = sorted[(sorted.size * 0.02).toInt()]
    val high = sorted[((sorted.size - 1) * (if (invert) 0.95 else 1.0)).toInt()]
    val pad = ((high - low) * 0.08).coerceAtLeast(if (invert) 5.0 else 1.0)
    val lo = low - pad
    val hi = high + pad
    val total = samples.last().d
    val at = picked?.coerceIn(0, samples.lastIndex)
    val shown = at?.let { values[it] } ?: known.average()
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(verticalAlignment = Alignment.Bottom) {
            Text(title, style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = c.label, modifier = Modifier.weight(1f))
            Text(
                // Along the distance, or the time for a workout that goes nowhere (strength, yoga…).
                if (at != null) "${values[at]?.let(words) ?: "—"} at ${if (total > 100) Moves.distanceWords(samples[at].d, unit) else Moves.clock(samples[at].t)}" else "Average ${words(shown)}",
                style = Lifer.type.footnote,
                color = c.secondary,
            )
        }
        Canvas(
            Modifier
                .fillMaxWidth()
                .height(110.dp)
                .semantics { contentDescription = "$title over the ${if (total > 100) "distance" else "time"}. Average ${words(known.average())}." }
                .pointerInput(samples) {
                    detectTapGestures { p -> onPick(((p.x / size.width) * samples.lastIndex).toInt().coerceIn(0, samples.lastIndex)) }
                }
                .pointerInput(samples) {
                    detectHorizontalDragGestures(onDragEnd = {}) { change, _ -> onPick(((change.position.x / size.width) * samples.lastIndex).toInt().coerceIn(0, samples.lastIndex)) }
                },
        ) {
            val x = { i: Int -> if (total > 0) (samples[i].d / total * size.width).toFloat() else i * size.width / samples.lastIndex.coerceAtLeast(1) }
            val y = { v: Double ->
                val share = ((v.coerceIn(lo, hi) - lo) / (hi - lo).coerceAtLeast(1e-6))
                (if (invert) share * size.height else size.height - share * size.height).toFloat()
            }
            // Three hairline guides.
            for (k in 0..2) drawLine(c.separator, Offset(0f, size.height * k / 2f), Offset(size.width, size.height * k / 2f), strokeWidth = 1f)
            val path = Path()
            var started = false
            var first = 0f
            var last = 0f
            for (i in samples.indices) {
                val v = values[i]
                if (v == null) {
                    started = false
                    continue
                }
                if (!started) {
                    path.moveTo(x(i), y(v))
                    if (first == 0f) first = x(i)
                    started = true
                } else path.lineTo(x(i), y(v))
                last = x(i)
            }
            if (area) {
                val fill = Path().apply {
                    addPath(path)
                    lineTo(last, size.height)
                    lineTo(first, size.height)
                    close()
                }
                drawPath(fill, color.copy(alpha = 0.12f))
            }
            drawPath(path, color, style = Stroke(width = 2.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
            if (at != null) {
                drawLine(c.secondary, Offset(x(at), 0f), Offset(x(at), size.height), strokeWidth = 1.dp.toPx())
                values[at]?.let { v ->
                    drawCircle(c.card, 6.dp.toPx(), Offset(x(at), y(v)))
                    drawCircle(color, 4.dp.toPx(), Offset(x(at), y(v)))
                }
            }
        }
        Row {
            Text("0", style = Lifer.type.caption, color = c.muted, modifier = Modifier.weight(1f))
            Text(if (total > 100) Moves.distanceWords(total, unit) else Moves.clock(samples.last().t), style = Lifer.type.caption, color = c.muted)
        }
    }
}

/** Time in each heart-rate zone: one bar each, lighter to darker as the zones get harder, with the minutes in words. */
@Composable
fun ZoneBars(zones: List<ActivityPage.Zone>) {
    val c = Lifer.colors
    val total = zones.sumOf { it.seconds }.coerceAtLeast(1)
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        zones.forEachIndexed { i, z ->
            val share = z.seconds.toFloat() / total
            Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Row {
                    Text("Zone ${i + 1} · ${z.words}", style = Lifer.type.footnote, color = c.label, modifier = Modifier.weight(1f))
                    Text("${Moves.clock(z.seconds.toDouble())} · ${(share * 100).toInt()}%", style = Lifer.type.footnote, color = c.secondary)
                }
                Box(Modifier.fillMaxWidth().height(10.dp).clip(RoundedCornerShape(4.dp)).background(c.fill)) {
                    if (share > 0) Box(Modifier.fillMaxWidth(share.coerceAtLeast(0.01f)).height(10.dp).clip(RoundedCornerShape(topEnd = 4.dp, bottomEnd = 4.dp)).background(c.vitality.copy(alpha = 0.3f + 0.7f * i / (zones.size - 1).coerceAtLeast(1))))
                }
                Text(if (i == 0) "Under ${zones.getOrNull(1)?.from ?: z.from} bpm" else "From ${z.from} bpm", style = Lifer.type.caption, color = c.muted)
            }
        }
    }
}

/** A split's pace as a short bar against the fastest (longer is faster), beside its numbers. */
@Composable
fun SplitBar(share: Float, modifier: Modifier = Modifier) {
    val c = Lifer.colors
    Box(modifier.height(8.dp).clip(RoundedCornerShape(4.dp)).background(c.fill)) {
        Box(Modifier.fillMaxWidth(share.coerceIn(0.05f, 1f)).height(8.dp).clip(RoundedCornerShape(topEnd = 4.dp, bottomEnd = 4.dp)).background(c.knowledge))
    }
}

@Composable
fun Gap(h: Int = 4) = Spacer(Modifier.height(h.dp).width(1.dp))
