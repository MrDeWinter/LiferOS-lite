package app.liferos.relay

import android.Manifest
import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.telephony.SmsManager
import org.json.JSONArray
import org.json.JSONObject

/**
 * Sends the texts written in LiferOS from this phone, as the person's own (they show in the phone's
 * Messages app too), each only once, and tells LiferOS how it went.
 */
object SmsSender {
    fun send(context: Context, store: Store, outbox: JSONArray) {
        for (i in 0 until outbox.length()) {
            val item = outbox.getJSONObject(i)
            val id = item.getString("id")
            // Never twice, even when LiferOS hands it over again before it has heard back.
            if (!store.remember("sending", id)) continue
            if (context.checkSelfPermission(Manifest.permission.SEND_SMS) != PackageManager.PERMISSION_GRANTED) {
                report(store, id, false, "LiferCompanion may not send texts on this phone: open LiferCompanion and allow Texts.")
                continue
            }
            val text = item.getString("text")
            try {
                val sms = manager(context)
                val parts = sms.divideMessage(text)
                val reports = ArrayList<PendingIntent>()
                for (part in parts.indices) {
                    val intent = Intent(context, SmsSentReceiver::class.java).putExtra("id", id).putExtra("part", part).putExtra("parts", parts.size)
                    reports += PendingIntent.getBroadcast(context, "$id#$part".hashCode(), intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
                }
                val to = "+" + item.getString("number")
                // Its copy in the phone's texts is matched to it later, so LiferOS keeps it once.
                store.rememberSent(id, item.getString("number"), text)
                if (parts.size == 1) sms.sendTextMessage(to, null, parts[0], reports[0], null) else sms.sendMultipartTextMessage(to, null, parts, reports, null)
            } catch (e: SecurityException) {
                // A text in several parts (long, or with emoji) needs the Phone permission too.
                report(store, id, false, "LiferCompanion may not send long texts or texts with emoji yet: open LiferCompanion and allow Phone.")
            } catch (e: Exception) {
                report(store, id, false, e.message ?: "The phone couldn’t send it.")
            }
        }
    }

    @Suppress("DEPRECATION")
    private fun manager(context: Context): SmsManager = if (Build.VERSION.SDK_INT >= 31) context.getSystemService(SmsManager::class.java) else SmsManager.getDefault()

    /**
     * How a text went, for LiferOS: the computer's relay gets it with the next connection, and a text written in the
     * online account (a `ptext-` id, which the computer may never have had) is told to the phone's own LiferOS too.
     */
    fun report(store: Store, id: String, ok: Boolean, error: String?) {
        store.queue(JSONObject().put("kind", "sent").put("id", id).put("ok", ok).apply { if (error != null) put("error", error) })
        RelayService.nudge()
        if (id.startsWith(TextReports.PREFIX)) TextReports.add(store, id, ok, error)
    }
}

/** Android says how sending went, part by part: the first failure, or the last part going, is the answer. */
class SmsSentReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val id = intent.getStringExtra("id") ?: return
        val part = intent.getIntExtra("part", 0)
        val parts = intent.getIntExtra("parts", 1)
        val store = Store(context)
        if (resultCode != Activity.RESULT_OK) {
            if (store.remember("reported", id)) SmsSender.report(store, id, false, why(resultCode))
        } else if (part == parts - 1 && store.remember("reported", id)) {
            SmsSender.report(store, id, true, null)
        }
    }

    private fun why(code: Int) = when (code) {
        SmsManager.RESULT_ERROR_NO_SERVICE -> "The phone had no signal."
        SmsManager.RESULT_ERROR_RADIO_OFF -> "The phone’s mobile network was off (airplane mode?)."
        else -> "The phone couldn’t send it."
    }
}
