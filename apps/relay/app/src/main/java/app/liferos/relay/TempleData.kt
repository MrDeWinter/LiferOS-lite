package app.liferos.relay

import org.json.JSONArray
import org.json.JSONObject

/**
 * The Temple as LiferOS on the computer tells it (src/lib/companion/temple.ts: TempleView and JournalView): the
 * Overview's levels, attributes and their parts, habits, things to avoid, quests, goals, the latest XP and the
 * person's saved rituals; and one journal day with its morning preview and evening review. Anything missing reads
 * as nothing, so an older or newer LiferOS on the computer never breaks the screen.
 */

data class SubView(val key: String, val label: String, val about: String, val counts: String?, val later: String?, val level: Level)

data class AttributeView(val key: String, val label: String, val about: String, val level: Level, val xpToday: Int, val subs: List<SubView>)

data class HabitView(val id: String, val title: String, val attribute: String, val part: String, val todayDue: Boolean, val todayDone: Boolean, val yesterdayDue: Boolean, val yesterdayDone: Boolean, val streak: Int, val best: Int)

/** A thing to avoid; a day is 'c' (clean), 's' (slipped) or '.' (not said). */
data class ViceView(val id: String, val title: String, val today: Char, val yesterday: Char, val run: Int, val best: Int)

data class QuestView(
    val id: String,
    val title: String,
    val line: String,
    val attribute: String,
    val xp: Int,
    val count: Int,
    val target: Int,
    val unit: String,
    val done: Boolean,
    val late: Boolean,
    /** Claimed by hand (otherwise LiferOS counts it by itself). */
    val claim: Boolean,
    val claimedToday: Boolean,
    val due: String?,
    val goalId: String?,
    /** Suggested by an agent and waiting for the person's Accept or Not now (nothing counts until then). */
    val suggestedBy: String? = null,
    val why: String? = null,
    /** none, week or month: a one-off quest that's done goes under Done, a repeating one stays to do. */
    val repeat: String = "none",
) {
    /** Under Done (as the computer's Quests file it): a one-off quest that's finished. */
    val behind: Boolean get() = done && repeat == "none"
}

data class StepView(val id: String, val text: String, val done: Boolean)

/** `target`: what reaches it by itself from a workout, with the closest so far ("Squat 100 kg × 5 · Best so far: 90 kg × 5"). */
data class GoalView(val id: String, val title: String, val why: String, val by: String?, val daysLeft: Int?, val attribute: String, val status: String, val share: Float, val steps: List<StepView>, val quests: List<String>, val target: String? = null)

/** `time`: "14:32", "by 14:32" for a running total, or empty, as LiferOS writes it (entryTime.ts). */
data class LatestView(val key: String, val label: String, val day: String, val at: String, val xp: Int, val attribute: String?, val time: String = "")

/** A ritual the person keeps on the computer, to start in one go. */
data class RitualPreset(val id: String, val title: String, val style: String, val minutes: Int, val pattern: String, val interval: Int)

data class TempleData(
    val day: String,
    val character: Level,
    val xpToday: Int,
    val xpWeek: Int,
    val streak: Int,
    val questsDone30: Int,
    val attributes: List<AttributeView>,
    val habits: List<HabitView>,
    val vices: List<ViceView>,
    val quests: List<QuestView>,
    val goals: List<GoalView>,
    val latest: List<LatestView>,
    val rituals: List<RitualPreset>,
    val journalWritten: Boolean,
    val journalMorning: Boolean,
    val journalEvening: Boolean,
    val journalWords: Int,
    val fetchedAt: Long,
)

data class Morning(val focus: String, val tasks: List<String>, val feel: String)

data class Evening(val done: List<Boolean>, val wins: String, val misses: String, val grateful: String, val mood: Int)

data class RecentDay(val day: String, val written: Boolean, val morning: Boolean, val evening: Boolean)

data class JournalData(
    val day: String,
    val today: String,
    val text: String,
    /** What a save says it started from (LiferOS writes over the page only if nothing changed it since). */
    val updatedAt: String,
    val morning: Morning?,
    val evening: Evening?,
    val wordsToday: Int,
    val recent: List<RecentDay>,
    val prompts: List<String>,
    val maxChars: Int,
    /** What's on that day in the person's calendars (the computer reads them), for the preview and review. */
    val calendar: List<DayEvent> = emptyList(),
    /** That day's workouts recorded in LiferOS, for the evening review. */
    val training: List<DayTraining> = emptyList(),
)

data class DayEvent(val time: String, val title: String)

data class DayTraining(val title: String, val minutes: Int, val sets: Int, val exercises: String, val bests: List<String>)

private fun JSONObject.str(name: String): String = if (isNull(name)) "" else optString(name)
private fun JSONObject.strOrNull(name: String): String? = if (!has(name) || isNull(name)) null else optString(name).takeIf { it.isNotEmpty() }
private inline fun <T> JSONArray?.each(read: (JSONObject) -> T): List<T> = if (this == null) emptyList() else List(length()) { i -> optJSONObject(i)?.let(read) }.filterNotNull()
private fun JSONArray?.strings(): List<String> = if (this == null) emptyList() else List(length()) { optString(it) }
private fun level(json: JSONObject): Level = Level(json.optInt("level", 1), json.optInt("into"), json.optInt("need", 1))
private fun mark(text: String): Char = text.firstOrNull()?.takeIf { it == 'c' || it == 's' } ?: '.'

fun templeOf(json: JSONObject, fetchedAt: Long): TempleData {
    val journal = json.optJSONObject("journal") ?: JSONObject()
    return TempleData(
        day = json.str("day"),
        character = level(json.optJSONObject("character") ?: JSONObject()),
        xpToday = json.optInt("xpToday"),
        xpWeek = json.optInt("xpWeek"),
        streak = json.optInt("streak"),
        questsDone30 = json.optInt("questsDone30"),
        attributes = json.optJSONArray("attributes").each { a ->
            AttributeView(a.str("key"), a.str("label"), a.str("about"), level(a), a.optInt("xpToday"), a.optJSONArray("subs").each { s -> SubView(s.str("key"), s.str("label"), s.str("about"), s.strOrNull("counts"), s.strOrNull("later"), level(s)) })
        },
        habits = json.optJSONArray("habits").each { h ->
            val today = h.optJSONObject("today") ?: JSONObject()
            val yesterday = h.optJSONObject("yesterday") ?: JSONObject()
            HabitView(h.str("id"), h.str("title"), h.str("attribute"), h.str("part"), today.optBoolean("due"), today.optBoolean("done"), yesterday.optBoolean("due"), yesterday.optBoolean("done"), h.optInt("streak"), h.optInt("best"))
        },
        vices = json.optJSONArray("vices").each { v -> ViceView(v.str("id"), v.str("title"), mark(v.str("today")), mark(v.str("yesterday")), v.optInt("run"), v.optInt("best")) },
        quests = json.optJSONArray("quests").each { q ->
            QuestView(q.str("id"), q.str("title"), q.str("line"), q.str("attribute"), q.optInt("xp"), q.optInt("count"), q.optInt("target", 1), q.str("unit"), q.optBoolean("done"), q.optBoolean("late"), q.optBoolean("claim"), q.optBoolean("claimedToday"), q.strOrNull("due"), q.strOrNull("goalId"),
                q.optJSONObject("suggested")?.strOrNull("by"), q.optJSONObject("suggested")?.strOrNull("why"), q.strOrNull("repeat") ?: repeatFromLine(q.str("line")))
        },
        goals = json.optJSONArray("goals").each { g ->
            GoalView(
                g.str("id"), g.str("title"), g.str("why"), g.strOrNull("by"), if (g.isNull("daysLeft") || !g.has("daysLeft")) null else g.optInt("daysLeft"),
                g.str("attribute"), g.optString("status", "active"), g.optDouble("share", 0.0).toFloat(),
                g.optJSONArray("steps").each { s -> StepView(s.str("id"), s.str("text"), s.optBoolean("done")) }, g.optJSONArray("quests").strings(),
                g.strOrNull("target"),
            )
        },
        latest = json.optJSONArray("latest").each { l -> LatestView(l.str("key"), l.str("label"), l.str("day"), l.str("at"), l.optInt("xp"), l.strOrNull("attribute"), l.str("time")) },
        rituals = json.optJSONArray("rituals").each { r -> RitualPreset(r.str("id"), r.str("title"), r.optString("style", "meditation"), r.optInt("minutes", 10), r.optString("pattern", "none"), r.optInt("interval")) },
        journalWritten = journal.optBoolean("written"),
        journalMorning = journal.optBoolean("morning"),
        journalEvening = journal.optBoolean("evening"),
        journalWords = journal.optInt("words"),
        fetchedAt = fetchedAt,
    )
}

fun journalOf(json: JSONObject): JournalData {
    val m = json.optJSONObject("morning")
    val e = json.optJSONObject("evening")
    return JournalData(
        day = json.str("day"),
        today = json.str("today"),
        text = json.str("text"),
        updatedAt = json.str("updatedAt"),
        morning = m?.let { Morning(it.str("focus"), it.optJSONArray("tasks").strings(), it.str("feel")) },
        evening = e?.let { o ->
            val done = o.optJSONArray("done")
            Evening(List(done?.length() ?: 0) { done!!.optBoolean(it) }, o.str("wins"), o.str("misses"), o.str("grateful"), o.optInt("mood"))
        },
        wordsToday = json.optInt("wordsToday"),
        recent = json.optJSONArray("recent").each { r -> RecentDay(r.str("day"), r.optBoolean("written"), r.optBoolean("morning"), r.optBoolean("evening")) },
        prompts = json.optJSONArray("prompts").strings(),
        maxChars = json.optInt("maxChars", 20_000),
        calendar = json.optJSONObject("calendar")?.optJSONArray("events").each { ev -> DayEvent(ev.str("when"), ev.str("title")) },
        training = json.optJSONArray("training").each { w -> DayTraining(w.str("title"), w.optInt("minutes"), w.optInt("sets"), w.str("exercises"), w.optJSONArray("bests").strings()) },
    )
}

/**
 * A short fingerprint of a page's text (FNV-1a over its UTF-16 code units, the same as LiferOS's textHash in
 * src/lib/companion/temple.ts): a save says which text it started from, so nothing written on the computer
 * meanwhile is written over.
 */
fun textHash(text: String): String {
    var h = 0x811c9dc5.toInt()
    for (c in text) {
        h = h xor c.code
        h *= 0x01000193
    }
    return (h.toLong() and 0xffffffffL).toString(16)
}

/** Words in a text, as LiferOS counts them (letters or digits, with apostrophes and hyphens inside). */
fun countWords(text: String): Int = Regex("[\\p{L}\\p{N}][\\p{L}\\p{N}'’-]*").findAll(text).count()

/** The ritual timer's choices (ritual.ts on the computer). */
object Rituals {
    val STYLES = listOf("meditation" to "Meditation", "breathwork" to "Breathwork", "stillness" to "Stillness")
    val MINUTES = listOf(5, 10, 15, 20, 30)
    val INTERVALS = listOf(0 to "No bell", 1 to "Every minute", 2 to "Every 2 min", 5 to "Every 5 min", 10 to "Every 10 min")
    val FEELINGS = listOf("calmer" to "Calmer", "same" to "About the same", "tense" to "Still tense")
    const val MIN_MINUTES = 3
    const val XP_PER_MINUTE = 2

    /** A breathing guide's phases: what to do, for how long, and whether the circle grows, shrinks or rests. */
    data class Phase(val say: String, val seconds: Double, val move: Char)

    val PATTERNS: Map<String, Pair<String, List<Phase>>> = linkedMapOf(
        "none" to ("No breathing guide" to emptyList()),
        "box" to ("Box breathing (4 · 4 · 4 · 4)" to listOf(Phase("Breathe in", 4.0, 'i'), Phase("Hold", 4.0, 'h'), Phase("Breathe out", 4.0, 'o'), Phase("Hold", 4.0, 'h'))),
        "relax" to ("Relaxing breath (4 · 7 · 8)" to listOf(Phase("Breathe in", 4.0, 'i'), Phase("Hold", 7.0, 'h'), Phase("Breathe out slowly", 8.0, 'o'))),
        "calm" to ("Calm breathing (5 · 5)" to listOf(Phase("Breathe in", 5.5, 'i'), Phase("Breathe out", 5.5, 'o'))),
    )

    fun styleLabel(style: String) = STYLES.firstOrNull { it.first == style }?.second ?: "Ritual"
}

/** A LiferOS from before quests carried `repeat`: its line starts "Every week" or "Every month" (questLine). */
private fun repeatFromLine(line: String): String = when {
    line.startsWith("Every week") -> "week"
    line.startsWith("Every month") -> "month"
    else -> "none"
}
