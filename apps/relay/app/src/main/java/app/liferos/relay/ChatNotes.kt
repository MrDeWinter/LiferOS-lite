package app.liferos.relay

import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.RemoteInput
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/**
 * What's new in chat, as notifications: LiferOS's window says when an agent answers or someone writes (by the
 * computer's own unread rules, so something read there isn't announced), the connection's next answer brings it
 * (RelayService), and it shows here, one per conversation, unless that conversation is open on the phone. Reply in
 * the notification sends the answer as the Chat tab does (waiting on the phone when LiferOS can't be reached).
 */
object ChatNotes {
    const val CHANNEL = "companion-chat"
    const val REPLY = "reply"
    /** Set in the store when chat news comes, so an open LiferCompanion shows the badge at once. */
    const val NEWS = "chatNews"

    /** Whether Android shows LiferCompanion's chat notifications (the app's notifications, and the Chat channel). */
    fun shown(context: Context): Boolean {
        val manager = context.getSystemService(NotificationManager::class.java)
        val channel = manager.getNotificationChannel(CHANNEL)
        return manager.areNotificationsEnabled() && (channel == null || channel.importance != NotificationManager.IMPORTANCE_NONE)
    }

    /** One per conversation, by its key ("agent:<id>", "person:<chat id>"). */
    fun idOf(key: String) = key.hashCode()

    /** Where what was shown is remembered (one line per note: its identity and when it was shown). */
    private const val TOLD = "notesTold"
    /** How long a note is remembered as shown: longer than any host tells news again. */
    private const val TOLD_DAYS = 45L
    private const val TOLD_MOST = 600

    /**
     * Whether this note was shown already. A note can come from the computer's LiferOS and from the phone's own, and
     * the phone's own tells what's waiting each time it opens (NewsJob), so each is shown once. A game's and a
     * request's key is that one event's; a chat's key is its conversation, so there the message's time counts too.
     */
    @Synchronized
    private fun toldBefore(context: Context, note: JSONObject): Boolean {
        val kind = note.optString("kind")
        val time = if (kind == "person" || kind == "agent") "|${note.optString("at").ifBlank { note.optString("text").take(80) }}" else ""
        val id = "$kind|${note.optString("key")}$time"
        val prefs = Store(context).prefs
        val now = System.currentTimeMillis()
        val told = runCatching { JSONObject(prefs.getString(TOLD, "{}") ?: "{}") }.getOrDefault(JSONObject())
        if (told.has(id)) return true
        val keep = JSONObject()
        val cutoff = now - TOLD_DAYS * 24 * 3_600_000L
        val recent = told.keys().asSequence().map { it to told.optLong(it) }.filter { it.second >= cutoff }.sortedByDescending { it.second }.take(TOLD_MOST - 1)
        for ((k, at) in recent) keep.put(k, at)
        keep.put(id, now)
        prefs.edit().putString(TOLD, keep.toString()).apply()
        return false
    }

    /** What came with the connection's answer: chat news here, an agent's requests to ApprovalNotes. */
    fun show(context: Context, notes: JSONArray) {
        var chat = false
        // Texts written in LiferOS for this phone to send, handed over by its own LiferOS (each id sent once).
        val texts = JSONArray()
        for (i in 0 until notes.length()) {
            val note = notes.optJSONObject(i) ?: continue
            if (note.optString("kind") == "text") {
                texts.put(note)
                continue
            }
            // The calendar's reminders coming up, as a whole list (CalendarAlarms sets and takes back alarms).
            if (note.optString("kind") == "reminders") {
                note.optJSONArray("list")?.let { runCatching { CalendarAlarms.schedule(context, it) } }
                continue
            }
            // Taking back a request's notification ("approval-done") always goes through.
            if (note.optString("kind") != "approval-done" && toldBefore(context, note)) continue
            when (note.optString("kind")) {
                "approval", "approval-done" -> ApprovalNotes.show(context, note)
                "game" -> GameNotes.show(context, note)
                else -> {
                    show(context, note)
                    chat = true
                }
            }
        }
        if (chat) Store(context).prefs.edit().putLong(NEWS, System.currentTimeMillis()).apply()
        if (texts.length() > 0) SmsSender.send(context, Store(context), texts)
    }

    private fun show(context: Context, note: JSONObject) {
        val key = note.optString("key")
        if (key.isEmpty() || key == ChatModel.onScreen) return
        val id = idOf(key)
        val kind = note.optString("kind")
        val title = note.optString("title").ifBlank { if (kind == "agent") "The Business" else "Chat" }
        val text = note.optString("text").ifBlank { "New message" }
        val open = Intent(context, MainActivity::class.java).setAction(MainActivity.CHAT).putExtras(extras(note))
        val tap = PendingIntent.getActivity(context, id, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        // Typing in a notification needs a mutable intent (Android adds what was typed).
        val replyIntent = Intent(context, ChatReplyReceiver::class.java).putExtras(extras(note))
        val reply = PendingIntent.getBroadcast(context, id, replyIntent, PendingIntent.FLAG_MUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val input = RemoteInput.Builder(REPLY).setLabel("Message $title").build()
        val action = Notification.Action.Builder(Icon.createWithResource(context, R.drawable.ic_stat_relay), "Reply", reply).addRemoteInput(input).build()
        val notification = Notification.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_relay)
            .setContentTitle(if (kind == "agent") "$title answered" else title)
            .setContentText(text)
            .setStyle(Notification.BigTextStyle().bigText(text))
            .setCategory(Notification.CATEGORY_MESSAGE)
            .setContentIntent(tap)
            .setAutoCancel(true)
            .addAction(action)
            .build()
        context.getSystemService(NotificationManager::class.java).notify(id, notification)
    }

    private fun extras(note: JSONObject) = android.os.Bundle().apply {
        putString("key", note.optString("key"))
        putString("kind", note.optString("kind"))
        putString("ref", note.optString("ref"))
        putString("companyId", note.optString("companyId"))
        putString("title", note.optString("title"))
    }

    /** Who a notification's conversation is with, for the Chat tab. */
    fun withOf(intent: Intent): ChatWith? {
        val ref = intent.getStringExtra("ref")?.takeIf { it.isNotEmpty() } ?: return null
        val title = intent.getStringExtra("title").orEmpty()
        return when (intent.getStringExtra("kind")) {
            "agent" -> ChatWith.Agent(ref, intent.getStringExtra("companyId").orEmpty(), title.ifBlank { "Agent" }, "", "")
            "person" -> ChatWith.Person(ref, title.ifBlank { "Chat" }, "", "", "")
            else -> null
        }
    }
}

/** An answer typed right in the notification. */
class ChatReplyReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val words = RemoteInput.getResultsFromIntent(intent)?.getCharSequence(ChatNotes.REPLY)?.toString()?.trim()
        val key = intent.getStringExtra("key").orEmpty()
        val ref = intent.getStringExtra("ref").orEmpty()
        val kind = intent.getStringExtra("kind").orEmpty()
        val title = intent.getStringExtra("title").orEmpty()
        if (words.isNullOrEmpty() || ref.isEmpty()) return
        val pending = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            val store = Store(context)
            val (op, args) = if (kind == "agent") "agent-send" to JSONObject().put("agent", ref).put("companyId", intent.getStringExtra("companyId").orEmpty())
            else "person-send" to JSONObject().put("person", ref)
            args.put("opId", UUID.randomUUID().toString().replace("-", "").take(16)).put("text", words)
            val said = runCatching { Outbox.send(store, "chat", op, args) }.fold(
                { answer -> if (answer == null) "Kept on this phone: it’s sent as soon as LiferOS can be reached." else "Sent to $title." },
                { e -> "Not sent: ${e.message ?: "LiferOS couldn’t send it."}" },
            )
            // The notification says what happened, then goes by itself.
            val done = Notification.Builder(context, ChatNotes.CHANNEL)
                .setSmallIcon(R.drawable.ic_stat_relay)
                .setContentTitle(title.ifBlank { "Chat" })
                .setContentText(said)
                .setTimeoutAfter(5_000)
                .build()
            context.getSystemService(NotificationManager::class.java).notify(ChatNotes.idOf(key), done)
            pending.finish()
        }
    }
}
