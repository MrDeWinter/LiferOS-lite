package app.liferos.relay

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import org.json.JSONArray
import org.json.JSONObject

/**
 * Reminders before calendar events, rung by the phone itself (2026-12-10: LiferOS without the desktop app), so they
 * come on time with the computer off and nothing of LiferOS open. The phone's own LiferOS works out the next day's
 * reminders from the person's calendar (CompanionHost, `useReminderAlarms`) and hands the whole list over each time it
 * looks; this sets an alarm for each and takes back the ones no longer there (an event moved or deleted). Alarms are
 * inexact (Android may ring them a few minutes late while the phone sleeps), so no exact-alarm permission is needed;
 * a restart clears them, and the next look (NewsJob) sets them again. Each reminder rings once.
 */
class CalendarAlarms : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val key = intent.getStringExtra("key") ?: return
        if (!rang(context, key)) ring(context, key, intent.getStringExtra("title").orEmpty(), intent.getStringExtra("text").orEmpty())
    }

    companion object {
        const val CHANNEL = "companion-calendar"
        private const val SET = "calendarAlarms"
        private const val RANG = "calendarRang"
        /** A reminder whose time came while the phone wasn't told yet still rings this late, not later. */
        private const val LATE_MS = 10 * 60_000L

        private fun pending(context: Context, key: String, title: String = "", text: String = "") = PendingIntent.getBroadcast(
            context,
            key.hashCode(),
            Intent(context, CalendarAlarms::class.java).setAction("reminder:$key").putExtra("key", key).putExtra("title", title).putExtra("text", text),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )

        /** Whether this reminder rang already (remembered two days), marking it rung if not. */
        @Synchronized
        private fun rang(context: Context, key: String): Boolean {
            val prefs = Store(context).prefs
            val now = System.currentTimeMillis()
            val rang = runCatching { JSONObject(prefs.getString(RANG, "{}") ?: "{}") }.getOrDefault(JSONObject())
            if (rang.has(key)) return true
            val keep = JSONObject()
            rang.keys().forEach { k -> if (now - rang.optLong(k) < 2 * 24 * 3_600_000L) keep.put(k, rang.optLong(k)) }
            keep.put(key, now)
            prefs.edit().putString(RANG, keep.toString()).apply()
            return false
        }

        private fun ring(context: Context, key: String, title: String, text: String) {
            val manager = context.getSystemService(NotificationManager::class.java)
            manager.createNotificationChannel(NotificationChannel(CHANNEL, "Calendar", NotificationManager.IMPORTANCE_HIGH).apply { description = "Reminders before your events." })
            if (!manager.areNotificationsEnabled()) return
            val open = PendingIntent.getActivity(context, 9, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
            manager.notify(
                key.hashCode(),
                Notification.Builder(context, CHANNEL)
                    .setSmallIcon(R.drawable.ic_stat_relay)
                    .setContentTitle(title.ifBlank { "An event" })
                    .setContentText(text)
                    .setCategory(Notification.CATEGORY_REMINDER)
                    .setContentIntent(open)
                    .setAutoCancel(true)
                    .build(),
            )
        }

        /** The whole list of reminders coming up (key, at, title, text): each set, those no longer there taken back. */
        @Synchronized
        fun schedule(context: Context, list: JSONArray) {
            val alarms = context.getSystemService(AlarmManager::class.java) ?: return
            val prefs = Store(context).prefs
            val now = System.currentTimeMillis()
            val before = runCatching { JSONArray(prefs.getString(SET, "[]") ?: "[]") }.getOrDefault(JSONArray())
            val keys = mutableSetOf<String>()
            for (i in 0 until list.length()) {
                val r = list.optJSONObject(i) ?: continue
                val key = r.optString("key").takeIf { it.isNotBlank() } ?: continue
                val at = r.optLong("at")
                val title = r.optString("title")
                val text = r.optString("text")
                if (at <= now) {
                    // Its time came while nothing could ring it: now, if it isn't long past.
                    if (now - at < LATE_MS && !rang(context, key)) ring(context, key, title, text)
                    continue
                }
                keys += key
                alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending(context, key, title, text))
            }
            for (i in 0 until before.length()) {
                val key = before.optString(i)
                if (key.isNotBlank() && key !in keys) alarms.cancel(pending(context, key))
            }
            prefs.edit().putString(SET, JSONArray(keys.toList()).toString()).apply()
        }
    }
}
