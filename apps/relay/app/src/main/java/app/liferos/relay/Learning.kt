package app.liferos.relay

import android.app.usage.UsageStatsManager
import android.content.Context
import android.util.Log
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.min

/**
 * Learning apps on the phone (src/lib/temple/learning.ts on the computer): Duolingo, Babbel, Anki and the like count
 * toward Knowledge · Academy by themselves. With the Usage access the person allowed for Reading, LiferCompanion adds
 * up each day's time a learning app was in front (the person's own switches, kept on this phone, else its guess:
 * `LearningApps`) every quarter of an hour from its round with the computer, and when the Temple opens. LiferOS gets
 * only the stretches of time, never which apps; it decides what counts, the same rules as here.
 */
object LearningApps {
    private val KNOWN = setOf(
        // Languages.
        "com.duolingo", "com.babbel.mobile.android.en", "com.busuu.android.enc", "com.memrise.android.memrisecompanion",
        "com.lingodeer", "com.mondly.languages", "com.rosettastone.mobile.CoursePlayer", "com.languagedrops.drops.international",
        "com.pimsleur.unlimited", "com.italki.app", "com.hellotalk", "com.tandem",
        // Flashcards and courses.
        "com.ichi2.anki", "com.quizlet.quizletandroid", "org.khanacademy.android", "org.coursera.android", "org.edx.mobile",
        "com.udemy.android", "org.brilliant.android", "com.sololearn", "com.mimo.android", "com.datacamp",
    )
    private val WORDS = listOf("duolingo", "babbel", "busuu", "memrise", "anki", "lingo")

    fun guess(pkg: String): Boolean = pkg in KNOWN || WORDS.any { pkg.lowercase().contains(it) }
}

/** An app as the Learning sheet lists it: time in front today and this week, and whether it counts. */
data class LearnApp(val pkg: String, val name: String, val todayMs: Long, val weekMs: Long, val learning: Boolean)

/** What the Learning sheet shows. */
data class LearningView(
    val allowed: Boolean,
    /** Today's minutes as LiferOS will count them (the same rules). */
    val minutes: Int,
    /** Apps that count, with time this week. */
    val counted: List<LearnApp>,
    /** Other apps used this week, to switch on. */
    val others: List<LearnApp>,
)

object Learning {
    private const val TAG = "LiferCompanion"
    const val ROUND_MS = 15 * 60_000L
    /** As learning.ts: a stretch counts from a minute, a day from 5 minutes, at most 240. */
    const val STRETCH_MS = 60_000L
    const val DAY_MIN = 5
    const val MAX_MINUTES = 240
    /** How many days back a day may still be sent (today and yesterday are looked at each round). */
    const val DAYS = 7

    fun counts(pkg: String, labels: Map<String, Boolean>): Boolean = labels[pkg] ?: LearningApps.guess(pkg)

    /** A day's start and end, `daysBack` days ago on the phone's clock. */
    fun bounds(daysBack: Int, zone: ZoneId = ZoneId.systemDefault(), now: Long = System.currentTimeMillis()): Pair<Long, Long> {
        val day = LocalDate.ofInstant(Instant.ofEpochMilli(now), zone).minusDays(daysBack.toLong())
        return day.atStartOfDay(zone).toInstant().toEpochMilli() to day.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli()
    }

    fun dayOf(daysBack: Int, zone: ZoneId = ZoneId.systemDefault(), now: Long = System.currentTimeMillis()): String =
        LocalDate.ofInstant(Instant.ofEpochMilli(now), zone).minusDays(daysBack.toLong()).toString()

    /** The stretches a learning app was in front. */
    fun spans(fronts: List<Front>, labels: Map<String, Boolean>): List<Pair<Long, Long>> =
        fronts.filter { counts(it.pkg, labels) }.map { it.start to it.end }

    /** The minutes a day counts (0: under DAY_MIN). */
    fun minutes(spans: List<Pair<Long, Long>>): Int {
        val ms = ReadingRules.stretches(spans).filter { it >= STRETCH_MS }.sum()
        val m = min(MAX_MINUTES.toLong(), ms / 60_000).toInt()
        return if (m >= DAY_MIN) m else 0
    }

    fun xp(minutes: Int) = minutes / ReadingRules.MINUTES_PER_XP

    /** What LiferOS is told for a day: the stretches only. */
    fun record(day: String, spans: List<Pair<Long, Long>>, at: Long): JSONObject =
        JSONObject().put("day", day).put("at", at).put("spans", JSONArray(spans.map { JSONArray().put(it.first).put(it.second) }))

    /**
     * Today's and yesterday's learning, sent when it changed (or kept waiting on the phone). Every ROUND_MS from the
     * connection's round; `force` when the Temple opens or a switch changed. Answers LiferOS's last answer, if any.
     */
    fun round(context: Context, store: Store, force: Boolean = false): JSONObject? {
        val now = System.currentTimeMillis()
        if (!force && now - store.learningSentAt < ROUND_MS) return null
        if (!PhoneUsage.allowed(context)) return null
        store.learningSentAt = now
        val labels = store.learningLabels
        val prints = store.learningPrints
        var answer: JSONObject? = null
        for (back in 1 downTo 0) {
            val (from, to) = bounds(back, now = now)
            val day = dayOf(back, now = now)
            val end = min(to, now)
            val spans = spans(PhoneUsage.fronts(context, from, end), labels)
            val minutes = minutes(spans)
            // Unchanged, or never counted and still nothing: nothing to say.
            if (prints.has(day) && prints.optInt(day) == minutes) continue
            if (!prints.has(day) && minutes == 0) continue
            try {
                Outbox.send(store, "temple", "learning", record(day, spans, end))?.let { answer = it }
                prints.put(day, minutes)
            } catch (e: Forgotten) {
                throw e
            } catch (e: Exception) {
                Log.w(TAG, "Learning time didn't go", e)
            }
        }
        // Days past what may still be sent are forgotten.
        val oldest = dayOf(DAYS, now = now)
        for (key in prints.keys().asSequence().toList()) if (key < oldest) prints.remove(key)
        store.learningPrints = prints
        return answer
    }

    /** The Learning sheet: today's minutes, the apps that count, and other apps used this week. */
    fun view(context: Context, store: Store): LearningView {
        if (!PhoneUsage.allowed(context)) return LearningView(false, 0, emptyList(), emptyList())
        val now = System.currentTimeMillis()
        val labels = store.learningLabels
        val (todayFrom, _) = bounds(0, now = now)
        val today = PhoneUsage.fronts(context, todayFrom, now).filter { it.pkg.isNotEmpty() }
        val todayMs = today.groupBy { it.pkg }.mapValues { (_, l) -> l.sumOf { it.end - it.start } }
        val week = weekTotals(context, bounds(DAYS - 1, now = now).first, now)
        val pkgs = (todayMs.keys + week.keys).filter { it != context.packageName && launchable(context, it) }.toSet()
        val apps = pkgs.map { LearnApp(it, PhoneUsage.name(context, it), todayMs[it] ?: 0, maxOf(week[it] ?: 0, todayMs[it] ?: 0), counts(it, labels)) }
        return LearningView(
            allowed = true,
            minutes = minutes(spans(today, labels)),
            counted = apps.filter { it.learning }.sortedByDescending { it.weekMs },
            others = apps.filter { !it.learning && it.weekMs >= 60_000 }.sortedByDescending { it.weekMs }.take(20),
        )
    }

    /** Time in front per app over the span, from Android's own daily totals. */
    private fun weekTotals(context: Context, from: Long, to: Long): Map<String, Long> {
        val usm = context.getSystemService(UsageStatsManager::class.java) ?: return emptyMap()
        return runCatching { usm.queryAndAggregateUsageStats(from, to).mapValues { it.value.totalTimeInForeground }.filterValues { it > 0 } }.getOrDefault(emptyMap())
    }

    /** An app the person opens (not a part of Android itself). */
    private fun launchable(context: Context, pkg: String): Boolean = runCatching { context.packageManager.getLaunchIntentForPackage(pkg) != null }.getOrDefault(false)
}
