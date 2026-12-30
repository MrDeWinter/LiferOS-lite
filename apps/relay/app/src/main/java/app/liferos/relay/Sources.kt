package app.liferos.relay

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.CallLog
import android.provider.Telephony
import org.json.JSONObject

/**
 * Reads the phone's texts and call log for what's new with people in the CRM. Rows with anyone else
 * are only looked at to be skipped: nothing of them is kept or sent. The first look (once LiferOS has
 * said who's in the CRM) reads the last 30 days.
 */
class Sources(private val context: Context, private val store: Store) {

    /** New CRM texts and calls go in the queue; answers the new calls worth asking a note about. */
    fun collect(): List<JSONObject> {
        if (!store.peopleKnown) return emptyList()
        val people = store.people
        val country = Phones.country(context)
        texts(people, country).forEach(store::queue)
        val calls = calls(people, country)
        calls.forEach(store::queue)
        return calls.filter { !it.optBoolean("history") && it.optInt("seconds") > 0 && it.optString("direction") in setOf("in", "out") }
    }

    private fun allowed(permission: String) = context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

    private fun texts(people: Map<String, String>, country: String): List<JSONObject> {
        if (!allowed(Manifest.permission.READ_SMS)) return emptyList()
        val last = store.lastSmsId
        val first = last < 0
        // After the first look, what's new, and the last few again: a text being sent turns "sent" a moment later.
        val selection = if (first) "${Telephony.Sms.DATE} > ?" else "${Telephony.Sms._ID} > ?"
        val argument = if (first) (System.currentTimeMillis() - HISTORY_MS).toString() else (last - RECHECK).coerceAtLeast(0).toString()
        val events = mutableListOf<JSONObject>()
        var newest = last
        runCatching {
            context.contentResolver.query(
                Telephony.Sms.CONTENT_URI,
                arrayOf(Telephony.Sms._ID, Telephony.Sms.ADDRESS, Telephony.Sms.BODY, Telephony.Sms.DATE, Telephony.Sms.TYPE),
                selection,
                arrayOf(argument),
                "${Telephony.Sms._ID} ASC",
            )?.use { rows ->
                while (rows.moveToNext()) {
                    val id = rows.getLong(0)
                    if (id > newest) newest = id
                    val direction = when (rows.getInt(4)) {
                        Telephony.Sms.MESSAGE_TYPE_INBOX -> "in"
                        Telephony.Sms.MESSAGE_TYPE_SENT -> "out"
                        else -> null
                    } ?: continue
                    val number = Phones.digits(rows.getString(1), country) ?: continue
                    if (number !in people) continue
                    if (!store.remember("texts", "sms-$id")) continue
                    val body = rows.getString(2) ?: ""
                    val at = rows.getLong(3)
                    events += JSONObject()
                        .put("kind", "sms")
                        .put("id", "sms-$id")
                        .put("number", number)
                        .put("direction", direction)
                        .put("at", at)
                        .put("text", body.take(TEXT_LIMIT))
                        .apply {
                            if (first) put("history", true)
                            // A text Relay sent for LiferOS: LiferOS already has it under its own id.
                            if (direction == "out") store.sentFor(number, body, at)?.let { put("outbox", it) }
                        }
                }
            }
        }
        if (first) newest = maxOf(newest, newestId(Telephony.Sms.CONTENT_URI, Telephony.Sms._ID))
        store.lastSmsId = maxOf(newest, 0)
        return events
    }

    private fun calls(people: Map<String, String>, country: String): List<JSONObject> {
        if (!allowed(Manifest.permission.READ_CALL_LOG)) return emptyList()
        val last = store.lastCallId
        val first = last < 0
        val selection = if (first) "${CallLog.Calls.DATE} > ?" else "${CallLog.Calls._ID} > ?"
        val argument = if (first) (System.currentTimeMillis() - HISTORY_MS).toString() else last.toString()
        val events = mutableListOf<JSONObject>()
        var newest = last
        runCatching {
            context.contentResolver.query(
                CallLog.Calls.CONTENT_URI,
                arrayOf(CallLog.Calls._ID, CallLog.Calls.NUMBER, CallLog.Calls.TYPE, CallLog.Calls.DATE, CallLog.Calls.DURATION),
                selection,
                arrayOf(argument),
                "${CallLog.Calls._ID} ASC",
            )?.use { rows ->
                while (rows.moveToNext()) {
                    val id = rows.getLong(0)
                    if (id > newest) newest = id
                    val direction = when (rows.getInt(2)) {
                        CallLog.Calls.INCOMING_TYPE -> "in"
                        CallLog.Calls.OUTGOING_TYPE -> "out"
                        CallLog.Calls.MISSED_TYPE, CallLog.Calls.VOICEMAIL_TYPE -> "missed"
                        CallLog.Calls.REJECTED_TYPE -> "declined"
                        else -> null
                    } ?: continue
                    val number = Phones.digits(rows.getString(1), country) ?: continue
                    if (number !in people) continue
                    if (!store.remember("calls", "call-$id")) continue
                    events += JSONObject()
                        .put("kind", "call")
                        .put("id", "call-$id")
                        .put("number", number)
                        .put("direction", direction)
                        .put("at", rows.getLong(3))
                        .put("seconds", rows.getLong(4))
                        .apply { if (first) put("history", true) }
                }
            }
        }
        if (first) newest = maxOf(newest, newestId(CallLog.Calls.CONTENT_URI, CallLog.Calls._ID))
        store.lastCallId = maxOf(newest, 0)
        return events
    }

    private fun newestId(uri: Uri, column: String): Long = runCatching {
        context.contentResolver.query(uri, arrayOf(column), null, null, "$column DESC")?.use { if (it.moveToFirst()) it.getLong(0) else -1L } ?: -1L
    }.getOrDefault(-1L)

    companion object {
        private const val HISTORY_MS = 30L * 24 * 60 * 60 * 1000
        private const val RECHECK = 50
        private const val TEXT_LIMIT = 5000
    }
}
