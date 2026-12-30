package app.liferos.relay

import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import org.json.JSONObject

/**
 * The games on the phone's Games channel (an invitation to play together and a game that ended,
 * never rallies): LiferOS's window says when one comes (src/lib/companion/games.ts, useGameNotices), the
 * connection's next answer brings it (RelayService), and tapping it opens the Games tab on that game.
 */
object GameNotes {
    const val CHANNEL = "companion-games"
    /** Set in the store when one comes, so an open Games tab asks LiferOS again. */
    const val NEWS = "gameNews"
    const val TAB = "gamesTab"

    fun idOf(key: String) = key.hashCode()

    fun show(context: Context, note: JSONObject) {
        val key = note.optString("key")
        if (key.isEmpty()) return
        val tab = note.optString("ref").ifBlank { "raid" }
        val open = Intent(context, MainActivity::class.java).setAction(MainActivity.GAMES).putExtra(TAB, tab)
        val tap = PendingIntent.getActivity(context, idOf(key), open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val text = note.optString("text")
        val notification = Notification.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_relay)
            .setContentTitle(note.optString("title").ifBlank { "The games" })
            .setContentText(text)
            .setStyle(Notification.BigTextStyle().bigText(text))
            .setCategory(Notification.CATEGORY_SOCIAL)
            .setContentIntent(tap)
            .setAutoCancel(true)
            .build()
        context.getSystemService(NotificationManager::class.java).notify(idOf(key), notification)
        Store(context).prefs.edit().putLong(NEWS, System.currentTimeMillis()).apply()
    }
}
