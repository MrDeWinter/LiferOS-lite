package app.liferos.relay

import android.Manifest
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.database.ContentObserver
import android.net.ConnectivityManager
import android.net.Network
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.provider.CallLog
import android.provider.Telephony
import android.util.Log
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.cancel
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.selects.select
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONArray
import org.json.JSONObject

/**
 * LiferCompanion's connection to LiferOS, kept while the phone runs (a foreground service, so Android lets it
 * stay). It sends what's new with CRM people as soon as it happens, takes texts to send from LiferOS (LiferOS
 * answers its long wait the moment there's one), and when LiferOS can't be reached (away from home without
 * Tailscale, or the computer off) it keeps everything and tries again, at once when the phone joins a network.
 */
class RelayService : Service() {
    private val job = SupervisorJob()
    private val scope = CoroutineScope(job + Dispatchers.IO)
    private val nudges = Channel<Unit>(Channel.CONFLATED)
    private lateinit var store: Store
    private lateinit var sources: Sources
    private var waiting: Deferred<JSONObject?>? = null
    private var textsWatched = false
    private var callsWatched = false
    private var networkCallback: ConnectivityManager.NetworkCallback? = null

    private val observer by lazy {
        object : ContentObserver(Handler(Looper.getMainLooper())) {
            override fun onChange(selfChange: Boolean) {
                nudges.trySend(Unit)
            }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        store = Store(this)
        sources = Sources(this, store)
        goForeground(store.status ?: "Connecting to LiferOS…")
        running = this
        watchNetwork()
        scope.launch { run() }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (!store.paired) {
            stopSelf()
            return START_NOT_STICKY
        }
        nudges.trySend(Unit)
        return START_STICKY
    }

    override fun onDestroy() {
        running = null
        runCatching { contentResolver.unregisterContentObserver(observer) }
        networkCallback?.let { callback -> runCatching { getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(callback) } }
        job.cancel()
        super.onDestroy()
    }

    private fun goForeground(text: String) {
        val notification = Notifications.service(this, text)
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(Notifications.SERVICE_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING)
        } else {
            startForeground(Notifications.SERVICE_ID, notification)
        }
    }

    private fun show(text: String) {
        if (store.status == text) return
        store.status = text
        getSystemService(NotificationManager::class.java).notify(Notifications.SERVICE_ID, Notifications.service(this, text))
    }

    private fun allowed(permission: String) = checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

    /** New texts and calls wake the connection at once (watched as soon as Relay may read them). */
    private fun watchPhone() {
        if (!textsWatched && allowed(Manifest.permission.READ_SMS)) {
            textsWatched = runCatching { contentResolver.registerContentObserver(Telephony.Sms.CONTENT_URI, true, observer) }.isSuccess
        }
        if (!callsWatched && allowed(Manifest.permission.READ_CALL_LOG)) {
            callsWatched = runCatching { contentResolver.registerContentObserver(CallLog.Calls.CONTENT_URI, true, observer) }.isSuccess
        }
    }

    /** Back on a network (home Wi-Fi): LiferOS is tried at once. */
    private fun watchNetwork() {
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                nudges.trySend(Unit)
            }
        }
        runCatching {
            getSystemService(ConnectivityManager::class.java).registerDefaultNetworkCallback(callback)
            networkCallback = callback
        }
    }

    private suspend fun permissions(): JSONObject {
        // Health Connect: whether it may read anything, and in the background (Settings → Phone shows both).
        val (health, healthBackground) = runCatching { Health.report(this) }.getOrDefault(false to false)
        return JSONObject()
            .put("texts", allowed(Manifest.permission.READ_SMS) && allowed(Manifest.permission.SEND_SMS))
            .put("longTexts", allowed(Manifest.permission.READ_PHONE_STATE))
            .put("calls", allowed(Manifest.permission.READ_CALL_LOG))
            .put("notifications", Build.VERSION.SDK_INT < 33 || allowed(Manifest.permission.POST_NOTIFICATIONS))
            .put("battery", getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(packageName))
            .put("health", health)
            .put("healthBackground", healthBackground)
    }

    private suspend fun run() {
        var failures = 0
        while (scope.isActive) {
            if (!store.paired) {
                stopSelf()
                return
            }
            watchPhone()
            try {
                sources.collect().forEach { CallNotes.ask(this, store, it) }
                val batch = store.queued()
                val reply = Link.call(
                    store,
                    "sync",
                    JSONObject()
                        .put("events", JSONArray(batch))
                        .put("app", Link.appInfo())
                        .put("permissions", permissions())
                        .put("update", Updater.report(this, store)),
                )
                store.sent(batch)
                take(reply)
                // What was done on the phone while LiferOS couldn't be reached (rituals, journal pages, reviews).
                if (Outbox.waiting(store) > 0) Outbox.flush(store)
                // Health Connect's newest, every half hour, when it may read in the background.
                Health.round(this, store)
                // Time in learning apps (Duolingo and others), every quarter of an hour.
                runCatching { Learning.round(this, store) }.onFailure { if (it is Forgotten) throw it }
                failures = 0
                store.lastContact = System.currentTimeMillis()
                // The computer answers: the phone's own LiferOS closes once nothing has used it for a while.
                OnlineRunner.closeIfIdle(store)
                val way = if (store.throughTailscale) " through Tailscale" else ""
                show((store.personName?.let { "Connected to $it’s LiferOS" } ?: "Connected to LiferOS") + way)
                awaitWork()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Forgotten) {
                store.forget()
                show("Not connected: ${e.message}")
                stopSelf()
                return
            } catch (e: Unreachable) {
                failures += 1
                // The computer is out of reach: the phone's own LiferOS opens (and stays open while it is, so chat and
                // requests come at once).
                if (OnlineRunner.whenReady(20_000)) {
                    // The computer is off or out of reach: what it would have done, the phone's own LiferOS does.
                    offlineRound()
                    show("Your computer is off or out of reach: LiferCompanion is working with your online account")
                } else {
                    show(
                        if (store.knowsTailscale) "Waiting for LiferOS: is your computer on, with Tailscale on there and on this phone?"
                        else "Waiting for LiferOS: it catches up when this phone is on the same Wi‑Fi as your computer",
                    )
                }
                withTimeoutOrNull(backoff(failures)) { nudges.receive() }
            } catch (e: Exception) {
                failures += 1
                show(
                    when {
                        e !is Unreachable -> "LiferOS: ${e.message}"
                        store.knowsTailscale -> "Waiting for LiferOS: is your computer on, with Tailscale on there and on this phone?"
                        else -> "Waiting for LiferOS: it catches up when this phone is on the same Wi‑Fi as your computer"
                    },
                )
                withTimeoutOrNull(backoff(failures)) { nudges.receive() }
            }
        }
    }

    /**
     * A round with the computer off, through the phone's own LiferOS (OnlineRunner): new texts and calls with CRM
     * people go on their timelines (they stay queued for the computer too, which finds them there already), and what
     * waited on the phone (rituals, journal pages, health, learning apps) goes in.
     */
    private suspend fun offlineRound() {
        runCatching {
            val logged = store.loggedOnline
            val fresh = store.queued().filter { val id = it.optString("id"); id.isNotBlank() && id !in logged && !it.has("outbox") && it.optString("kind") != "sent" }
            if (fresh.isNotEmpty()) {
                OnlineRunner.ask(store, "phone", "events", JSONObject().put("events", JSONArray(fresh)), 25_000)
                store.loggedOnline = logged + fresh.map { it.optString("id") }
            }
        }.onFailure { Log.w(Updater.TAG, "Couldn't put texts and calls online", it) }
        runCatching { if (Outbox.waiting(store) > 0) Outbox.flush(store) }
        runCatching { Health.round(this, store) }
        runCatching { Learning.round(this, store) }
        // How texts written in the online account went, for its own LiferOS.
        runCatching { TextReports.flush(store) }
    }

    /** What LiferOS answered: who's in the CRM, texts to send, the ways to it, a newer LiferCompanion. */
    private fun take(reply: JSONObject) {
        if (reply.optBoolean("peopleKnown")) reply.optJSONArray("people")?.let(store::setPeople)
        reply.optJSONArray("hosts")?.let(store::keepHosts)
        // What this phone may open, kept for when it answers itself with the computer off (OnlineRunner).
        reply.optJSONObject("access")?.let { store.access = it }
        // Mailboxes the person sent this phone (Settings → Phone): to the phone's own LiferOS, for Mail with the computer off.
        reply.optJSONArray("mailboxes")?.let { OnlineRunner.giveMailboxes(store, it) }
        if (reply.has("seq")) store.seq = reply.getLong("seq")
        reply.optJSONArray("outbox")?.let { SmsSender.send(this, store, it) }
        // What's new in chat: an agent's answer, a message from someone.
        reply.optJSONArray("notes")?.let { runCatching { ChatNotes.show(this, it) } }
        // The newest LiferCompanion: kept for its screen, and offered in a notification (which never stops the connection).
        val apk = reply.optJSONObject("apk")
        store.keepNewest(apk)
        if (apk != null) runCatching { Notifications.offerUpdate(this, store, apk) }.onFailure { Log.w(Updater.TAG, "Couldn't offer the update", it) }
    }

    /** Waits for LiferOS (a text to send) or the phone (a new text or call, a note), whichever comes first. */
    private suspend fun awaitWork() {
        val wait = waiting?.takeUnless { it.isCompleted } ?: scope.async {
            runCatching { Link.call(store, "wait", JSONObject().put("since", store.seq), 70_000) }.getOrNull()
        }.also { waiting = it }
        select<Unit> {
            wait.onAwait { reply ->
                // No answer (LiferOS restarting, or out of reach): a moment's pause, then round again.
                if (reply != null) take(reply) else withTimeoutOrNull(5_000) { nudges.receive() }
            }
            nudges.onReceive { }
        }
    }

    private fun backoff(failures: Int): Long = when (failures) {
        1 -> 15_000L
        2 -> 30_000L
        3 -> 60_000L
        4 -> 120_000L
        else -> 300_000L
    }

    companion object {
        @Volatile
        private var running: RelayService? = null

        /** Something to send now (a note, a report on a text): the running connection takes it at once. */
        fun nudge() {
            running?.nudges?.trySend(Unit)
        }

        /** Starts (or wakes) the connection: from Relay's screen, after pairing, when the phone starts. */
        fun start(context: Context) {
            if (!Store(context).paired) return
            runCatching { context.startForegroundService(Intent(context, RelayService::class.java)) }
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, RelayService::class.java))
        }
    }
}
