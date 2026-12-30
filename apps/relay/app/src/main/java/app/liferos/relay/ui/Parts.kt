package app.liferos.relay.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.liferos.relay.R

/*
 * The parts LiferCompanion's screens are made of, drawn the way LiferOS draws them on the computer: grouped cards
 * with a hairline edge and concentric corners, icon tiles in a colour's tint, thin rounded progress tracks, pill
 * buttons, and LiferOS's own mark.
 */

val CardShape = RoundedCornerShape(20.dp)
private val TileShape = RoundedCornerShape(10.dp)

/** A grouped card on the page. */
@Composable
fun LiferCard(modifier: Modifier = Modifier, padding: PaddingValues = PaddingValues(16.dp), onClick: (() -> Unit)? = null, content: @Composable ColumnScope.() -> Unit) {
    val c = Lifer.colors
    Column(
        modifier
            .fillMaxWidth()
            .clip(CardShape)
            .background(c.card)
            .border(BorderStroke(1.dp, c.separator), CardShape)
            .then(if (onClick != null) Modifier.clickable(role = Role.Button, onClick = onClick) else Modifier)
            .padding(padding),
        verticalArrangement = Arrangement.spacedBy(12.dp),
        content = content,
    )
}

/** A card's title, with an optional line under it. */
@Composable
fun CardTitle(title: String, detail: String? = null, trailing: @Composable (() -> Unit)? = null) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(title, style = Lifer.type.headline, color = Lifer.colors.label)
            if (detail != null) Text(detail, style = Lifer.type.footnote, color = Lifer.colors.muted)
        }
        trailing?.invoke()
    }
}

/** An icon on a soft tile of its colour, as LiferOS's lists and the Temple show them. */
@Composable
fun IconTile(icon: ImageVector, color: Color, size: Dp = 32.dp, contentDescription: String? = null) {
    Box(
        Modifier
            .size(size)
            .clip(TileShape)
            .background(color.copy(alpha = if (Lifer.colors.dark) 0.2f else 0.13f)),
        contentAlignment = Alignment.Center,
    ) {
        Icon(icon, contentDescription, tint = color, modifier = Modifier.size(size * 0.55f))
    }
}

/** A thin rounded track filled to `share` (0–1) with a colour or a gradient. */
@Composable
fun Track(share: Float, fill: Brush, modifier: Modifier = Modifier, height: Dp = 6.dp, track: Color = Lifer.colors.fill) {
    val f = share.coerceIn(0f, 1f)
    Box(
        modifier
            .fillMaxWidth()
            .height(height)
            .clip(CircleShape)
            .background(track),
    ) {
        if (f > 0f) {
            Box(
                Modifier
                    .fillMaxWidth(f)
                    .height(height)
                    .clip(CircleShape)
                    .background(fill),
            )
        }
    }
}

/** LiferOS's mark: its logo (the web app's LiferosLogo). */
@Composable
fun BrandMark(size: Dp = 56.dp) {
    Image(painterResource(R.drawable.liferos_logo), null, Modifier.size(size))
}

/** A person's avatar (their emoji or initials) on their own colours, or their own photo when they added one. */
@Composable
fun Avatar(text: String, from: Color, to: Color, size: Dp = 36.dp, modifier: Modifier = Modifier, picture: androidx.compose.ui.graphics.ImageBitmap? = null) {
    Box(
        modifier
            .size(size)
            .clip(CircleShape)
            .background(Brush.linearGradient(listOf(from, to))),
        contentAlignment = Alignment.Center,
    ) {
        if (picture != null) {
            androidx.compose.foundation.Image(picture, null, contentScale = androidx.compose.ui.layout.ContentScale.Crop, modifier = Modifier.size(size))
        } else {
            Text(text, fontSize = (size.value * 0.44f).sp, fontWeight = FontWeight.SemiBold, color = Color.White, textAlign = TextAlign.Center)
        }
    }
}

/** LiferOS's filled pill button. */
@Composable
fun PrimaryButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true, icon: ImageVector? = null) {
    val c = Lifer.colors
    Row(
        modifier
            .heightIn(min = 44.dp)
            .clip(CircleShape)
            .background(if (enabled) c.accent else c.fill)
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
            .padding(horizontal = 18.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.Center,
    ) {
        if (icon != null) {
            Icon(icon, null, tint = if (enabled) Color.White else c.muted, modifier = Modifier.size(17.dp))
            Spacer(Modifier.width(8.dp))
        }
        Text(text, style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = if (enabled) Color.White else c.muted)
    }
}

/** LiferOS's quiet pill button. */
@Composable
fun SecondaryButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true, color: Color? = null, icon: ImageVector? = null) {
    val c = Lifer.colors
    Row(
        modifier
            .heightIn(min = 44.dp)
            .clip(CircleShape)
            .background(c.fill)
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.Center,
    ) {
        if (icon != null) {
            Icon(icon, null, tint = color ?: c.label, modifier = Modifier.size(16.dp))
            Spacer(Modifier.width(7.dp))
        }
        Text(text, style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = (color ?: c.label).copy(alpha = if (enabled) 1f else 0.4f))
    }
}

/** A note with its icon: something that's off, said in plain words, with what to do about it. */
@Composable
fun Banner(icon: ImageVector, text: String, tint: Color, action: String? = null, onAction: (() -> Unit)? = null) {
    val c = Lifer.colors
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(tint.copy(alpha = if (c.dark) 0.16f else 0.1f))
            .padding(horizontal = 14.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icon, null, tint = tint, modifier = Modifier.size(18.dp))
        Spacer(Modifier.width(10.dp))
        Text(text, style = Lifer.type.footnote, color = c.label, modifier = Modifier.weight(1f))
        if (action != null && onAction != null) {
            Spacer(Modifier.width(8.dp))
            Text(
                action,
                style = Lifer.type.footnote,
                fontWeight = FontWeight.SemiBold,
                color = c.accentStrong.takeIf { c.dark } ?: c.accent,
                modifier = Modifier
                    .clip(CircleShape)
                    .clickable(role = Role.Button, onClick = onAction)
                    .padding(horizontal = 8.dp, vertical = 6.dp),
            )
        }
    }
}

/** A hairline between rows of a card. */
@Composable
fun Hairline(modifier: Modifier = Modifier, color: Color = Lifer.colors.separator) {
    Box(
        modifier
            .fillMaxWidth()
            .height(1.dp)
            .background(color),
    )
}

/** LiferOS's segmented control: a quiet track with the chosen part raised on it. */
@Composable
fun <T> Segmented(options: List<Pair<T, String>>, selected: T, onSelect: (T) -> Unit, modifier: Modifier = Modifier) {
    val c = Lifer.colors
    Row(
        modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(c.fill)
            .padding(3.dp),
        horizontalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        for ((value, label) in options) {
            val on = value == selected
            Box(
                Modifier
                    .weight(1f)
                    .heightIn(min = 34.dp)
                    .clip(RoundedCornerShape(9.dp))
                    .background(if (on) (if (c.dark) Color(0xFF636366) else Color.White) else Color.Transparent)
                    .clickable(role = Role.Tab) { onSelect(value) }
                    .padding(horizontal = 6.dp, vertical = 7.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(label, style = Lifer.type.footnote, fontWeight = if (on) FontWeight.SemiBold else FontWeight.Medium, color = if (on) c.label else c.secondary, maxLines = 1)
            }
        }
    }
}

/** A choice among a few, as a pill (the ritual's minutes, a review's mood). */
@Composable
fun ChoiceChip(text: String, on: Boolean, onClick: () -> Unit, tint: Color = Lifer.colors.accent) {
    val c = Lifer.colors
    Text(
        text,
        style = Lifer.type.footnote,
        fontWeight = if (on) FontWeight.SemiBold else FontWeight.Medium,
        color = if (on) c.label else c.secondary,
        modifier = Modifier
            .clip(CircleShape)
            .background(if (on) tint.copy(alpha = if (c.dark) 0.3f else 0.16f) else c.fill)
            .border(BorderStroke(1.dp, if (on) tint else Color.Transparent), CircleShape)
            .clickable(role = Role.RadioButton, onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 8.dp),
    )
}
