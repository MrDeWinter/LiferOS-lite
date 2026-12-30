package app.liferos.relay

import org.json.JSONArray
import org.json.JSONObject

/**
 * Chat as LiferOS on the computer tells it (src/lib/companion/chat.ts): the people in this LiferOS (online only) and
 * the agents in The Business, each with what's new; one conversation's messages; and GIFs to send. Anything missing
 * reads as nothing.
 */

data class ChatPerson(val id: String, val name: String, val avatar: String, val color: String, val colorDark: String, val preview: String, val at: String, val unread: Boolean, val pictureId: String = "")

data class ChatAgentView(val id: String, val name: String, val title: String, val companyId: String, val companyName: String, val waiting: Boolean, val unread: Boolean, val at: String)

data class ChatHome(
    val online: Boolean,
    /** Why there's nobody to chat with (not online, nobody else yet, chat couldn't load). */
    val peopleNote: String?,
    val people: List<ChatPerson>,
    /** "ready", "stopped" (The Business isn't running) or "none" (no Business here). */
    val business: String,
    val agents: List<ChatAgentView>,
    /** A GIPHY key is set on the computer: GIFs can be searched. */
    val gifs: Boolean,
) {
    val unread: Int get() = people.count { it.unread } + agents.count { it.unread }
}

data class Bubble(
    val id: String,
    val mine: Boolean,
    val text: String,
    val at: String,
    /** A GIF from GIPHY or Tenor, drawn with it. */
    val gif: String?,
    /** Said in Odin, or written in the journal. */
    val from: String?,
    val failed: String?,
    val sending: Boolean = false,
)

data class GifView(val id: String, val title: String, val shown: String, val link: String)

private fun JSONObject.str(name: String): String = if (isNull(name)) "" else optString(name)
private fun JSONObject.strOrNull(name: String): String? = if (!has(name) || isNull(name)) null else optString(name).takeIf { it.isNotEmpty() }
private inline fun <T> JSONArray?.each(read: (JSONObject) -> T): List<T> = if (this == null) emptyList() else List(length()) { i -> optJSONObject(i)?.let(read) }.filterNotNull()

fun chatHomeOf(json: JSONObject): ChatHome {
    val people = json.optJSONObject("people") ?: JSONObject()
    val business = json.optJSONObject("business") ?: JSONObject()
    return ChatHome(
        online = people.optBoolean("online"),
        peopleNote = people.strOrNull("note"),
        people = people.optJSONArray("list").each { ChatPerson(it.str("id"), it.str("name"), it.str("avatar"), it.str("color"), it.str("colorDark"), it.str("preview"), it.str("at"), it.optBoolean("unread"), it.str("pictureId")) },
        business = business.optString("state", "none"),
        agents = business.optJSONArray("agents").each { ChatAgentView(it.str("id"), it.str("name"), it.str("title"), it.str("companyId"), it.str("companyName"), it.optBoolean("waiting"), it.optBoolean("unread"), it.str("at")) },
        gifs = json.optBoolean("gifs"),
    )
}

fun bubblesOf(json: JSONObject?): List<Bubble> = json?.optJSONArray("messages").each {
    Bubble(it.str("id"), it.optBoolean("mine"), it.str("text"), it.str("at"), it.strOrNull("gif"), it.strOrNull("from"), it.strOrNull("failed"), it.optBoolean("sending"))
}

fun gifsOf(json: JSONObject?): List<GifView> = json?.optJSONArray("items").each { GifView(it.str("id"), it.str("title"), it.str("shown"), it.str("link")) }
