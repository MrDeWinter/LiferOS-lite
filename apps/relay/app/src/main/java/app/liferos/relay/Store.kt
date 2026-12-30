package app.liferos.relay

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * What LiferCompanion keeps on the phone: how to reach LiferOS (its addresses and this phone's key, sealed by
 * Android's key store), the numbers and names of the people in the CRM, the texts and calls waiting to go to
 * LiferOS, and Today as LiferOS last told it. Only CRM people's texts and calls are ever kept; everything else is
 * only looked at to be skipped.
 */
class Store(context: Context) {
    private val app = context.applicationContext
    val prefs: SharedPreferences = app.getSharedPreferences("relay", Context.MODE_PRIVATE)
    /** Where what waits with pictures or files keeps them (Outbox.kt), out of the preferences. */
    val outboxDir: java.io.File get() = java.io.File(app.filesDir, "outbox").apply { mkdirs() }
    /** A run, walk or ride's points as they're recorded (Recording.kt TrackFile), until LiferOS has them. */
    val activityDir: java.io.File get() = java.io.File(app.filesDir, "activity").apply { mkdirs() }
    private val queueFile = File(app.filesDir, "queue.json")

    // ---- Paired with LiferOS -------------------------------------------------------------

    /** The way to LiferOS that answered last (host:port): tried first. */
    val host: String? get() = prefs.getString("host", null)
    val device: String? get() = prefs.getString("device", null)

    /** This phone's key for LiferOS. Relay kept it in the clear; it's sealed by Android's key store the first time it's read. */
    val key: String?
        get() {
            prefs.getString("sealedKey", null)?.let { return Vault.open(it) }
            val plain = prefs.getString("key", null) ?: return null
            Vault.seal(plain)?.let { prefs.edit().putString("sealedKey", it).remove("key").apply() }
            return plain
        }

    /** Whose LiferOS it is, as LiferOS names them ("Alex"). */
    val personName: String? get() = prefs.getString("personName", null)
    val paired: Boolean get() = host != null && device != null && (prefs.contains("sealedKey") || prefs.contains("key"))

    /**
     * Who is signed in to the online account on this phone's own LiferOS (the website, OnlineRunner), as it last said;
     * null when nobody is. A phone can use LiferOS this way with no computer at all (2026-12-11).
     */
    var onlineAccount: String?
        get() = prefs.getString("onlineAccount", null)
        set(value) {
            if (prefs.getString("onlineAccount", null) != value) prefs.edit().putString("onlineAccount", value).apply()
        }

    /** LiferCompanion has a LiferOS to work with: a computer it's paired with, or the online account signed in here. */
    val linked: Boolean get() = paired || onlineAccount != null

    fun pairWith(host: String, others: List<String>, device: String, key: String, personName: String?) {
        val sealed = Vault.seal(key)
        prefs.edit()
            .putString("host", host)
            .putString("hosts", JSONArray(others.filter { it != host }).toString())
            .putString("device", device)
            .apply { if (sealed != null) putString("sealedKey", sealed).remove("key") else putString("key", key) }
            .putString("personName", personName)
            .putLong("pairedAt", System.currentTimeMillis())
            .apply()
    }

    // ---- Every way to LiferOS: the home network, and Tailscale from anywhere --------------------

    /** Every way to LiferOS on the computer (host:port), the one that answered last first. */
    val hosts: List<String>
        get() {
            val others = prefs.getString("hosts", null)?.let { runCatching { JSONArray(it) }.getOrNull() }
            return buildList {
                host?.let(::add)
                for (i in 0 until (others?.length() ?: 0)) others!!.optString(i).takeIf { it.isNotBlank() && it !in this }?.let(::add)
            }
        }

    /** The ways LiferOS gave in its answer ([{ host, kind }], sealed), kept with the one that answered. */
    fun keepHosts(list: JSONArray) {
        val given = List(list.length()) { list.optJSONObject(it)?.optString("host") }.filterNotNull().filter { it.isNotBlank() }
        if (given.isEmpty()) return
        val text = JSONArray(given).toString()
        if (prefs.getString("hosts", null) != text) prefs.edit().putString("hosts", text).apply()
    }

    /** This way answered: it's tried first from now on. */
    fun reached(host: String) {
        if (prefs.getString("host", null) != host) prefs.edit().putString("host", host).apply()
    }

    /** Whether the last request reached LiferOS. */
    var reachable: Boolean
        get() = prefs.getBoolean("reachable", false)
        set(value) {
            if (prefs.getBoolean("reachable", false) != value) prefs.edit().putBoolean("reachable", value).apply()
        }

    /** When LiferOS on the computer last didn't answer: for a minute after, the phone answers online questions itself first. */
    var unreachableAt: Long
        get() = prefs.getLong("unreachableAt", 0)
        set(value) = prefs.edit().putLong("unreachableAt", value).apply()

    /** What LiferOS lets this phone open (Settings → Phone), as it last said: held to when the phone answers itself. */
    var access: JSONObject?
        get() = prefs.getString("access", null)?.let { runCatching { JSONObject(it) }.getOrNull() }
        set(value) = prefs.edit().putString("access", value?.toString()).apply()

    /**
     * The LiferOS website (https://…): where this phone signs in to the online account, and the LiferOS it runs itself
     * to answer when the computer is off (OnlineRunner). Built in with the app (LIFEROS_WEBSITE), or typed.
     */
    var website: String
        get() = prefs.getString("website", null) ?: BuildConfig.LIFEROS_WEBSITE
        set(value) = prefs.edit().putString("website", value.trim().trimEnd('/')).apply()

    /**
     * Mailboxes the computer sent (with their passwords) that wait for the phone's own LiferOS to be signed in:
     * sealed by Android's key store, never kept in the clear.
     */
    var waitingMailboxes: JSONArray?
        get() = prefs.getString("waitingMailboxes", null)?.let { Vault.open(it) }?.let { runCatching { JSONArray(it) }.getOrNull() }
        set(value) {
            val sealed = value?.let { Vault.seal(it.toString()) }
            prefs.edit().apply { if (sealed != null) putString("waitingMailboxes", sealed) else remove("waitingMailboxes") }.apply()
        }

    /** Texts and calls the phone's own LiferOS already put on timelines (their ids, the newest 1000): sent once. */
    var loggedOnline: Set<String>
        get() = prefs.getString("loggedOnline", null)?.let { runCatching { JSONArray(it) }.getOrNull() }?.let { a -> (0 until a.length()).map { a.optString(it) }.toSet() } ?: emptySet()
        set(value) = prefs.edit().putString("loggedOnline", JSONArray(value.toList().takeLast(1000)).toString()).apply()

    /** The way that answered last is Tailscale's. */
    val throughTailscale: Boolean get() = host?.let(::isTailnet) == true

    /** LiferOS has given a Tailscale way (Tailscale is on, on the computer). */
    val knowsTailscale: Boolean get() = hosts.any(::isTailnet)

    // ---- Today, as LiferOS last told it ----------------------------------------------------------

    fun keepToday(answer: JSONObject, at: Long) {
        prefs.edit().putString("today", answer.toString()).putLong("todayAt", at).apply()
    }

    val today: Today?
        get() {
            val text = prefs.getString("today", null) ?: return null
            return runCatching { todayOf(JSONObject(text), prefs.getLong("todayAt", 0)) }.getOrNull()
        }

    // ---- The Temple, as LiferOS last told it ------------------------------------------------------

    fun keepTemple(answer: JSONObject, at: Long) {
        prefs.edit().putString("temple", answer.toString()).putLong("templeAt", at).apply()
    }

    val temple: TempleData?
        get() {
            val text = prefs.getString("temple", null) ?: return null
            return runCatching { templeOf(JSONObject(text), prefs.getLong("templeAt", 0)) }.getOrNull()
        }

    // ---- The Workspace, as LiferOS last told it -----------------------------------------------------

    fun keepWorkspace(answer: JSONObject, at: Long) {
        prefs.edit().putString("workspace", answer.toString()).putLong("workspaceAt", at).apply()
    }

    val workspace: WorkspaceHome?
        get() {
            val text = prefs.getString("workspace", null) ?: return null
            return runCatching { workspaceHomeOf(JSONObject(text), prefs.getLong("workspaceAt", 0)) }.getOrNull()
        }

    // ---- Health Connect, and the Body tab as LiferOS last worked it out ---------------------------------

    /** The month went once (after that, only the last few days). */
    var healthSent: Boolean
        get() = prefs.getBoolean("healthSent", false)
        set(value) = prefs.edit().putBoolean("healthSent", value).apply()

    /** Each day's fingerprint as it last went to LiferOS (Health.kt), so a day that didn't change doesn't go again. */
    var healthPrints: JSONObject
        get() = runCatching { JSONObject(prefs.getString("healthPrints", null) ?: "{}") }.getOrDefault(JSONObject())
        set(value) = prefs.edit().putString("healthPrints", value.toString()).apply()

    var healthSyncedAt: Long
        get() = prefs.getLong("healthSyncedAt", 0)
        set(value) = prefs.edit().putLong("healthSyncedAt", value).apply()

    fun keepBody(answer: JSONObject, at: Long) {
        prefs.edit().putString("body", answer.toString()).putLong("bodyAt", at).apply()
    }

    val body: BodyData?
        get() {
            val text = prefs.getString("body", null) ?: return null
            return runCatching { bodyOf(JSONObject(text), prefs.getLong("bodyAt", 0)) }.getOrNull()
        }

    // ---- The food log (Food.kt, FoodModel.kt) ---------------------------------------------------------

    fun keepFood(answer: JSONObject, at: Long) {
        prefs.edit().putString("food", answer.toString()).putLong("foodAt", at).apply()
    }

    val food: FoodData?
        get() {
            val text = prefs.getString("food", null) ?: return null
            return runCatching { foodOf(JSONObject(text), prefs.getLong("foodAt", 0)) }.getOrNull()
        }

    /** Photos and words waiting to be read, being read, or read and waiting to be checked. */
    var foodReads: List<PendingRead>
        get() = runCatching { JSONArray(prefs.getString("foodReads", null) ?: "[]").let { a -> (0 until a.length()).mapNotNull { a.optJSONObject(it)?.let(PendingRead::of) } } }.getOrDefault(emptyList())
        set(value) = prefs.edit().putString("foodReads", JSONArray(value.map { it.json() }).toString()).apply()

    /** What the Food reader answered for a reading, until it's checked. */
    fun keepReading(id: String, reading: JSONObject) {
        prefs.edit().putString("reading.$id", reading.toString()).apply()
    }

    fun reading(id: String): JSONObject? = prefs.getString("reading.$id", null)?.let { runCatching { JSONObject(it) }.getOrNull() }

    // ---- People's photos (kept by their fingerprint, Pictures.kt) ----------------------------------------

    val picturesDir: File get() = File(app.filesDir, "pictures").apply { mkdirs() }

    // ---- Changes waiting to reach LiferOS ---------------------------------------------------------

    /** Rituals, journal pages and reviews made while LiferOS couldn't be reached, in order (Outbox.kt). */
    var outbox: JSONArray
        get() = runCatching { JSONArray(prefs.getString("outbox", null) ?: "[]") }.getOrDefault(JSONArray())
        set(value) = prefs.edit().putString("outbox", value.toString()).apply()

    /** A journal page written here while the computer's changed too: kept for the person to choose ({ day, text }). */
    var journalConflict: JSONObject?
        get() = prefs.getString("journalConflict", null)?.let { runCatching { JSONObject(it) }.getOrNull() }
        set(value) = prefs.edit().apply { if (value == null) remove("journalConflict") else putString("journalConflict", value.toString()) }.apply()

    /** Why something waiting couldn't go to LiferOS in the end (said once on the Temple's screen). */
    var outboxProblem: String?
        get() = prefs.getString("outboxProblem", null)
        set(value) = prefs.edit().apply { if (value == null) remove("outboxProblem") else putString("outboxProblem", value) }.apply()

    // ---- A ritual on this phone ---------------------------------------------------------------------

    /** The ritual running (or just finished, until it's put away), so closing the app never loses it. */
    var ritual: RunningRitual?
        get() = prefs.getString("ritual", null)?.let { runCatching { RunningRitual.of(JSONObject(it)) }.getOrNull() }
        set(value) = prefs.edit().apply { if (value == null) remove("ritual") else putString("ritual", value.json().toString()) }.apply()

    // ---- Reading on this phone or another device (Reading.kt) ---------------------------------------

    /** The reading session running (or just finished, until it's put away). */
    var reading: RunningReading?
        get() = prefs.getString("reading", null)?.let { runCatching { RunningReading.of(JSONObject(it)) }.getOrNull() }
        set(value) = prefs.edit().apply { if (value == null) remove("reading") else putString("reading", value.json().toString()) }.apply()

    /** Where the person last read ("phone" or "other"): the next session starts from it. */
    var readingWhere: String
        get() = prefs.getString("readingWhere", null) ?: "phone"
        set(value) = prefs.edit().putString("readingWhere", value).apply()

    /** The person's own word on their apps: counts as reading (true) or not (false). Kept on this phone only. */
    var readingLabels: Map<String, Boolean>
        get() = prefs.getString("readingLabels", null)?.let { raw -> runCatching { JSONObject(raw).let { j -> j.keys().asSequence().associateWith { j.getBoolean(it) } } }.getOrNull() }.orEmpty()
        set(value) = prefs.edit().putString("readingLabels", JSONObject(value).toString()).apply()

    // ---- Learning apps (Learning.kt) ----------------------------------------------------------

    /** The person's own word on which apps are for learning (true) or aren't (false), by package; kept on this phone only. */
    var learningLabels: Map<String, Boolean>
        get() = prefs.getString("learningLabels", null)?.let { raw -> runCatching { JSONObject(raw).let { j -> j.keys().asSequence().associateWith { j.getBoolean(it) } } }.getOrNull() }.orEmpty()
        set(value) = prefs.edit().putString("learningLabels", JSONObject(value).toString()).apply()

    /** When learning time was last looked at and sent. */
    var learningSentAt: Long
        get() = prefs.getLong("learningSentAt", 0)
        set(value) = prefs.edit().putLong("learningSentAt", value).apply()

    /** The minutes last sent for each day ({ "2026-12-08": 14 }), so only a day that changed goes again. */
    var learningPrints: JSONObject
        get() = runCatching { JSONObject(prefs.getString("learningPrints", null) ?: "{}") }.getOrDefault(JSONObject())
        set(value) = prefs.edit().putString("learningPrints", value.toString()).apply()

    /** How the person last set a ritual up (the setup starts from it). */
    var ritualSetup: JSONObject?
        get() = prefs.getString("ritualSetup", null)?.let { runCatching { JSONObject(it) }.getOrNull() }
        set(value) = prefs.edit().putString("ritualSetup", value?.toString()).apply()

    // ---- Locking LiferCompanion ----------------------------------------------------------------------

    /** Ask for the fingerprint (or the phone's screen lock) when LiferCompanion opens. */
    var lockOn: Boolean
        get() = prefs.getBoolean("lockOn", false)
        set(value) = prefs.edit().putBoolean("lockOn", value).apply()

    /** The person said "Not now" to locking, on the journal. */
    var lockHintDismissed: Boolean
        get() = prefs.getBoolean("lockHintDismissed", false)
        set(value) = prefs.edit().putBoolean("lockHintDismissed", value).apply()

    /** Disconnected (by the person, or LiferOS no longer knows this phone): everything goes. */
    fun forget() {
        prefs.edit().clear().apply()
        synchronized(LOCK) { queueFile.delete() }
    }

    // ---- How it's going (shown on Relay's screen and in its notification) ------------------

    var status: String?
        get() = prefs.getString("status", null)
        set(value) = prefs.edit().putString("status", value).apply()

    var lastContact: Long
        get() = prefs.getLong("lastContact", 0)
        set(value) = prefs.edit().putLong("lastContact", value).apply()

    /** LiferOS's counter of changes for this phone: waiting for anything newer. */
    var seq: Long
        get() = prefs.getLong("seq", 0)
        set(value) = prefs.edit().putLong("seq", value).apply()

    var openNotesByItself: Boolean
        get() = prefs.getBoolean("openNotesByItself", false)
        set(value) = prefs.edit().putBoolean("openNotesByItself", value).apply()

    // ---- Newer versions of Relay ------------------------------------------------------------

    /** The newest Relay LiferOS hands out (versionCode, versionName, size, sha256, offer), as it last said. */
    val newest: JSONObject?
        get() = prefs.getString("newest", null)?.let { runCatching { JSONObject(it) }.getOrNull() }

    fun keepNewest(apk: JSONObject?) {
        val text = apk?.toString()
        if (prefs.getString("newest", null) != text) prefs.edit().putString("newest", text).apply()
    }

    /** The version last offered in a notification, LiferOS's offer it answered (a later one offers it again), and when. */
    var updateOffered: Int
        get() = prefs.getInt("updateOffered", 0)
        set(value) = prefs.edit().putInt("updateOffered", value).apply()

    var updateOfferStamp: Long
        get() = prefs.getLong("updateOfferStamp", 0)
        set(value) = prefs.edit().putLong("updateOfferStamp", value).apply()

    var updateOfferedAt: Long
        get() = prefs.getLong("updateOfferedAt", 0)
        set(value) = prefs.edit().putLong("updateOfferedAt", value).apply()

    // ---- The people in the CRM -------------------------------------------------------------

    /** LiferOS has said who's in the CRM (until then nothing is looked at). */
    val peopleKnown: Boolean get() = prefs.getBoolean("peopleKnown", false)

    /** Numbers (digits with the country code) and names. */
    val people: Map<String, String>
        get() {
            val raw = prefs.getString("people", null) ?: return emptyMap()
            val list = JSONArray(raw)
            return buildMap {
                for (i in 0 until list.length()) {
                    val entry = list.getJSONObject(i)
                    put(entry.getString("number"), entry.optString("name"))
                }
            }
        }

    fun setPeople(list: JSONArray) {
        prefs.edit().putString("people", list.toString()).putBoolean("peopleKnown", true).apply()
    }

    fun nameOf(number: String): String? = people[number]?.takeIf { it.isNotBlank() }

    // ---- Where reading texts and calls got to ------------------------------------------------

    /** The newest text looked at (-1: not started; the first look reads the last 30 days). */
    var lastSmsId: Long
        get() = prefs.getLong("lastSmsId", -1)
        set(value) = prefs.edit().putLong("lastSmsId", value).apply()

    var lastCallId: Long
        get() = prefs.getLong("lastCallId", -1)
        set(value) = prefs.edit().putLong("lastCallId", value).apply()

    /** Remembers a few hundred ids (texts already sent on, calls already asked about); answers false when it was there. */
    fun remember(list: String, id: String): Boolean = synchronized(LOCK) {
        val seen = prefs.getString(list, null)?.split('\n')?.filter { it.isNotEmpty() }?.toMutableList() ?: mutableListOf()
        if (id in seen) return false
        seen.add(id)
        while (seen.size > 400) seen.removeAt(0)
        prefs.edit().putString(list, seen.joinToString("\n")).apply()
        true
    }

    fun remembered(list: String, id: String): Boolean = prefs.getString(list, null)?.split('\n')?.contains(id) == true

    // ---- Texts Relay sent for LiferOS -------------------------------------------------------------

    /** A text sent for LiferOS (its id there, to whom, what): its copy in the phone's texts is matched to it. */
    fun rememberSent(id: String, number: String, text: String) = synchronized(LOCK) {
        val list = JSONArray(prefs.getString("sentForLiferos", null) ?: "[]")
        list.put(JSONObject().put("id", id).put("number", number).put("text", text).put("at", System.currentTimeMillis()))
        val start = (list.length() - 50).coerceAtLeast(0)
        val kept = JSONArray()
        for (i in start until list.length()) kept.put(list.get(i))
        prefs.edit().putString("sentForLiferos", kept.toString()).apply()
    }

    /** LiferOS's id for a text in the phone's sent texts, when Relay sent it (same person and words, within 10 minutes). */
    fun sentFor(number: String, text: String, at: Long): String? {
        val list = JSONArray(prefs.getString("sentForLiferos", null) ?: "[]")
        for (i in list.length() - 1 downTo 0) {
            val sent = list.getJSONObject(i)
            if (sent.getString("number") == number && sent.getString("text") == text && kotlin.math.abs(sent.getLong("at") - at) < 10 * 60_000) return sent.getString("id")
        }
        return null
    }

    // ---- Waiting to go to LiferOS -------------------------------------------------------------

    /** Adds an event (a text, a call, notes on a call, a report on a sent text); the same one twice is one. */
    fun queue(event: JSONObject) = synchronized(LOCK) {
        val list = readQueue()
        val key = keyOf(event)
        val kept = JSONArray()
        for (i in 0 until list.length()) {
            val other = list.getJSONObject(i)
            if (keyOf(other) != key) kept.put(other)
        }
        kept.put(event)
        // A phone that's been away a long time keeps the newest 2,000.
        val start = (kept.length() - 2000).coerceAtLeast(0)
        val capped = JSONArray()
        for (i in start until kept.length()) capped.put(kept.get(i))
        queueFile.writeText(capped.toString())
    }

    fun queued(): List<JSONObject> = synchronized(LOCK) {
        val list = readQueue()
        List(list.length()) { list.getJSONObject(it) }
    }

    /** These reached LiferOS: they go (anything queued meanwhile stays). */
    fun sent(events: List<JSONObject>) = synchronized(LOCK) {
        val done = events.map { keyOf(it) + "|" + it.toString().hashCode() }.toSet()
        val list = readQueue()
        val kept = JSONArray()
        for (i in 0 until list.length()) {
            val event = list.getJSONObject(i)
            if (keyOf(event) + "|" + event.toString().hashCode() !in done) kept.put(event)
        }
        queueFile.writeText(kept.toString())
    }

    private fun readQueue(): JSONArray = try {
        if (queueFile.exists()) JSONArray(queueFile.readText()) else JSONArray()
    } catch (e: Exception) {
        JSONArray()
    }

    private fun keyOf(event: JSONObject) = event.optString("kind") + ":" + event.optString("id")

    companion object {
        private val LOCK = Any()

        /** Whether a host (address:port) is on Tailscale (100.64.0.0/10). */
        fun isTailnet(host: String): Boolean {
            val parts = host.substringBeforeLast(':').split('.')
            if (parts.size != 4) return false
            return parts[0] == "100" && (parts[1].toIntOrNull() ?: 0) in 64..127
        }
    }
}
