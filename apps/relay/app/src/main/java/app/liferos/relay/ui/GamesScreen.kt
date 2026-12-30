package app.liferos.relay.ui

import android.graphics.BitmapFactory
import android.provider.Settings
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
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
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import app.liferos.relay.GAct
import app.liferos.relay.GameSounds
import app.liferos.relay.GBar
import app.liferos.relay.GGear
import app.liferos.relay.GInvitation
import app.liferos.relay.GLine
import app.liferos.relay.GMoment
import app.liferos.relay.GPanel
import app.liferos.relay.GRow
import app.liferos.relay.GScreen
import app.liferos.relay.GSetup
import app.liferos.relay.GTab
import app.liferos.relay.GTogetherForm
import app.liferos.relay.GTrack
import app.liferos.relay.GamesActions
import app.liferos.relay.GamesSheet
import app.liferos.relay.GamesTab
import app.liferos.relay.GamesUi
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

/*
 * The Academy's games on the phone (the Games tab): the Boss Raid and the Foot Race, alone and together, drawn from what
 * LiferOS on the computer describes (Games.kt). The race is a lane a runner; what happened while away plays back one
 * moment at a time, the boss shaking when it's hit and the whole screen when it rallies, and nothing moves with Android's "Remove animations". The setup
 * (what fights for you, what hurts you, how hard) is edited in sheets. The music stays on the computer.
 */

@Composable
private fun animationsOff(): Boolean {
    val context = LocalContext.current
    return remember { runCatching { Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f }.getOrDefault(false) }
}

/** The games' own icons, by the names LiferOS gives them. */
internal fun iconOf(name: String?): ImageVector? = when (name) {
    "swords" -> LucideIcons.Swords
    "crown" -> LucideIcons.Crown
    "door-open" -> LucideIcons.DoorOpen
    "store" -> LucideIcons.Store
    "sparkles" -> LucideIcons.Sparkles
    "coins" -> LucideIcons.Coins
    "zap" -> LucideIcons.Zap
    "flame" -> LucideIcons.Flame
    "eye" -> LucideIcons.Eye
    "heart" -> LucideIcons.Heart
    "hourglass" -> LucideIcons.Hourglass
    "bandage" -> LucideIcons.Bandage
    "shield" -> LucideIcons.Shield
    "log-out" -> LucideIcons.LogOut
    "calendar-clock" -> LucideIcons.CalendarClock
    "users" -> LucideIcons.Users
    "flag" -> LucideIcons.Flag
    "gem" -> LucideIcons.Gem
    "user-plus" -> LucideIcons.UserPlus
    "hourglass-plain" -> LucideIcons.Hourglass
    "lock" -> LucideIcons.Lock
    "lock-open" -> LucideIcons.LockOpen
    "undo" -> LucideIcons.Undo2
    "wand" -> LucideIcons.Wand2
    "shirt" -> LucideIcons.Shirt
    "hammer" -> LucideIcons.Hammer
    "recycle" -> LucideIcons.Recycle
    else -> null
}

/** A picture of the games, packed into the app (public/games/pictures). */
@Composable
internal fun gamePicture(name: String?): ImageBitmap? {
    val context = LocalContext.current
    return remember(name) {
        if (name.isNullOrBlank()) null
        else runCatching { context.assets.open("$name.webp").use { BitmapFactory.decodeStream(it)?.asImageBitmap() } }.getOrNull()
    }
}

@Composable
internal fun PersonDot(avatar: String, size: androidx.compose.ui.unit.Dp = 30.dp, me: Boolean = false) {
    val c = Lifer.colors
    Avatar(avatar.ifBlank { "•" }, if (me) c.accent else c.dexterity, if (me) c.accentStrong else c.knowledge, size = size)
}

// ---- The tab ------------------------------------------------------------------------------------------------

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun GamesScreen(ui: GamesUi, actions: GamesActions, played: Set<String>) {
    val c = Lifer.colors
    val home = ui.home
    val still = animationsOff()
    val shake = remember { Animatable(0f) }
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    var asking by remember { mutableStateOf<GAct?>(null) }
    val press: (GAct) -> Unit = { a -> if (a.confirm != null) asking = a else actions.press(a) }
    val onShake: () -> Unit = {
        if (!still) scope.launch {
            shake.snapTo(-14f)
            shake.animateTo(0f, spring(dampingRatio = 0.25f, stiffness = Spring.StiffnessMedium))
        }
    }
    // The sounds are loaded while the tab is open (GameSounds).
    val context = LocalContext.current
    DisposableEffect(Unit) {
        GameSounds.open(context)
        onDispose { GameSounds.close() }
    }
    // A game on: asked again every 20 seconds while it's on screen, so what the others did comes in.
    val on = home?.marks?.values?.any { it.on } == true
    LaunchedEffect(on) {
        while (on) {
            delay(20_000)
            actions.refreshGames()
        }
    }
    // Touching anywhere in the tab keeps the enemies moving (MovingPicture.kt), as the pointer does on the computer.
    var touches by remember { mutableIntStateOf(0) }
    androidx.compose.runtime.CompositionLocalProvider(LocalGamesTouches provides touches) {
    PullToRefreshBox(isRefreshing = ui.loading && home != null, onRefresh = actions::refreshGames, modifier = Modifier.fillMaxSize().background(c.background).countTouches { touches += 1 }) {
        Column(Modifier.fillMaxSize().graphicsLayer { translationX = shake.value }) {
            Scroll {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("Games", style = Lifer.type.largeTitle, color = c.label)
                        Text(home?.let { "${it.gold} gold · what you do fights for you" } ?: "What you do fights for you", style = Lifer.type.subhead, color = c.muted)
                    }
                    RoundButton(if (ui.sounds) LucideIcons.Volume2 else LucideIcons.VolumeX, if (ui.sounds) "Game sounds on" else "Game sounds off") { actions.toggleSounds() }
                    RoundButton(LucideIcons.Settings2, "Your setup") { actions.sheet(GamesSheet.Power) }
                }
                Segmented(
                    GamesTab.entries.map { t -> t to (t.label + if (home?.marks?.get(t.key)?.news == true) " •" else "") },
                    ui.tab,
                    actions::gamesTab,
                )
                TroubleLine(ui.trouble, actions::refreshGames)
                if (ui.trouble != null && home != null && ui.fetchedAt > 0) Text("As LiferOS last said it, ${android.text.format.DateUtils.getRelativeTimeSpanString(ui.fetchedAt)}.", style = Lifer.type.caption, color = c.muted)
                ui.note?.let { Banner(LucideIcons.CircleAlert, it, c.amber, "OK", actions::gamesNoteSeen) }
                if (home == null) {
                    LiferCard { Text(if (ui.loading) "Asking LiferOS on your computer…" else "Your games show here once LiferOS on your computer answers. Pull down to ask again.", style = Lifer.type.subhead, color = c.muted) }
                    return@Scroll
                }
                home.suggestion?.let { s ->
                    LiferCard {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            IconTile(LucideIcons.Bot, c.accent)
                            Spacer(Modifier.width(10.dp))
                            Text("${s.by} suggests what should hurt you.", style = Lifer.type.headline, color = c.label, modifier = Modifier.weight(1f))
                        }
                        Text(s.why, style = Lifer.type.subhead, color = c.secondary)
                        Text(s.summary, style = Lifer.type.footnote, color = c.muted)
                        FlowButtons(
                            listOf(
                                GAct("suggestion-accept", if (s.forOpen) "open" else "", "Accept", "primary", null, true, null, null),
                                GAct("suggestion-dismiss", "", "Not now", "ghost", null, true, null, null),
                            ),
                            ui.busy,
                            press,
                        )
                    }
                }
                when (ui.tab) {
                    GamesTab.Raid -> TabView("raid", home.raid, ui, actions, played, press, onShake, still)
                    GamesTab.Race -> TabView("race", home.race, ui, actions, played, press, onShake, still)
                }
                SetupCard(home.setup, ui.tab, actions)
                LiferCard {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(LucideIcons.Coins, null, tint = c.amber, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(8.dp))
                        Text("${home.gold} gold", style = Lifer.type.headline, color = c.label)
                    }
                    Text("Gold is for the games only: raids and races pay it, and it mends your gear.", style = Lifer.type.footnote, color = c.muted)
                    home.gear?.let { gear ->
                        Hairline()
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text("Your gear", style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = c.label)
                                Text(gear.summary + if (gear.wornOut > 0) " · ${gear.wornOut} wearing out" else "", style = Lifer.type.caption, color = if (gear.wornOut > 0) c.amber else c.muted)
                            }
                            SecondaryButton("Open", { actions.sheet(GamesSheet.Gear) }, icon = LucideIcons.Shield)
                        }
                    }
                }
                if (home.best.isNotEmpty()) {
                    LiferCard {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(LucideIcons.Trophy, null, tint = c.amber, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(8.dp))
                            Text("Your best games", style = Lifer.type.headline, color = c.label)
                        }
                        home.best.forEachIndexed { i, b ->
                            if (i > 0) Hairline()
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Column(Modifier.weight(1f)) {
                                    Text(b.game, style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = c.label)
                                    Text(b.how, style = Lifer.type.caption, color = c.muted)
                                }
                                Text(b.score, style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = if (b.won) c.label else c.muted)
                            }
                        }
                    }
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(LucideIcons.Music, null, tint = c.muted, modifier = Modifier.size(14.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(home.music, style = Lifer.type.caption, color = c.muted)
                }
            }
        }
    }
    }
    asking?.let { a ->
        val confirm = a.confirm!!
        AlertDialog(
            onDismissRequest = { asking = null },
            title = { Text(confirm.title) },
            text = { Text(confirm.text) },
            confirmButton = { TextButton({ asking = null; actions.press(a) }) { Text(confirm.yes, color = c.red) } },
            dismissButton = { TextButton({ asking = null }) { Text("Cancel") } },
            containerColor = c.card,
        )
    }
    home?.setup?.let { setup ->
        when (val sheet = ui.sheet) {
            GamesSheet.Power -> PowerSheet(setup, actions)
            GamesSheet.Rules -> RulesSheet(setup, actions)
            GamesSheet.Level -> LevelSheet(setup, ui.tab, home.marks[ui.tab.key]?.on == true, actions)
            is GamesSheet.Together -> {
                val form = (if (sheet.kind == "race") home.race else home.raid).form
                if (form != null) TogetherSheet(form, actions)
            }
            GamesSheet.Gear -> home.gear?.let { GearSheet(it, ui.busy, press) { actions.sheet(null) } }
            null -> Unit
        }
    }
}

/** The raid's or the race's tab: invitations, the game together and the game alone, or the lobby and setting one up. */
@Composable
private fun TabView(kind: String, tab: GTab, ui: GamesUi, actions: GamesActions, played: Set<String>, press: (GAct) -> Unit, onShake: () -> Unit, still: Boolean) {
    val c = Lifer.colors
    tab.invitations.forEach { InvitationCard(it, ui.busy, press) }
    val together = tab.together
    val alone = tab.alone
    if (together != null && alone != null) {
        Segmented(listOf(false to "Together", true to "Alone"), kind in ui.alone, { actions.showAlone(kind, it) })
    }
    when {
        together != null && (alone == null || kind !in ui.alone) -> ScreenView(together, ui, actions, played, press, onShake, still)
        alone != null -> ScreenView(alone, ui, actions, played, press, onShake, still)
        else -> tab.lobby?.let { ScreenView(it, ui, actions, played, press, onShake, still) }
    }
    val form = tab.form
    if (form != null) {
        LiferCard {
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconTile(LucideIcons.Users, c.accent)
                Spacer(Modifier.width(10.dp))
                Text(if (kind == "raid") "Raid together" else "Race together", style = Lifer.type.headline, color = c.label)
            }
            Text(form.says, style = Lifer.type.subhead, color = c.secondary)
            if (!form.available) Text(form.problem ?: "Games together need LiferOS online.", style = Lifer.type.footnote, color = c.muted)
            else if (form.people.isEmpty()) Text("Nobody else is in this LiferOS yet. The owner invites people in Settings → People.", style = Lifer.type.footnote, color = c.muted)
            else PrimaryButton("Play with people", { actions.sheet(GamesSheet.Together(kind)) }, icon = LucideIcons.UserPlus, enabled = !ui.busy)
        }
    }
}

@Composable
internal fun InvitationCard(inv: GInvitation, busy: Boolean, press: (GAct) -> Unit) {
    val c = Lifer.colors
    LiferCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            PersonDot(inv.avatar, 36.dp)
            Spacer(Modifier.width(10.dp))
            Text(inv.title, style = Lifer.type.headline, color = c.label, modifier = Modifier.weight(1f))
        }
        Text(inv.detail, style = Lifer.type.footnote, color = c.secondary)
        FlowButtons(
            listOf(
                GAct(inv.join, inv.room, "Join", "primary", "flag", inv.canJoin, inv.why, null),
                GAct(inv.decline, inv.room, "No thanks", "ghost", null, true, null, null),
            ),
            busy,
            press,
        )
        inv.why?.let { Text(it, style = Lifer.type.caption, color = c.muted) }
    }
}

// ---- A game ----------------------------------------------------------------------------------------------------

@Composable
private fun ScreenView(screen: GScreen, ui: GamesUi, actions: GamesActions, played: Set<String>, press: (GAct) -> Unit, onShake: () -> Unit, still: Boolean) {
    val c = Lifer.colors
    // The moments to play: those LiferOS hasn't heard were seen, and that weren't played here already.
    val queue = remember(screen.game) { mutableStateListOf<GMoment>() }
    val fresh = screen.replay.filter { m -> m.mark !in played && queue.none { it.mark == m.mark } }
    LaunchedEffect(fresh.map { it.mark }) { queue.addAll(fresh) }
    var index by remember(screen.game) { mutableIntStateOf(0) }
    var landed by remember(screen.game) { mutableStateOf(false) }
    val openedAt = remember(screen.game) { System.currentTimeMillis() }
    val current = queue.getOrNull(index)
    val finish: () -> Unit = {
        if (queue.isNotEmpty()) actions.seen(screen.game, queue.map { it.mark })
        queue.clear()
        index = 0
        landed = false
    }
    LaunchedEffect(current?.mark, landed) {
        if (current == null) {
            if (queue.isNotEmpty()) finish()
            return@LaunchedEffect
        }
        if (!landed) {
            // Nothing lands in the first second after the game opens: time to see
            // where things stand before it happens.
            val settle = ENTER_MS - (System.currentTimeMillis() - openedAt)
            delay(maxOf(if (still) 0L else 260L, settle))
            landed = true
            GameSounds.play(current.sound, ui.sounds)
            if (current.shake == "screen") onShake()
        } else {
            val left = queue.size - index
            val step = if (still) 900L else if (left > 8) 650L else 1300L
            // A hit or a strike plays whole (the animations run up to a second and a half) unless a long queue waits.
            delay(if (!still && current.foe?.pose != null && left <= 20) maxOf(step, POSE_MS) else step)
            index += 1
            landed = false
        }
    }

    // The order is the order of attention: how the game stands, then what's in front of you (the boss, or the replay of
    // what happened), then what to keep in mind, what happened, and last the way out, far from the thumb's busy part of
    // the screen. A race's track is what's in front of you, so it comes first there.
    val ahead = screen.panels.filterNot { it.below }
    val kept = screen.panels.filter { it.below }
    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
        if (screen.state != "lobby" || screen.bars.isNotEmpty()) StatusCard(screen, current, landed, ui.home?.gear) { actions.sheet(GamesSheet.Gear) }
        screen.track?.let { TrackView(it, current, landed, still) }
        if (current != null) {
            ReplayCard(current, queue.size, index, landed, still) { finish() }
        } else {
            ahead.forEach { PanelCard(it, ui.busy, press) }
            kept.forEach { PanelCard(it, ui.busy, press) }
        }
        if (screen.log.isNotEmpty()) LogCard(screen.log)
        if (screen.actions.isNotEmpty()) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End, verticalAlignment = Alignment.CenterVertically) {
                screen.actions.forEach { ActButton(it, ui.busy, press) }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun StatusCard(screen: GScreen, moment: GMoment?, landed: Boolean, gear: GGear? = null, onGear: () -> Unit = {}) {
    val c = Lifer.colors
    LiferCard {
        Column {
            Text(screen.title, style = Lifer.type.headline, color = c.label)
            screen.subtitle?.let { Text(it, style = Lifer.type.footnote, color = c.muted) }
        }
        screen.bars.forEach { bar ->
            // While the replay plays, the boss's health shows as it was at that moment.
            val value = when {
                moment?.foe != null && bar.tone == "enemy" -> if (landed) moment.foe.after else moment.foe.before
                else -> bar.value
            }
            GameBar(bar.copy(value = value))
        }
        // What you wear counts in a raid: the gear button sits beside the gold.
        val withGear = gear != null && screen.game == "raid" && screen.state == "on"
        if (screen.pills.isNotEmpty() || withGear) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                screen.pills.forEachIndexed { i, p ->
                    GamePill(p.text, p.tone, iconOf(p.icon))
                    if (i == 0 && withGear) GearPill(gear, onGear)
                }
                if (screen.pills.isEmpty() && withGear) GearPill(gear, onGear)
            }
        }
    }
}

@Composable
private fun GameBar(bar: GBar) {
    val c = Lifer.colors
    val share by animateFloatAsState(bar.value.toFloat() / bar.max.coerceAtLeast(1), tween(450), label = "bar")
    val fill = when (bar.tone) {
        "you" -> Brush.horizontalGradient(listOf(c.green, c.green.copy(alpha = 0.75f)))
        else -> Brush.horizontalGradient(listOf(c.red, c.red.copy(alpha = 0.75f)))
    }
    Column(Modifier.semantics { contentDescription = "${bar.label}: ${bar.value} of ${bar.max}" }) {
        Row {
            Text(bar.label, style = Lifer.type.caption, color = c.secondary, modifier = Modifier.weight(1f))
            Text("${bar.value} / ${bar.max}", style = Lifer.type.caption, color = c.secondary)
        }
        Spacer(Modifier.height(4.dp))
        Track(share, fill, height = 8.dp)
    }
}

@Composable
internal fun GamePill(text: String, tone: String?, icon: ImageVector?) {
    val c = Lifer.colors
    val color = when (tone) {
        "good" -> c.green
        "hurt" -> c.red
        "gold" -> c.amber
        else -> c.secondary
    }
    Row(
        Modifier.clip(CircleShape).background(c.fill).padding(horizontal = 10.dp, vertical = 5.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) {
            Icon(icon, null, tint = color, modifier = Modifier.size(13.dp))
            Spacer(Modifier.width(4.dp))
        }
        Text(text, style = Lifer.type.caption, color = if (tone == null || tone == "info") c.secondary else color)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun FlowButtons(acts: List<GAct>, busy: Boolean, press: (GAct) -> Unit) {
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        acts.forEach { a -> ActButton(a, busy, press) }
    }
}

@Composable
internal fun ActButton(a: GAct, busy: Boolean, press: (GAct) -> Unit) {
    val c = Lifer.colors
    val enabled = a.enabled && !busy
    when (a.style) {
        "primary" -> PrimaryButton(a.label, { press(a) }, enabled = enabled, icon = iconOf(a.icon))
        "ghost" -> Row(
            Modifier.heightIn(min = 44.dp).clip(CircleShape).clickable(enabled = enabled, role = Role.Button) { press(a) }.padding(horizontal = 14.dp, vertical = 9.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            iconOf(a.icon)?.let {
                Icon(it, null, tint = c.secondary, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(6.dp))
            }
            Text(a.label, style = Lifer.type.subhead, color = c.secondary.copy(alpha = if (enabled) 1f else 0.4f))
        }
        else -> SecondaryButton(a.label, { press(a) }, enabled = enabled, icon = iconOf(a.icon))
    }
}

@Composable
private fun RowLine(row: GRow, busy: Boolean, press: (GAct) -> Unit) {
    val c = Lifer.colors
    Row(verticalAlignment = Alignment.CenterVertically) {
        val person = row.icon?.takeIf { it.startsWith("person:") }
        // A Temple attribute (a trait): its own icon in its own colour.
        val attr = row.icon?.takeIf { it.startsWith("attr:") }?.removePrefix("attr:")
        when {
            row.piece != null -> PieceTileView(row.piece, 46.dp, rarityWord = false, label = "${row.title}, ${row.piece.rarity}")
            person != null -> PersonDot(person.split(":").drop(2).joinToString(":"), 28.dp)
            attr != null -> IconTile(attributeIcon(attr), c.attribute(attr), 30.dp)
            iconOf(row.icon) != null -> IconTile(iconOf(row.icon)!!, c.accent, 30.dp)
        }
        if (row.icon != null || row.piece != null) Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f)) {
            Text(row.title, style = Lifer.type.subhead, color = c.label)
            row.detail?.let { Text(it, style = Lifer.type.caption, color = c.muted) }
        }
        row.act?.let {
            Spacer(Modifier.width(8.dp))
            ActButton(it, busy, press)
        }
    }
}

@Composable
internal fun PanelCard(panel: GPanel, busy: Boolean, press: (GAct) -> Unit) {
    val c = Lifer.colors
    val picture = gamePicture(panel.picture)
    LiferCard(padding = PaddingValues(0.dp)) {
        if (picture != null) {
            // The art whole, never cropped to a banner: square, the width of the
            // card, with its name under it rather than over it. An enemy standing there moves (`<picture>-idle`, where
            // the app has one); a beaten one stands still.
            MovingGamePicture(
                still = panel.picture,
                moving = if (panel.beaten) null else "${panel.picture}-idle",
                once = false,
                play = panel.title,
                modifier = Modifier.fillMaxWidth().aspectRatio(1f).graphicsLayer { alpha = if (panel.beaten) 0.55f else 1f },
            )
        }
        Column(Modifier.padding(start = 16.dp, end = 16.dp, bottom = 16.dp, top = if (picture != null) 0.dp else 16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            panel.kicker?.let { Text(it, style = Lifer.type.caption, color = c.muted) }
            // Under a picture the title is the boss's name; without one it's a card like what happened: the
            // same size of title.
            Text(panel.title, style = if (picture != null) Lifer.type.title else Lifer.type.headline, color = c.label)
            panel.bars.forEach { GameBar(it) }
            panel.body.forEach { Text(it, style = Lifer.type.subhead, color = c.secondary) }
            panel.notes.forEach { Text(it, style = Lifer.type.footnote, color = c.muted) }
            panel.rows.forEachIndexed { i, r ->
                if (i > 0) Hairline()
                RowLine(r, busy, press)
            }
            if (panel.actions.isNotEmpty()) FlowButtons(panel.actions, busy, press)
        }
    }
}

@Composable
internal fun LogCard(log: List<GLine>) {
    val c = Lifer.colors
    var all by remember { mutableStateOf(false) }
    // Newest first: what just happened is what the eye looks for.
    val shown = (if (all) log else log.takeLast(6)).asReversed()
    LiferCard {
        CardTitle("What happened", trailing = if (log.size > 6) ({ Text(if (all) "Fewer" else "All ${log.size}", style = Lifer.type.footnote, color = c.accent, modifier = Modifier.clip(CircleShape).clickable(role = Role.Button) { all = !all }.padding(6.dp)) }) else null)
        shown.forEach { l ->
            Row {
                Box(Modifier.width(3.dp).height(18.dp).clip(CircleShape).background(when (l.tone) { "hit" -> c.accent; "hurt" -> c.red; "good" -> c.green; else -> c.fill }))
                Spacer(Modifier.width(8.dp))
                Text(
                    "${android.text.format.DateFormat.getTimeFormat(LocalContext.current).format(java.util.Date(l.at))}  ${l.text}",
                    style = Lifer.type.footnote,
                    color = c.secondary,
                )
            }
        }
    }
}

// ---- The race's track ---------------------------------------------------------------------------------------

@Composable
private fun TrackView(track: GTrack, moment: GMoment?, landed: Boolean, still: Boolean) {
    val c = Lifer.colors
    LiferCard {
        track.lanes.forEach { lane ->
            val move = moment?.lane?.takeIf { it.id == lane.id }
            val pos = if (move != null) (if (landed) move.after else move.before) else lane.pos
            val share by animateFloatAsState((pos / track.length).toFloat().coerceIn(0f, 1f), if (still) tween(0) else tween(450), label = "lane")
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row {
                    Text(lane.name, style = Lifer.type.footnote, fontWeight = if (lane.me) FontWeight.SemiBold else FontWeight.Medium, color = c.label, modifier = Modifier.weight(1f))
                    Text(lane.label, style = Lifer.type.caption, color = c.muted)
                }
                BoxWithConstraints(Modifier.fillMaxWidth().height(34.dp)) {
                    val w = maxWidth
                    Box(Modifier.align(Alignment.CenterStart).fillMaxWidth().height(8.dp).clip(CircleShape).background(c.fill))
                    Box(Modifier.align(Alignment.CenterStart).fillMaxWidth(share.coerceAtLeast(0.001f)).height(8.dp).clip(CircleShape).background(if (lane.me) c.accent else c.secondary.copy(alpha = 0.5f)))
                    for (t in track.traps) {
                        Box(Modifier.offset(x = w * (t / track.length).toFloat().coerceIn(0f, 1f) - 8.dp, y = 9.dp).size(16.dp).clip(CircleShape).background(c.card).border(BorderStroke(1.dp, c.amber), CircleShape), contentAlignment = Alignment.Center) {
                            Icon(LucideIcons.Timer, null, tint = c.amber, modifier = Modifier.size(10.dp))
                        }
                    }
                    Box(Modifier.offset(x = (w - 30.dp) * share, y = 2.dp)) {
                        if (lane.ghost) {
                            Box(Modifier.size(30.dp).clip(CircleShape).background(c.fill), contentAlignment = Alignment.Center) { Icon(LucideIcons.Ghost, null, tint = c.secondary, modifier = Modifier.size(18.dp)) }
                        } else PersonDot(lane.avatar, 30.dp, lane.me)
                    }
                    Icon(LucideIcons.Flag, null, tint = c.muted, modifier = Modifier.align(Alignment.CenterEnd).size(14.dp))
                }
            }
        }
    }
}

// ---- The replay -----------------------------------------------------------------------------------------------

@Composable
internal fun ReplayCard(m: GMoment, total: Int, index: Int, landed: Boolean, still: Boolean, onSkip: () -> Unit) {
    val c = Lifer.colors
    val foeShake = remember { Animatable(0f) }
    LaunchedEffect(m.mark, landed) {
        if (landed && m.shake == "foe" && !still) {
            foeShake.snapTo(if (m.critical) -16f else -10f)
            foeShake.animateTo(0f, spring(dampingRatio = 0.25f, stiffness = Spring.StiffnessMedium))
        }
    }
    val hurt = m.shake == "screen"
    LiferCard(modifier = Modifier.border(BorderStroke(1.dp, if (hurt && landed) c.red.copy(alpha = 0.6f) else Color.Transparent), CardShape)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(if (System.currentTimeMillis() - m.at > 120_000) "While you were away" else "Just now", style = Lifer.type.headline, color = c.label)
                Text(
                    "${android.text.format.DateUtils.getRelativeTimeSpanString(m.at)}${if (total > 1) " · ${index + 1} of $total" else ""}",
                    style = Lifer.type.caption,
                    color = c.muted,
                )
            }
            Row(Modifier.clip(CircleShape).clickable(role = Role.Button, onClick = onSkip).padding(horizontal = 10.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon(LucideIcons.FastForward, null, tint = c.accent, modifier = Modifier.size(15.dp))
                Spacer(Modifier.width(4.dp))
                Text("Skip", style = Lifer.type.footnote, color = c.accent)
            }
        }
        m.foe?.let { foe ->
            // The boss whole and large: standing (moving) while the moment shows, then its pose
            // played once from its first frame as the moment lands (hit, or rallying), its strongest frame with
            // "Remove animations".
            val box = Modifier.fillMaxWidth().aspectRatio(1f).clip(RoundedCornerShape(14.dp)).graphicsLayer { translationX = foeShake.value * density; alpha = if (foe.after <= 0 && landed) 0.5f else 1f }
            // As on the computer: the enemy stands moving through the whole replay without starting over, and each
            // moment's pose is laid over it as it lands, from its first frame.
            val pose = foe.pose
            Box(box) {
                MovingGamePicture(still = foe.picture, moving = "${foe.picture}-idle", once = false, play = m.mark, modifier = Modifier.fillMaxSize())
                if (landed && pose != null) MovingGamePicture(still = null, moving = pose, once = true, play = m.mark, modifier = Modifier.fillMaxSize(), stillOnly = "$pose-still")
            }
            Column {
                Text(foe.name, style = Lifer.type.headline, color = c.label)
                Spacer(Modifier.height(6.dp))
                GameBar(GBar("Its HP", if (landed) foe.after else foe.before, foe.max, "enemy"))
            }
        }
        m.piece?.let { DropLine(it, m.kind == "broke", landed, still) }
        // The moment itself, as a bubble: who did what, how much, and why.
        val tone = when (m.side) {
            "you" -> if (hurt) c.red else c.green
            else -> if (hurt) c.red else c.accent
        }
        Column(
            Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(14.dp))
                .background(tone.copy(alpha = if (c.dark) 0.18f else 0.1f))
                .border(BorderStroke(1.dp, tone.copy(alpha = 0.5f)), RoundedCornerShape(14.dp))
                .padding(12.dp)
                .graphicsLayer { alpha = if (landed || still) 1f else 0.4f },
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("${m.who} ${m.verb}", style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = c.label, modifier = Modifier.weight(1f))
                m.amount?.let { Text(if (m.critical) "$it critical" else it, style = Lifer.type.subhead, fontWeight = FontWeight.Bold, color = tone) }
            }
            if (m.cause.isNotBlank()) Text(m.cause, style = Lifer.type.footnote, color = c.secondary)
            // The hit's attribute, by its icon and name (never colour alone), and whether it found a weak spot.
            m.attr?.let { attr ->
                Spacer(Modifier.height(4.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(attributeIcon(attr), null, tint = c.attribute(attr), modifier = Modifier.size(13.dp))
                    Spacer(Modifier.width(4.dp))
                    Text(
                        attr.replaceFirstChar { it.uppercase() } + (m.note?.let { " · $it" } ?: ""),
                        style = Lifer.type.caption,
                        fontWeight = FontWeight.SemiBold,
                        color = c.label,
                    )
                }
            }
        }
    }
}

// ---- The setup --------------------------------------------------------------------------------------------------

@Composable
private fun SetupCard(setup: GSetup?, tab: GamesTab, actions: GamesActions) {
    val c = Lifer.colors
    setup ?: return
    val level = setup.levels.firstOrNull { it.id == setup.level }
    LiferCard {
        CardTitle("Your setup", "Shared by every game you start")
        SetupRow("What fights for you", "${setup.powerName}. ${setup.powerSays}") { actions.sheet(GamesSheet.Power) }
        Hairline()
        SetupRow("What hurts you", setup.rulesSummary) { actions.sheet(GamesSheet.Rules) }
        Hairline()
        SetupRow("How hard", "${level?.label ?: setup.level}. ${when (tab) { GamesTab.Raid -> level?.raid; GamesTab.Race -> level?.race } ?: ""}") { actions.sheet(GamesSheet.Level) }
    }
}

@Composable
private fun SetupRow(title: String, detail: String, onChange: () -> Unit) {
    val c = Lifer.colors
    Row(verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(title, style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = c.label)
            Text(detail, style = Lifer.type.footnote, color = c.muted)
        }
        Spacer(Modifier.width(8.dp))
        SecondaryButton("Change", onChange)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun Sheet(onClose: () -> Unit, content: @Composable () -> Unit) {
    val c = Lifer.colors
    ModalBottomSheet(onDismissRequest = onClose, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = c.card) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(bottom = 28.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) { content() }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun PowerSheet(setup: GSetup, actions: GamesActions) {
    val c = Lifer.colors
    val raw = setup.power
    var kind by remember { mutableStateOf(raw.optString("kind", "everything")) }
    val subs = remember { mutableStateListOf<String>().apply { raw.optJSONArray("subs")?.let { a -> for (i in 0 until a.length()) add(a.optString(i)) } } }
    val kinds = remember { mutableStateListOf<String>().apply { raw.optJSONArray("kinds")?.let { a -> for (i in 0 until a.length()) add(a.optString(i)) } } }
    var board by remember { mutableStateOf(if (raw.isNull("boardId")) null else raw.optString("boardId").takeIf { it.isNotEmpty() }) }
    Sheet({ actions.sheet(null) }) {
        Text("What fights for you", style = Lifer.type.headline, color = c.label)
        Text("What you do in LiferOS hits the enemies: choose which part of it.", style = Lifer.type.footnote, color = c.muted)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            setup.kinds.forEach { k -> ChoiceChip(k.label, kind == k.id, { kind = k.id }) }
        }
        when (kind) {
            "attribute" -> setup.attributes.forEach { a ->
                Text(a.label, style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = c.label)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    a.subs.forEach { s -> ChoiceChip(s.label, s.id in subs, { if (s.id in subs) subs.remove(s.id) else subs.add(s.id) }) }
                }
            }
            "board" -> FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                ChoiceChip("All your boards", board == null, { board = null })
                setup.boards.forEach { b -> ChoiceChip(b.label, board == b.id, { board = b.id }) }
            }
            "mix" -> FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                setup.mix.forEach { m -> ChoiceChip(m.label, m.id in kinds, { if (m.id in kinds) kinds.remove(m.id) else kinds.add(m.id) }) }
            }
        }
        val ready = when (kind) {
            "attribute" -> subs.isNotEmpty()
            "mix" -> kinds.isNotEmpty()
            else -> true
        }
        PrimaryButton("Use it for the next game", {
            val power = JSONObject().put("kind", kind)
            when (kind) {
                "attribute" -> power.put("subs", JSONArray(subs.toList()))
                "mix" -> power.put("kinds", JSONArray(kinds.toList()))
                "board" -> power.put("boardId", board ?: JSONObject.NULL).apply { setup.boards.firstOrNull { it.id == board }?.let { put("boardName", it.label) } }
            }
            actions.setPower(power)
        }, enabled = ready, modifier = Modifier.fillMaxWidth())
        Text("A game already on keeps what fights for it.", style = Lifer.type.caption, color = c.muted)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun RulesSheet(setup: GSetup, actions: GamesActions) {
    val c = Lifer.colors
    // A copy of the rules to change here (the JSON LiferOS keeps, cleaned again there).
    var rules by remember { mutableStateOf(JSONObject(setup.rules.toString())) }
    var version by remember { mutableIntStateOf(0) }
    var forOpen by remember { mutableStateOf(setup.openGames.isNotEmpty()) }
    val change: (JSONObject.() -> Unit) -> Unit = { f ->
        rules = JSONObject(rules.toString()).apply(f)
        version++
    }
    val life = rules.optJSONObject("life") ?: JSONObject()
    Sheet({ actions.sheet(null) }) {
        Text("What hurts you", style = Lifer.type.headline, color = c.label)
        Text("Start from a preset and change what you like.", style = Lifer.type.footnote, color = c.muted)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            setup.presets.forEach { p -> ChoiceChip(p.label, false, { rules = JSONObject(p.rules.toString()); version++ }) }
        }
        key(version) {
            Text("Your life", style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = c.label)
            Text("Each miss costs you once, sized as you choose.", style = Lifer.type.caption, color = c.muted)
            setup.lifeRules.forEach { r ->
                val rule = life.optJSONObject(r.id) ?: JSONObject()
                ToggleRow(r.label, null, rule.optBoolean("on")) { on -> change { getJSONObject("life").getJSONObject(r.id).put("on", on) } }
                if (rule.optBoolean("on")) {
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        setup.sizes.forEach { s -> ChoiceChip(s.label, rule.optString("size", "normal") == s.id, { change { getJSONObject("life").getJSONObject(r.id).put("size", s.id) } }) }
                    }
                    when (r.needs) {
                        "by" -> TimeField(rule.optString("by", "09:00"), "Done by", Modifier.fillMaxWidth()) { v -> change { getJSONObject("life").getJSONObject(r.id).put("by", v) } }
                        "least" -> NumberBox(rule.optInt("least", 6000).toString(), "At least this many steps") { v -> v.toIntOrNull()?.let { n -> change { getJSONObject("life").getJSONObject(r.id).put("least", n) } } }
                        "over" -> NumberBox(rule.optInt("over", 10).toString(), "More than this % over your target") { v -> v.toIntOrNull()?.let { n -> change { getJSONObject("life").getJSONObject(r.id).put("over", n) } } }
                        "hours" -> NumberBox(rule.optDouble("hours", 7.0).let { if (it % 1.0 == 0.0) it.toInt().toString() else it.toString() }, "At least this many hours asleep") { v -> v.replace(',', '.').toDoubleOrNull()?.let { n -> change { getJSONObject("life").getJSONObject(r.id).put("hours", n) } } }
                    }
                    if (r.id == "calories") Text("Eating too little never costs you anything.", style = Lifer.type.caption, color = c.muted)
                }
            }
        }
        if (setup.openGames.isNotEmpty()) ToggleRow("Use these for ${setup.openGames} too", "From now; what already happened stays as it was.", forOpen) { forOpen = it }
        PrimaryButton("Save", { actions.setRules(rules, forOpen) }, modifier = Modifier.fillMaxWidth())
    }
}

@Composable
private fun key(version: Int, content: @Composable () -> Unit) = androidx.compose.runtime.key(version) { content() }

@Composable
private fun ToggleRow(title: String, detail: String?, on: Boolean, onChange: (Boolean) -> Unit) {
    val c = Lifer.colors
    Row(verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(title, style = Lifer.type.subhead, color = c.label)
            detail?.let { Text(it, style = Lifer.type.caption, color = c.muted) }
        }
        Spacer(Modifier.width(8.dp))
        Switch(on, onChange, colors = SwitchDefaults.colors(checkedTrackColor = c.green, checkedThumbColor = Color.White, checkedBorderColor = c.green))
    }
}

@Composable
internal fun TimeField(value: String, label: String, modifier: Modifier, onDone: (String) -> Unit) {
    var text by remember(value) { mutableStateOf(value) }
    OutlinedTextField(
        value = text,
        onValueChange = { v ->
            text = v.take(5)
            if (Regex("^([01]?\\d|2[0-3]):[0-5]\\d$").matches(text)) onDone(text.padStart(5, '0'))
        },
        label = { Text(label) },
        singleLine = true,
        modifier = modifier,
        shape = RoundedCornerShape(12.dp),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
        supportingText = { Text("Like 09:00") },
        colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = Lifer.colors.accent, focusedLabelColor = Lifer.colors.accent, cursorColor = Lifer.colors.accent),
    )
}

@Composable
private fun NumberBox(value: String, label: String, onChange: (String) -> Unit) {
    var text by remember(value) { mutableStateOf(value) }
    OutlinedTextField(
        value = text,
        onValueChange = { v ->
            text = v.take(7)
            onChange(text)
        },
        label = { Text(label) },
        singleLine = true,
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(12.dp),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
        colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = Lifer.colors.accent, focusedLabelColor = Lifer.colors.accent, cursorColor = Lifer.colors.accent),
    )
}

@Composable
private fun LevelSheet(setup: GSetup, tab: GamesTab, open: Boolean, actions: GamesActions) {
    val c = Lifer.colors
    var level by remember { mutableStateOf(setup.level) }
    var forOpen by remember { mutableStateOf(open) }
    Sheet({ actions.sheet(null) }) {
        Text("How hard", style = Lifer.type.headline, color = c.label)
        Text("Said as how much you can slip up. A win pays each level’s share by how long it was played at it.", style = Lifer.type.footnote, color = c.muted)
        setup.levels.forEach { l ->
            val on = l.id == level
            Column(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(14.dp))
                    .background(if (on) c.accent.copy(alpha = if (c.dark) 0.22f else 0.12f) else c.fill)
                    .border(BorderStroke(1.dp, if (on) c.accent else Color.Transparent), RoundedCornerShape(14.dp))
                    .clickable(role = Role.RadioButton) { level = l.id }
                    .padding(12.dp),
            ) {
                Text(l.label, style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = c.label)
                Text(when (tab) { GamesTab.Raid -> l.raid; GamesTab.Race -> l.race }, style = Lifer.type.footnote, color = c.secondary)
            }
        }
        if (open) ToggleRow("From now in the game on", if (tab == GamesTab.Raid) "The boss keeps its share of health." else "Your ghost changes pace from now.", forOpen) { forOpen = it }
        Text("Games together keep the level each of you joined with.", style = Lifer.type.caption, color = c.muted)
        PrimaryButton("Use it", { actions.setLevel(level, forOpen && open) }, modifier = Modifier.fillMaxWidth())
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TogetherSheet(form: GTogetherForm, actions: GamesActions) {
    val c = Lifer.colors
    val chosen = remember { mutableStateListOf<String>() }
    var length by remember { mutableStateOf(form.lengths.firstOrNull()?.first ?: "day") }
    var open by remember { mutableStateOf(false) }
    Sheet({ actions.sheet(null) }) {
        Text(if (form.kind == "raid") "Raid together" else "Race together", style = Lifer.type.headline, color = c.label)
        Text(form.says, style = Lifer.type.footnote, color = c.secondary)
        Text("Who to play with", style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = c.label)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            form.people.forEach { p ->
                val on = p.id in chosen
                Row(
                    Modifier
                        .clip(CircleShape)
                        .background(if (on) c.accent.copy(alpha = if (c.dark) 0.3f else 0.16f) else c.fill)
                        .border(BorderStroke(1.dp, if (on) c.accent else Color.Transparent), CircleShape)
                        .clickable(enabled = on || chosen.size < 3, role = Role.Checkbox) { if (on) chosen.remove(p.id) else chosen.add(p.id) }
                        .padding(start = 4.dp, end = 14.dp, top = 4.dp, bottom = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    PersonDot(p.avatar, 26.dp)
                    Spacer(Modifier.width(8.dp))
                    Text(p.name, style = Lifer.type.footnote, fontWeight = if (on) FontWeight.SemiBold else FontWeight.Medium, color = c.label)
                }
            }
        }
        if (form.kind == "race") {
            Text("How long", style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = c.label)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                form.lengths.forEach { (id, label) -> ChoiceChip(label, length == id, { length = id }) }
            }
            Text("How it’s counted", style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = c.label)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                ChoiceChip("Fair: each at their own pace", !open, { open = false })
                ChoiceChip("Open: raw XP", open, { open = true })
            }
        }
        Text(form.pays, style = Lifer.type.footnote, color = c.muted)
        PrimaryButton("Invite and set it up", { actions.setUpTogether(form.kind, chosen.toList(), length, open) }, enabled = chosen.isNotEmpty(), icon = LucideIcons.UserPlus, modifier = Modifier.fillMaxWidth())
    }
}

// ---- Today's card ----------------------------------------------------------------------------------------------

/** What Today shows of the games: a line a game that's on; tapping opens it. */
@Composable
fun GamesGlanceCard(glance: app.liferos.relay.GamesGlance, onOpen: (String) -> Unit) {
    val c = Lifer.colors
    LiferCard(onClick = { onOpen(glance.lines.first().tab) }) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconTile(LucideIcons.Swords, c.spirit)
            Spacer(Modifier.width(10.dp))
            Text("Your games", style = Lifer.type.headline, color = c.label, modifier = Modifier.weight(1f))
            Icon(LucideIcons.ChevronRight, null, tint = c.muted, modifier = Modifier.size(18.dp))
        }
        glance.lines.forEach { l ->
            Row(Modifier.clip(RoundedCornerShape(10.dp)).clickable(role = Role.Button) { onOpen(l.tab) }.padding(vertical = 2.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(8.dp).clip(CircleShape).background(when (l.tone) { "good" -> c.green; "hurt" -> c.red; else -> c.accent }))
                Spacer(Modifier.width(10.dp))
                Column(Modifier.weight(1f)) {
                    Text(l.title, style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = c.label)
                    Text(l.text, style = Lifer.type.footnote, color = c.muted)
                }
            }
        }
    }
}
