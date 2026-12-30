package app.liferos.relay

import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.RemoteInput
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import android.provider.Settings
import org.json.JSONObject

/**
 * Notes after calls: calls are never recorded. After a call with someone in the CRM, LiferCompanion asks if
 * there's anything to note: typed right in the notification, or in LiferCompanion's note screen (which can open
 * by itself, when the person chose so and allowed "Display over other apps").
 */
object CallNotes {
    const val NOTE = "note"

    fun ask(context: Context, store: Store, call: JSONObject) {
        val callId = call.getString("id")
        if (!store.remember("asked", callId)) return
        val number = call.getString("number")
        val name = store.nameOf(number) ?: "+$number"
        val seconds = call.optInt("seconds")
        val notificationId = callId.hashCode()
        val screen = NotesActivity.intent(context, callId, number, name, seconds, call.optString("direction"), call.optLong("at"))
        val open = PendingIntent.getActivity(context, notificationId, screen, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val replyIntent = Intent(context, NotesReceiver::class.java).putExtra("call", callId).putExtra("number", number).putExtra("notification", notificationId)
        // Typing in a notification needs a mutable intent (Android adds what was typed).
        val reply = PendingIntent.getBroadcast(context, notificationId, replyIntent, PendingIntent.FLAG_MUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val input = RemoteInput.Builder(NOTE).setLabel("A note for LiferOS").build()
        val action = Notification.Action.Builder(Icon.createWithResource(context, R.drawable.ic_stat_relay), "Add a note", reply).addRemoteInput(input).build()
        val notification = Notification.Builder(context, Notifications.NOTES)
            .setSmallIcon(R.drawable.ic_stat_relay)
            .setContentTitle("Call with $name")
            .setContentText("${Phones.duration(seconds)} · Anything to note for LiferOS?")
            .setContentIntent(open)
            .setAutoCancel(true)
            .addAction(action)
            .build()
        context.getSystemService(NotificationManager::class.java).notify(notificationId, notification)
        if (store.openNotesByItself && Settings.canDrawOverlays(context)) {
            runCatching { context.startActivity(screen.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        }
    }

    /** The note goes to LiferOS with the call (on the CRM person's timeline). */
    fun save(context: Context, callId: String, number: String, notes: String) {
        Store(context).queue(JSONObject().put("kind", "call-notes").put("id", callId).put("number", number).put("notes", notes.take(5000)).put("at", System.currentTimeMillis()))
        context.getSystemService(NotificationManager::class.java).cancel(callId.hashCode())
        RelayService.nudge()
    }
}

/** A note typed right in the notification. */
class NotesReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val callId = intent.getStringExtra("call") ?: return
        val number = intent.getStringExtra("number") ?: return
        val notificationId = intent.getIntExtra("notification", callId.hashCode())
        val note = RemoteInput.getResultsFromIntent(intent)?.getCharSequence(CallNotes.NOTE)?.toString()?.trim()
        if (note.isNullOrEmpty()) return
        CallNotes.save(context, callId, number, note)
        // The notification says it's kept, then goes by itself.
        val kept = Notification.Builder(context, Notifications.NOTES)
            .setSmallIcon(R.drawable.ic_stat_relay)
            .setContentTitle("Note kept")
            .setContentText("It goes to LiferOS with the call.")
            .setTimeoutAfter(4_000)
            .build()
        context.getSystemService(NotificationManager::class.java).notify(notificationId, kept)
    }
}
