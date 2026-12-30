package app.liferos.relay.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp

/**
 * LiferOS's look on the phone. The platform's tokens come from src/index.css (Apple's system colours and greys
 * with LiferOS's indigo, label → secondary → muted text), and the Temple's neon from temple.css (a night sky in
 * the dark look, a lavender dawn in the light one). The attribute colours are the ones checked for colour-blind
 * readers on the web, light and dark; they're always shown with their name and icon.
 */
@Immutable
data class LiferColors(
    val dark: Boolean,
    /** The page behind everything. */
    val background: Color,
    /** Grouped content. */
    val card: Color,
    val cardPressed: Color,
    val label: Color,
    val secondary: Color,
    val muted: Color,
    val separator: Color,
    /** Quiet fills (tracks, chips). */
    val fill: Color,
    val accent: Color,
    val accentStrong: Color,
    val green: Color,
    val red: Color,
    val amber: Color,
    val vitality: Color,
    val knowledge: Color,
    val spirit: Color,
    val dexterity: Color,
    val endurance: Color,
    val temple: TempleColors,
) {
    fun attribute(key: String): Color = when (key) {
        "vitality" -> vitality
        "knowledge" -> knowledge
        "spirit" -> spirit
        "dexterity" -> dexterity
        else -> endurance
    }
}

/** The Temple's skin (temple.css). */
@Immutable
data class TempleColors(
    val sky: Brush,
    val glowViolet: Color,
    val glowPink: Color,
    val glowCyan: Color,
    val glass: Color,
    val glassBorder: Color,
    val violet: Color,
    val pink: Color,
    val cyan: Color,
    val fillA: Color,
    val fillB: Color,
    val track: Color,
    val label: Color,
    val secondary: Color,
)

private val Light = LiferColors(
    dark = false,
    background = Color(0xFFF5F5F7),
    card = Color(0xFFFFFFFF),
    cardPressed = Color(0xFFF2F2F5),
    label = Color(0xFF1D1D1F),
    secondary = Color(0xFF424245),
    muted = Color(0xFF6E6E73),
    separator = Color(0x14000000),
    fill = Color(0x0F000000),
    accent = Color(0xFF5856D6),
    accentStrong = Color(0xFF4B49C7),
    green = Color(0xFF248A3D),
    red = Color(0xFFD70015),
    amber = Color(0xFFC25700),
    vitality = Color(0xFFE0475F),
    knowledge = Color(0xFF2585C7),
    spirit = Color(0xFF4A3AA7),
    dexterity = Color(0xFFEDA100),
    endurance = Color(0xFF008300),
    temple = TempleColors(
        sky = Brush.linearGradient(listOf(Color(0xFFF2ECFF), Color(0xFFFBF1FB), Color(0xFFEEF4FF))),
        glowViolet = Color(0x52A78BFA),
        glowPink = Color(0x38F472D0),
        glowCyan = Color(0x3367E8F9),
        glass = Color(0x8FFFFFFF),
        glassBorder = Color(0xCCFFFFFF),
        violet = Color(0xFF6A48DC),
        pink = Color(0xFFC0399B),
        cyan = Color(0xFF0A86AE),
        fillA = Color(0xFF6D4AE0),
        fillB = Color(0xFFC2389A),
        track = Color(0x1A5B3FD6),
        label = Color(0xFF1D1530),
        secondary = Color(0xFF5B5470),
    ),
)

private val Dark = LiferColors(
    dark = true,
    background = Color(0xFF000000),
    card = Color(0xFF1C1C1E),
    cardPressed = Color(0xFF242427),
    label = Color(0xFFF5F5F7),
    secondary = Color(0xFFC7C7CC),
    muted = Color(0xFF98989F),
    separator = Color(0x14FFFFFF),
    fill = Color(0x14FFFFFF),
    accent = Color(0xFF5E5CE6),
    accentStrong = Color(0xFF7D7AFF),
    green = Color(0xFF30D158),
    red = Color(0xFFFF453A),
    amber = Color(0xFFFF9F0A),
    vitality = Color(0xFFE66767),
    knowledge = Color(0xFF2F8FD8),
    spirit = Color(0xFF8A5CF0),
    dexterity = Color(0xFFB88A00),
    endurance = Color(0xFF199E70),
    temple = TempleColors(
        sky = Brush.linearGradient(listOf(Color(0xFF140B33), Color(0xFF0A0618), Color(0xFF07101E))),
        glowViolet = Color(0x577C4DFF),
        glowPink = Color(0x3DD6359F),
        glowCyan = Color(0x2E22A0DC),
        glass = Color(0x801A1234),
        glassBorder = Color(0x24C4AAFF),
        violet = Color(0xFFA78BFA),
        pink = Color(0xFFF472D0),
        cyan = Color(0xFF67E8F9),
        fillA = Color(0xFF7C4DFF),
        fillB = Color(0xFFD6359F),
        track = Color(0x14FFFFFF),
        label = Color(0xFFF5F2FF),
        secondary = Color(0xFFB9B0D6),
    ),
)

/** LiferOS's type scale (the web app's .t-* classes, Apple's sizes), in the phone's own font. */
@Immutable
data class LiferType(
    val largeTitle: TextStyle = TextStyle(fontSize = 32.sp, lineHeight = 38.sp, fontWeight = FontWeight.Bold, letterSpacing = (-0.022).em),
    val title: TextStyle = TextStyle(fontSize = 22.sp, lineHeight = 28.sp, fontWeight = FontWeight.Bold, letterSpacing = (-0.018).em),
    val headline: TextStyle = TextStyle(fontSize = 17.sp, lineHeight = 22.sp, fontWeight = FontWeight.SemiBold, letterSpacing = (-0.01).em),
    val body: TextStyle = TextStyle(fontSize = 16.sp, lineHeight = 22.sp),
    val subhead: TextStyle = TextStyle(fontSize = 15.sp, lineHeight = 20.sp),
    val footnote: TextStyle = TextStyle(fontSize = 13.sp, lineHeight = 18.sp),
    val caption: TextStyle = TextStyle(fontSize = 12.sp, lineHeight = 16.sp, fontWeight = FontWeight.Medium),
    val number: TextStyle = TextStyle(fontSize = 44.sp, lineHeight = 48.sp, fontWeight = FontWeight.Bold, letterSpacing = (-0.03).em),
)

val LocalLifer = staticCompositionLocalOf { Dark }
val LocalLiferType = staticCompositionLocalOf { LiferType() }

/** The current look's colours and type, anywhere inside LiferTheme. */
object Lifer {
    val colors: LiferColors @Composable get() = LocalLifer.current
    val type: LiferType @Composable get() = LocalLiferType.current
}

@Composable
fun LiferTheme(dark: Boolean = isSystemInDarkTheme(), content: @Composable () -> Unit) {
    val c = if (dark) Dark else Light
    // Material's own parts (dialogs, switches, text buttons) take LiferOS's colours too.
    val scheme = if (dark) {
        darkColorScheme(primary = c.accent, onPrimary = Color.White, background = c.background, onBackground = c.label, surface = c.card, onSurface = c.label, surfaceVariant = Color(0xFF2C2C2E), onSurfaceVariant = c.muted, surfaceContainerHigh = Color(0xFF2C2C2E), error = c.red, outline = c.separator)
    } else {
        lightColorScheme(primary = c.accent, onPrimary = Color.White, background = c.background, onBackground = c.label, surface = c.card, onSurface = c.label, surfaceVariant = Color(0xFFEDEDF0), onSurfaceVariant = c.muted, surfaceContainerHigh = Color.White, error = c.red, outline = c.separator)
    }
    CompositionLocalProvider(LocalLifer provides c, LocalLiferType provides LiferType()) {
        MaterialTheme(colorScheme = scheme, content = content)
    }
}
