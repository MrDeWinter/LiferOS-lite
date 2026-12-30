package app.liferos.relay

import org.json.JSONArray
import org.json.JSONObject

/*
 * The Academy's games as LiferOS on the computer describes them (src/lib/companion/games.ts): each screen as bars,
 * pills, the race's lanes, panels with their words and buttons, and the replay's moments. The
 * phone draws them and sends back the button pressed; the rules stay in LiferOS. Anything missing reads as nothing
 * (an older or newer LiferOS on the computer).
 */

data class GBar(val label: String, val value: Int, val max: Int, val tone: String)

data class GPill(val text: String, val tone: String?, val icon: String?)

data class GConfirm(val title: String, val text: String, val yes: String)

data class GAct(val id: String, val value: String, val label: String, val style: String, val icon: String?, val enabled: Boolean, val why: String?, val confirm: GConfirm?, val sound: String? = null)

/** A piece of gear as a tile: its kind's picture (public/games/gear, packed into the app) over its rarity's glow. */
data class GPieceTile(val kind: String, val glow: String, val rarity: String, val d: Int, val max: Int)

data class GRow(val title: String, val detail: String?, val icon: String?, val act: GAct?, val piece: GPieceTile? = null)

data class GProp(val text: String, val builtIn: Boolean, val reforge: GAct?)

data class GSetBonus(val n: Int, val text: String, val on: Boolean)

data class GSet(val name: String, val worn: Int, val of: Int, val bonuses: List<GSetBonus>)

/** A piece with everything its sheet shows, and the buttons LiferOS offers on it. */
data class GPiece(
    val id: String,
    val kind: String,
    val name: String,
    val rarity: String,
    val glow: String,
    val level: Int,
    val d: Int,
    val max: Int,
    /** "worn" or "nearly broken". */
    val wear: String?,
    val place: String?,
    val needAttr: String,
    val needLabel: String,
    val needLevel: Int,
    val needMet: Boolean,
    val props: List<GProp>,
    val power: String?,
    val set: GSet?,
    val durability: String,
    val found: String?,
    val actions: List<GAct>,
) {
    val tile get() = GPieceTile(kind, glow, rarity, d, max)
}

data class GGearPlace(val place: String, val label: String, val piece: GPiece?)

/** The gear screen (src/lib/companion/gear.ts): the person's figure, what's worn where, the stash and the Found shelf. */
data class GGear(
    val figure: String,
    val pictureId: String,
    val places: List<GGearPlace>,
    val stash: List<GPiece>,
    val found: List<GPiece>,
    val stashSize: Int,
    val foundNote: String,
    val shards: Int,
    val gold: Int,
    val sets: List<GSet>,
    val wornOut: Int,
    val summary: String,
    val empty: String,
    val says: String,
)

data class GPanel(
    val kicker: String?,
    val title: String,
    val picture: String?,
    val body: List<String>,
    val bars: List<GBar>,
    val notes: List<String>,
    val rows: List<GRow>,
    val actions: List<GAct>,
    val beaten: Boolean,
    /** Drawn under the track (something to keep in mind, not what's in front of you now). */
    val below: Boolean = false,
)

data class GLane(val id: String, val name: String, val avatar: String, val person: String, val pos: Double, val label: String, val me: Boolean, val ghost: Boolean)

data class GTrack(val length: Double, val lanes: List<GLane>, val traps: List<Double>)

/** `picture` is the enemy as the moment shows; `pose` the one it lands in (hit, striking). */
data class GFoe(val name: String, val picture: String, val before: Int, val after: Int, val max: Int, val pose: String? = null)

data class GLaneMove(val id: String, val before: Double, val after: Double, val length: Double)

data class GMoment(
    val mark: String,
    val kind: String,
    val side: String,
    val who: String,
    val verb: String,
    val cause: String,
    val amount: String?,
    val critical: Boolean,
    val shake: String?,
    val at: Long,
    val foe: GFoe?,
    val lane: GLaneMove?,
    /** What it sounds like when it lands (GameSounds). */
    val sound: String? = null,
    /** A hit's Temple attribute (drawn with its icon, name and colour) and what it did to the boss ("its weak spot"). */
    val attr: String? = null,
    val note: String? = null,
    /** A piece that dropped (it rises from the beaten boss) or broke. */
    val piece: GDrop? = null,
)

data class GDrop(val kind: String, val glow: String, val rarity: String, val name: String)

data class GLine(val at: Long, val text: String, val tone: String)

data class GScreen(
    val game: String,
    val state: String,
    val title: String,
    val subtitle: String?,
    val bars: List<GBar>,
    val pills: List<GPill>,
    val track: GTrack?,
    val panels: List<GPanel>,
    val log: List<GLine>,
    val replay: List<GMoment>,
    val actions: List<GAct>,
)

data class GInvitation(val room: String, val from: String, val fromId: String, val avatar: String, val title: String, val detail: String, val canJoin: Boolean, val why: String?, val join: String = "together-join", val decline: String = "together-decline")

data class GPerson(val id: String, val name: String, val avatar: String)

data class GTogetherForm(val kind: String, val available: Boolean, val problem: String?, val people: List<GPerson>, val says: String, val pays: String, val lengths: List<Pair<String, String>>)

/** A tab's games: together and alone (either or both), the lobby when there's no game alone, invitations, and setting one up with people. */
data class GTab(val together: GScreen?, val alone: GScreen?, val lobby: GScreen?, val invitations: List<GInvitation>, val form: GTogetherForm?)

data class GLevel(val id: String, val label: String, val says: String, val raid: String, val race: String)

data class GChoice(val id: String, val label: String)

data class GAttribute(val key: String, val label: String, val subs: List<GChoice>)

data class GLifeRule(val id: String, val label: String, val group: String, val needs: String?)

data class GPreset(val id: String, val label: String, val says: String, val rules: JSONObject)

data class GSetup(
    val powerName: String,
    val powerSays: String,
    val power: JSONObject,
    val rulesSummary: String,
    val rules: JSONObject,
    val level: String,
    val levels: List<GLevel>,
    val openGames: String,
    val kinds: List<GChoice>,
    val attributes: List<GAttribute>,
    val boards: List<GChoice>,
    val mix: List<GChoice>,
    val lifeRules: List<GLifeRule>,
    val presets: List<GPreset>,
    val sizes: List<GChoice>,
    val preset: String?,
)

data class GSuggestion(val by: String, val why: String, val summary: String, val forOpen: Boolean)

data class GBest(val game: String, val how: String, val score: String, val won: Boolean)

data class GTabMark(val on: Boolean, val news: Boolean)

data class GamesHome(
    val gold: Int,
    val music: String,
    val suggestion: GSuggestion?,
    val setup: GSetup?,
    val best: List<GBest>,
    val raid: GTab,
    val race: GTab,
    val marks: Map<String, GTabMark>,
    /** What LiferOS said about the button pressed (when it couldn't do it, in its own words). */
    val said: String?,
    /** The gear screen (an older LiferOS on the computer sends none). */
    val gear: GGear? = null,
)

// ---- Reading --------------------------------------------------------------------------------------------------

private fun JSONObject.str(key: String): String? = if (has(key) && !isNull(key)) optString(key).takeIf { it.isNotEmpty() } else null

private fun <T> JSONArray?.mapObjects(f: (JSONObject) -> T): List<T> = if (this == null) emptyList() else List(length()) { optJSONObject(it) }.filterNotNull().map(f)

private fun JSONArray?.strings(): List<String> = if (this == null) emptyList() else List(length()) { optString(it) }.filter { it.isNotEmpty() }

private fun barOf(j: JSONObject) = GBar(j.optString("label"), j.optInt("value"), j.optInt("max", 1).coerceAtLeast(1), j.optString("tone", "enemy"))

fun actOf(j: JSONObject) = GAct(
    id = j.optString("id"),
    value = j.optString("value"),
    label = j.optString("label"),
    style = j.optString("style", "secondary"),
    icon = j.str("icon"),
    enabled = j.optBoolean("enabled", true),
    why = j.str("why"),
    confirm = j.optJSONObject("confirm")?.let { GConfirm(it.optString("title"), it.optString("text"), it.optString("yes", "OK")) },
    sound = j.str("sound"),
)

private fun tileOf(j: JSONObject) = GPieceTile(j.optString("kind"), j.optString("glow", "common"), j.optString("rarity"), j.optInt("d"), j.optInt("max", 1).coerceAtLeast(1))

private fun rowOf(j: JSONObject) = GRow(j.optString("title"), j.str("detail"), j.str("icon"), j.optJSONObject("act")?.let(::actOf), j.optJSONObject("piece")?.let(::tileOf))

private fun gearSetOf(j: JSONObject) = GSet(j.optString("name"), j.optInt("worn"), j.optInt("of"), j.optJSONArray("bonuses").mapObjects { b -> GSetBonus(b.optInt("n"), b.optString("text"), b.optBoolean("on")) })

private fun pieceOf(j: JSONObject): GPiece {
    val need = j.optJSONObject("need") ?: JSONObject()
    return GPiece(
        id = j.optString("id"),
        kind = j.optString("kind"),
        name = j.optString("name"),
        rarity = j.optString("rarity"),
        glow = j.optString("glow", "common"),
        level = j.optInt("level"),
        d = j.optInt("d"),
        max = j.optInt("max", 1).coerceAtLeast(1),
        wear = j.str("wear"),
        place = j.str("place"),
        needAttr = need.optString("attr"),
        needLabel = need.optString("label"),
        needLevel = need.optInt("level"),
        needMet = need.optBoolean("met", true),
        props = j.optJSONArray("props").mapObjects { p -> GProp(p.optString("text"), p.optBoolean("builtIn"), p.optJSONObject("reforge")?.let(::actOf)) },
        power = j.str("power"),
        set = j.optJSONObject("set")?.let(::gearSetOf),
        durability = j.optString("durability"),
        found = j.str("found"),
        actions = j.optJSONArray("actions").mapObjects(::actOf),
    )
}

private fun gearOf(j: JSONObject?): GGear? = j?.let { g ->
    GGear(
        figure = g.optString("figure", "male"),
        pictureId = g.optString("pictureId"),
        places = g.optJSONArray("places").mapObjects { p -> GGearPlace(p.optString("place"), p.optString("label"), p.optJSONObject("piece")?.let(::pieceOf)) },
        stash = g.optJSONArray("stash").mapObjects(::pieceOf),
        found = g.optJSONArray("found").mapObjects(::pieceOf),
        stashSize = g.optInt("stashSize", 40),
        foundNote = g.optString("foundNote"),
        shards = g.optInt("shards"),
        gold = g.optInt("gold"),
        sets = g.optJSONArray("sets").mapObjects(::gearSetOf),
        wornOut = g.optInt("wornOut"),
        summary = g.optString("summary"),
        empty = g.optString("empty"),
        says = g.optString("says"),
    )
}

private fun panelOf(j: JSONObject) = GPanel(
    kicker = j.str("kicker"),
    title = j.optString("title"),
    picture = j.str("picture"),
    body = j.optJSONArray("body").strings(),
    bars = j.optJSONArray("bars").mapObjects(::barOf),
    notes = j.optJSONArray("notes").strings(),
    rows = j.optJSONArray("rows").mapObjects(::rowOf),
    actions = j.optJSONArray("actions").mapObjects(::actOf),
    beaten = j.optBoolean("beaten"),
    below = j.optBoolean("below"),
)

private fun pair(a: JSONArray?): Pair<Int, Int>? = if (a == null || a.length() < 2) null else a.optInt(0) to a.optInt(1)

private fun momentOf(j: JSONObject) = GMoment(
    mark = j.optString("mark"),
    kind = j.optString("kind"),
    side = j.optString("side", "both"),
    who = j.optString("who"),
    verb = j.optString("verb"),
    cause = j.optString("cause"),
    amount = j.str("amount"),
    critical = j.optBoolean("critical"),
    shake = j.str("shake"),
    at = j.optLong("at"),
    foe = j.optJSONObject("foe")?.let { f -> val hp = pair(f.optJSONArray("hp")) ?: (0 to 0); GFoe(f.optString("name"), f.optString("picture"), hp.first, hp.second, f.optInt("max", 1).coerceAtLeast(1), f.str("pose")) },
    lane = j.optJSONObject("lane")?.let { GLaneMove(it.optString("id"), it.optDouble("before", 0.0), it.optDouble("after", 0.0), it.optDouble("length", 1.0).coerceAtLeast(1.0)) },
    sound = j.str("sound"),
    attr = j.str("attr"),
    note = j.str("note"),
    piece = j.optJSONObject("piece")?.let { GDrop(it.optString("kind"), it.optString("glow", "common"), it.optString("rarity"), it.optString("name")) },
)

fun screenOf(j: JSONObject?): GScreen? = j?.let {
    GScreen(
        game = it.optString("game"),
        state = it.optString("state", "lobby"),
        title = it.optString("title"),
        subtitle = it.str("subtitle"),
        bars = it.optJSONArray("bars").mapObjects(::barOf),
        pills = it.optJSONArray("pills").mapObjects { p -> GPill(p.optString("text"), p.str("tone"), p.str("icon")) },
        track = it.optJSONObject("track")?.let { t ->
            val traps = t.optJSONArray("traps")
            GTrack(
                t.optDouble("length", 1.0).coerceAtLeast(1.0),
                t.optJSONArray("lanes").mapObjects { l -> GLane(l.optString("id"), l.optString("name"), l.optString("avatar"), l.optString("person"), l.optDouble("pos", 0.0), l.optString("label"), l.optBoolean("me"), l.optBoolean("ghost")) },
                if (traps == null) emptyList() else List(traps.length()) { i -> traps.optDouble(i) },
            )
        },
        panels = it.optJSONArray("panels").mapObjects(::panelOf),
        log = it.optJSONArray("log").mapObjects { l -> GLine(l.optLong("at"), l.optString("text"), l.optString("tone", "info")) },
        replay = it.optJSONArray("replay").mapObjects(::momentOf),
        actions = it.optJSONArray("actions").mapObjects(::actOf),
    )
}

private fun tabOf(j: JSONObject?): GTab = GTab(
    together = screenOf(j?.optJSONObject("together")),
    alone = screenOf(j?.optJSONObject("alone")),
    lobby = screenOf(j?.optJSONObject("lobby")),
    invitations = j?.optJSONArray("invitations").mapObjects { i -> GInvitation(i.optString("room"), i.optString("from"), i.optString("fromId"), i.optString("avatar"), i.optString("title"), i.optString("detail"), i.optBoolean("canJoin", true), i.str("why")) },
    form = j?.optJSONObject("form")?.let { f ->
        GTogetherForm(
            f.optString("kind"),
            f.optBoolean("available"),
            f.str("problem"),
            f.optJSONArray("people").mapObjects { p -> GPerson(p.optString("id"), p.optString("name"), p.optString("avatar")) },
            f.optString("says"),
            f.optString("pays"),
            f.optJSONArray("lengths").mapObjects { l -> l.optString("id") to l.optString("label") },
        )
    },
)

private fun setupOf(j: JSONObject?): GSetup? = j?.let { s ->
    val power = s.optJSONObject("power") ?: JSONObject()
    val rules = s.optJSONObject("rules") ?: JSONObject()
    val choices = s.optJSONObject("choices") ?: JSONObject()
    GSetup(
        powerName = power.optString("name"),
        powerSays = power.optString("says"),
        power = power.optJSONObject("raw") ?: JSONObject().put("kind", "everything"),
        rulesSummary = rules.optString("summary"),
        rules = rules.optJSONObject("raw") ?: JSONObject(),
        level = s.optString("level", "normal"),
        levels = s.optJSONArray("levels").mapObjects { l -> GLevel(l.optString("id"), l.optString("label"), l.optString("says"), l.optString("raid"), l.optString("race")) },
        openGames = s.optString("openGames"),
        kinds = choices.optJSONArray("kinds").mapObjects { k -> GChoice(k.optString("kind"), k.optString("label")) },
        attributes = choices.optJSONArray("attributes").mapObjects { a -> GAttribute(a.optString("key"), a.optString("label"), a.optJSONArray("subs").mapObjects { x -> GChoice(x.optString("key"), x.optString("label")) }) },
        boards = choices.optJSONArray("boards").mapObjects { b -> GChoice(b.optString("id"), b.optString("name")) },
        mix = choices.optJSONArray("mix").mapObjects { m -> GChoice(m.optString("kind"), m.optString("label")) },
        lifeRules = s.optJSONArray("lifeRules").mapObjects { r -> GLifeRule(r.optString("id"), r.optString("label"), r.optString("group"), r.str("needs")) },
        presets = s.optJSONArray("presets").mapObjects { p -> GPreset(p.optString("id"), p.optString("label"), p.optString("says"), p.optJSONObject("rules") ?: JSONObject()) },
        sizes = s.optJSONArray("sizes").mapObjects { z -> GChoice(z.optString("value"), z.optString("label")) },
        preset = s.str("preset"),
    )
}

fun gamesHomeOf(j: JSONObject): GamesHome {
    val tabs = j.optJSONObject("tabs")
    return GamesHome(
        gold = j.optInt("gold"),
        music = j.optString("music", "The music plays on the computer and the website."),
        suggestion = j.optJSONObject("suggestion")?.let { GSuggestion(it.optString("by"), it.optString("why"), it.optString("summary"), it.optBoolean("forOpen")) },
        setup = setupOf(j.optJSONObject("setup")),
        best = j.optJSONArray("best").mapObjects { b -> GBest(b.optString("game"), b.optString("how"), b.optString("score"), b.optBoolean("won")) },
        raid = tabOf(j.optJSONObject("raid")),
        race = tabOf(j.optJSONObject("race")),
        marks = listOf("raid", "race").associateWith { k -> tabs?.optJSONObject(k).let { m -> GTabMark(m?.optBoolean("on") == true, m?.optBoolean("news") == true) } },
        said = j.str("said"),
        gear = gearOf(j.optJSONObject("gear")),
    )
}

/** What Today shows of the games (a line a game that's on). */
data class GamesGlance(val lines: List<GlanceLine>)

data class GlanceLine(val tab: String, val title: String, val text: String, val tone: String)

fun gamesGlanceOf(j: JSONObject?): GamesGlance? = j?.optJSONArray("lines").mapObjects { l -> GlanceLine(l.optString("tab", "raid"), l.optString("title"), l.optString("text"), l.optString("tone", "info")) }.takeIf { it.isNotEmpty() }?.let(::GamesGlance)
