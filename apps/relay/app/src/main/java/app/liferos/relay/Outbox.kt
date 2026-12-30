package app.liferos.relay

import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/**
 * What waits on the phone for LiferOS: rituals, reading sessions, days in learning apps, journal pages and reviews; new pages, additions to pages, new cards and
 * pictures or files for a card (the Workspace's quick capture, the share sheet); notes, comments and tasks in the CRM;
 * and emails written to go out, made while LiferOS couldn't be reached (away without Tailscale, the computer off, or no
 * LiferOS window open there). Each goes as soon as LiferOS answers again, in order: when the person refreshes, and
 * with the connection's own round (RelayService). Every one of them is safe to send twice (the window remembers the
 * phone's id for each), so one that went but whose answer was lost does no harm. One carrying pictures or files keeps
 * them in a file of its own, not in the preferences.
 */
object Outbox {
    /** What may wait: the things a person would lose if they didn't. */
    private val KEPT = setOf(
        "temple/ritual", "temple/reading", "temple/learning", "temple/journal-save", "temple/review", "temple/workout-save", "temple/workout-edit", "temple/workout-delete",
        // The training plan, built on the phone (routines, starter plans, own exercises, settings and equipment).
        "temple/routine-save", "temple/routine-delete", "temple/routine-order", "temple/routine-starter", "temple/exercise-save", "temple/exercise-delete", "temple/training-set",
        // Agents' suggestions answered, and an agent's change taken back (each safe to send twice).
        "temple/routine-accept", "temple/routine-dismiss", "temple/routine-undo",
        // Runs, walks and rides with their tracks (one per activity, by the phone's own id), and the gear.
        "temple/activity-save", "temple/gear-save", "temple/gear-delete",
        // The food log: meals (one per meal, by the phone's own id), plans answered, the targets, fasting.
        "temple/meal-save", "temple/meal-delete", "temple/plan-accept", "temple/plan-dismiss", "temple/plan-undo", "temple/food-set", "temple/fast-start", "temple/fast-end",
        "workspace/page-new", "workspace/page-append", "workspace/card-new", "workspace/card-attach",
        // Worlds: a new card or words added to one, and a voice memo (its recording in a file of its own).
        "workspace/world-capture", "workspace/world-memo",
        "crm/note", "crm/comment", "crm/task",
        "mail/send",
        "chat/agent-send", "chat/person-send",
    )
    /** Bigger than this, what waits is kept in a file. */
    private const val INLINE = 64 * 1024

    private fun canWait(e: Throwable) = e is Unreachable || (e is Refused && e.code == "closed") || olderLiferOS(e)

    /**
     * LiferOS on the computer is older than this phone and doesn't know the change yet (code `unknown`): it waits here
     * until the computer has the new LiferOS, never thrown away (a reading session was lost that way on 2026-12-08).
     */
    private fun olderLiferOS(e: Throwable) = e is Refused && e.code == "unknown"

    /**
     * Asks LiferOS now; when it can't be reached and the change may wait, it's kept and null is answered (the
     * screen says it's waiting). Anything else is thrown as it came.
     */
    fun send(store: Store, area: String, op: String, args: JSONObject): JSONObject? = try {
        flush(store)
        Link.ask(store, area, op, args)
    } catch (e: Exception) {
        if (!canWait(e) || "$area/$op" !in KEPT) throw e
        keep(store, area, op, args, old = olderLiferOS(e))
        null
    }

    /** Keeps a change to send later whatever happened now (a finished workout LiferOS refused for the moment: never lost). */
    fun hold(store: Store, area: String, op: String, args: JSONObject) = keep(store, area, op, args)

    /** The workout or activity a waiting entry carries (kept beside its file when it waits in one). */
    private fun workoutIdOf(e: JSONObject): String? = e.optJSONObject("args")?.optJSONObject("workout")?.optString("id")?.takeIf { it.isNotEmpty() } ?: e.optString("workoutId").takeIf { it.isNotEmpty() }

    /** Takes a workout still waiting to be saved off the list (it was taken back before it went). Answers whether one was. */
    @Synchronized
    fun dropWorkout(store: Store, id: String): Boolean {
        val list = store.outbox
        val kept = org.json.JSONArray()
        var dropped = false
        for (i in 0 until list.length()) {
            val e = list.optJSONObject(i) ?: continue
            val op = e.optString("op")
            if ((op == "workout-save" || op == "workout-edit" || op == "activity-save") && workoutIdOf(e) == id) {
                if (op == "workout-save" || op == "activity-save") dropped = true
                e.optString("argsFile").takeIf { it.isNotEmpty() }?.let { java.io.File(store.outboxDir, it).delete() }
            } else kept.put(e)
        }
        store.outbox = kept
        return dropped
    }

    /** How many changes are waiting. */
    fun waiting(store: Store): Int = store.outbox.length()

    /** Something waits because LiferOS on the computer is older than this phone (it goes once the computer is updated). */
    fun waitsForUpdate(store: Store): Boolean {
        val list = store.outbox
        return (0 until list.length()).any { list.optJSONObject(it)?.optBoolean("old") == true }
    }

    /** A journal page waiting for this day: its newest text, with the typed words of every save before it. */
    fun waitingPage(store: Store, day: String): JSONObject? {
        val list = store.outbox
        for (i in list.length() - 1 downTo 0) {
            val e = list.optJSONObject(i) ?: continue
            if (e.optString("op") == "journal-save" && e.optJSONObject("args")?.optString("day") == day) return e.optJSONObject("args")
        }
        return null
    }

    @Synchronized
    private fun keep(store: Store, area: String, op: String, args: JSONObject, old: Boolean = false) {
        val list = store.outbox
        val kept = JSONArray()
        var typed = 0
        for (i in 0 until list.length()) {
            val e = list.optJSONObject(i) ?: continue
            val a = e.optJSONObject("args") ?: JSONObject()
            // One waiting page per day (its newest text, keeping the first save's starting point and every typed word).
            if (op == "journal-save" && e.optString("op") == op && a.optString("day") == args.optString("day")) {
                typed += a.optInt("typed")
                // LiferOS still has the text the first one started from.
                if (!args.has("firstBase")) args.put("firstBase", a.optString("firstBase", a.optString("baseHash")))
                continue
            }
            // One waiting ritual per ritual (the later one has how it felt), and one review of each kind per day.
            if (op == "ritual" && e.optString("op") == op && a.optString("id") == args.optString("id")) continue
            // One waiting reading session per session (the newest: its apps may have been labelled again).
            if (op == "reading" && e.optString("op") == op && a.optString("id") == args.optString("id")) continue
            // One waiting day of learning apps per day (the newest count of it).
            if (op == "learning" && e.optString("op") == op && a.optString("day") == args.optString("day")) continue
            // One waiting copy of each workout and activity (its id is the phone's own).
            if ((op == "workout-save" || op == "activity-save") && e.optString("op") == op && workoutIdOf(e) == args.optJSONObject("workout")?.optString("id")) {
                e.optString("argsFile").takeIf { it.isNotEmpty() }?.let { java.io.File(store.outboxDir, it).delete() }
                continue
            }
            // One waiting change per piece of gear (the newest); deleted before it went, neither goes.
            if ((op == "gear-save" || op == "gear-delete") && e.optString("op") == "gear-save" && a.optJSONObject("gear")?.optString("id") == (args.optJSONObject("gear")?.optString("id") ?: args.optString("id"))) continue
            // One waiting change per workout: the newest, written over the copy the first one started from.
            if (op == "workout-edit" && e.optString("op") == op && a.optJSONObject("workout")?.optString("id") == args.optJSONObject("workout")?.optString("id")) {
                a.optString("baseUpdatedAt").takeIf { it.isNotEmpty() }?.let { args.put("baseUpdatedAt", it) }
                continue
            }
            if (op == "review" && e.optString("op") == op && a.optString("day") == args.optString("day") && a.optString("kind") == args.optString("kind")) continue
            // One waiting copy of each routine and own exercise (the newest), a routine written over the copy the first change started from.
            if (op == "routine-save" && e.optString("op") == op && a.optJSONObject("routine")?.optString("id") == args.optJSONObject("routine")?.optString("id")) {
                a.optString("hash").takeIf { it.isNotEmpty() }?.let { args.put("hash", it) }
                continue
            }
            if (op == "exercise-save" && e.optString("op") == op && a.optJSONObject("exercise")?.optString("id") == args.optJSONObject("exercise")?.optString("id")) continue
            // One waiting copy of each meal (the newest), keeping the copy the first change started from.
            if (op == "meal-save" && e.optString("op") == op && a.optJSONObject("meal")?.optString("id") == args.optJSONObject("meal")?.optString("id")) {
                a.optString("baseUpdatedAt").takeIf { it.isNotEmpty() }?.let { args.put("baseUpdatedAt", it) }
                continue
            }
            // A meal deleted before it went: neither goes.
            if (op == "meal-delete" && e.optString("op") == "meal-save" && a.optJSONObject("meal")?.optString("id") == args.optString("id")) continue
            if (op == "food-set" && e.optString("op") == op) {
                for (key in a.keys()) if (!args.has(key)) args.put(key, a.get(key))
                continue
            }
            // The newest order only; settings merged, the newer of each.
            if (op == "routine-order" && e.optString("op") == op) continue
            if (op == "training-set" && e.optString("op") == op) {
                for (key in a.keys()) if (!args.has(key)) args.put(key, a.get(key))
                continue
            }
            kept.put(e)
        }
        if (op == "journal-save") {
            args.put("typed", args.optInt("typed") + typed)
            if (args.has("firstBase")) args.put("baseHash", args.getString("firstBase"))
        }
        val id = UUID.randomUUID().toString()
        val entry = JSONObject().put("id", id).put("area", area).put("op", op).put("at", System.currentTimeMillis())
        if (old) entry.put("old", true)
        val written = args.toString()
        if (written.length > INLINE) {
            java.io.File(store.outboxDir, "$id.json").writeText(written)
            entry.put("argsFile", "$id.json")
            args.optJSONObject("workout")?.optString("id")?.takeIf { it.isNotEmpty() }?.let { entry.put("workoutId", it) }
        } else entry.put("args", args)
        kept.put(entry)
        store.outbox = kept
    }

    @Synchronized
    private fun markOld(store: Store, id: String) {
        val list = store.outbox
        for (i in 0 until list.length()) list.optJSONObject(i)?.takeIf { it.optString("id") == id }?.put("old", true)
        store.outbox = list
    }

    /** What a waiting change carries (from its own file when it has pictures or files). */
    private fun argsOf(store: Store, e: JSONObject): JSONObject {
        val file = e.optString("argsFile")
        if (file.isNotEmpty()) return runCatching { JSONObject(java.io.File(store.outboxDir, file).readText()) }.getOrDefault(JSONObject())
        return JSONObject(e.optJSONObject("args")?.toString() ?: "{}")
    }

    /**
     * Sends what's waiting, in order, until LiferOS can't be reached again. A page that changed on the computer
     * meanwhile is kept for the person to choose (Store.journalConflict); anything LiferOS refuses is let go, saying
     * why. Answers how many went.
     */
    @Synchronized
    fun flush(store: Store): Int {
        var sent = 0
        // Changes the computer's LiferOS doesn't know yet: kept, and passed by this round so the rest still go.
        val later = mutableSetOf<String>()
        while (true) {
            val list = store.outbox
            val e = (0 until list.length()).mapNotNull { list.optJSONObject(it) }.firstOrNull { it.optString("id") !in later } ?: return sent
            val args = argsOf(store, e)
            args.remove("firstBase")
            try {
                val answer = Link.ask(store, e.optString("area", "temple"), e.getString("op"), args)
                if (answer?.optBoolean("conflict") == true) store.journalConflict = JSONObject().put("day", args.optString("day")).put("text", args.optString("text"))
            } catch (x: Exception) {
                if (olderLiferOS(x)) {
                    later += e.optString("id")
                    markOld(store, e.optString("id"))
                    continue
                }
                if (canWait(x)) return sent
                if (x is Forgotten) throw x
                store.outboxProblem = "Something you did on this phone didn’t reach LiferOS: ${x.message}"
            }
            // Gone (or let go): off the list, with its file. Something kept meanwhile stays.
            e.optString("argsFile").takeIf { it.isNotEmpty() }?.let { java.io.File(store.outboxDir, it).delete() }
            val now = store.outbox
            val rest = JSONArray()
            for (i in 0 until now.length()) now.optJSONObject(i)?.takeIf { it.optString("id") != e.optString("id") }?.let(rest::put)
            store.outbox = rest
            sent += 1
        }
    }
}
