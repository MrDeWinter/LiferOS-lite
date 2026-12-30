package app.liferos.relay

import android.app.AppOpsManager
import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.os.Process
import android.provider.Settings
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.max
import kotlin.math.min

/**
 * Reading on the phone (src/lib/temple/reading.ts on the computer): leisure reading and research away from the
 * computer, toward Knowledge · Reading. A session runs on this phone or on another device (an e-reader, a paper book).
 *
 * - On this phone, when the session ends LiferCompanion reads Android's usage record for the session's span only
 *   (UsageStatsManager: which app was in front, with the screen on) and counts the time a reading app was in front, by
 *   the person's own labels for their apps (kept on this phone) or else its guess (`ReadingApps`). App names never leave
 *   the phone: LiferOS gets only the stretches of time.
 * - On another device it counts the timer on trust, like a ritual, pauses left out.
 * - Added by hand afterwards (`ReadingByHand`, when the timer was forgotten): a day in the last week, a start and the
 *   minutes, on trust, and said to be added by hand in Latest XP.
 *
 * It counts from timestamps (closing the app or turning the screen off never loses it) and shows a notification
 * counting up while it runs. LiferOS works out what it counts and keeps it once per session, so sending it again
 * (it waited, or an app was labelled again) replaces it.
 */
data class ReadApp(val pkg: String, val name: String, val ms: Long, val reading: Boolean)

/** An app in front, from `start` to `end`. */
data class Front(val pkg: String, val start: Long, val end: Long)

data class RunningReading(
    val id: String,
    val title: String,
    /** "phone" or "other". */
    val where: String,
    val startedAt: Long,
    val pausedAt: Long? = null,
    /** The pauses so far, as [start, end]. */
    val pauses: List<Pair<Long, Long>> = emptyList(),
    val finishedAt: Long? = null,
    /** On the phone: every app in front during the session, pauses taken out (kept so labelling again needs no new read). */
    val fronts: List<Front> = emptyList(),
    /** What LiferOS said it counts (null: not heard yet). */
    val counted: Int? = null,
) {
    val finished: Boolean get() = finishedAt != null
    val paused: Boolean get() = pausedAt != null && finishedAt == null
    val onPhone: Boolean get() = where != "other"
    val pausedMs: Long get() = pauses.sumOf { it.second - it.first } + (pausedAt?.let { max(0, (finishedAt ?: System.currentTimeMillis()) - it) } ?: 0)

    fun elapsed(now: Long = System.currentTimeMillis()): Long = max(0, (finishedAt ?: pausedAt ?: now) - startedAt - pauses.sumOf { it.second - it.first })

    fun json(): JSONObject = JSONObject()
        .put("id", id).put("title", title).put("where", where).put("startedAt", startedAt)
        .put("pauses", JSONArray(pauses.map { JSONArray().put(it.first).put(it.second) }))
        .put("fronts", JSONArray(fronts.map { JSONArray().put(it.pkg).put(it.start).put(it.end) }))
        .apply {
            pausedAt?.let { put("pausedAt", it) }
            finishedAt?.let { put("finishedAt", it) }
            counted?.let { put("counted", it) }
        }

    /** What LiferOS is told (src/lib/companion/temple.ts, the `reading` change): times only, never app names. */
    fun record(labels: Map<String, Boolean>): JSONObject = JSONObject()
        .put("id", id).put("title", title).put("where", where).put("startedAt", startedAt)
        .put("finishedAt", finishedAt ?: System.currentTimeMillis()).put("pausedMs", pausedMs)
        .apply { if (onPhone) put("spans", JSONArray(ReadingRules.readingSpans(fronts, labels).map { JSONArray().put(it.first).put(it.second) })) }

    companion object {
        fun of(j: JSONObject) = RunningReading(
            id = j.getString("id"),
            title = j.optString("title"),
            where = j.optString("where", "phone"),
            startedAt = j.getLong("startedAt"),
            pausedAt = if (j.has("pausedAt")) j.getLong("pausedAt") else null,
            pauses = j.optJSONArray("pauses").pairs(),
            finishedAt = if (j.has("finishedAt")) j.getLong("finishedAt") else null,
            fronts = j.optJSONArray("fronts")?.let { a -> (0 until a.length()).mapNotNull { i -> a.optJSONArray(i)?.let { Front(it.optString(0), it.optLong(1), it.optLong(2)) } } }.orEmpty(),
            counted = if (j.has("counted")) j.getInt("counted") else null,
        )

        private fun JSONArray?.pairs(): List<Pair<Long, Long>> = this?.let { a -> (0 until a.length()).mapNotNull { i -> a.optJSONArray(i)?.let { it.optLong(0) to it.optLong(1) } } }.orEmpty()
    }
}

/**
 * The rules as the phone works them out to show at once (LiferOS's own, reading.ts, decide what's kept): stretches a
 * reading app was in front, joined across a look elsewhere under 90 s, each counting from 5 minutes.
 */
object ReadingRules {
    const val MIN_MINUTES = 5
    const val MINUTES_PER_XP = 2
    const val GAP_MS = 90_000L
    const val MAX_MINUTES = 360

    /** Apps in front from usage events: one opens when it's resumed, and closes when another is, it's paused, or the screen goes off or locks. */
    fun fronts(events: List<Triple<Int, String, Long>>, from: Long, to: Long): List<Front> {
        val out = mutableListOf<Front>()
        var current: String? = null
        var since = 0L
        fun close(at: Long) {
            val pkg = current ?: return
            val s = max(since, from)
            val e = min(at, to)
            if (e > s) out += Front(pkg, s, e)
            current = null
        }
        for ((type, pkg, at) in events.sortedBy { it.third }) {
            if (at > to) break
            when (type) {
                UsageEvents.Event.ACTIVITY_RESUMED -> {
                    close(at)
                    current = pkg
                    since = at
                }
                UsageEvents.Event.ACTIVITY_PAUSED -> if (pkg == current) close(at)
                UsageEvents.Event.SCREEN_NON_INTERACTIVE, UsageEvents.Event.KEYGUARD_SHOWN -> close(at)
            }
        }
        close(to)
        // Next to each other in the same app (a new page of it opening): one stretch.
        return out.fold(mutableListOf()) { acc, f ->
            val last = acc.lastOrNull()
            if (last != null && last.pkg == f.pkg && f.start - last.end < 2000) acc[acc.size - 1] = last.copy(end = f.end) else acc += f
            acc
        }
    }

    /** `fronts` with the pauses taken out. */
    fun withoutPauses(fronts: List<Front>, pauses: List<Pair<Long, Long>>): List<Front> = fronts.flatMap { f ->
        var pieces = listOf(f.start to f.end)
        for ((ps, pe) in pauses) pieces = pieces.flatMap { (s, e) -> listOfNotNull((s to min(e, ps)).takeIf { it.second > it.first }, (max(s, pe) to e).takeIf { it.second > it.first }) }
        pieces.map { (s, e) -> Front(f.pkg, s, e) }
    }

    fun readingSpans(fronts: List<Front>, labels: Map<String, Boolean>): List<Pair<Long, Long>> =
        fronts.filter { labels[it.pkg] ?: ReadingApps.guess(it.pkg) }.map { it.start to it.end }

    /** The stretches of reading, as milliseconds each. */
    fun stretches(spans: List<Pair<Long, Long>>): List<Long> {
        val out = mutableListOf<Long>()
        var end = Long.MIN_VALUE
        for ((s, e) in spans.filter { it.second > it.first }.sortedBy { it.first }) {
            if (out.isNotEmpty() && s - end <= GAP_MS) {
                out[out.size - 1] += max(0, e - max(s, end))
                end = max(end, e)
            } else {
                out += e - s
                end = e
            }
        }
        return out
    }

    fun minutes(r: RunningReading, labels: Map<String, Boolean>): Int {
        val ran = r.elapsed(r.finishedAt ?: System.currentTimeMillis())
        val ms = if (r.onPhone) min(ran, stretches(readingSpans(r.fronts, labels)).filter { it >= MIN_MINUTES * 60_000L }.sum()) else ran
        val m = min(MAX_MINUTES.toLong(), ms / 60_000).toInt()
        return if (m >= MIN_MINUTES) m else 0
    }

    fun xp(minutes: Int) = minutes / MINUTES_PER_XP
}

/** Which apps count as reading by themselves, until the person says otherwise. */
object ReadingApps {
    private val KNOWN = setOf(
        // E-books, audiobooks' text, libraries.
        "com.amazon.kindle", "com.google.android.apps.books", "com.kobobooks.android", "com.overdrive.mobile.android.libby", "com.audible.application",
        "com.flyersoft.moonreader", "com.flyersoft.moonreaderp", "org.readera", "org.readera.premium", "com.foobnix.pdf.reader", "com.foobnix.pro.pdf.reader",
        "com.adobe.reader", "com.xodo.pdf.reader", "com.scribd.app.reader0", "com.blinkslabs.blinkist.android", "com.everand.app",
        // Read later, news and long reads.
        "com.ideashower.readitlater.pro", "com.instapaper.android", "com.devhd.feedly", "com.innologica.inoreader", "org.wikipedia", "com.medium.reader",
        "com.substack.app", "com.google.android.apps.magazines", "com.nytimes.android", "com.theguardian", "com.economist.lamarr", "flipboard.app",
        // Browsers: research mostly happens in one (labelled otherwise when it's for something else).
        "com.android.chrome", "org.mozilla.firefox", "com.sec.android.app.sbrowser", "com.microsoft.emmx", "com.brave.browser", "com.duckduckgo.mobile.android",
        "com.opera.browser", "com.vivaldi.browser", "com.kiwibrowser.browser", "org.mozilla.focus",
        // Asking about something to learn it.
        "ai.perplexity.app.android",
    )
    private val WORDS = listOf("reader", "ebook", "books", "kindle", "pdf")

    fun guess(pkg: String): Boolean = pkg in KNOWN || WORDS.any { pkg.contains(it) }
}

/** Android's usage record, read for a session's span only. */
object PhoneUsage {
    /** The person allowed LiferCompanion usage access (Settings → Usage access). */
    fun allowed(context: Context): Boolean {
        val ops = context.getSystemService(AppOpsManager::class.java)
        val mode = ops.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
        return if (mode == AppOpsManager.MODE_DEFAULT) context.checkCallingOrSelfPermission(android.Manifest.permission.PACKAGE_USAGE_STATS) == android.content.pm.PackageManager.PERMISSION_GRANTED else mode == AppOpsManager.MODE_ALLOWED
    }

    fun openSettings(context: Context) {
        val intent = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        runCatching { context.startActivity(intent.setData(android.net.Uri.parse("package:${context.packageName}"))) }
            .onFailure { runCatching { context.startActivity(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } }
    }

    /** The apps in front from `from` to `to` (an hour before is read too, for the app already in front at the start). */
    fun fronts(context: Context, from: Long, to: Long): List<Front> {
        val usm = context.getSystemService(UsageStatsManager::class.java) ?: return emptyList()
        val events = runCatching { usm.queryEvents(from - 3_600_000L, to) }.getOrNull() ?: return emptyList()
        val list = mutableListOf<Triple<Int, String, Long>>()
        val e = UsageEvents.Event()
        while (events.hasNextEvent()) {
            events.getNextEvent(e)
            list += Triple(e.eventType, e.packageName ?: "", e.timeStamp)
        }
        return ReadingRules.fronts(list, from, to)
    }

    /** An app's name as the person knows it. */
    fun name(context: Context, pkg: String): String = runCatching {
        val pm = context.packageManager
        pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString()
    }.getOrDefault(pkg.substringAfterLast('.').replaceFirstChar { it.uppercase() })
}

/**
 * Reading added by hand afterwards (the timer was forgotten): a day among the last [DAYS] (0 today), a start as minutes
 * after midnight, and how long. The computer checks the week again (`manualInReach` in reading.ts).
 */
object ReadingByHand {
    const val DAYS = 7
    const val STEP = 5

    fun startOf(daysBack: Int, minuteOfDay: Int, zone: ZoneId = ZoneId.systemDefault(), now: Long = System.currentTimeMillis()): Long =
        LocalDate.ofInstant(Instant.ofEpochMilli(now), zone).minusDays(daysBack.toLong()).atStartOfDay(zone).plusMinutes(minuteOfDay.toLong()).toInstant().toEpochMilli()

    /** Where the start begins for a day: today, so it ends about now; earlier days at 20:00. */
    fun defaultStart(daysBack: Int, minutes: Int, zone: ZoneId = ZoneId.systemDefault(), now: Long = System.currentTimeMillis()): Int {
        if (daysBack > 0) return 20 * 60
        val t = Instant.ofEpochMilli(now).atZone(zone)
        val m = t.hour * 60 + t.minute - minutes
        return max(0, m - Math.floorMod(m, STEP))
    }

    /** Why it can't be added, in words, or null. */
    fun problem(daysBack: Int, minuteOfDay: Int, minutes: Int, zone: ZoneId = ZoneId.systemDefault(), now: Long = System.currentTimeMillis()): String? = when {
        daysBack !in 0 until DAYS -> "Reading can be added for the last $DAYS days only."
        minutes < ReadingRules.MIN_MINUTES -> "Under ${ReadingRules.MIN_MINUTES} minutes doesn’t count."
        minutes > ReadingRules.MAX_MINUTES -> "At most ${ReadingRules.MAX_MINUTES / 60} hours at a time."
        startOf(daysBack, minuteOfDay, zone, now) > now -> "That hasn’t happened yet: pick an earlier time."
        startOf(daysBack, minuteOfDay, zone, now) + minutes * 60_000L > now -> "That would end after now: start it earlier, or make it shorter."
        else -> null
    }

    /** "Today", "Yesterday", "Wednesday 3 Dec". */
    fun dayWords(daysBack: Int, zone: ZoneId = ZoneId.systemDefault(), now: Long = System.currentTimeMillis()): String = when (daysBack) {
        0 -> "Today"
        1 -> "Yesterday"
        else -> LocalDate.ofInstant(Instant.ofEpochMilli(now), zone).minusDays(daysBack.toLong()).format(DateTimeFormatter.ofPattern("EEEE d MMM"))
    }

    fun timeWords(minuteOfDay: Int): String = "%02d:%02d".format(minuteOfDay / 60, minuteOfDay % 60)

    /** What LiferOS is told: the same `reading` change as a session, marked as added by hand. */
    fun record(id: String, title: String, startedAt: Long, minutes: Int): JSONObject = JSONObject()
        .put("id", id).put("title", title.trim().take(120)).put("where", "other").put("manual", true)
        .put("startedAt", startedAt).put("finishedAt", startedAt + minutes * 60_000L).put("pausedMs", 0)
}

/** Starting, pausing and ending a reading session, and telling LiferOS (from any thread but the main one). */
object ReadingTimer {
    fun start(context: Context, store: Store, title: String, where: String) {
        val id = "rd${System.currentTimeMillis().toString(36)}${(Math.random() * 1e6).toInt().toString(36)}"
        store.reading = RunningReading(id, title.trim().take(120), if (where == "other") "other" else "phone", startedAt = System.currentTimeMillis())
        store.readingWhere = where
        notify(context, store)
    }

    fun pause(context: Context, store: Store) {
        val r = store.reading ?: return
        if (r.paused || r.finished) return
        store.reading = r.copy(pausedAt = System.currentTimeMillis())
        notify(context, store)
    }

    fun resume(context: Context, store: Store) {
        val r = store.reading ?: return
        val at = r.pausedAt ?: return
        if (r.finished) return
        store.reading = r.copy(pausedAt = null, pauses = r.pauses + (at to System.currentTimeMillis()))
        notify(context, store)
    }

    /** Over: on the phone, the apps in front are read now. Answers the finished session. */
    fun finish(context: Context, store: Store, at: Long = System.currentTimeMillis()): RunningReading? {
        val r = store.reading ?: return null
        if (r.finished) return r
        val pauses = r.pausedAt?.let { r.pauses + (it to at) } ?: r.pauses
        val fronts = if (r.onPhone) ReadingRules.withoutPauses(PhoneUsage.fronts(context, r.startedAt, at), pauses).filter { it.pkg.isNotEmpty() } else emptyList()
        val done = r.copy(pausedAt = null, pauses = pauses, finishedAt = at, fronts = fronts)
        store.reading = done
        context.getSystemService(NotificationManager::class.java).cancel(Notifications.READING_ID)
        return done
    }

    /** The apps seen during the session, longest first, with whether each counts. */
    fun apps(context: Context, r: RunningReading, labels: Map<String, Boolean>): List<ReadApp> =
        r.fronts.groupBy { it.pkg }
            .map { (pkg, list) -> ReadApp(pkg, if (pkg == context.packageName) "LiferCompanion" else PhoneUsage.name(context, pkg), list.sumOf { it.end - it.start }, labels[pkg] ?: ReadingApps.guess(pkg)) }
            .filter { it.ms >= 5_000 }
            .sortedByDescending { it.ms }

    /** Tells LiferOS (or keeps it waiting). Answers what LiferOS said. */
    fun send(store: Store): JSONObject? {
        val r = store.reading ?: return null
        if (!r.finished) return null
        val answer = Outbox.send(store, "temple", "reading", r.record(store.readingLabels))
        answer?.optJSONObject("reading")?.let { store.reading = store.reading?.copy(counted = it.optInt("minutes")) }
        return answer
    }

    /** Reading added by hand: told to LiferOS, or kept waiting like a session. Answers what LiferOS said. */
    fun addByHand(store: Store, title: String, startedAt: Long, minutes: Int): JSONObject? {
        val id = "rh${System.currentTimeMillis().toString(36)}${(Math.random() * 1e6).toInt().toString(36)}"
        return Outbox.send(store, "temple", "reading", ReadingByHand.record(id, title, startedAt, minutes))
    }

    fun dismiss(context: Context, store: Store) {
        store.reading = null
        context.getSystemService(NotificationManager::class.java).cancel(Notifications.READING_ID)
    }

    /** The session's notification, counting up while it runs (no service: it counts from timestamps). */
    fun notify(context: Context, store: Store) {
        val r = store.reading ?: return
        val open = PendingIntent.getActivity(context, 8, Intent(context, MainActivity::class.java).setAction(MainActivity.READING), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val n = Notification.Builder(context, Notifications.READING)
            .setSmallIcon(R.drawable.ic_stat_relay)
            .setContentTitle(r.title.ifBlank { "Reading" })
            .setContentText(if (r.paused) "Paused" else if (r.onPhone) "Reading on this phone" else "Reading on another device")
            .setContentIntent(open)
            .setOngoing(true)
            .setCategory(Notification.CATEGORY_PROGRESS)
            .apply {
                if (!r.paused) {
                    setWhen(r.startedAt + r.pauses.sumOf { it.second - it.first })
                    setUsesChronometer(true)
                } else setShowWhen(false)
            }
            .build()
        runCatching { context.getSystemService(NotificationManager::class.java).notify(Notifications.READING_ID, n) }
    }
}
