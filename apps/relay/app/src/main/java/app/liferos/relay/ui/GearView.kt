package app.liferos.relay.ui

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.liferos.relay.GAct
import app.liferos.relay.GDrop
import app.liferos.relay.GGear
import app.liferos.relay.GPiece
import app.liferos.relay.GPieceTile
import app.liferos.relay.GSet
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/*
 * Gear on the phone, as the computer's gear screen draws it (GearDialog.tsx and the
 * paper doll of GearDoll.tsx): the person's own figure (Training's MuscleMap drawing, their photo as the face) with
 * each place's slot beside the part of the body it dresses and a line to it, the muscles a worn piece covers tinted
 * faintly in its rarity's colour, the stash and the Found shelf; a piece opens to its page with what it does and the
 * buttons LiferOS offers. Rarity is always written on a piece and marked on its frame, never shown by colour alone.
 */

/** A rarity's glow, the computer's own colours (gear.css). */
@Composable
internal fun glowColor(glow: String): Color = when (glow) {
    "magic" -> Color(0xFF3D7BE0)
    "rare" -> Color(0xFFD9A520)
    "set" -> Color(0xFF2F9E55)
    "legendary" -> Color(0xFFE8622A)
    else -> Lifer.colors.label.copy(alpha = 0.55f)
}

/** A piece's picture, packed into the app from public/games/gear (`<kind>-256.webp`, or `<kind>.webp` drawn large). */
@Composable
private fun gearPicture(kind: String, big: Boolean): ImageBitmap? = gamePicture(if (big) kind else "$kind-256")

/** A piece as a tile: its picture over its rarity's glow, its frame marked by its rarity, and how worn it is. */
@Composable
internal fun PieceTileView(
    tile: GPieceTile,
    size: Dp,
    modifier: Modifier = Modifier,
    selected: Boolean = false,
    dim: Boolean = false,
    rarityWord: Boolean = true,
    durability: Boolean = true,
    label: String? = null,
    onClick: (() -> Unit)? = null,
) {
    val c = Lifer.colors
    val glow = glowColor(tile.glow)
    val picture = gearPicture(tile.kind, size > 120.dp)
    val shape = RoundedCornerShape(if (size > 60.dp) 12.dp else 9.dp)
    val frame = when (tile.glow) {
        "rare", "legendary" -> 2.dp
        "set" -> 3.dp
        else -> 1.dp
    }
    val share = tile.d.toFloat() / tile.max.coerceAtLeast(1)
    Column(
        modifier
            .width(size)
            .semantics { contentDescription = label ?: "${tile.rarity}, durability ${tile.d} of ${tile.max}" }
            .then(if (onClick != null) Modifier.clip(shape).clickable(role = Role.Button, onClick = onClick) else Modifier),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(
            Modifier
                .size(size)
                .drawWithContent {
                    drawContent()
                    // A legendary's frame is marked with corners, so it reads without its colour.
                    if (tile.glow == "legendary") {
                        val l = 9.dp.toPx()
                        val w = 2.dp.toPx()
                        drawLine(glow, Offset(-2f, -2f), Offset(l, -2f), w)
                        drawLine(glow, Offset(-2f, -2f), Offset(-2f, l), w)
                        drawLine(glow, Offset(this.size.width + 2f, this.size.height + 2f), Offset(this.size.width - l, this.size.height + 2f), w)
                        drawLine(glow, Offset(this.size.width + 2f, this.size.height + 2f), Offset(this.size.width + 2f, this.size.height - l), w)
                    }
                }
                .clip(shape)
                .background(c.card)
                .background(Brush.radialGradient(listOf(glow.copy(alpha = if (tile.glow == "common") 0.22f else 0.45f), glow.copy(alpha = 0.12f), Color.Transparent)))
                .border(BorderStroke(if (selected) 2.dp else frame, if (selected) c.accent else glow.copy(alpha = 0.85f)), shape),
            contentAlignment = Alignment.Center,
        ) {
            // A set's frame is doubled.
            if (tile.glow == "set") Box(Modifier.fillMaxSize().padding(5.dp).border(BorderStroke(1.dp, glow.copy(alpha = 0.7f)), RoundedCornerShape(6.dp)))
            if (picture != null) Image(picture, null, contentScale = ContentScale.Fit, modifier = Modifier.fillMaxSize(0.86f).graphicsLayer { alpha = if (dim) 0.45f else 1f })
            if (durability) {
                Box(Modifier.align(Alignment.BottomCenter).fillMaxWidth().padding(horizontal = 5.dp, vertical = 4.dp).height(3.dp).clip(CircleShape).background(c.fill)) {
                    Box(Modifier.fillMaxWidth(share.coerceIn(0f, 1f)).height(3.dp).background(if (share <= 0.1f) c.red else if (share <= 0.25f) c.amber else c.green))
                }
            }
        }
        if (rarityWord) Text(tile.rarity, style = Lifer.type.caption, fontWeight = FontWeight.SemiBold, color = c.secondary, maxLines = 1)
    }
}

// ---- The figure ---------------------------------------------------------------------------------------------------

private const val W = 520f
private const val H = 660f
private const val TILE = 76f
private const val EDGE = 8f
/** The part of MuscleMap's 1024 × 1536 drawing the figure shows, as the computer's (GearDoll.tsx). */
private val CROP = Rect(180f, 50f, 180f + 664f, 50f + 1390f)
private val SCALE = (H - 20f) / CROP.height
private val LEFT = (W - CROP.width * SCALE) / 2f
private fun at(p: Offset) = Offset(LEFT + (p.x - CROP.left) * SCALE, 10f + (p.y - CROP.top) * SCALE)

/** Where each place sits on the figure, in the drawing's own units: the right hand is on the left as it faces you. */
private val ANCHORS = mapOf(
    "male" to mapOf("head" to Offset(512f, 151f), "neck" to Offset(512f, 255f), "body" to Offset(512f, 400f), "hands" to Offset(770f, 720f), "weapon" to Offset(215f, 790f), "offhand" to Offset(805f, 790f), "ring1" to Offset(235f, 835f), "ring2" to Offset(790f, 835f), "feet" to Offset(340f, 1380f)),
    "female" to mapOf("head" to Offset(511f, 126f), "neck" to Offset(511f, 250f), "body" to Offset(511f, 390f), "hands" to Offset(722f, 690f), "weapon" to Offset(255f, 760f), "offhand" to Offset(760f, 760f), "ring1" to Offset(270f, 800f), "ring2" to Offset(748f, 800f), "feet" to Offset(380f, 1380f)),
)

private data class Slot(val place: String, val left: Boolean, val top: Float)

private val SLOTS = listOf(
    Slot("head", true, 8f), Slot("body", true, 138f), Slot("weapon", true, 268f), Slot("ring1", true, 398f), Slot("feet", true, 528f),
    Slot("neck", false, 50f), Slot("hands", false, 190f), Slot("offhand", false, 330f), Slot("ring2", false, 470f),
)

/** The muscles a worn piece covers. */
private val LIGHTS = mapOf(
    "neck" to listOf("TRAPEZIUS"),
    "body" to listOf("CHEST", "SHOULDERS_FRONT", "SHOULDERS_SIDE", "CORE", "OBLIQUES", "BICEPS", "TRICEPS"),
    "hands" to listOf("FOREARMS"),
    "feet" to listOf("CALVES"),
)

/** What goes in an empty place, drawn faintly. */
private val OUTLINE = mapOf("head" to "iron-helm", "neck" to "pendant", "body" to "chain-shirt", "weapon" to "short-sword", "offhand" to "round-shield", "hands" to "leather-gloves", "feet" to "trail-boots", "ring1" to "iron-band", "ring2" to "iron-band")

private fun DrawScope.body(d: Drawing, lit: Map<String, Color>, head: Color?, ink: Color, face: ImageBitmap?, u: Float) {
    translate(LEFT * u, 10f * u) {
        scale(SCALE * u, SCALE * u, pivot = Offset.Zero) {
            translate(-CROP.left, -CROP.top) {
                drawPath(d.body, ink.copy(alpha = 0.1f))
                drawPath(d.body, ink.copy(alpha = 0.28f), style = Stroke(3f))
                for ((group, path) in d.muscles) {
                    val glow = lit[group]
                    drawPath(path, glow?.copy(alpha = 0.18f) ?: ink.copy(alpha = 0.07f))
                    drawPath(path, glow?.copy(alpha = 0.5f) ?: ink.copy(alpha = 0.16f), style = Stroke(2f))
                }
                if (d.head != Rect.Zero) {
                    val oval = Path().apply { addOval(d.head) }
                    if (face != null) {
                        clipPath(oval) {
                            val box = d.head
                            val ratio = maxOf(box.width / face.width, box.height / face.height)
                            val w = face.width * ratio
                            val h = face.height * ratio
                            drawImage(face, dstOffset = IntOffset((box.center.x - w / 2).toInt(), (box.center.y - h / 2).toInt()), dstSize = IntSize(w.toInt(), h.toInt()))
                        }
                    }
                    // A helm tints the whole head and rings it.
                    if (head != null) drawPath(oval, head.copy(alpha = 0.16f))
                    drawPath(oval, head?.copy(alpha = 0.75f) ?: ink.copy(alpha = 0.3f), style = Stroke(if (head != null) 6f else 3f))
                }
            }
        }
    }
}

/** What's worn, on the person: the figure in the middle and each place's slot beside the part it dresses. */
@Composable
internal fun GearDoll(gear: GGear, onPick: (GPiece) -> Unit) {
    val c = Lifer.colors
    val context = LocalContext.current
    val drawings by produceState<Map<String, Drawing>?>(null) { value = withContext(Dispatchers.IO) { runCatching { Drawings.get(context) }.getOrNull() } }
    val face = app.liferos.relay.rememberPicture(null, gear.pictureId.ifBlank { null })
    val figure = if (gear.figure == "female") "female" else "male"
    val worn = gear.places.associate { it.place to it.piece }
    val glows = worn.mapValues { (_, p) -> p?.let { glowColor(it.glow) } }
    val lit = buildMap { for ((place, groups) in LIGHTS) glows[place]?.let { g -> groups.forEach { put(it, g) } } }
    val line = c.label.copy(alpha = 0.22f)
    BoxWithConstraints(
        Modifier
            .fillMaxWidth()
            .aspectRatio(W / H)
            .clip(RoundedCornerShape(18.dp))
            .background(Brush.radialGradient(listOf(c.accent.copy(alpha = 0.13f), Color.Transparent)))
            .background(c.label.copy(alpha = 0.03f))
            .border(BorderStroke(1.dp, c.separator), RoundedCornerShape(18.dp)),
    ) {
        val k = maxWidth / W
        Canvas(Modifier.fillMaxSize()) {
            val u = size.width / W
            drawings?.get("$figure-front")?.let { body(it, lit, glows["head"], c.label, face, u) }
            for (s in SLOTS) {
                val glow = glows[s.place]
                val start = Offset((if (s.left) EDGE + TILE else W - EDGE - TILE) * u, (s.top + TILE / 2f) * u)
                val end = at(ANCHORS.getValue(figure).getValue(s.place)).let { Offset(it.x * u, it.y * u) }
                drawLine(glow?.copy(alpha = 0.75f) ?: line, start, end, 1.dp.toPx(), pathEffect = if (glow == null) PathEffect.dashPathEffect(floatArrayOf(3.dp.toPx(), 4.dp.toPx())) else null)
                if (glow != null) drawCircle(glow, 4.5.dp.toPx(), end)
                else {
                    drawCircle(c.card, 3.5.dp.toPx(), end)
                    drawCircle(c.label.copy(alpha = 0.35f), 3.5.dp.toPx(), end, style = Stroke(1.dp.toPx()))
                }
            }
        }
        for (s in SLOTS) {
            val place = gear.places.firstOrNull { it.place == s.place }
            val piece = place?.piece
            Column(
                Modifier.offset(x = if (s.left) k * EDGE else maxWidth - k * (EDGE + TILE), y = k * s.top).width(k * TILE),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                if (piece != null) {
                    PieceTileView(piece.tile, k * TILE, dim = !piece.needMet, rarityWord = false, label = "${place.label}: ${piece.name}, ${piece.rarity}, durability ${piece.d} of ${piece.max}", onClick = { onPick(piece) })
                } else {
                    val outline = gamePicture("${OUTLINE[s.place]}-256")
                    Box(
                        Modifier.size(k * TILE).clip(RoundedCornerShape(10.dp)).background(c.label.copy(alpha = 0.03f))
                            .border(BorderStroke(1.dp, c.separator), RoundedCornerShape(10.dp))
                            .semantics { contentDescription = "${place?.label ?: s.place}: nothing worn" },
                        contentAlignment = Alignment.Center,
                    ) {
                        // The outline of what goes here, faint, as games show an empty place.
                        if (outline != null) Image(outline, null, contentScale = ContentScale.Fit, colorFilter = androidx.compose.ui.graphics.ColorFilter.tint(c.label.copy(alpha = 0.16f)), modifier = Modifier.fillMaxSize(0.66f))
                    }
                }
                Text(place?.label ?: "", style = Lifer.type.caption, fontSize = 11.sp, color = c.secondary, maxLines = 1)
            }
        }
    }
}

// ---- The gear sheet -----------------------------------------------------------------------------------------------

@Composable
private fun SetCard(set: GSet) {
    val c = Lifer.colors
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text("${set.name} · ${set.worn} of ${set.of} worn", style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = c.label)
        set.bonuses.forEach { b ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    Modifier.size(18.dp).clip(CircleShape).background(if (b.on) glowColor("set").copy(alpha = 0.25f) else Color.Transparent)
                        .border(BorderStroke(1.dp, if (b.on) glowColor("set") else c.separator), CircleShape),
                    contentAlignment = Alignment.Center,
                ) { Text("${b.n}", style = Lifer.type.caption, fontSize = 10.sp, color = c.label) }
                Spacer(Modifier.width(6.dp))
                Text(b.text, style = Lifer.type.footnote, color = if (b.on) c.label else c.muted)
            }
        }
    }
}

/** A piece's page: everything it is, and what can be done with it. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun PiecePage(piece: GPiece, busy: Boolean, press: (GAct) -> Unit, onBack: () -> Unit) {
    val c = Lifer.colors
    Row(Modifier.clip(CircleShape).clickable(role = Role.Button, onClick = onBack).padding(vertical = 6.dp, horizontal = 2.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(LucideIcons.ChevronLeft, null, tint = c.accent, modifier = Modifier.size(18.dp))
        Text("Your gear", style = Lifer.type.subhead, color = c.accent)
    }
    Row(verticalAlignment = Alignment.Top) {
        PieceTileView(piece.tile, 112.dp, rarityWord = false, label = "${piece.name}, ${piece.rarity}")
        Spacer(Modifier.width(14.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(listOfNotNull(piece.rarity, piece.set?.name, "item level ${piece.level}").joinToString(" · "), style = Lifer.type.caption, fontWeight = FontWeight.SemiBold, color = glowColor(piece.glow).takeIf { piece.glow != "common" } ?: c.secondary)
            Text(piece.name, style = Lifer.type.title, color = c.label)
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(attributeIcon(piece.needAttr), null, tint = c.attribute(piece.needAttr), modifier = Modifier.size(13.dp))
                Spacer(Modifier.width(4.dp))
                Text(
                    "Needs ${piece.needLabel} level ${piece.needLevel}" + if (piece.needMet) "" else ": it waits until your Temple catches up, and does nothing worn until then.",
                    style = Lifer.type.footnote,
                    color = if (piece.needMet) c.secondary else c.red,
                )
            }
        }
    }
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        piece.props.forEach { p ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(p.text, style = Lifer.type.subhead, fontWeight = if (p.builtIn) FontWeight.SemiBold else FontWeight.Normal, color = c.label, modifier = Modifier.weight(1f))
                p.reforge?.let { ActButton(it, busy, press) }
            }
        }
    }
    piece.power?.let { power ->
        Row(verticalAlignment = Alignment.Top) {
            Icon(LucideIcons.Sparkles, null, tint = glowColor("legendary"), modifier = Modifier.size(15.dp).padding(top = 2.dp))
            Spacer(Modifier.width(6.dp))
            Text(power, style = Lifer.type.subhead, color = c.label)
        }
    }
    piece.set?.let { SetCard(it) }
    Text(piece.durability, style = Lifer.type.footnote, color = if (piece.wear != null) c.amber else c.secondary)
    piece.found?.let { Text(it, style = Lifer.type.caption, color = c.muted) }
    FlowButtons(piece.actions, busy, press)
    piece.actions.firstOrNull { it.id == "gear-mend" && !it.enabled }?.why?.let { Text(it, style = Lifer.type.caption, color = c.muted) }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun PieceGrid(pieces: List<GPiece>, onPick: (GPiece) -> Unit) {
    FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        pieces.forEach { p -> PieceTileView(p.tile, 64.dp, dim = !p.needMet, label = "${p.name}, ${p.rarity}, durability ${p.d} of ${p.max}", onClick = { onPick(p) }) }
    }
}

/** The gear sheet: the figure and its places, gold and shards, the sets worn, the stash and the Found shelf. */
@Composable
internal fun GearSheet(gear: GGear, busy: Boolean, press: (GAct) -> Unit, onClose: () -> Unit) {
    Sheet(onClose) { GearContent(gear, busy, press) }
}

@Composable
internal fun GearContent(gear: GGear, busy: Boolean, press: (GAct) -> Unit, opened: String? = null) {
    val c = Lifer.colors
    var chosen by rememberSaveable { mutableStateOf(opened) }
    val all = gear.places.mapNotNull { it.piece } + gear.stash + gear.found
    val piece = chosen?.let { id -> all.firstOrNull { it.id == id } }
    if (piece != null) {
        PiecePage(piece, busy, press) { chosen = null }
        return
    }
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text("Your gear", style = Lifer.type.title, color = c.label)
        Text(gear.says, style = Lifer.type.footnote, color = c.secondary)
    }
    GearDoll(gear) { chosen = it.id }
    Row(verticalAlignment = Alignment.CenterVertically) {
        Icon(LucideIcons.Coins, null, tint = c.amber, modifier = Modifier.size(15.dp))
        Spacer(Modifier.width(5.dp))
        Text("${gear.gold} gold", style = Lifer.type.footnote, color = c.secondary)
        Spacer(Modifier.width(12.dp))
        Icon(LucideIcons.Gem, null, tint = c.knowledge, modifier = Modifier.size(15.dp))
        Spacer(Modifier.width(5.dp))
        Text("${gear.shards} shards", style = Lifer.type.footnote, color = c.secondary)
    }
    gear.sets.forEach { SetCard(it) }
    Hairline()
    Row(verticalAlignment = Alignment.Bottom) {
        Text("Stash", style = Lifer.type.headline, color = c.label)
        Spacer(Modifier.width(6.dp))
        Text("${gear.stash.size} of ${gear.stashSize}", style = Lifer.type.caption, color = c.muted)
    }
    if (gear.stash.isEmpty()) Text(gear.empty, style = Lifer.type.footnote, color = c.muted)
    else PieceGrid(gear.stash) { chosen = it.id }
    if (gear.found.isNotEmpty()) {
        Text("Found, waiting for room", style = Lifer.type.headline, color = c.label)
        Text(gear.foundNote, style = Lifer.type.caption, color = c.muted)
        PieceGrid(gear.found) { chosen = it.id }
    }
}

// ---- In a game ----------------------------------------------------------------------------------------------------

/** The gear button beside the gold in a raid: how many pieces are wearing out. */
@Composable
internal fun GearPill(gear: GGear, onOpen: () -> Unit) {
    val c = Lifer.colors
    Row(
        Modifier.clip(CircleShape).background(c.fill).clickable(role = Role.Button, onClick = onOpen).padding(horizontal = 10.dp, vertical = 5.dp)
            .semantics { contentDescription = "Your gear${if (gear.wornOut > 0) ", ${gear.wornOut} wearing out" else ""}" },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(LucideIcons.Shield, null, tint = if (gear.wornOut > 0) c.amber else c.accent, modifier = Modifier.size(13.dp))
        Spacer(Modifier.width(4.dp))
        Text("Gear" + if (gear.wornOut > 0) " · ${gear.wornOut} worn" else "", style = Lifer.type.caption, color = c.accent)
    }
}

/** A piece that dropped (or broke) in the replay: it rises from the beaten boss in its glow, still with Remove animations. */
@Composable
internal fun DropLine(drop: GDrop, broke: Boolean, landed: Boolean, still: Boolean) {
    val c = Lifer.colors
    val rise = remember(drop.name) { Animatable(if (still) 0f else 1f) }
    LaunchedEffect(drop.name, landed) {
        if (landed && !still) rise.animateTo(0f, tween(if (drop.glow == "legendary") 900 else 450))
    }
    Row(verticalAlignment = Alignment.CenterVertically) {
        PieceTileView(
            GPieceTile(drop.kind, drop.glow, drop.rarity, if (broke) 0 else 1, 1),
            64.dp,
            modifier = Modifier.graphicsLayer {
                translationY = rise.value * 28.dp.toPx()
                alpha = if (broke) 0.5f else 1f - rise.value * 0.9f
            },
            rarityWord = false,
            durability = false,
            label = "${drop.name}, ${drop.rarity}",
        )
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(drop.name, style = Lifer.type.headline, color = c.label)
            Text(if (broke) "${drop.rarity} · broke" else drop.rarity, style = Lifer.type.caption, fontWeight = FontWeight.SemiBold, color = if (broke) c.red else glowColor(drop.glow).takeIf { drop.glow != "common" } ?: c.secondary)
        }
    }
}
