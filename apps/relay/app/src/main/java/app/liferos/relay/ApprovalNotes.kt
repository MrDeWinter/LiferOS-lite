package app.liferos.relay

import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import android.os.Build
import kotlinx.coroutines.launch
import org.json.JSONObject

/**
 * What an agent asks the person to approve (sending an email or a message, sharing, running a flow), as a
 * notification: LiferOS's window says when a request comes and when it's answered anywhere (src/lib/companion/
 * notices.ts), the connection's next answer brings it (RelayService), and it shows here with the computer's own words
 * for yes and no. Either needs the phone unlocked (Android 12 and later), and goes to LiferOS on the computer, which
 * does it from the person's own accounts; the notification then says what came of it. Tapping it opens the
 * notifications screen.
 */
object ApprovalNotes {
    const val CHANNEL = "companion-approvals"
    /** Set in the store when a request comes or goes, so an open LiferCompanion asks for its notifications again. */
    const val NEWS = "approvalNews"
    const val ID = "id"
    const val YES = "yes"

    /** One per request, by its id. */
    fun idOf(requestId: String) = "approval:$requestId".hashCode()

    /** Requests answered from this phone's notification: their notification says what came of it, and stays for that. */
    val answeredHere: MutableSet<String> = java.util.Collections.synchronizedSet(mutableSetOf())

    fun show(context: Context, note: JSONObject) {
        val requestId = note.optString("ref")
        if (requestId.isEmpty()) return
        val manager = context.getSystemService(NotificationManager::class.java)
        Store(context).prefs.edit().putLong(NEWS, System.currentTimeMillis()).apply()
        // Answered (here, on the computer or elsewhere): its notification goes.
        if (note.optString("kind") == "approval-done") {
            if (requestId !in answeredHere) manager.cancel(idOf(requestId))
            return
        }
        val title = note.optString("title").ifBlank { "An agent is asking" }
        val text = note.optString("text")
        val open = Intent(context, MainActivity::class.java).setAction(MainActivity.NOTICES)
        val tap = PendingIntent.getActivity(context, idOf(requestId), open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val notification = Notification.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_relay)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(Notification.BigTextStyle().bigText(text))
            .setCategory(Notification.CATEGORY_REMINDER)
            .setContentIntent(tap)
            .setAutoCancel(true)
            .addAction(action(context, requestId, true, note.optString("yes").ifBlank { "Yes" }))
            .addAction(action(context, requestId, false, note.optString("no").ifBlank { "No" }))
            .build()
        manager.notify(idOf(requestId), notification)
    }

    private fun action(context: Context, requestId: String, yes: Boolean, label: String): Notification.Action {
        val intent = Intent(context, ApprovalReceiver::class.java).putExtra(ID, requestId).putExtra(YES, yes)
        // Each answer its own intent (the request code tells them apart).
        val pending = PendingIntent.getBroadcast(context, idOf(requestId) * 2 + if (yes) 1 else 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val builder = Notification.Action.Builder(Icon.createWithResource(context, R.drawable.ic_stat_relay), label, pending)
        // Only with the phone unlocked: nobody answers for the person from their lock screen.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) builder.setAuthenticationRequired(true)
        return builder.build()
    }

    /** The notification, saying what's happening or what came of it (and going by itself once it's done). */
    fun say(context: Context, requestId: String, text: String, done: Boolean) {
        val open = Intent(context, MainActivity::class.java).setAction(MainActivity.NOTICES)
        val notification = Notification.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_relay)
            .setContentTitle(text)
            .setContentIntent(PendingIntent.getActivity(context, idOf(requestId), open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
            .setOnlyAlertOnce(true)
            .apply { if (done) setTimeoutAfter(6_000) else setProgress(0, 0, true) }
            .build()
        context.getSystemService(NotificationManager::class.java).notify(idOf(requestId), notification)
    }
}

/**
 * Send it / Don't send (Allow it / Don't allow), from the notification. The answer goes to LiferOS on the computer,
 * which sends from the person's own accounts; that can take half a minute, so it runs in the app's own work (the
 * connection's foreground service keeps LiferCompanion running) rather than holding the notification's broadcast.
 */
class ApprovalReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val requestId = intent.getStringExtra(ApprovalNotes.ID).orEmpty()
        if (requestId.isEmpty()) return
        val yes = intent.getBooleanExtra(ApprovalNotes.YES, false)
        val app = context.applicationContext
        ApprovalNotes.answeredHere.add(requestId)
        ApprovalNotes.say(app, requestId, if (yes) "Asking LiferOS to do it…" else "Telling LiferOS no…", done = false)
        RelayApp.work.launch {
            val store = Store(app)
            val said = runCatching { Link.ask(store, "notifications", if (yes) "approve" else "decline", JSONObject().put("id", requestId)) }.fold(
                { answer -> answer?.optJSONObject("item")?.optJSONObject("approval")?.optString("outcome")?.takeIf { it.isNotBlank() } ?: "Done." },
                // LiferOS's own words when it refused; when it couldn't be heard, it may still have gone: the list says.
                { e -> if (e is Refused) e.message ?: "LiferOS couldn’t do it." else "No answer from LiferOS. Open LiferCompanion’s notifications to see whether it went." },
            )
            ApprovalNotes.say(app, requestId, said, done = true)
            store.prefs.edit().putLong(ApprovalNotes.NEWS, System.currentTimeMillis()).apply()
        }
    }
}
