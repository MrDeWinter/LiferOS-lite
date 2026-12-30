package app.liferos.relay.ui

import android.Manifest
import android.content.pm.PackageManager
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import app.liferos.relay.Files
import app.liferos.relay.MemoUi
import app.liferos.relay.WorldCapture
import app.liferos.relay.WorldCardView
import app.liferos.relay.WorldChapterView
import app.liferos.relay.WorldMapView
import app.liferos.relay.WorldSpot
import app.liferos.relay.WorldPlace
import app.liferos.relay.WorldView
import app.liferos.relay.WorldsActions
import app.liferos.relay.WorldsUi
import kotlinx.coroutines.delay

/**
 * Worlds on the phone (Workspace → Worlds): the person's story worlds; a world's cards by type (searchable), its maps
 * and its stories; a card with its picture, facts, text and what mentions it; a map with its pins; a chapter to read.
 * New card and Add to this card catch an idea in words, and Voice memo records one for a card. Its look is LiferOS's
 * own; each type wears the colour it has on the computer.
 */

/** A card type's colour, as Worlds' colours are on the computer (index.css's accents, light and dark). */
@Composable
fun worldTypeColor(name: String): Color {
    val dark = Lifer.colors.dark
    return when (name) {
        "cyan" -> if (dark) Color(0xFF64D2FF) else Color(0xFF096E90)
        "amber" -> if (dark) Color(0xFFFF9F0A) else Color(0xFFA64A00)
        "emerald" -> if (dark) Color(0xFF30D158) else Color(0xFF1F7534)
        "rose" -> if (dark) Color(0xFFFF453A) else Color(0xFFCA0014)
        "purple" -> if (dark) Color(0xFFBF5AF2) else Color(0xFF8944AB)
        "blue" -> if (dark) Color(0xFF0A84FF) else Color(0xFF0066CC)
        "grey" -> Lifer.colors.muted
        else -> if (dark) Lifer.colors.accentStrong else Lifer.colors.accent
    }
}

private fun dataUrlBitmap(url: String) = runCatching {
    val comma = url.indexOf(',')
    if (!url.startsWith("data:") || comma < 0) null else Files.bitmapOf(Base64.decode(url.substring(comma + 1), Base64.DEFAULT))
}.getOrNull()

/** The Worlds part of the Workspace's home: the person's worlds. */
@Composable
fun WorldsHomePane(ui: WorldsUi, actions: WorldsActions) {
    val c = Lifer.colors
    TroubleLine(ui.trouble, actions::refreshWorlds)
    ui.note?.let { Banner(LucideIcons.CircleCheck, it, c.green, "OK", actions::worldsNoteSeen) }
    val worlds = ui.home
    if (worlds == null) {
        LiferCard { Text(if (ui.loading) "Asking LiferOS on your computer…" else "Your worlds show here once LiferOS on your computer answers. Pull down to ask again.", style = Lifer.type.subhead, color = c.muted) }
        return
    }
    if (worlds.isEmpty()) {
        LiferCard { Text("No worlds yet. Make one on the computer in Pages → Worlds, and it shows here to read and add to.", style = Lifer.type.subhead, color = c.muted) }
        return
    }
    for (w in worlds) {
        LiferCard(onClick = { actions.openWorld(w.id) }) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconTile(LucideIcons.Globe, worldTypeColor(w.hue))
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text(w.name, style = Lifer.type.headline, color = c.label, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    if (w.line.isNotBlank()) Text(w.line, style = Lifer.type.footnote, color = c.secondary, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    Text(
                        listOfNotNull("${w.cards} ${if (w.cards == 1) "card" else "cards"}", w.maps.takeIf { it > 0 }?.let { "$it ${if (it == 1) "map" else "maps"}" }, w.stories.takeIf { it > 0 }?.let { "$it ${if (it == 1) "story" else "stories"}" }, if (!w.mayChange) "to view" else null).joinToString(" · "),
                        style = Lifer.type.caption,
                        color = c.muted,
                    )
                }
                Icon(LucideIcons.ChevronRight, null, tint = c.muted, modifier = Modifier.size(18.dp))
            }
        }
    }
}

/** A world, a card, a map or a chapter, with the way back. */
@Composable
fun WorldPlaceScreen(ui: WorldsUi, actions: WorldsActions) {
    when (val p = ui.place) {
        is WorldPlace.World -> WorldPane(ui, actions)
        is WorldPlace.Card -> CardPane(ui, actions)
        is WorldPlace.Map -> MapPane(ui, actions)
        is WorldPlace.Chapter -> ChapterPane(ui.chapter, ui, actions)
        null -> Unit
    }
}

@Composable
private fun Waiting(ui: WorldsUi, actions: WorldsActions, what: String) {
    val c = Lifer.colors
    TroubleLine(ui.placeTrouble) { ui.place?.let { actions.refreshWorlds() } }
    if (ui.placeTrouble == null) LiferCard { Text(if (ui.placeLoading) "Opening $what…" else "Pull down to ask LiferOS again.", style = Lifer.type.subhead, color = c.muted) }
}

@Composable
private fun WorldPane(ui: WorldsUi, actions: WorldsActions) {
    val c = Lifer.colors
    val w = ui.world
    Scroll {
        BackRow(if (ui.stack.size > 1) "Back" else "Worlds", actions::worldsBack) {
            if (w?.mayChange == true) RoundButton(LucideIcons.Plus, "A new card") { actions.capture(WorldCapture(worldId = w.id, typeId = w.types.firstOrNull()?.id ?: "")) }
        }
        if (w == null) {
            Waiting(ui, actions, "the world")
            return@Scroll
        }
        Column {
            Text(w.name, style = Lifer.type.largeTitle, color = c.label)
            if (w.line.isNotBlank()) Text(w.line, style = Lifer.type.subhead, color = c.muted)
        }
        ui.note?.let { Banner(LucideIcons.CircleCheck, it, c.green, "OK", actions::worldsNoteSeen) }
        TroubleLine(ui.placeTrouble, actions::refreshWorlds)
        if (w.stories.isNotEmpty()) {
            Text("Stories", style = Lifer.type.headline, color = c.label)
            for (s in w.stories) {
                LiferCard {
                    Text(s.name, style = Lifer.type.headline, color = c.label)
                    if (s.blurb.isNotBlank()) Text(s.blurb, style = Lifer.type.footnote, color = c.secondary, maxLines = 3, overflow = TextOverflow.Ellipsis)
                    if (s.chapters.isEmpty()) Text("No chapters yet.", style = Lifer.type.footnote, color = c.muted)
                    for (ch in s.chapters) {
                        Row(
                            Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).clickable(role = Role.Button) { actions.openChapter(ch.id) }.padding(vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Icon(LucideIcons.BookOpen, null, tint = c.muted, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(10.dp))
                            Text(listOf(ch.head, ch.title).filter { it.isNotBlank() }.joinToString(": "), style = Lifer.type.subhead, color = c.label, modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text("${"%,d".format(ch.words)} words", style = Lifer.type.caption, color = c.muted)
                        }
                    }
                }
            }
        }
        if (w.maps.isNotEmpty()) {
            Text("Maps", style = Lifer.type.headline, color = c.label)
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                for (m in w.maps) {
                    Column(Modifier.width(160.dp).clip(RoundedCornerShape(14.dp)).background(c.card).clickable(role = Role.Button) { actions.openMap(m.id) }) {
                        val thumb = remember(m.thumb) { dataUrlBitmap(m.thumb) }
                        Box(Modifier.fillMaxWidth().aspectRatio(4f / 3f).background(c.fill), contentAlignment = Alignment.Center) {
                            if (thumb != null) Image(thumb, null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxWidth().aspectRatio(4f / 3f))
                            else Icon(LucideIcons.MapIcon, null, tint = c.muted)
                        }
                        Column(Modifier.padding(10.dp)) {
                            Text(m.name, style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = c.label, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(if (m.floors.size > 1) "A building · ${m.floors.size} floors" else "${m.pins} ${if (m.pins == 1) "pin" else "pins"}", style = Lifer.type.caption, color = c.muted)
                        }
                    }
                }
            }
        }
        Text("Cards", style = Lifer.type.headline, color = c.label)
        SearchField(ui.query, actions::worldsQuery, "Search the cards")
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            ChoiceChip("All", ui.typeFilter == null, { actions.typeFilter(null) })
            for (t in w.types) if (w.cards.any { it.typeId == t.id }) ChoiceChip(t.plural.ifBlank { t.name }, ui.typeFilter == t.id, { actions.typeFilter(t.id) }, tint = worldTypeColor(t.color))
        }
        val q = ui.query.trim().lowercase()
        val types = w.types.associateBy { it.id }
        val shown = w.cards.filter { (ui.typeFilter == null || it.typeId == ui.typeFilter || types[it.typeId]?.parentId == ui.typeFilter) && (q.isEmpty() || it.name.lowercase().contains(q) || it.line.lowercase().contains(q)) }
        if (shown.isEmpty()) Text(if (w.cards.isEmpty()) "No cards yet." else "No card matches.", style = Lifer.type.subhead, color = c.muted)
        LiferCard(padding = androidx.compose.foundation.layout.PaddingValues(vertical = 4.dp, horizontal = 12.dp)) {
            for ((i, card) in shown.take(300).withIndex()) {
                if (i > 0) Hairline()
                val type = types[card.typeId]
                Row(Modifier.fillMaxWidth().clickable(role = Role.Button) { actions.openCard(card.id) }.padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(10.dp).clip(CircleShape).background(worldTypeColor(type?.color ?: "grey")))
                    Spacer(Modifier.width(12.dp))
                    Column(Modifier.weight(1f)) {
                        Text(card.name, style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = c.label, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(listOfNotNull(type?.name, card.line.takeIf { it.isNotBlank() }).joinToString(" · "), style = Lifer.type.caption, color = c.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
            }
        }
    }
}

@Composable
private fun CardPane(ui: WorldsUi, actions: WorldsActions) {
    val c = Lifer.colors
    val card = ui.card
    val context = LocalContext.current
    val askMic = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted && card != null) actions.startMemo(card.id, card.name)
    }
    Scroll {
        BackRow("Back", actions::worldsBack)
        if (card == null) {
            Waiting(ui, actions, "the card")
            return@Scroll
        }
        ui.note?.let { Banner(LucideIcons.CircleCheck, it, c.green, "OK", actions::worldsNoteSeen) }
        TroubleLine(ui.placeTrouble, actions::refreshWorlds)
        Row(verticalAlignment = Alignment.Top) {
            val pic = remember(card.picture) { dataUrlBitmap(card.picture) }
            if (pic != null) {
                Image(pic, "${card.name}’s picture", contentScale = ContentScale.Crop, modifier = Modifier.width(96.dp).aspectRatio(3f / 4f).clip(RoundedCornerShape(12.dp)))
                Spacer(Modifier.width(14.dp))
            }
            Column(Modifier.weight(1f)) {
                Text(card.type.uppercase(), style = Lifer.type.caption, color = c.muted)
                Text(card.name, style = Lifer.type.title, color = c.label)
                if (card.aliases.isNotEmpty()) Text("Also ${card.aliases.joinToString(", ")}", style = Lifer.type.footnote, color = c.secondary)
                if (card.partOf.isNotBlank()) Text("Part of ${card.partOf}", style = Lifer.type.footnote, color = c.secondary)
            }
        }
        if (card.mayChange) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                SecondaryButton("Add to it", { actions.capture(WorldCapture(worldId = ui.world?.id ?: "", cardId = card.id, cardName = card.name)) }, icon = LucideIcons.Pencil)
                SecondaryButton("Voice memo", {
                    if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) actions.startMemo(card.id, card.name)
                    else askMic.launch(Manifest.permission.RECORD_AUDIO)
                }, icon = LucideIcons.Mic)
            }
        }
        if (card.facts.isNotEmpty()) {
            LiferCard {
                for ((i, f) in card.facts.withIndex()) {
                    if (i > 0) Hairline()
                    Row(Modifier.padding(vertical = 6.dp)) {
                        Text(f.label, style = Lifer.type.footnote, color = c.muted, modifier = Modifier.width(110.dp))
                        Text(f.value, style = Lifer.type.footnote, color = c.label, modifier = Modifier.weight(1f))
                    }
                }
            }
        }
        LiferCard { MarkdownPage(card.markdown.ifBlank { "Nothing written yet." }, null) }
        if (card.inside.isNotEmpty()) RefList("In it", card.inside, actions)
        if (card.mentionedIn.isNotEmpty()) RefList("Mentioned in", card.mentionedIn, actions)
    }
}

@Composable
private fun RefList(title: String, refs: List<app.liferos.relay.WorldRef>, actions: WorldsActions) {
    val c = Lifer.colors
    Text(title, style = Lifer.type.headline, color = c.label)
    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        for (r in refs) ChoiceChip(r.name, false, { actions.openCard(r.id) })
    }
}

@Composable
private fun MapPane(ui: WorldsUi, actions: WorldsActions) {
    val c = Lifer.colors
    val map: WorldMapView? = ui.map
    // What's inside a placed asset, opened in a sheet.
    var open by remember(map?.id) { mutableStateOf<WorldSpot?>(null) }
    open?.let { spot -> SpotSheet(spot, actions) { open = null } }
    Scroll {
        BackRow("Back", actions::worldsBack)
        if (map == null) {
            Waiting(ui, actions, "the map")
            return@Scroll
        }
        Text(map.name, style = Lifer.type.title, color = c.label)
        // A building's floors, the top one first, this one chosen.
        if (map.floors.size > 1) {
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for (f in map.floors) ChoiceChip(f.name, f.id == map.id, { if (f.id != map.id) actions.openMap(f.id) })
            }
        }
        val picture = remember(map.pictureData) { if (map.pictureData.isEmpty()) null else runCatching { Files.bitmapOf(Base64.decode(map.pictureData, Base64.DEFAULT)) }.getOrNull() }
        if (picture == null) {
            LiferCard { Text("The map’s picture couldn’t be had from your computer.", style = Lifer.type.subhead, color = c.muted) }
        } else {
            BoxWithConstraints(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp))) {
                val ratio = map.width.toFloat() / map.height.coerceAtLeast(1)
                val shownWidth = maxWidth
                val density = LocalDensity.current
                Box(Modifier.fillMaxWidth().aspectRatio(ratio)) {
                    Image(picture, map.name, contentScale = ContentScale.FillBounds, modifier = Modifier.fillMaxWidth().aspectRatio(ratio))
                    val scale = with(density) { shownWidth.toPx() } / map.width.coerceAtLeast(1)
                    for (spot in map.spots) {
                        val x = with(density) { (spot.x * scale).toDp() }
                        val y = with(density) { (spot.y * scale).toDp() }
                        Box(
                            Modifier.offset(x - 7.dp, y - 7.dp).size(14.dp).clip(RoundedCornerShape(4.dp)).background(Color.White).padding(2.dp).clip(RoundedCornerShape(3.dp)).background(c.amber)
                                .clickable(role = Role.Button) { if (spot.things.isEmpty() && !spot.locked && spot.url == null && spot.mapId != null) actions.openMap(spot.mapId) else open = spot }
                                .semantics { contentDescription = spot.name },
                        )
                    }
                    for (pin in map.pins) {
                        val x = with(density) { (pin.x * scale).toDp() }
                        val y = with(density) { (pin.y * scale).toDp() }
                        Box(
                            Modifier.offset(x - 6.dp, y - 6.dp).size(12.dp).clip(CircleShape).background(Color.White).padding(2.dp).clip(CircleShape).background(c.red)
                                .clickable(enabled = pin.cardId != null || pin.mapId != null, role = Role.Button) { pin.cardId?.let(actions::openCard) ?: pin.mapId?.let(actions::openMap) }
                                .semantics { contentDescription = pin.name },
                        )
                    }
                }
            }
        }
        if (map.spots.isNotEmpty()) {
            Text("Things on the map", style = Lifer.type.headline, color = c.label)
            LiferCard(padding = androidx.compose.foundation.layout.PaddingValues(vertical = 4.dp, horizontal = 12.dp)) {
                for ((i, spot) in map.spots.sortedBy { it.name }.withIndex()) {
                    if (i > 0) Hairline()
                    Row(Modifier.fillMaxWidth().clickable(role = Role.Button) { open = spot }.padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                        Icon(if (spot.locked) LucideIcons.Lock else if (spot.things.isNotEmpty()) LucideIcons.Archive else if (spot.url != null) LucideIcons.ExternalLink else LucideIcons.MapPin, null, tint = c.muted, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(10.dp))
                        Column(Modifier.weight(1f)) {
                            Text(spot.name, style = Lifer.type.subhead, color = c.label)
                            if (spot.things.isNotEmpty()) Text("${spot.things.size} ${if (spot.things.size == 1) "thing" else "things"} inside${if (spot.locked) " · locked" else ""}", style = Lifer.type.caption, color = c.muted)
                        }
                        Icon(LucideIcons.ChevronRight, null, tint = c.muted, modifier = Modifier.size(16.dp))
                    }
                }
            }
        }
        if (map.pins.isNotEmpty()) {
            Text("Places", style = Lifer.type.headline, color = c.label)
            LiferCard(padding = androidx.compose.foundation.layout.PaddingValues(vertical = 4.dp, horizontal = 12.dp)) {
                for ((i, pin) in map.pins.sortedBy { it.name }.withIndex()) {
                    if (i > 0) Hairline()
                    Row(
                        Modifier.fillMaxWidth().clickable(enabled = pin.cardId != null || pin.mapId != null, role = Role.Button) { pin.cardId?.let(actions::openCard) ?: pin.mapId?.let(actions::openMap) }.padding(vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(if (pin.mapId != null) LucideIcons.MapIcon else LucideIcons.MapPin, null, tint = c.muted, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(10.dp))
                        Text(pin.name, style = Lifer.type.subhead, color = c.label, modifier = Modifier.weight(1f))
                        if (pin.cardId != null || pin.mapId != null) Icon(LucideIcons.ChevronRight, null, tint = c.muted, modifier = Modifier.size(16.dp))
                    }
                }
            }
        }
    }
}

/** What's inside a placed asset, on the person's own phone: all of it, each saying who a site's readers would see it. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SpotSheet(spot: WorldSpot, actions: WorldsActions, onClose: () -> Unit) {
    val c = Lifer.colors
    val links = LocalUriHandler.current
    ModalBottomSheet(onDismissRequest = onClose, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = c.card) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp).padding(bottom = 28.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(spot.name, style = Lifer.type.title, color = c.label)
            if (spot.locked) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(LucideIcons.Lock, null, tint = c.muted, modifier = Modifier.size(14.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(if (spot.hint.isNotBlank()) "Locked for readers: ${spot.hint}" else "Locked for readers", style = Lifer.type.footnote, color = c.muted)
                }
            }
            if (spot.things.isEmpty()) Text("Nothing inside.", style = Lifer.type.subhead, color = c.muted)
            for (t in spot.things) {
                LiferCard {
                    Text(t.kind.uppercase(), style = Lifer.type.caption, color = c.muted)
                    Text(t.title, style = Lifer.type.headline, color = c.label)
                    val readers = when (t.readers) {
                        "hidden" -> "Hidden from readers"
                        "blurred" -> "Blurred for readers until they open it"
                        else -> null
                    }
                    if (readers != null) Text(readers, style = Lifer.type.caption, color = c.muted)
                    val picture = remember(t.pictureData) { t.pictureData?.let { runCatching { Files.bitmapOf(Base64.decode(it, Base64.DEFAULT)) }.getOrNull() } }
                    if (picture != null) Image(picture, t.title, contentScale = ContentScale.FillWidth, modifier = Modifier.fillMaxWidth().padding(top = 8.dp).clip(RoundedCornerShape(10.dp)))
                    if (t.text.isNotBlank()) Text(t.text, style = Lifer.type.body, color = c.label, modifier = Modifier.padding(top = 6.dp))
                    t.cardId?.let { id ->
                        Text("Open its card", style = Lifer.type.subhead, color = c.accent, modifier = Modifier.padding(top = 8.dp).clickable(role = Role.Button) { onClose(); actions.openCard(id) })
                    }
                }
            }
            spot.cardId?.let { id -> Text("Open its card", style = Lifer.type.subhead, color = c.accent, modifier = Modifier.clickable(role = Role.Button) { onClose(); actions.openCard(id) }) }
            spot.mapId?.let { id -> Text("Go into its map", style = Lifer.type.subhead, color = c.accent, modifier = Modifier.clickable(role = Role.Button) { onClose(); actions.openMap(id) }) }
            spot.url?.let { url ->
                Row(Modifier.clickable(role = Role.Button) { runCatching { links.openUri(url) } }, verticalAlignment = Alignment.CenterVertically) {
                    Icon(LucideIcons.ExternalLink, null, tint = c.accent, modifier = Modifier.size(14.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(url.removePrefix("https://").removePrefix("http://").removePrefix("www.").substringBefore('/'), style = Lifer.type.subhead, color = c.accent)
                }
            }
        }
    }
}

@Composable
private fun ChapterPane(chapter: WorldChapterView?, ui: WorldsUi, actions: WorldsActions) {
    val c = Lifer.colors
    Scroll {
        BackRow("Back", actions::worldsBack)
        if (chapter == null) {
            Waiting(ui, actions, "the chapter")
            return@Scroll
        }
        Column {
            if (chapter.label.isNotBlank()) Text(chapter.label.uppercase(), style = Lifer.type.caption, color = c.muted)
            Text(chapter.title.ifBlank { "Untitled" }, style = Lifer.type.title, color = c.label)
            Text("${"%,d".format(chapter.words)} words · the draft being written", style = Lifer.type.footnote, color = c.muted)
        }
        LiferCard { MarkdownPage(chapter.markdown.ifBlank { "Nothing written yet." }, null) }
    }
}

/** A new card, or words added to a card. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun WorldCaptureSheet(capture: WorldCapture, world: WorldView?, actions: WorldsActions) {
    val c = Lifer.colors
    ModalBottomSheet(onDismissRequest = { if (!capture.sending) actions.capture(null) }, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = c.card) {
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).imePadding().windowInsetsPadding(WindowInsets.navigationBars).padding(horizontal = 20.dp).padding(bottom = 20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(if (capture.cardId != null) "Add to ${capture.cardName}" else "A new card", style = Lifer.type.title, color = c.label)
            capture.trouble?.let { Banner(LucideIcons.CircleAlert, it.text, c.amber) }
            val field = OutlinedTextFieldDefaults.colors(focusedBorderColor = c.accent, focusedLabelColor = c.accent, cursorColor = c.accent)
            if (capture.cardId == null) {
                OutlinedTextField(capture.name, { actions.capture(capture.copy(name = it)) }, label = { Text("Name") }, singleLine = true, shape = RoundedCornerShape(12.dp), colors = field, keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words), modifier = Modifier.fillMaxWidth())
                if (world != null && world.types.isNotEmpty()) {
                    Text("Kind of card", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.label)
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        for (t in world.types) ChoiceChip(t.name, capture.typeId == t.id, { actions.capture(capture.copy(typeId = t.id)) }, tint = worldTypeColor(t.color))
                    }
                }
            }
            OutlinedTextField(capture.text, { actions.capture(capture.copy(text = it)) }, label = { Text(if (capture.cardId != null) "What to add" else "About them (optional)") }, minLines = 4, shape = RoundedCornerShape(12.dp), colors = field, keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences), modifier = Modifier.fillMaxWidth())
            Text("Names of other cards link by themselves on the computer.", style = Lifer.type.caption, color = c.muted)
            PrimaryButton(if (capture.sending) "Sending…" else if (capture.cardId != null) "Add it" else "Make the card", actions::sendCapture, Modifier.fillMaxWidth(), enabled = !capture.sending)
        }
    }
}

/** Recording a voice memo for a card. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun WorldMemoSheet(memo: MemoUi, actions: WorldsActions) {
    val c = Lifer.colors
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(memo.startedAt, memo.sending) {
        while (memo.startedAt > 0 && !memo.sending) {
            now = System.currentTimeMillis()
            delay(250)
        }
    }
    val seconds = if (memo.startedAt > 0) ((now - memo.startedAt) / 1000).toInt() else 0
    ModalBottomSheet(onDismissRequest = { if (!memo.sending) actions.stopMemo(false) }, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = c.card) {
        Column(
            Modifier.fillMaxWidth().windowInsetsPadding(WindowInsets.navigationBars).padding(horizontal = 20.dp).padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text("A voice memo for ${memo.cardName}", style = Lifer.type.title, color = c.label)
            memo.trouble?.let { Banner(LucideIcons.CircleAlert, it.text, c.amber) }
            if (memo.startedAt > 0) {
                Box(Modifier.size(72.dp).clip(CircleShape).background(c.red.copy(alpha = 0.14f)), contentAlignment = Alignment.Center) {
                    Icon(LucideIcons.Mic, null, tint = c.red, modifier = Modifier.size(30.dp))
                }
                Text(
                    if (memo.sending) "Sending it to your computer…" else "Recording… %d:%02d of 5:00".format(seconds / 60, seconds % 60),
                    style = Lifer.type.headline,
                    color = c.label,
                )
                Text("It goes on the card; LiferOS on your computer writes down its words.", style = Lifer.type.footnote, color = c.muted)
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    SecondaryButton("Throw it away", { actions.stopMemo(false) }, enabled = !memo.sending, icon = LucideIcons.Trash)
                    PrimaryButton("Done", { actions.stopMemo(true) }, enabled = !memo.sending, icon = LucideIcons.Check)
                }
            } else {
                SecondaryButton("Close", { actions.stopMemo(false) })
            }
        }
    }
}
