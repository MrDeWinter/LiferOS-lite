package app.liferos.relay.ui

import android.os.Build
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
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
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import app.liferos.relay.BestRecord
import app.liferos.relay.HeatLine
import app.liferos.relay.MoveActions
import app.liferos.relay.Moves
import app.liferos.relay.MovesHistory
import app.liferos.relay.MovesUi
import app.liferos.relay.PeriodTotal
import app.liferos.relay.Sports
import org.maplibre.android.MapLibre
import org.maplibre.android.camera.CameraUpdateFactory
import org.maplibre.android.geometry.LatLng
import org.maplibre.android.geometry.LatLngBounds
import org.maplibre.android.maps.MapLibreMap
import org.maplibre.android.maps.MapView
import org.maplibre.android.maps.Style
import org.maplibre.android.style.layers.LineLayer
import org.maplibre.android.style.layers.Property
import org.maplibre.android.style.layers.PropertyFactory
import org.maplibre.android.style.sources.GeoJsonSource
import org.maplibre.geojson.Feature
import org.maplibre.geojson.FeatureCollection
import org.maplibre.geojson.LineString
import org.maplibre.geojson.Point
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import kotlin.math.cos
import kotlin.math.roundToInt
import kotlin.math.sqrt

/**
 * Runs, walks, hikes and rides over time on the phone, as the computer's Activities
 * show them (ActivityHistory.tsx): totals by week, month and year, the training log, best times and the biggest days,
 * fitness, fatigue and form with heart-rate zones by week, and the person's own heatmap. Every chart is read with a
 * tap or a finger moving along it, and its numbers are listed under it. The window works everything out.
 */

private val DAY = DateTimeFormatter.ofPattern("d MMM")
private fun dayWords(day: String): String = runCatching { LocalDate.parse(day).format(DAY) }.getOrDefault(day)
private fun longDay(day: String): String = runCatching { LocalDate.parse(day).format(DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM)) }.getOrDefault(day)
private fun hoursWords(seconds: Double): String {
    val m = (seconds / 60).roundToInt()
    return if (m < 60) "$m min" else "${m / 60} h" + if (m % 60 != 0) " ${m % 60} min" else ""
}

@Composable
private fun Card(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    val c = Lifer.colors
    val shape = RoundedCornerShape(18.dp)
    Column(modifier.fillMaxWidth().clip(shape).background(c.card).border(BorderStroke(1.dp, c.separator), shape).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp), content = content)
}

@Composable
private fun CardTitle(title: String, sub: String? = null) {
    val c = Lifer.colors
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(title, style = Lifer.type.headline, color = c.label)
        if (sub != null) Text(sub, style = Lifer.type.footnote, color = c.secondary)
    }
}

@Composable
private fun Tiles(items: List<Pair<String, String>>) {
    val c = Lifer.colors
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        items.chunked(2).forEach { row ->
            Row {
                row.forEach { (label, value) ->
                    Column(Modifier.weight(1f)) {
                        Text(value, style = Lifer.type.headline, color = c.label)
                        Text(label, style = Lifer.type.caption, color = c.secondary)
                    }
                }
                if (row.size == 1) Spacer(Modifier.weight(1f))
            }
        }
    }
}

/** A row of a chart's list: what, and its number(s). */
@Composable
private fun ListRow(left: String, right: String, sub: String? = null, onClick: (() -> Unit)? = null) {
    val c = Lifer.colors
    Row(Modifier.fillMaxWidth().then(if (onClick != null) Modifier.clickable(role = Role.Button, onClick = onClick) else Modifier).padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(left, style = Lifer.type.subhead, color = c.label)
            if (sub != null) Text(sub, style = Lifer.type.caption, color = c.secondary)
        }
        Text(right, style = Lifer.type.subhead, color = if (onClick != null) c.accent else c.label)
    }
}

// ---- Charts -------------------------------------------------------------------------------------------------------------

/**
 * Bars from a common baseline (several parts stack with a 2 dp gap, each its own shade), rounded tops, three hairline
 * guides with the top's number; a tap or a finger along picks one and says it above.
 */
@Composable
fun BarsCanvas(parts: List<List<Double>>, labels: List<String>, words: (Int) -> String, shade: (Int) -> Color, top: (Double) -> String, describe: String) {
    val c = Lifer.colors
    if (parts.isEmpty()) return
    var picked by remember(parts) { mutableStateOf<Int?>(null) }
    val totals = parts.map { it.sum() }
    val max = (totals.maxOrNull() ?: 0.0).coerceAtLeast(1e-9)
    val at = picked ?: parts.lastIndex
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(verticalAlignment = Alignment.Bottom) {
            Text(words(at), style = Lifer.type.footnote, color = c.secondary, modifier = Modifier.weight(1f))
            Text("up to ${top(max)}", style = Lifer.type.caption, color = c.muted)
        }
        Canvas(
            Modifier.fillMaxWidth().height(150.dp)
                .semantics { contentDescription = describe }
                .pointerInput(parts) { detectTapGestures { p -> picked = ((p.x / size.width) * parts.size).toInt().coerceIn(0, parts.lastIndex) } }
                .pointerInput(parts) { detectHorizontalDragGestures { change, _ -> picked = ((change.position.x / size.width) * parts.size).toInt().coerceIn(0, parts.lastIndex) } },
        ) {
            for (k in 0..2) drawLine(c.separator, Offset(0f, size.height * k / 2f), Offset(size.width, size.height * k / 2f), strokeWidth = 1f)
            val slot = size.width / parts.size
            val w = (slot - 2.dp.toPx()).coerceIn(2f, 28.dp.toPx())
            val r = 4.dp.toPx()
            parts.forEachIndexed { i, ps ->
                val x = i * slot + (slot - w) / 2
                var base = 0.0
                val last = ps.indexOfLast { it > 0 }
                ps.forEachIndexed { j, v ->
                    if (v <= 0) return@forEachIndexed
                    val y1 = (size.height - (base + v) / max * size.height).toFloat()
                    val y0 = (size.height - base / max * size.height).toFloat()
                    base += v
                    val h = (y0 - y1 - if (j == 0) 0f else 2.dp.toPx()).coerceAtLeast(0f)
                    val color = shade(j).copy(alpha = shade(j).alpha * if (picked == null || picked == i) 1f else 0.5f)
                    if (j == last && h > 0) {
                        val path = Path().apply {
                            val rr = minOf(r, w / 2, h)
                            moveTo(x, y1 + h)
                            lineTo(x, y1 + rr)
                            quadraticTo(x, y1, x + rr, y1)
                            lineTo(x + w - rr, y1)
                            quadraticTo(x + w, y1, x + w, y1 + rr)
                            lineTo(x + w, y1 + h)
                            close()
                        }
                        drawPath(path, color)
                    } else drawRect(color, Offset(x, y1), Size(w, h))
                }
            }
        }
        Row {
            Text(labels.firstOrNull() ?: "", style = Lifer.type.caption, color = c.muted, modifier = Modifier.weight(1f))
            Text(labels.lastOrNull() ?: "", style = Lifer.type.caption, color = c.muted)
        }
    }
}

/**
 * Lines on one scale (each named in a legend when there are two), x by position (days, or any number); a tap or a
 * finger along reads every line there. `invert`: smaller is better and drawn higher (times). `step`: a staircase.
 */
@Composable
fun LinesCanvas(xs: List<Double>, series: List<Triple<String, List<Double?>, Color>>, words: (Int) -> String, describe: String, invert: Boolean = false, step: Boolean = false, zero: Boolean = false, height: Int = 150, first: String = "", last: String = "") {
    val c = Lifer.colors
    if (xs.isEmpty()) return
    var picked by remember(xs, series.size) { mutableStateOf<Int?>(null) }
    val known = series.flatMap { it.second.filterNotNull() }
    if (known.isEmpty()) return
    var lo = known.min()
    var hi = known.max()
    if (zero) {
        lo = minOf(lo, 0.0)
        hi = maxOf(hi, 0.0)
    }
    val pad = ((hi - lo) * 0.08).coerceAtLeast(1.0)
    lo -= if (zero && lo == 0.0) 0.0 else pad
    hi += pad
    val x0 = xs.first()
    val x1 = xs.last()
    val at = picked ?: xs.lastIndex
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        if (series.size > 1) Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            series.forEach { (name, _, color) ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(10.dp).clip(RoundedCornerShape(3.dp)).background(color))
                    Spacer(Modifier.width(5.dp))
                    Text(name, style = Lifer.type.caption, color = c.secondary)
                }
            }
        }
        Text(words(at), style = Lifer.type.footnote, color = c.secondary)
        Canvas(
            Modifier.fillMaxWidth().height(height.dp)
                .semantics { contentDescription = describe }
                .pointerInput(xs) {
                    fun nearest(px: Float): Int {
                        val want = x0 + (px / size.width) * (x1 - x0)
                        return xs.indices.minByOrNull { kotlin.math.abs(xs[it] - want) } ?: 0
                    }
                    detectTapGestures { p -> picked = nearest(p.x) }
                }
                .pointerInput(xs) {
                    fun nearest(px: Float): Int {
                        val want = x0 + (px / size.width) * (x1 - x0)
                        return xs.indices.minByOrNull { kotlin.math.abs(xs[it] - want) } ?: 0
                    }
                    detectHorizontalDragGestures { change, _ -> picked = nearest(change.position.x) }
                },
        ) {
            val x = { i: Int -> if (x1 == x0) size.width / 2 else ((xs[i] - x0) / (x1 - x0) * size.width).toFloat() }
            val y = { v: Double ->
                val share = (v - lo) / (hi - lo).coerceAtLeast(1e-9)
                (if (invert) share * size.height else size.height - share * size.height).toFloat()
            }
            for (k in 0..2) drawLine(c.separator, Offset(0f, size.height * k / 2f), Offset(size.width, size.height * k / 2f), strokeWidth = 1f)
            if (zero && lo < 0 && hi > 0) drawLine(c.secondary.copy(alpha = 0.5f), Offset(0f, y(0.0)), Offset(size.width, y(0.0)), strokeWidth = 1.dp.toPx())
            series.forEach { (_, values, color) ->
                val path = Path()
                var before: Double? = null
                values.forEachIndexed { i, v ->
                    if (v == null) {
                        before = null
                        return@forEachIndexed
                    }
                    val prev = before
                    when {
                        prev == null -> path.moveTo(x(i), y(v))
                        // A staircase: along at the old value, then up or down to the new one.
                        step -> {
                            path.lineTo(x(i), y(prev))
                            path.lineTo(x(i), y(v))
                        }
                        else -> path.lineTo(x(i), y(v))
                    }
                    before = v
                }
                if (step) before?.let { path.lineTo(size.width, y(it)) }
                drawPath(path, color, style = Stroke(width = 2.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
                if (step) values.forEachIndexed { i, v -> if (v != null) {
                    drawCircle(c.card, 5.dp.toPx(), Offset(x(i), y(v)))
                    drawCircle(color, 3.5.dp.toPx(), Offset(x(i), y(v)))
                } }
            }
            drawLine(c.secondary, Offset(x(at), 0f), Offset(x(at), size.height), strokeWidth = 1.dp.toPx())
            series.forEach { (_, values, color) ->
                values.getOrNull(at)?.let { v ->
                    drawCircle(c.card, 6.dp.toPx(), Offset(x(at), y(v)))
                    drawCircle(color, 4.dp.toPx(), Offset(x(at), y(v)))
                }
            }
        }
        Row {
            Text(first, style = Lifer.type.caption, color = c.muted, modifier = Modifier.weight(1f))
            Text(last, style = Lifer.type.caption, color = c.muted)
        }
    }
}

// ---- The screen ---------------------------------------------------------------------------------------------------------

@Composable
fun HistoryScreen(ui: MovesUi, actions: MoveActions) {
    val c = Lifer.colors
    val h = ui.history
    Box(Modifier.fillMaxSize().background(c.background)) {
        Column(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.statusBars).windowInsetsPadding(WindowInsets.navigationBars)) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(44.dp).clip(CircleShape).clickable(role = Role.Button) { actions.openHistory(false) }.semantics { contentDescription = "Back" }, contentAlignment = Alignment.Center) {
                    Icon(LucideIcons.ChevronLeft, null, tint = c.label, modifier = Modifier.size(24.dp))
                }
                Column(Modifier.weight(1f).padding(horizontal = 4.dp)) {
                    Text("Your history", style = Lifer.type.headline, color = c.label)
                    Text(if (ui.historyLoading) "Asking LiferOS…" else h?.first?.let { "Since ${longDay(it)}" } ?: "Runs, walks, hikes and rides", style = Lifer.type.footnote, color = c.secondary)
                }
                Box(Modifier.size(44.dp).clip(CircleShape).clickable(role = Role.Button, onClick = actions::refreshHistory).semantics { contentDescription = "Ask again" }, contentAlignment = Alignment.Center) {
                    Icon(LucideIcons.RefreshCw, null, tint = c.secondary, modifier = Modifier.size(20.dp))
                }
            }
            Column(Modifier.padding(horizontal = 16.dp).padding(bottom = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Segmented(listOf("totals" to "Totals", "log" to "Log", "records" to "Bests", "fitness" to "Fitness", "map" to "Map"), ui.historyTab, actions::historyTab, Modifier.fillMaxWidth())
                // One sport or all: for totals and the log (best times are from runs; fitness and the map have their own).
                if (h != null && h.sports.size > 1 && (ui.historyTab == "totals" || ui.historyTab == "log")) {
                    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        ChoiceChip("All", ui.historySport == null, { actions.historySport(null) })
                        for (s in h.sports) ChoiceChip(Sports.plural(s), ui.historySport == s, { actions.historySport(s) })
                    }
                }
            }
            Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                ui.historyProblem?.let { Banner(LucideIcons.CircleAlert, if (h != null) "$it Showing what LiferOS said last time." else it, c.amber) }
                if (h == null) {
                    if (ui.historyLoading) Text("Asking LiferOS for your history…", style = Lifer.type.footnote, color = c.secondary)
                } else when (ui.historyTab) {
                    "log" -> LogTab(h, ui, actions)
                    "records" -> RecordsTab(h, actions)
                    "fitness" -> FitnessTab(h)
                    "map" -> MapTab(ui, h)
                    else -> TotalsTab(h)
                }
            }
        }
    }
}

// ---- Totals ---------------------------------------------------------------------------------------------------------------

@Composable
private fun TotalsTab(h: MovesHistory) {
    val c = Lifer.colors
    val unit = h.unit
    var period by remember { mutableStateOf("week") }
    var measure by remember { mutableStateOf("distance") }
    val list = when (period) {
        "month" -> h.months
        "year" -> h.years
        else -> h.weeks
    }
    fun value(t: PeriodTotal) = when (measure) {
        "time" -> t.movingS / 3600
        "climb" -> t.ascentM
        "count" -> t.count.toDouble()
        else -> t.metres / Moves.unitM(unit)
    }
    fun words(t: PeriodTotal) = when (measure) {
        "time" -> hoursWords(t.movingS)
        "climb" -> "${t.ascentM.roundToInt()} m up"
        "count" -> "${t.count} ${if (t.count == 1) "activity" else "activities"}"
        else -> Moves.distanceWords(t.metres, unit)
    }
    fun label(t: PeriodTotal) = when (period) {
        "month" -> runCatching { LocalDate.parse(t.from).format(DateTimeFormatter.ofPattern("MMM yy")) }.getOrDefault(t.from)
        "year" -> t.from.take(4)
        else -> dayWords(t.from)
    }
    Card {
        CardTitle("Totals", if (h.sport != null) "${Sports.plural(h.sport)}, back to the first." else "Every activity, back to the first.")
        Tiles(listOfNotNull(
            h.thisWeek?.let { "This week" to Moves.distanceWords(it.metres, unit) },
            h.lastWeek?.let { "Last week" to Moves.distanceWords(it.metres, unit) },
            h.thisMonth?.let { "This month" to Moves.distanceWords(it.metres, unit) },
            h.thisYear?.let { "This year" to Moves.distanceWords(it.metres, unit) },
            h.allTime?.let { "All time" to "${Moves.distanceWords(it.metres, unit)} · ${it.count}" },
            h.allTime?.let { "Moving time, all time" to hoursWords(it.movingS) },
        ))
        Segmented(listOf("week" to "Weeks", "month" to "Months", "year" to "Years"), period, { period = it }, Modifier.fillMaxWidth())
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for ((k, v) in listOf("distance" to "Distance", "time" to "Moving time", "climb" to "Climbing", "count" to "Activities")) ChoiceChip(v, measure == k, { measure = k })
        }
        if (list.isEmpty()) Text("Nothing recorded yet.", style = Lifer.type.footnote, color = c.secondary)
        else {
            BarsCanvas(
                parts = list.map { listOf(value(it)) },
                labels = list.map(::label),
                words = { i -> "${if (period == "week") "Week of " else ""}${label(list[i])}: ${words(list[i])}" + if (measure != "count") ", ${list[i].count} ${if (list[i].count == 1) "activity" else "activities"}" else "" },
                shade = { c.vitality },
                top = { v -> when (measure) { "time" -> "${(v * 10).roundToInt() / 10.0} h"; "climb" -> "${v.roundToInt()} m"; "count" -> "${v.roundToInt()}"; else -> "${(v * 10).roundToInt() / 10.0} $unit" } },
                describe = "Totals each $period. Tap a bar to read it.",
            )
            Hairline()
            for (t in list.reversed().take(12)) ListRow(
                "${if (period == "week") "Week of " else ""}${label(t)}",
                Moves.distanceWords(t.metres, unit),
                "${t.count} ${if (t.count == 1) "activity" else "activities"} · ${hoursWords(t.movingS)}" + if (t.ascentM > 0) " · ${t.ascentM.roundToInt()} m up" else "",
            )
        }
    }
}

// ---- The log --------------------------------------------------------------------------------------------------------------

@Composable
private fun LogTab(h: MovesHistory, ui: MovesUi, actions: MoveActions) {
    val c = Lifer.colors
    val unit = h.unit
    val longest = h.log.flatMap { w -> w.days.flatMap { d -> d.acts.map { it.metres } } }.maxOrNull()?.coerceAtLeast(1.0) ?: 1.0
    val today = LocalDate.now().toString()
    Card {
        CardTitle("Training log", "Week by week: each circle an activity, bigger the further it went. Tap one to open it.")
        for (w in h.log) {
            Hairline()
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Week of ${dayWords(w.from)}", style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = c.label, modifier = Modifier.weight(1f))
                Text(if (w.total.count > 0) "${Moves.distanceWords(w.total.metres, unit)} · ${hoursWords(w.total.movingS)}" else "Rest", style = Lifer.type.footnote, color = if (w.total.count > 0) c.label else c.muted)
            }
            Row(Modifier.fillMaxWidth()) {
                for (d in w.days) {
                    Column(Modifier.weight(1f).padding(vertical = 2.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(3.dp)) {
                        Text(runCatching { LocalDate.parse(d.day).dayOfWeek.getDisplayName(java.time.format.TextStyle.NARROW, java.util.Locale.getDefault()) }.getOrDefault(""), style = Lifer.type.caption, color = if (d.day == today) c.vitality else c.muted)
                        for (a in d.acts) {
                            val px = (22 + 18 * sqrt(a.metres / longest)).roundToInt()
                            val tint = when (a.sport) { "ride" -> c.knowledge; "hike" -> c.endurance; else -> c.vitality }
                            Box(
                                Modifier.size(px.dp).clip(CircleShape)
                                    .then(if (a.sport == "walk") Modifier.border(2.dp, tint, CircleShape) else Modifier.background(tint))
                                    .clickable(role = Role.Button) { actions.openActivity(a.id) }
                                    .semantics { contentDescription = "${a.title}: ${Sports.name(a.sport)}, ${Moves.distanceWords(a.metres, unit)}, ${Moves.clock(a.movingS)}, ${longDay(d.day)}" },
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(sportIcon(a.sport), null, tint = if (a.sport == "walk") tint else Color.White, modifier = Modifier.size((px - 10).coerceAtMost(16).dp))
                            }
                        }
                    }
                }
            }
        }
        if (h.more) SecondaryButton(if (ui.historyLoading) "Asking…" else "Earlier weeks", actions::moreHistory, Modifier.fillMaxWidth(), icon = LucideIcons.ChevronDown)
        Text("Runs are filled circles, walks rings; hikes and rides have their own sign.", style = Lifer.type.caption, color = c.muted)
    }
}

// ---- Records --------------------------------------------------------------------------------------------------------------

@Composable
private fun RecordsTab(h: MovesHistory, actions: MoveActions) {
    val c = Lifer.colors
    val unit = h.unit
    var picked by remember { mutableStateOf<String?>(null) }
    val shown: BestRecord? = h.records.firstOrNull { it.key == picked } ?: h.records.firstOrNull { it.key == "5k" } ?: h.records.firstOrNull()
    Card {
        CardTitle("Best times", "Your fastest over each distance, from your runs. Tap one to see it over time.")
        if (h.records.isEmpty()) Text("Your best times show here once you’ve run a kilometre or more.", style = Lifer.type.footnote, color = c.secondary)
        h.records.forEachIndexed { i, r ->
            if (i > 0) Hairline()
            val best = r.best ?: return@forEachIndexed
            Row(Modifier.fillMaxWidth().clickable(role = Role.Button) { picked = r.key }.padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(r.label, style = Lifer.type.subhead, fontWeight = if (shown?.key == r.key) FontWeight.Bold else FontWeight.Normal, color = c.label)
                    Text("${dayWords(best.day)} ${best.day.take(4)} · ${r.runs} ${if (r.runs == 1) "run" else "runs"}" + (r.thisYear?.let { " · this year ${Moves.clock(it.seconds)}" } ?: ""), style = Lifer.type.caption, color = c.secondary)
                }
                Column(horizontalAlignment = Alignment.End) {
                    Text(Moves.clock(best.seconds), style = Lifer.type.headline, color = c.label)
                    Text("${Moves.pace(best.seconds / r.metres * Moves.unitM(unit))} /$unit", style = Lifer.type.caption, color = c.secondary)
                }
            }
        }
    }
    if (shown != null && shown.progression.isNotEmpty()) Card {
        CardTitle("${shown.label} over time", "Each time you beat your best. Faster is higher.")
        val day0 = runCatching { LocalDate.parse(shown.progression.first().day).toEpochDay() }.getOrDefault(0L)
        LinesCanvas(
            xs = shown.progression.map { (runCatching { LocalDate.parse(it.day).toEpochDay() }.getOrDefault(day0) - day0).toDouble() },
            series = listOf(Triple(shown.label, shown.progression.map { it.seconds }, c.knowledge)),
            words = { i -> "${longDay(shown.progression[i].day)}: ${Moves.clock(shown.progression[i].seconds)}" },
            describe = "Your best ${shown.label} over time.",
            invert = true,
            step = true,
            first = dayWords(shown.progression.first().day),
            last = dayWords(shown.progression.last().day),
        )
        Hairline()
        for (p in shown.progression.reversed()) ListRow(longDay(p.day), Moves.clock(p.seconds), p.title) { actions.openActivity(p.id) }
    }
    if (h.biggest.isNotEmpty()) Card {
        CardTitle("Biggest days", "The longest, the longest time out and the most climbing.")
        h.biggest.forEachIndexed { i, s ->
            if (i > 0) Hairline()
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(sportIcon(s.sport), null, tint = c.vitality, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(8.dp))
                Text(Sports.plural(s.sport), style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = c.label, modifier = Modifier.weight(1f))
                Text("${s.count}" + if (s.metres > 0) " · ${Moves.distanceWords(s.metres, unit)}" else "", style = Lifer.type.footnote, color = c.secondary)
            }
            s.longest?.let { b -> ListRow("Longest", Moves.distanceWords(b.value, unit), dayWords(b.day)) { actions.openActivity(b.id) } }
            s.longestTime?.let { b -> ListRow("Longest time", Moves.clock(b.value), dayWords(b.day)) { actions.openActivity(b.id) } }
            s.mostClimb?.takeIf { it.value > 0 }?.let { b -> ListRow("Most climbing", "${b.value.roundToInt()} m", dayWords(b.day)) { actions.openActivity(b.id) } }
            s.fastest?.let { b -> ListRow("Fastest over 10 km", "${Moves.speed(Moves.unitM(unit) / b.value)} ${Moves.speedUnit(unit)}", dayWords(b.day)) { actions.openActivity(b.id) } }
        }
    }
}

// ---- Fitness --------------------------------------------------------------------------------------------------------------

@Composable
private fun FitnessTab(h: MovesHistory) {
    val c = Lifer.colors
    val days = h.fitness
    Card {
        CardTitle("Fitness and fatigue", "From your effort scores: fitness follows about the last six weeks, fatigue about the last week. Form is fitness less fatigue.")
        val now = h.now
        if (days.isEmpty() || now == null) Text("This needs effort scores. They come from heart rate, or from how hard an activity felt when you saved it.", style = Lifer.type.footnote, color = c.secondary)
        else {
            Tiles(listOf("Fitness" to "${now.fitness.roundToInt()}", "Fatigue" to "${now.fatigue.roundToInt()}", "Form" to "${if (now.form > 0) "+" else ""}${now.form.roundToInt()} · ${now.label}"))
            Text(now.words, style = Lifer.type.footnote, color = c.secondary)
            val xs = days.indices.map { it.toDouble() }
            LinesCanvas(
                xs = xs,
                series = listOf(Triple("Fitness", days.map { it.fitness }, c.knowledge), Triple("Fatigue", days.map { it.fatigue }, c.vitality)),
                words = { i -> "${longDay(days[i].day)}: fitness ${days[i].fitness.roundToInt()}, fatigue ${days[i].fatigue.roundToInt()}" },
                describe = "Fitness and fatigue, the last ${days.size} days.",
                zero = true,
                first = dayWords(days.first().day),
                last = dayWords(days.last().day),
            )
            Text("Form", style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = c.label)
            LinesCanvas(
                xs = xs,
                series = listOf(Triple("Form", days.map { it.form }, c.endurance)),
                words = { i -> "${longDay(days[i].day)}: form ${if (days[i].form > 0) "+" else ""}${days[i].form.roundToInt()}" },
                describe = "Form, the last ${days.size} days: above the line is fresh.",
                zero = true,
                height = 110,
                first = dayWords(days.first().day),
                last = dayWords(days.last().day),
            )
            Text("A model of your own effort scores, not a measure of your body.", style = Lifer.type.caption, color = c.muted)
        }
    }
    Card {
        CardTitle("Heart-rate zones by week", "Time in each zone, the last 12 weeks.")
        val any = h.zones.any { w -> w.seconds.any { it > 0 } }
        if (!any) Text("Zones come from heart rate: a chest strap or a watch that sends it while you record.", style = Lifer.type.footnote, color = c.secondary)
        else {
            val shade = { i: Int -> c.vitality.copy(alpha = 0.3f + 0.7f * i / 4f) }
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                h.zoneWords.forEachIndexed { i, w ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.size(10.dp).clip(RoundedCornerShape(3.dp)).background(shade(i)))
                        Spacer(Modifier.width(6.dp))
                        Text(w + (h.zoneEdges?.let { e -> if (i == 0) " · under ${e.getOrNull(1) ?: e[0]} bpm" else " · ${e.getOrNull(i)}+ bpm" } ?: ""), style = Lifer.type.caption, color = c.secondary)
                    }
                }
            }
            BarsCanvas(
                parts = h.zones.map { w -> w.seconds.map { it / 3600 } },
                labels = h.zones.map { dayWords(it.from) },
                words = { i -> "Week of ${dayWords(h.zones[i].from)}: " + h.zones[i].seconds.mapIndexedNotNull { z, s -> if (s > 0) "${h.zoneWords.getOrNull(z)} ${hoursWords(s)}" else null }.joinToString(", ").ifEmpty { "none with heart rate" } },
                shade = shade,
                top = { v -> "${(v * 10).roundToInt() / 10.0} h" },
                describe = "Hours in each heart-rate zone each week, easiest at the bottom.",
            )
        }
    }
}

// ---- The heatmap ----------------------------------------------------------------------------------------------------------

@Composable
private fun MapTab(ui: MovesUi, h: MovesHistory) {
    val c = Lifer.colors
    var sport by remember { mutableStateOf<String?>(null) }
    var year by remember { mutableStateOf<String?>(null) }
    val heat = ui.heat
    val lines = heat?.lines.orEmpty().filter { (sport == null || it.sport == sport) && (year == null || it.day.startsWith(year!!)) }
    val years = heat?.lines.orEmpty().map { it.day.take(4) }.distinct().sorted().reversed()
    // The others who share the heatmap, in a colour of their own.
    var withOthers by remember { mutableStateOf(false) }
    val others = if (withOthers) heat?.shared.orEmpty().filter { (sport == null || it.sport == sport) && (year == null || it.day.startsWith(year!!)) } else emptyList()
    Card {
        CardTitle("Your heatmap", "Every route you recorded, see-through: the ways you go most glow brightest. Only you see it.")
        val sports = heat?.lines.orEmpty().map { it.sport }.distinct()
        if (sports.size > 1) Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            ChoiceChip("All", sport == null, { sport = null })
            for (s in Sports.ALL.filter { it in sports }) ChoiceChip(Sports.plural(s), sport == s, { sport = s })
        }
        if (years.size > 1) Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            ChoiceChip("All time", year == null, { year = null })
            for (y in years) ChoiceChip(y, year == y, { year = y })
        }
        if (heat != null && heat.shared.isNotEmpty()) Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            ChoiceChip("Yours", !withOthers, { withOthers = false })
            ChoiceChip("With others who share", withOthers, { withOthers = true })
        }
        Text(
            when {
                heat == null && ui.heatLoading -> "Asking LiferOS for your routes…"
                heat == null -> "No routes yet."
                ui.heatLoading || heat.loading -> "Reading routes: ${heat.done} of ${heat.wanted}"
                else -> "${lines.size} ${if (lines.size == 1) "route" else "routes"}" + if (heat.wanted > heat.done) " (${heat.wanted - heat.done} couldn’t be read)" else ""
            },
            style = Lifer.type.footnote,
            color = c.secondary,
        )
        if (heat != null && heat.lines.isNotEmpty()) {
            HeatMapView(lines, Modifier.fillMaxWidth().height(360.dp).clip(RoundedCornerShape(14.dp)), others)
            if (others.isNotEmpty()) Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(10.dp).clip(RoundedCornerShape(3.dp)).background(if (c.dark) Color(0xFFD9822B) else Color(0xFFD8243F)))
                    Spacer(Modifier.width(5.dp))
                    Text("Yours", style = Lifer.type.caption, color = c.secondary)
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(10.dp).clip(RoundedCornerShape(3.dp)).background(if (c.dark) Color(0xFF3D8FD6) else Color(0xFF1F6FB2)))
                    Spacer(Modifier.width(5.dp))
                    Text(heat.sharers.joinToString(", ") + " (outside their privacy zones)", style = Lifer.type.caption, color = c.secondary)
                }
            }
            Text("Map data © OpenStreetMap contributors · OpenFreeMap", style = Lifer.type.caption, color = c.muted)
        } else if (heat != null && !ui.heatLoading) Text("Your heatmap starts with your first run, walk, hike or ride recorded outdoors.", style = Lifer.type.footnote, color = c.secondary)
    }
}

/** The heatmap on MapLibre (as RouteMap draws a route): every route as a thin see-through line over the streets. */
@Composable
fun HeatMapView(lines: List<HeatLine>, modifier: Modifier = Modifier, others: List<HeatLine> = emptyList()) {
    val c = Lifer.colors
    val native = remember { !Build.FINGERPRINT.contains("robolectric", ignoreCase = true) && runCatching { Class.forName("org.maplibre.android.maps.MapView") }.isSuccess }
    if (!native) {
        HeatShape(lines, modifier.background(if (c.dark) Color(0xFF111418) else c.fill), others)
        return
    }
    val context = LocalContext.current
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    var map by remember { mutableStateOf<MapLibreMap?>(null) }
    var styled by remember { mutableStateOf<Style?>(null) }
    var framed by remember { mutableStateOf(false) }
    val styleUrl = if (c.dark) "https://tiles.openfreemap.org/styles/dark" else "https://tiles.openfreemap.org/styles/positron"
    val view = remember {
        runCatching {
            MapLibre.getInstance(context.applicationContext)
            MapView(context).apply { onCreate(null) }
        }.getOrNull()
    }
    if (view == null) {
        HeatShape(lines, modifier.background(c.fill), others)
        return
    }
    DisposableEffect(lifecycle, view) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_START -> view.onStart()
                Lifecycle.Event.ON_RESUME -> view.onResume()
                Lifecycle.Event.ON_PAUSE -> view.onPause()
                Lifecycle.Event.ON_STOP -> view.onStop()
                else -> Unit
            }
        }
        lifecycle.addObserver(observer)
        if (lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) view.onStart()
        if (lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) view.onResume()
        onDispose {
            lifecycle.removeObserver(observer)
            runCatching {
                view.onPause()
                view.onStop()
                view.onDestroy()
            }
        }
    }
    val glow = (if (c.dark) Color(0xFFFF7A45) else Color(0xFFD8243F)).toArgb()
    val core = (if (c.dark) Color(0xFFD9822B) else Color(0xFFD8243F)).toArgb()
    val othersColour = (if (c.dark) Color(0xFF3D8FD6) else Color(0xFF1F6FB2)).toArgb()
    LaunchedEffect(view, styleUrl) {
        view.getMapAsync { m ->
            map = m
            m.uiSettings.isRotateGesturesEnabled = false
            m.uiSettings.isTiltGesturesEnabled = false
            m.setStyle(Style.Builder().fromUri(styleUrl)) { style ->
                style.addSource(GeoJsonSource("others"))
                style.addLayer(LineLayer("others-line", "others").withProperties(PropertyFactory.lineColor(othersColour), PropertyFactory.lineWidth(1.6f), PropertyFactory.lineOpacity(if (c.dark) 0.35f else 0.4f), PropertyFactory.lineCap(Property.LINE_CAP_ROUND), PropertyFactory.lineJoin(Property.LINE_JOIN_ROUND)))
                style.addSource(GeoJsonSource("heat"))
                style.addLayer(LineLayer("heat-glow", "heat").withProperties(PropertyFactory.lineColor(glow), PropertyFactory.lineWidth(6f), PropertyFactory.lineOpacity(if (c.dark) 0.1f else 0.07f), PropertyFactory.lineBlur(3f), PropertyFactory.lineCap(Property.LINE_CAP_ROUND), PropertyFactory.lineJoin(Property.LINE_JOIN_ROUND)))
                style.addLayer(LineLayer("heat-line", "heat").withProperties(PropertyFactory.lineColor(core), PropertyFactory.lineWidth(1.8f), PropertyFactory.lineOpacity(if (c.dark) 0.45f else 0.38f), PropertyFactory.lineCap(Property.LINE_CAP_ROUND), PropertyFactory.lineJoin(Property.LINE_JOIN_ROUND)))
                styled = style
            }
        }
    }
    LaunchedEffect(styled, others) {
        val style = styled ?: return@LaunchedEffect
        runCatching { (style.getSource("others") as? GeoJsonSource)?.setGeoJson(FeatureCollection.fromFeatures(others.filter { it.points.size >= 2 }.map { l -> Feature.fromGeometry(LineString.fromLngLats(l.points.map { (lat, lng) -> Point.fromLngLat(lng, lat) })) })) }
    }
    LaunchedEffect(styled, lines) {
        val style = styled ?: return@LaunchedEffect
        val m = map ?: return@LaunchedEffect
        runCatching {
            (style.getSource("heat") as? GeoJsonSource)?.setGeoJson(FeatureCollection.fromFeatures(lines.filter { it.points.size >= 2 }.map { l -> Feature.fromGeometry(LineString.fromLngLats(l.points.map { (lat, lng) -> Point.fromLngLat(lng, lat) })) }))
            // Framed once, on where most routes are (the middle 90% of their points).
            if (!framed) heatBounds(lines)?.let { b ->
                framed = true
                m.moveCamera(CameraUpdateFactory.newLatLngBounds(b, 36))
            }
        }
    }
    AndroidView({ view }, modifier)
}

private fun heatBounds(lines: List<HeatLine>): LatLngBounds? {
    val lat = lines.flatMap { l -> l.points.map { it.first } }.sorted()
    val lng = lines.flatMap { l -> l.points.map { it.second } }.sorted()
    if (lat.size < 2) return null
    fun q(list: List<Double>, share: Double) = list[((list.size - 1) * share).toInt().coerceIn(0, list.lastIndex)]
    return LatLngBounds.Builder().include(LatLng(q(lat, 0.05), q(lng, 0.05))).include(LatLng(q(lat, 0.95), q(lng, 0.95))).build()
}

/** The heatmap's lines on their own (where MapLibre can't run): north up, in proportion, see-through. */
@Composable
fun HeatShape(lines: List<HeatLine>, modifier: Modifier = Modifier, others: List<HeatLine> = emptyList()) {
    val c = Lifer.colors
    Canvas(modifier.padding(12.dp)) {
        val pts = lines.flatMap { it.points }
        if (pts.size < 2) return@Canvas
        val lat0 = pts.sumOf { it.first } / pts.size
        val k = cos(Math.toRadians(lat0))
        val xs = pts.map { it.second * k }.sorted()
        val ys = pts.map { it.first }.sorted()
        fun q(list: List<Double>, share: Double) = list[((list.size - 1) * share).toInt().coerceIn(0, list.lastIndex)]
        val minX = q(xs, 0.05)
        val maxX = q(xs, 0.95)
        val minY = q(ys, 0.05)
        val maxY = q(ys, 0.95)
        val span = maxOf(maxX - minX, maxY - minY).coerceAtLeast(1e-9)
        val scale = minOf(size.width, size.height) / span
        val ox = (size.width - (maxX - minX) * scale) / 2
        val oy = (size.height - (maxY - minY) * scale) / 2
        val colour = if (c.dark) Color(0xFFD9822B) else Color(0xFFD8243F)
        val theirs = if (c.dark) Color(0xFF3D8FD6) else Color(0xFF1F6FB2)
        for (l in others) {
            if (l.points.size < 2) continue
            val path = Path()
            l.points.forEachIndexed { i, (la, lo) ->
                val x = (ox + (lo * k - minX) * scale).toFloat()
                val y = (size.height - oy - (la - minY) * scale).toFloat()
                if (i == 0) path.moveTo(x, y) else path.lineTo(x, y)
            }
            drawPath(path, theirs.copy(alpha = 0.4f), style = Stroke(width = 1.6.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
        }
        for (l in lines) {
            if (l.points.size < 2) continue
            val path = Path()
            l.points.forEachIndexed { i, (la, lo) ->
                val x = (ox + (lo * k - minX) * scale).toFloat()
                val y = (size.height - oy - (la - minY) * scale).toFloat()
                if (i == 0) path.moveTo(x, y) else path.lineTo(x, y)
            }
            drawPath(path, colour.copy(alpha = 0.35f), style = Stroke(width = 1.8.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
        }
    }
}
