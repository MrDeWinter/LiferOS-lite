package app.liferos.relay

import android.content.Context
import android.util.Log
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/**
 * Newer LiferCompanions for a phone with no computer (2026-12-11): the website keeps the newest one beside itself
 * (`npm run web:deploy` puts it at /download/LiferCompanion.apk with /download/lifercompanion.json), so such a phone
 * looks there, at most every six hours (as it opens, and from the news check), and is offered it as a phone paired with
 * a computer is offered the computer's. The offer carries the file's address and SHA-256, which Updater checks; Android
 * itself only installs an update signed with the same key. A phone paired with a computer gets its updates from there.
 */
object WebsiteUpdates {
    private const val EVERY_MS = 6 * 3_600_000L
    private const val ASKED = "websiteUpdateAskedAt"

    /** Off the main thread. */
    fun check(context: Context, store: Store, force: Boolean = false) {
        if (store.paired) return
        val website = store.website.trimEnd('/')
        if (!website.startsWith("https://")) return
        val now = System.currentTimeMillis()
        if (!force && now - store.prefs.getLong(ASKED, 0) < EVERY_MS) return
        store.prefs.edit().putLong(ASKED, now).apply()
        try {
            val connection = (URL("$website/download/lifercompanion.json").openConnection() as HttpURLConnection).apply {
                connectTimeout = 8_000
                readTimeout = 15_000
                useCaches = false
            }
            val newest = try {
                if (connection.responseCode != 200) return
                JSONObject(connection.inputStream.bufferedReader().use { it.readText() })
            } finally {
                connection.disconnect()
            }
            val path = newest.optString("url")
            // Only the website's own file.
            if (!path.startsWith("/download/") || newest.optString("sha256").length != 64) return
            val offer = JSONObject(newest.toString()).put("url", website + path)
            store.keepNewest(offer)
            if (offer.optInt("versionCode") > BuildConfig.VERSION_CODE) Notifications.offerUpdate(context, store, offer)
        } catch (e: Exception) {
            Log.w(Updater.TAG, "Couldn't ask the website for a newer LiferCompanion", e)
        }
    }
}
