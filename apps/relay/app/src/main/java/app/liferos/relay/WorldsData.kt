package app.liferos.relay

import org.json.JSONArray
import org.json.JSONObject

/**
 * Worlds as LiferOS's window answers them (src/lib/companion/worlds.ts): the person's story worlds, a world's card
 * types, cards, maps and stories, one card with its facts and text (Markdown), a map's picture with its pins, and a
 * chapter as Markdown.
 */

data class WorldLine(val id: String, val name: String, val line: String, val hue: String, val mayChange: Boolean, val cards: Int, val maps: Int, val stories: Int, val yours: Boolean)
data class WorldType(val id: String, val name: String, val plural: String, val color: String, val parentId: String?)
data class WorldCardLine(val id: String, val name: String, val typeId: String, val line: String)
/** A floor of a building: a building is one entry in the world's maps, with its floors to go to. */
data class WorldFloor(val id: String, val name: String)
data class WorldMapLine(val id: String, val name: String, val pins: Int, val thumb: String, val floors: List<WorldFloor> = emptyList())
data class WorldChapterLine(val id: String, val head: String, val title: String, val words: Int)
data class WorldStoryLine(val id: String, val name: String, val blurb: String, val chapters: List<WorldChapterLine>)
data class WorldView(val id: String, val name: String, val line: String, val hue: String, val mayChange: Boolean, val types: List<WorldType>, val cards: List<WorldCardLine>, val maps: List<WorldMapLine>, val stories: List<WorldStoryLine>)
data class WorldFact(val label: String, val value: String)
data class WorldRef(val id: String, val name: String)
data class WorldCardView(
    val id: String,
    val name: String,
    val aliases: List<String>,
    val type: String,
    val facts: List<WorldFact>,
    val markdown: String,
    /** A data URL (3:4), or "". */
    val picture: String,
    val partOf: String,
    val inside: List<WorldRef>,
    val mentionedIn: List<WorldRef>,
    val mayChange: Boolean,
)
data class WorldPin(val x: Float, val y: Float, val name: String, val cardId: String?, val mapId: String?)
/** Something inside a placed asset: readers is who a site's readers would see it (shown, blurred, hidden). */
data class WorldThing(val title: String, val kind: String, val text: String, val readers: String, val cardId: String?, val pictureData: String?)
/** A placed asset that holds things, has a link or leads somewhere; a lock only by its hint. */
data class WorldSpot(val x: Float, val y: Float, val name: String, val cardId: String?, val mapId: String?, val url: String?, val locked: Boolean, val hint: String, val things: List<WorldThing>)
data class WorldMapView(val id: String, val name: String, val width: Int, val height: Int, val pins: List<WorldPin>, val pictureType: String, val pictureData: String, val pictureWidth: Int, val pictureHeight: Int, val spots: List<WorldSpot> = emptyList(), val floors: List<WorldFloor> = emptyList())
data class WorldChapterView(val id: String, val title: String, val label: String, val markdown: String, val words: Int)

private fun JSONArray?.objects(): List<JSONObject> = if (this == null) emptyList() else (0 until length()).mapNotNull { optJSONObject(it) }
private fun JSONArray?.strings(): List<String> = if (this == null) emptyList() else (0 until length()).map { optString(it) }.filter { it.isNotEmpty() }
private fun JSONObject.nullable(key: String): String? = if (isNull(key)) null else optString(key).takeIf { it.isNotEmpty() }

fun worldLinesOf(answer: JSONObject): List<WorldLine> = answer.optJSONArray("worlds").objects().map {
    WorldLine(it.optString("id"), it.optString("name"), it.optString("line"), it.optString("hue"), it.optBoolean("mayChange"), it.optInt("cards"), it.optInt("maps"), it.optInt("stories"), it.optBoolean("yours"))
}

fun worldViewOf(answer: JSONObject): WorldView? {
    val w = answer.optJSONObject("world") ?: return null
    return WorldView(
        id = w.optString("id"),
        name = w.optString("name"),
        line = w.optString("line"),
        hue = w.optString("hue"),
        mayChange = w.optBoolean("mayChange"),
        types = answer.optJSONArray("types").objects().map { WorldType(it.optString("id"), it.optString("name"), it.optString("plural"), it.optString("color"), it.nullable("parentId")) },
        cards = answer.optJSONArray("cards").objects().map { WorldCardLine(it.optString("id"), it.optString("name"), it.optString("typeId"), it.optString("line")) },
        maps = answer.optJSONArray("maps").objects().map { WorldMapLine(it.optString("id"), it.optString("name"), it.optInt("pins"), it.optString("thumb"), it.optJSONArray("floors").objects().map { f -> WorldFloor(f.optString("id"), f.optString("name")) }) },
        stories = answer.optJSONArray("stories").objects().map { s ->
            WorldStoryLine(s.optString("id"), s.optString("name"), s.optString("blurb"), s.optJSONArray("chapters").objects().map { WorldChapterLine(it.optString("id"), it.optString("head"), it.optString("title"), it.optInt("words")) })
        },
    )
}

fun worldCardOf(answer: JSONObject): WorldCardView? {
    val c = answer.optJSONObject("card") ?: return null
    val refs = { key: String -> c.optJSONArray(key).objects().map { WorldRef(it.optString("id"), it.optString("name")) } }
    return WorldCardView(
        id = c.optString("id"),
        name = c.optString("name"),
        aliases = c.optJSONArray("aliases").strings(),
        type = c.optString("type"),
        facts = c.optJSONArray("facts").objects().map { WorldFact(it.optString("label"), it.optString("value")) },
        markdown = c.optString("markdown"),
        picture = c.optString("picture"),
        partOf = c.optString("partOf"),
        inside = refs("inside"),
        mentionedIn = refs("mentionedIn"),
        mayChange = answer.optBoolean("mayChange"),
    )
}

fun worldMapOf(answer: JSONObject): WorldMapView? {
    val m = answer.optJSONObject("map") ?: return null
    val p = answer.optJSONObject("picture")
    return WorldMapView(
        id = m.optString("id"),
        name = m.optString("name"),
        width = m.optInt("width"),
        height = m.optInt("height"),
        pins = m.optJSONArray("pins").objects().map { WorldPin(it.optDouble("x").toFloat(), it.optDouble("y").toFloat(), it.optString("name"), it.nullable("cardId"), it.nullable("mapId")) },
        spots = m.optJSONArray("spots").objects().map { s ->
            WorldSpot(
                s.optDouble("x").toFloat(), s.optDouble("y").toFloat(), s.optString("name"), s.nullable("cardId"), s.nullable("mapId"), s.nullable("url"), s.optBoolean("locked"), s.optString("hint"),
                s.optJSONArray("things").objects().map { t -> WorldThing(t.optString("title"), t.optString("kind"), t.optString("text"), t.optString("readers"), t.nullable("cardId"), t.optJSONObject("picture")?.optString("data")?.takeIf { it.isNotEmpty() }) },
            )
        },
        pictureType = p?.optString("type") ?: "",
        pictureData = p?.optString("data") ?: "",
        pictureWidth = p?.optInt("width") ?: 0,
        pictureHeight = p?.optInt("height") ?: 0,
        floors = m.optJSONArray("floors").objects().map { WorldFloor(it.optString("id"), it.optString("name")) },
    )
}

fun worldChapterOf(answer: JSONObject): WorldChapterView? {
    val c = answer.optJSONObject("chapter") ?: return null
    return WorldChapterView(c.optString("id"), c.optString("title"), c.optString("label"), c.optString("markdown"), c.optInt("words"))
}
