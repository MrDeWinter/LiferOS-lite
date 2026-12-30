package app.liferos.relay

import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import kotlin.math.PI
import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

/**
 * A ritual on the phone (the Temple's Ritual Timer, ritual.ts on the computer): meditation, breathwork or
 * stillness for a set time, with an optional breathing guide and a soft bell every few minutes. It counts from
 * timestamps, so closing the app or turning the screen off never loses it; RitualService rings the bells and the
 * end on time with the screen off. Its minutes go to LiferOS when it ends (waiting on the phone when LiferOS can't
 * be reached), and again with how it felt; LiferOS counts it once either way.
 */
data class RunningRitual(
    val id: String,
    val title: String,
    val style: String,
    val minutes: Int,
    val pattern: String,
    val interval: Int,
    val sound: Boolean,
    val startedAt: Long,
    val pausedAt: Long? = null,
    val pausedMs: Long = 0,
    val finishedAt: Long? = null,
    val minutesDone: Int? = null,
    val feel: String? = null,
) {
    val plannedMs: Long get() = minutes * 60_000L
    val finished: Boolean get() = finishedAt != null
    val paused: Boolean get() = pausedAt != null && finishedAt == null

    fun elapsed(now: Long = System.currentTimeMillis()): Long = max(0, min((finishedAt ?: pausedAt ?: now) - startedAt - pausedMs, plannedMs))
    fun remaining(now: Long = System.currentTimeMillis()): Long = max(0, plannedMs - elapsed(now))
    /** When it runs out, as things stand (null while paused or over). */
    val endsAt: Long? get() = if (pausedAt != null || finishedAt != null) null else startedAt + pausedMs + plannedMs

    fun json(): JSONObject = JSONObject()
        .put("id", id).put("title", title).put("style", style).put("minutes", minutes).put("pattern", pattern).put("interval", interval).put("sound", sound)
        .put("startedAt", startedAt).put("pausedMs", pausedMs)
        .apply {
            pausedAt?.let { put("pausedAt", it) }
            finishedAt?.let { put("finishedAt", it) }
            minutesDone?.let { put("minutesDone", it) }
            feel?.let { put("feel", it) }
        }

    /** What LiferOS is told (src/lib/companion/temple.ts, the `ritual` change). */
    fun record(): JSONObject = JSONObject()
        .put("id", id).put("title", title).put("style", style).put("minutes", minutesDone ?: 0)
        .put("startedAt", startedAt).put("finishedAt", finishedAt ?: System.currentTimeMillis())
        .apply { feel?.let { put("feel", it) } }

    companion object {
        fun of(j: JSONObject) = RunningRitual(
            id = j.getString("id"),
            title = j.optString("title"),
            style = j.optString("style", "meditation"),
            minutes = j.optInt("minutes", 10),
            pattern = j.optString("pattern", "none"),
            interval = j.optInt("interval"),
            sound = j.optBoolean("sound", true),
            startedAt = j.getLong("startedAt"),
            pausedAt = if (j.has("pausedAt")) j.getLong("pausedAt") else null,
            pausedMs = j.optLong("pausedMs"),
            finishedAt = if (j.has("finishedAt")) j.getLong("finishedAt") else null,
            minutesDone = if (j.has("minutesDone")) j.getInt("minutesDone") else null,
            feel = j.optString("feel").takeIf { it.isNotEmpty() },
        )
    }
}

/** Starting, pausing and ending the phone's ritual, and telling LiferOS (from any thread but the main one). */
object RitualTimer {
    fun start(context: Context, store: Store, title: String, style: String, minutes: Int, pattern: String, interval: Int, sound: Boolean) {
        val id = "ph${System.currentTimeMillis().toString(36)}${(Math.random() * 1e6).toInt().toString(36)}"
        store.ritual = RunningRitual(id, title, style, minutes, pattern, interval, sound, startedAt = System.currentTimeMillis())
        store.ritualSetup = JSONObject().put("title", title).put("style", style).put("minutes", minutes).put("pattern", pattern).put("interval", interval).put("sound", sound)
        RitualService.start(context)
    }

    fun pause(context: Context, store: Store) {
        val r = store.ritual ?: return
        if (r.paused || r.finished) return
        store.ritual = r.copy(pausedAt = System.currentTimeMillis())
        RitualService.start(context)
    }

    fun resume(context: Context, store: Store) {
        val r = store.ritual ?: return
        val at = r.pausedAt ?: return
        if (r.finished) return
        store.ritual = r.copy(pausedAt = null, pausedMs = r.pausedMs + (System.currentTimeMillis() - at))
        RitualService.start(context)
    }

    /** Over: time up (`at` is when it ran out) or ended early. Its minutes are kept and sent. */
    fun finish(store: Store, at: Long = System.currentTimeMillis()): RunningRitual? {
        val r = store.ritual ?: return null
        if (r.finished) return r
        val pausedMs = r.pausedAt?.let { r.pausedMs + max(0, at - it) } ?: r.pausedMs
        val finishedAt = min(at, r.startedAt + pausedMs + r.plannedMs)
        val done = r.copy(pausedAt = null, pausedMs = pausedMs, finishedAt = finishedAt)
        val counted = done.copy(minutesDone = (done.elapsed(finishedAt) / 60_000).toInt())
        store.ritual = counted
        return counted
    }

    /** How it felt: kept, and sent again (LiferOS keeps one entry for the ritual, now with the feeling). */
    fun feel(store: Store, feel: String) {
        val r = store.ritual ?: return
        store.ritual = r.copy(feel = feel)
    }

    /** Tells LiferOS (or keeps it waiting): nothing under the shortest that counts. Answers what LiferOS said. */
    fun send(store: Store): JSONObject? {
        val r = store.ritual ?: return null
        if (!r.finished || (r.minutesDone ?: 0) < Rituals.MIN_MINUTES) return null
        return Outbox.send(store, "temple", "ritual", r.record())
    }

    fun dismiss(context: Context, store: Store) {
        store.ritual = null
        RitualService.stop(context)
        context.getSystemService(NotificationManager::class.java).cancel(Notifications.RITUAL_ID)
    }
}

/**
 * A soft bell, made here rather than played from a file: a few partials of a singing bowl fading out, for the
 * bells along the way, and three of them for the end. Played as an alarm sound, so it's heard when the phone is
 * silenced for the ritual (and at the alarm volume the person set).
 */
object Chimes {
    private const val RATE = 44_100

    private fun strike(seconds: Double, at: Double, out: FloatArray, gain: Float) {
        val start = (at * RATE).toInt()
        val partials = doubleArrayOf(1.0, 2.0, 2.76, 5.40)
        val levels = doubleArrayOf(1.0, 0.45, 0.32, 0.12)
        val base = 528.0
        for (i in 0 until (seconds * RATE).toInt()) {
            val n = start + i
            if (n >= out.size) break
            val t = i.toDouble() / RATE
            // A quick swell, then a long fade (higher partials fade sooner).
            val attack = min(1.0, t / 0.012)
            var v = 0.0
            for (p in partials.indices) v += levels[p] * exp(-t * (1.1 + p * 0.9)) * sin(2 * PI * base * partials[p] * t)
            out[n] += (v * attack * gain).toFloat()
        }
    }

    private fun play(samples: FloatArray) {
        val pcm = ShortArray(samples.size) { (samples[it].coerceIn(-1f, 1f) * Short.MAX_VALUE * 0.6f).toInt().toShort() }
        val track = AudioTrack.Builder()
            .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
            .setAudioFormat(AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(RATE).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
            .setTransferMode(AudioTrack.MODE_STATIC)
            .setBufferSizeInBytes(pcm.size * 2)
            .build()
        track.write(pcm, 0, pcm.size)
        track.play()
        Thread {
            Thread.sleep(samples.size * 1000L / RATE + 200)
            runCatching { track.release() }
        }.start()
    }

    /** One soft bell along the way. */
    fun bell() = runCatching {
        val out = FloatArray(RATE * 4)
        strike(4.0, 0.0, out, 0.35f)
        play(out)
    }

    /** The end: three bells. */
    fun end() = runCatching {
        val out = FloatArray(RATE * 7)
        for ((i, at) in doubleArrayOf(0.0, 1.6, 3.2).withIndex()) strike(4.0, at, out, if (i == 2) 0.45f else 0.38f)
        play(out)
    }
}

/**
 * Keeps the ritual on time with the screen off: rings its bells and its end, and says on a notification how long
 * is left. Runs only while a ritual runs (not while it's paused), holding the phone awake no longer than that.
 */
class RitualService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private var loop: Job? = null
    private var wake: PowerManager.WakeLock? = null
    private lateinit var store: Store

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        store = Store(this)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val r = store.ritual
        // Android wants the notification first, every time it's asked to start (even just to stop again).
        val notification = r?.let(::notification) ?: Notification.Builder(this, Notifications.RITUAL).setSmallIcon(R.drawable.ic_stat_relay).setContentTitle("Ritual").build()
        if (Build.VERSION.SDK_INT >= 29) startForeground(Notifications.RITUAL_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK) else startForeground(Notifications.RITUAL_ID, notification)
        if (r == null || r.finished || r.paused) {
            loop?.cancel()
            wake?.takeIf { it.isHeld }?.release()
            if (r == null) stopForeground(STOP_FOREGROUND_REMOVE) else {
                show(r)
                stopForeground(STOP_FOREGROUND_DETACH)
            }
            stopSelf()
            return START_NOT_STICKY
        }
        wake?.takeIf { it.isHeld }?.release()
        wake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "LiferCompanion:ritual").apply { acquire(r.remaining() + 60_000) }
        loop?.cancel()
        loop = scope.launch { run() }
        return START_NOT_STICKY
    }

    private suspend fun run() {
        var r = store.ritual ?: return
        val start = r.startedAt + r.pausedMs
        // The next bell after now (bells along the way, none at the very end).
        var nextBell = if (r.interval > 0) {
            val every = r.interval * 60_000L
            val done = r.elapsed() / every + 1
            done * every
        } else Long.MAX_VALUE
        while (true) {
            r = store.ritual ?: return
            if (r.finished || r.paused) return
            val elapsed = System.currentTimeMillis() - start
            if (elapsed >= r.plannedMs) break
            if (elapsed >= nextBell) {
                if (r.sound) Chimes.bell()
                nextBell += r.interval * 60_000L
            }
            delay(min(1000L, max(50L, min(nextBell, r.plannedMs) - elapsed)))
        }
        val done = RitualTimer.finish(store, start + r.plannedMs) ?: return
        if (done.sound) Chimes.end()
        show(done)
        // Tells LiferOS (or keeps it waiting) off the main thread.
        runCatching { RitualTimer.send(store) }
        delay(8000)
        wake?.takeIf { it.isHeld }?.release()
        stopForeground(STOP_FOREGROUND_DETACH)
        stopSelf()
    }

    private fun open(): PendingIntent = PendingIntent.getActivity(this, 7, Intent(this, MainActivity::class.java).setAction(MainActivity.RITUAL), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    private fun notification(r: RunningRitual): Notification = Notification.Builder(this, Notifications.RITUAL)
        .setSmallIcon(R.drawable.ic_stat_relay)
        .setContentTitle(r.title.ifBlank { Rituals.styleLabel(r.style) })
        .setContentText(if (r.paused) "Paused" else "${r.minutes} min")
        .setContentIntent(open())
        .setOngoing(!r.finished)
        .setCategory(Notification.CATEGORY_PROGRESS)
        .apply {
            r.endsAt?.let {
                setWhen(it)
                setUsesChronometer(true)
                setChronometerCountDown(true)
            }
        }
        .build()

    /** The notification as things stand: running, paused, or done with its minutes. */
    private fun show(r: RunningRitual) {
        val manager = getSystemService(NotificationManager::class.java)
        if (!r.finished) {
            manager.notify(Notifications.RITUAL_ID, notification(r))
            return
        }
        val minutes = r.minutesDone ?: 0
        val text = if (minutes >= Rituals.MIN_MINUTES) "$minutes min · +${minutes * Rituals.XP_PER_MINUTE} XP · How do you feel?" else "Shorter than ${Rituals.MIN_MINUTES} minutes, so it isn’t counted."
        manager.notify(
            Notifications.RITUAL_ID,
            Notification.Builder(this, Notifications.RITUAL)
                .setSmallIcon(R.drawable.ic_stat_relay)
                .setContentTitle("Ritual done")
                .setContentText(text)
                .setContentIntent(open())
                .setAutoCancel(true)
                .build(),
        )
    }

    override fun onDestroy() {
        scope.cancel()
        wake?.takeIf { it.isHeld }?.release()
        super.onDestroy()
    }

    companion object {
        fun start(context: Context) {
            runCatching { context.startForegroundService(Intent(context, RitualService::class.java)) }
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, RitualService::class.java))
        }
    }
}
