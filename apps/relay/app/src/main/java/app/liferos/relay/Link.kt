package app.liferos.relay

import android.os.Build
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/** LiferOS doesn't know this phone any more (taken off in LiferOS, or set up again elsewhere). */
class Forgotten(message: String) : Exception(message)

/** LiferOS couldn't be reached: the phone isn't on the same network (or on Tailscale), or the computer is off. */
class Unreachable(message: String) : IOException(message)

/** LiferOS answered, but didn't do what was asked: its words, and what kind of no ("closed": no LiferOS window is open; "off": turned off for this phone). */
class Refused(message: String, val code: String) : Exception(message)

/**
 * Talking to LiferOS on the computer: every request and answer is sealed with this phone's key. LiferOS can be
 * reached more than one way (the home network, Tailscale from anywhere): the one that answered last is tried
 * first, then the others. Only an answer sealed with this phone's key counts, so something else answering at an
 * address on another network is just passed by.
 */
object Link {
    private const val PATH = "/api/liferos/relay/phone"

    fun appInfo(): JSONObject = JSONObject().put("versionCode", BuildConfig.VERSION_CODE).put("versionName", BuildConfig.VERSION_NAME)

    private fun post(host: String, body: JSONObject, readTimeoutMs: Int, connectTimeoutMs: Int = 8_000): Pair<Int, JSONObject?> {
        val connection = try {
            (URL("http://$host$PATH").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = connectTimeoutMs
                readTimeout = readTimeoutMs
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
            }
        } catch (e: Exception) {
            throw Unreachable("LiferOS’s address isn’t right ($host).")
        }
        try {
            connection.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            val code = connection.responseCode
            val stream = if (code < 400) connection.inputStream else connection.errorStream
            val text = stream?.bufferedReader()?.use { it.readText() }
            return code to text?.let { runCatching { JSONObject(it) }.getOrNull() }
        } catch (e: IOException) {
            throw Unreachable("LiferOS didn’t answer at $host.")
        } finally {
            connection.disconnect()
        }
    }

    /** One request to LiferOS, the ways to it in turn; answers what it sent back. */
    fun call(store: Store, action: String, params: JSONObject = JSONObject(), readTimeoutMs: Int = 30_000): JSONObject {
        val hosts = store.hosts
        val device = store.device
        val keyText = store.key
        if (hosts.isEmpty() || device == null || keyText == null) throw Forgotten("LiferCompanion isn’t connected to LiferOS.")
        val key = Envelope.key(keyText)
        var missed: IOException? = null
        for ((index, host) in hosts.withIndex()) {
            // Sealed afresh for each way: every request carries its own one-off token.
            val (iv, data) = Envelope.seal(key, Envelope.stamp(JSONObject(params.toString()).put("action", action)))
            val (code, reply) = try {
                // A computer that's on answers within a second at home or through Tailscale; one that's off shouldn't
                // keep the phone waiting long before its own LiferOS answers.
                post(host, JSONObject().put("device", device).put("iv", iv).put("data", data), readTimeoutMs, if (index == 0) 5_000 else 3_000)
            } catch (e: Unreachable) {
                missed = e
                continue
            }
            val said = reply?.optString("error")?.takeIf { it.isNotBlank() }
            // Only LiferOS's own refusal (in its words) means it forgot this phone.
            if (code == 401 && said != null) throw Forgotten(said)
            if (code != 200 || reply == null || !reply.has("iv")) {
                if (said != null) throw IOException(said)
                missed = Unreachable("LiferOS isn’t at $host.")
                continue
            }
            val opened = try {
                Envelope.open(key, reply.getString("iv"), reply.getString("data"))
            } catch (e: Exception) {
                missed = Unreachable("Something other than LiferOS answered at $host.")
                continue
            }
            store.reached(host)
            store.reachable = true
            if (store.unreachableAt != 0L) store.unreachableAt = 0
            return opened
        }
        store.reachable = false
        throw missed as? Unreachable ?: Unreachable("LiferOS didn’t answer.")
    }

    /**
     * What only the computer has, so it's asked first there: its mailboxes (Mail, and saying yes to an agent's request,
     * which sends from them), agents in The Business (chat lists them beside people), reading a meal's photo (The
     * Business), and the body's hour by hour (Health Connect's days are kept where they arrive, never online). Everything
     * else lives in the online account, so the phone's own LiferOS answers it first, whether the computer is on or not.
     */
    private fun computerFirst(area: String, op: String): Boolean = when (area) {
        "mail", "chat", "phone" -> true
        "notifications" -> op == "approve"
        "temple" -> op in COMPUTER_TEMPLE_OPS
        else -> false
    }

    /** The journal's day carries the computer's own calendars (iCal addresses kept on that device). */
    private val COMPUTER_TEMPLE_OPS = setOf("food-read", "food-reading", "health-sync", "health", "body-set", "journal")

    /**
     * A question for LiferOS (Today, the Temple…). What lives in the online account is answered by the phone's own
     * LiferOS (OnlineRunner: the website, signed in to the account), so it never waits on a computer that's off; what
     * only the computer has ([computerFirst]) is asked there first, and the phone's own answers when it can't be reached
     * or LiferOS isn't open there (after a miss, for a minute, the computer isn't tried). Answers what was said, or
     * throws Refused with its words.
     */
    fun ask(store: Store, area: String, op: String, args: JSONObject = JSONObject()): JSONObject? {
        // Mail signs in to the mail server and sends through it, which LiferOS waits longer for; so does saying yes to
        // an agent's request (it's sent then).
        val slow = area == "mail" || (area == "notifications" && op == "approve")
        val timeout = if (slow) 45_000 else 25_000
        if (!computerFirst(area, op) && OnlineRunner.canAnswer(store)) {
            try {
                return OnlineRunner.ask(store, area, op, args, timeout.toLong())
            } catch (e: Unreachable) {
                // The phone's own couldn't open (no network, not signed in): the computer may still answer.
                if (!store.paired) throw e
            } catch (e: Refused) {
                // Still opening there ("closed"), or the website's LiferOS is older than this app and doesn't know the
                // question yet ("unknown"): the computer may answer meanwhile.
                if ((e.code != "closed" && e.code != "unknown") || !store.paired) throw e
            }
            val reply = call(store, "ask", JSONObject().put("area", area).put("op", op).put("args", args), readTimeoutMs = timeout)
            if (!reply.optBoolean("ok")) throw Refused(reply.optString("error").ifBlank { "LiferOS couldn’t do that." }, reply.optString("code"))
            return reply.optJSONObject("answer")
        }
        val missedLately = System.currentTimeMillis() - store.unreachableAt < 60_000
        if (!(OnlineRunner.ready && (!store.paired || missedLately))) {
            try {
                val reply = call(store, "ask", JSONObject().put("area", area).put("op", op).put("args", args), readTimeoutMs = timeout)
                if (!reply.optBoolean("ok")) throw Refused(reply.optString("error").ifBlank { "LiferOS couldn’t do that." }, reply.optString("code"))
                return reply.optJSONObject("answer")
            } catch (e: Unreachable) {
                store.unreachableAt = System.currentTimeMillis()
                if (!OnlineRunner.canAnswer(store)) throw e
            } catch (e: Forgotten) {
                if (!OnlineRunner.canAnswer(store)) throw e
            } catch (e: Refused) {
                // "closed": the computer answered, but no LiferOS window is open there.
                if (e.code != "closed" || !OnlineRunner.canAnswer(store)) throw e
            }
        }
        // The phone's own LiferOS, opened for this if it isn't open (OnlineRunner.ask waits for it).
        return OnlineRunner.ask(store, area, op, args, timeout.toLong())
    }

    /**
     * Pairs this phone with LiferOS: the code and key came with the link from LiferOS's pairing code
     * (the key never crossed the network). Answers LiferOS's first answer (who's in the CRM, and so on).
     */
    fun pair(store: Store, host: String, others: List<String>, code: String, keyText: String, personName: String?, deviceName: String): JSONObject {
        val key = Envelope.key(keyText)
        val payload = JSONObject()
            .put("action", "pair")
            .put("name", deviceName)
            .put("model", "${Build.MANUFACTURER} ${Build.MODEL}".trim())
            .put("android", Build.VERSION.RELEASE)
            .put("app", appInfo())
        val (iv, data) = Envelope.seal(key, Envelope.stamp(payload))
        val (status, reply) = post(host, JSONObject().put("code", code).put("iv", iv).put("data", data), 20_000)
        if (status != 200 || reply == null || !reply.has("iv")) throw IOException(reply?.optString("error")?.takeIf { it.isNotBlank() } ?: "LiferOS answered $status.")
        val answer = Envelope.open(key, reply.getString("iv"), reply.getString("data"))
        store.pairWith(host, others, answer.getString("device"), keyText, personName)
        answer.optJSONArray("hosts")?.let(store::keepHosts)
        store.reachable = true
        if (answer.optBoolean("peopleKnown")) answer.optJSONArray("people")?.let(store::setPeople)
        store.seq = answer.optLong("seq")
        store.lastContact = System.currentTimeMillis()
        return answer
    }
}
