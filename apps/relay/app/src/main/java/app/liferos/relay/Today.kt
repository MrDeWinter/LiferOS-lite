package app.liferos.relay

import androidx.compose.ui.graphics.Color
import org.json.JSONObject

/**
 * Today as LiferOS on the computer tells it (src/lib/companion/answers.ts, TodayAnswer): who you are, your level
 * and today's XP, today's habits, and a focus session running there. Kept on the phone as LiferOS last said it, so
 * LiferCompanion opens on it at once and shows it away from LiferOS, marked with when it was.
 */
data class Today(
    val person: TodayPerson,
    /** The person's today on the computer (YYYY-MM-DD). */
    val day: String,
    /** Null when the phone may not open the Temple, or it wasn't ready on the computer. */
    val temple: TempleToday?,
    val templeProblem: String?,
    val focus: FocusNow?,
    /** When LiferOS said it (this phone's clock). */
    val fetchedAt: Long,
    /** For the bell: notifications not read yet, and requests waiting for an answer; null when the phone may not see them. */
    val notices: NoticeCount? = null,
    /** Health from this phone at a glance (Energy, steps, last night), when it sends any. */
    val body: BodyGlance? = null,
    /** The routine up next and whether a workout was done today, when the person has a plan. */
    val training: TrainingGlance? = null,
    /** Today's food against the targets (the food log, Stage 5). */
    val food: FoodGlance? = null,
    /** The Academy's games that are on, a line each. */
    val games: GamesGlance? = null,
)

data class TrainingGlance(val nextId: String?, val nextTitle: String?, val doneToday: Boolean)

data class NoticeCount(val unread: Int, val waiting: Int)

data class BodyGlance(val energy: Int?, val label: String, val steps: Long?, val stepsNormal: Long?, val asleepMin: Int?)

/** `pictureId`: their photo's fingerprint ('' for none), kept on the phone by Pictures.kt. */
data class TodayPerson(val name: String, val avatar: String, val color: Color, val colorDark: Color, val pictureId: String = "")

data class Level(val level: Int, val into: Int, val need: Int) {
    val share: Float get() = if (need > 0) into.toFloat() / need else 0f
}

data class AttributeToday(val key: String, val label: String, val level: Level, val xpToday: Int)

data class HabitToday(val id: String, val title: String, val done: Boolean, val streak: Int, val attribute: String)

data class TempleToday(val character: Level, val xpToday: Int, val streak: Int, val attributes: List<AttributeToday>, val habits: List<HabitToday>)

data class FocusNow(val kind: String, val minutes: Int?, val elapsedMs: Long, val remainingMs: Long?, val paused: Boolean)

private fun color(text: String?, fallback: Long): Color = runCatching { Color(android.graphics.Color.parseColor(text)) }.getOrDefault(Color(fallback))

private fun levelOf(json: JSONObject?): Level = Level(json?.optInt("level", 1) ?: 1, json?.optInt("into") ?: 0, json?.optInt("need", 1) ?: 1)

/** Reads LiferOS's answer; anything missing reads as nothing (an older or newer LiferOS on the computer). */
fun todayOf(json: JSONObject, fetchedAt: Long): Today {
    val person = json.optJSONObject("person") ?: JSONObject()
    val temple = json.optJSONObject("temple")?.let { t ->
        val attributes = t.optJSONArray("attributes")
        val habits = t.optJSONArray("habits")
        TempleToday(
            character = levelOf(t.optJSONObject("character")),
            xpToday = t.optInt("xpToday"),
            streak = t.optInt("streak"),
            attributes = List(attributes?.length() ?: 0) { i ->
                val a = attributes!!.getJSONObject(i)
                AttributeToday(a.optString("key"), a.optString("label"), Level(a.optInt("level", 1), a.optInt("into"), a.optInt("need", 1)), a.optInt("xpToday"))
            },
            habits = List(habits?.length() ?: 0) { i ->
                val h = habits!!.getJSONObject(i)
                HabitToday(h.optString("id"), h.optString("title"), h.optBoolean("done"), h.optInt("streak"), h.optString("attribute"))
            },
        )
    }
    val focus = json.optJSONObject("focus")?.let { f ->
        FocusNow(
            kind = f.optString("kind", "work"),
            minutes = if (f.isNull("minutes")) null else f.optInt("minutes"),
            elapsedMs = f.optLong("elapsedMs"),
            remainingMs = if (f.isNull("remainingMs")) null else f.optLong("remainingMs"),
            paused = f.optBoolean("paused"),
        )
    }
    return Today(
        person = TodayPerson(person.optString("name"), person.optString("avatar"), color(person.optString("color"), 0xFF7D7AFF), color(person.optString("colorDark"), 0xFF4B49C7), person.optString("pictureId")),
        day = json.optString("day"),
        temple = temple,
        templeProblem = json.optString("templeProblem").takeIf { it.isNotBlank() },
        focus = focus,
        fetchedAt = fetchedAt,
        notices = json.optJSONObject("notices")?.let { NoticeCount(it.optInt("unread"), it.optInt("waiting")) },
        body = json.optJSONObject("body")?.let { b ->
            BodyGlance(
                if (b.isNull("energy") || !b.has("energy")) null else b.optInt("energy"),
                b.optString("label"),
                if (b.has("steps")) b.optLong("steps") else null,
                if (b.has("stepsNormal")) b.optLong("stepsNormal") else null,
                if (b.has("asleepMin")) b.optInt("asleepMin") else null,
            )
        },
        food = foodGlanceOf(json.optJSONObject("food")),
        games = gamesGlanceOf(json.optJSONObject("games")),
        training = json.optJSONObject("training")?.let { t ->
            val next = t.optJSONObject("next")
            TrainingGlance(next?.optString("id")?.takeIf { it.isNotBlank() }, next?.optString("title")?.takeIf { it.isNotBlank() }, t.optBoolean("doneToday"))
        },
    )
}

/** What's off with reaching LiferOS, in plain words, and what kind of off it is. */
data class Trouble(val text: String, val kind: Kind) {
    enum class Kind {
        /** The phone can't reach the computer (another network without Tailscale, or the computer is off). */
        Unreachable,
        /** The computer answered, but no LiferOS window is open there. */
        Closed,
        /** Turned off for this phone in LiferOS. */
        Off,
        Other,
    }
}

/** What Today's screen shows: what LiferOS last said, whether it's asking again, and what went wrong. */
data class TodayUi(
    val today: Today? = null,
    val loading: Boolean = false,
    val trouble: Trouble? = null,
    /** A habit being marked right now. */
    val marking: String? = null,
)

/** What the phone part of the screen says (texts and calls, and how the phone reaches LiferOS). */
data class PhoneLine(val title: String, val detail: String, val ok: Boolean)
