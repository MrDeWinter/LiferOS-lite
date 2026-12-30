package app.liferos.relay

import android.util.Log
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

/**
 * How texts written in the online account went (relay/phoneTexts.ts, ids `ptext-…`), told to the phone's own LiferOS
 * (CompanionHost's `phone/text-sent`), which keeps it on the text and puts a sent one on the timeline. Kept on the phone
 * until told, so a report made while it couldn't be reached goes later: at once when it can, with the connection's
 * round when the computer is off (RelayService), and with the news check (NewsJob). Telling twice is safe.
 */
object TextReports {
    const val PREFIX = "ptext-"
    private const val KEY = "textReports"
    private const val MOST = 200

    @Synchronized
    fun add(store: Store, id: String, ok: Boolean, error: String?) {
        val list = waiting(store)
        val kept = JSONArray()
        for (i in 0 until list.length()) list.optJSONObject(i)?.takeIf { it.optString("id") != id }?.let(kept::put)
        kept.put(JSONObject().put("id", id).put("ok", ok).apply { if (error != null) put("error", error) })
        while (kept.length() > MOST) kept.remove(0)
        store.prefs.edit().putString(KEY, kept.toString()).apply()
        RelayApp.work.launch { flush(store) }
    }

    private fun waiting(store: Store): JSONArray = runCatching { JSONArray(store.prefs.getString(KEY, "[]") ?: "[]") }.getOrDefault(JSONArray())

    @Synchronized
    private fun drop(store: Store, id: String) {
        val list = waiting(store)
        val kept = JSONArray()
        for (i in 0 until list.length()) list.optJSONObject(i)?.takeIf { it.optString("id") != id }?.let(kept::put)
        store.prefs.edit().putString(KEY, kept.toString()).apply()
    }

    /** Tells the phone's own LiferOS what waits to be told (opening it if needed). Off the main thread. */
    fun flush(store: Store) {
        val list = waiting(store)
        if (list.length() == 0 || !OnlineRunner.canAnswer(store)) return
        for (i in 0 until list.length()) {
            val report = list.optJSONObject(i) ?: continue
            try {
                OnlineRunner.ask(store, "phone", "text-sent", report, 25_000)
                drop(store, report.optString("id"))
            } catch (e: Refused) {
                // A text the account doesn't have (taken away meanwhile): nothing more to tell.
                if (e.code != "closed") drop(store, report.optString("id"))
                return
            } catch (e: Exception) {
                Log.w(Updater.TAG, "A text's report waits for LiferOS", e)
                return
            }
        }
    }
}
