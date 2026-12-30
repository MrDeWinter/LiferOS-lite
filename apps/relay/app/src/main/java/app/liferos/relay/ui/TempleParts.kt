package app.liferos.relay.ui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import app.liferos.relay.Level
import app.liferos.relay.SubView
import app.liferos.relay.TodayPerson
import java.text.NumberFormat

/*
 * The Temple's parts, in the Temple's own skin (temple.css on the computer): its sky behind see-through glass, the
 * violet-to-pink fill, the attribute colours with their names and icons. Today's glance and the Temple tab share
 * them, so the two look the same.
 */

val number: NumberFormat = NumberFormat.getIntegerInstance()

fun attributeIcon(key: String): ImageVector = when (key) {
    "vitality" -> LucideIcons.HeartPulse
    "knowledge" -> LucideIcons.BookOpen
    "spirit" -> LucideIcons.Eye
    "dexterity" -> LucideIcons.Zap
    else -> LucideIcons.Shield
}

/** The Temple's sky behind something, with its three glows (violet top left, pink top right, cyan below). */
@Composable
fun Modifier.templeSky(shape: Shape): Modifier {
    val t = Lifer.colors.temple
    return this
        .clip(shape)
        .drawBehind {
            drawRect(t.sky)
            drawRect(Brush.radialGradient(listOf(t.glowViolet, Color.Transparent), center = Offset(size.width * 0.12f, size.height * 0.05f), radius = size.width * 0.7f))
            drawRect(Brush.radialGradient(listOf(t.glowPink, Color.Transparent), center = Offset(size.width * 0.95f, size.height * 0.12f), radius = size.width * 0.55f))
            drawRect(Brush.radialGradient(listOf(t.glowCyan, Color.Transparent), center = Offset(size.width * 0.7f, size.height * 1.02f), radius = size.width * 0.75f))
        }
        .border(BorderStroke(1.dp, t.glassBorder), shape)
}

/** The Temple's sky as a whole page (the Temple tab, the ritual). */
@Composable
fun Modifier.templeSkyFill(): Modifier {
    val t = Lifer.colors.temple
    return this.drawBehind {
        drawRect(t.sky)
        drawRect(Brush.radialGradient(listOf(t.glowViolet, Color.Transparent), center = Offset(size.width * 0.14f, size.height * 0.06f), radius = size.width * 0.9f))
        drawRect(Brush.radialGradient(listOf(t.glowPink, Color.Transparent), center = Offset(size.width * 0.95f, size.height * 0.14f), radius = size.width * 0.7f))
        drawRect(Brush.radialGradient(listOf(t.glowCyan, Color.Transparent), center = Offset(size.width * 0.7f, size.height), radius = size.width))
    }
}

/** See-through glass on the Temple's sky (the web Temple's .temple-glass). */
@Composable
fun GlassCard(modifier: Modifier = Modifier, padding: Dp = 16.dp, content: @Composable ColumnScope.() -> Unit) {
    val t = Lifer.colors.temple
    val shape = RoundedCornerShape(20.dp)
    Column(
        modifier
            .fillMaxWidth()
            .clip(shape)
            .background(t.glass)
            .border(BorderStroke(1.dp, t.glassBorder), shape)
            .padding(padding),
        verticalArrangement = Arrangement.spacedBy(12.dp),
        content = content,
    )
}

/** A card on the Temple's sky. */
@Composable
fun TempleCard(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Column(
        modifier
            .fillMaxWidth()
            .templeSky(RoundedCornerShape(22.dp))
            .padding(18.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
        content = content,
    )
}

/** One attribute as the status window lists it. */
data class AttributeLine(val key: String, val label: String, val level: Level, val xpToday: Int, val subs: List<SubView> = emptyList())

/**
 * The status window: the person inside a ring that fills toward their next level, today's XP and the streak, the
 * XP bar, and the five attributes. With `onAttribute`, an attribute opens to show its three parts.
 */
@Composable
fun StatusCard(person: TodayPerson?, character: Level, xpToday: Int, streak: Int, attributes: List<AttributeLine>, open: String? = null, onAttribute: ((String) -> Unit)? = null, glass: Boolean = false, below: @Composable ColumnScope.() -> Unit = {}) {
    val c = Lifer.colors
    val t = c.temple
    val frame: @Composable (@Composable ColumnScope.() -> Unit) -> Unit = if (glass) { inner -> GlassCard(padding = 18.dp) { Column(verticalArrangement = Arrangement.spacedBy(16.dp), content = inner) } } else { inner -> TempleCard(content = inner) }
    frame {
        Row(verticalAlignment = Alignment.CenterVertically) {
            LevelRing(person, character)
            Spacer(Modifier.width(14.dp))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text("The Temple", style = Lifer.type.caption, color = t.secondary)
                Text(person?.name ?: "Your character", style = Lifer.type.title, color = t.label, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.padding(top = 4.dp)) {
                    TempleChip(LucideIcons.Sparkles, "+${number.format(xpToday)} XP today", t.violet)
                    if (streak > 0) TempleChip(LucideIcons.Flame, if (streak == 1) "1 day" else "$streak days", c.amber)
                }
            }
        }
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row {
                Text("XP", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = t.label, modifier = Modifier.weight(1f))
                Text("${number.format(character.into)} / ${number.format(character.need)}", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = t.label)
            }
            Track(character.share, Brush.horizontalGradient(listOf(t.fillA, t.fillB)), height = 7.dp, track = t.track)
            Text("${number.format(character.need - character.into)} XP to level ${character.level + 1}", style = Lifer.type.caption, color = t.secondary)
        }
        Hairline(color = t.glassBorder)
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            for (a in attributes) AttributeRow(a, open == a.key, onAttribute)
        }
        below()
    }
}

@Composable
fun TempleChip(icon: ImageVector, text: String, tint: Color) {
    val t = Lifer.colors.temple
    Row(
        Modifier
            .clip(CircleShape)
            .background(t.glass)
            .border(BorderStroke(1.dp, t.glassBorder), CircleShape)
            .padding(horizontal = 9.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icon, null, tint = tint, modifier = Modifier.size(13.dp))
        Spacer(Modifier.width(5.dp))
        Text(text, style = Lifer.type.caption, fontWeight = FontWeight.SemiBold, color = t.label)
    }
}

@Composable
private fun LevelRing(person: TodayPerson?, character: Level) {
    val t = Lifer.colors.temple
    Box(Modifier.size(78.dp), contentAlignment = Alignment.Center) {
        Canvas(Modifier.size(78.dp)) {
            val stroke = 4.dp.toPx()
            val inset = stroke / 2
            val arcSize = Size(size.width - stroke, size.height - stroke)
            drawArc(t.track, -90f, 360f, false, Offset(inset, inset), arcSize, style = Stroke(stroke))
            drawArc(Brush.sweepGradient(listOf(t.fillA, t.fillB, t.fillA)), -90f, 360f * character.share.coerceIn(0.02f, 1f), false, Offset(inset, inset), arcSize, style = Stroke(stroke, cap = StrokeCap.Round))
        }
        Avatar(person?.avatar ?: "✦", person?.color ?: t.fillA, person?.colorDark ?: t.fillB, size = 60.dp, picture = app.liferos.relay.rememberPicture(null, person?.pictureId))
        Text(
            "Level ${character.level}",
            style = Lifer.type.caption,
            fontWeight = FontWeight.Bold,
            color = Color.White,
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .clip(CircleShape)
                .background(Brush.horizontalGradient(listOf(t.fillA, t.fillB)))
                .padding(horizontal = 8.dp, vertical = 1.dp),
        )
    }
}

@Composable
private fun AttributeRow(a: AttributeLine, open: Boolean, onAttribute: ((String) -> Unit)?) {
    val c = Lifer.colors
    val t = c.temple
    val color = c.attribute(a.key)
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .then(if (onAttribute != null) Modifier.clickable(role = Role.Button) { onAttribute(a.key) }.semantics { stateDescription = if (open) "Its parts are shown" else "Tap to see its parts" } else Modifier),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconTile(attributeIcon(a.key), color, size = 30.dp)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(a.label, style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = t.label, modifier = Modifier.weight(1f))
                    if (a.xpToday > 0) Text("+${number.format(a.xpToday)} today  ", style = Lifer.type.caption, color = t.secondary)
                    Text("Lv ${a.level.level}", style = Lifer.type.footnote, fontWeight = FontWeight.Bold, color = t.label)
                }
                Track(a.level.share, Brush.horizontalGradient(listOf(color, color)), height = 5.dp, track = t.track)
            }
        }
        AnimatedVisibility(open && a.subs.isNotEmpty(), enter = fadeIn(tween(180)) + expandVertically(tween(220)), exit = fadeOut(tween(120)) + shrinkVertically(tween(180))) {
            Column(Modifier.padding(start = 42.dp, top = 10.dp, bottom = 2.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                for (s in a.subs) {
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(s.label, style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = t.label, modifier = Modifier.weight(1f))
                            Text("Lv ${s.level.level} · ${number.format(s.level.into)} / ${number.format(s.level.need)}", style = Lifer.type.caption, color = t.secondary)
                        }
                        Track(s.level.share, Brush.horizontalGradient(listOf(color.copy(alpha = 0.8f), color.copy(alpha = 0.8f))), height = 4.dp, track = t.track)
                        Text(s.counts ?: s.later ?: s.about, style = Lifer.type.caption, fontWeight = FontWeight.Normal, color = t.secondary)
                    }
                }
            }
        }
    }
}

/** A habit to tick: a round check in its attribute's colour, its title, its streak. */
@Composable
fun HabitCheckRow(title: String, attribute: String, done: Boolean, line: String, enabled: Boolean, onToggle: () -> Unit) {
    val c = Lifer.colors
    val color = c.attribute(attribute)
    val fill by animateColorAsState(if (done) color else Color.Transparent, tween(180), label = "habit")
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 56.dp)
            .clip(RoundedCornerShape(12.dp))
            .clickable(enabled = enabled, role = Role.Checkbox, onClick = onToggle)
            .semantics { stateDescription = if (done) "Done" else "Not done" }
            .padding(vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            Modifier
                .size(30.dp)
                .clip(CircleShape)
                .background(fill)
                .border(BorderStroke(2.dp, if (done) color else c.muted.copy(alpha = 0.5f)), CircleShape),
            contentAlignment = Alignment.Center,
        ) {
            if (done) Icon(LucideIcons.Check, null, tint = Color.White, modifier = Modifier.size(17.dp))
        }
        Spacer(Modifier.width(14.dp))
        Column(Modifier.weight(1f)) {
            Text(title, style = Lifer.type.body, color = if (enabled) c.label else c.muted, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(line, style = Lifer.type.footnote, color = c.muted)
        }
        Icon(attributeIcon(attribute), null, tint = color, modifier = Modifier.size(18.dp))
    }
}
