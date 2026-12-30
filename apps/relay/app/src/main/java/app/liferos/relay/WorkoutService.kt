package app.liferos.relay

import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * The workout on this phone, while it runs (Training.kt's Session): its notification, with how long the workout has
 * been going or the rest counting down, both by Android's own chronometer (nothing wakes every second to redraw it),
 * and the ring and buzz when rest is over, with the screen off too. Only during rest is a wake lock held, and only
 * until it ends: the service sleeps until then rather than ticking. On Android 16 it asks to show as a Live Update.
 * It goes when the workout is finished or put away.
 */
class WorkoutService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private var rest: Job? = null
    private var wake: PowerManager.WakeLock? = null
    private lateinit var store: Store
    /** A paired heart-rate strap's readings during the workout, and which workout they're for. */
    private var heart: Job? = null
    private var heartFor: String? = null

    /**
     * The workout's heart: with a heart-rate strap paired, its reading every
     * 5 seconds goes into the workout's own file (TrackFile, the workout's id), which finishing sends to LiferOS for its
     * heart, zones, calories and effort. Nothing is read without a strap, or while a run or walk records (it has them).
     */
    private fun followHeart(s: Session) {
        if (heartFor == s.id && heart?.isActive == true) return
        heart?.cancel()
        val straps = store.sensors.filter { it.kind == "heart" }
        if (straps.isEmpty() || !Sensors.allowed(this) || store.recording?.started == true) return
        heartFor = s.id
        Sensors.connect(this, straps)
        heart = scope.launch {
            while (true) {
                val now = System.currentTimeMillis()
                val going = store.session
                if (going == null || going.id != s.id) break
                Sensors.fresh(Sensors.heart, now)?.let { TrackFile.append(store, s.id, RecPoint(t = (now - s.startedAt) / 1000.0, hr = it)) }
                delay(5_000)
            }
        }
    }

    private fun stopHeart() {
        heart?.cancel()
        heart = null
        if (heartFor != null && store.recording?.started != true) Sensors.disconnect()
        heartFor = null
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        store = Store(this)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val session = store.session
        // Android wants the notification first, every time it's asked to start (even just to stop again).
        val shown = session?.let(::notification) ?: Notification.Builder(this, Notifications.WORKOUT).setSmallIcon(R.drawable.ic_stat_relay).setContentTitle("Workout").build()
        if (Build.VERSION.SDK_INT >= 29) startForeground(Notifications.WORKOUT_ID, shown, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK) else startForeground(Notifications.WORKOUT_ID, shown)
        if (session == null) {
            rest?.cancel()
            release()
            stopHeart()
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
            return START_NOT_STICKY
        }
        followHeart(session)
        rest?.cancel()
        // What rings next: the end of rest, or a cardio stretch reaching its time goal.
        val goal = session.exercises.getOrNull(session.current)?.planned?.firstOrNull()?.seconds
        val cardioAt = if (session.cardioSince != null && !session.cardioRang && goal != null) session.cardioSince + goal * 1000L else null
        val until = session.restUntil?.takeIf { !session.restRang } ?: cardioAt
        val left = (until ?: 0) - System.currentTimeMillis()
        if (until != null && left > 0) {
            release()
            wake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "LiferCompanion:rest").apply { acquire(left + 15_000) }
            rest = scope.launch {
                delay(left)
                val now = store.session
                // Changed meanwhile (a set ticked, rest skipped, the stretch stopped): this isn't the one running any more.
                if (now == null) return@launch
                if (now.restUntil == until) store.session = now.copy(restRang = true)
                else if (now.cardioSince != null && cardioAt == until) store.session = now.copy(cardioRang = true)
                else return@launch
                if (store.restSound) Chimes.bell()
                buzz()
                getSystemService(NotificationManager::class.java).notify(Notifications.WORKOUT_ID, notification(store.session ?: return@launch))
                RestBeat.tell()
                release()
            }
        } else release()
        return START_NOT_STICKY
    }

    private fun release() {
        wake?.takeIf { it.isHeld }?.release()
        wake = null
    }

    private fun buzz() = runCatching {
        val vibrator = if (Build.VERSION.SDK_INT >= 31) getSystemService(VibratorManager::class.java).defaultVibrator else @Suppress("DEPRECATION") getSystemService(Vibrator::class.java)
        vibrator.vibrate(VibrationEffect.createWaveform(longArrayOf(0, 180, 120, 180), -1))
    }

    private fun open(): PendingIntent = PendingIntent.getActivity(this, 11, Intent(this, MainActivity::class.java).setAction(MainActivity.WORKOUT), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    private fun skip(): PendingIntent = PendingIntent.getBroadcast(this, 12, Intent(this, RestReceiver::class.java).setAction(RestReceiver.SKIP), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    private fun notification(s: Session): Notification {
        val now = System.currentTimeMillis()
        val e = s.exercises.getOrNull(s.current)
        val resting = s.restUntil != null && s.restUntil > now && !s.restRang
        val cardio = s.cardioSince
        val goal = e?.planned?.firstOrNull()
        val title = when {
            cardio != null -> (e?.name ?: "Cardio") + if (s.cardioRang) ": time goal reached" else ""
            resting -> "Rest"
            s.restRang -> "Rest’s over"
            else -> s.title
        }
        val text = when {
            cardio != null -> listOfNotNull(goal?.seconds?.let { "Goal " + Training.secondsWords(it) }, goal?.metres?.let { Training.metresWords(it) }).joinToString(" · ").ifBlank { "Going" } + ". Come back to LiferCompanion and press Stop when you’re done."
            e == null -> "${s.setsDone} sets done"
            resting || s.restRang -> "Next: ${e.name}, set ${(e.done.size + 1).coerceAtMost(e.plannedSets)} of ${e.plannedSets}"
            else -> "${e.name} · set ${(e.done.size + 1).coerceAtMost(e.plannedSets)} of ${e.plannedSets} · ${s.setsDone} sets done"
        }
        return Notification.Builder(this, Notifications.WORKOUT)
            .setSmallIcon(R.drawable.ic_stat_relay)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(Notification.BigTextStyle().bigText(text))
            .setContentIntent(open())
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(if (resting) Notification.CATEGORY_ALARM else Notification.CATEGORY_WORKOUT)
            .setShowWhen(true)
            .setUsesChronometer(true)
            .apply {
                if (cardio != null) setWhen(cardio)
                else if (resting) {
                    setWhen(s.restUntil)
                    setChronometerCountDown(true)
                    addAction(Notification.Action.Builder(null, "Skip rest", skip()).build())
                } else setWhen(s.startedAt)
                if (Build.VERSION.SDK_INT >= 36) runCatching { setRequestPromotedOngoing(true) }
            }
            .build()
    }

    override fun onDestroy() {
        stopHeart()
        scope.cancel()
        release()
        super.onDestroy()
    }

    companion object {
        /** Starts, or brings up to date, the workout's notification and rest (after any change to the session). */
        fun update(context: Context) {
            runCatching { context.startForegroundService(Intent(context, WorkoutService::class.java)) }
        }
    }
}

/** "Skip rest" from the notification. */
class RestReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != SKIP) return
        val store = Store(context)
        store.session?.let { store.session = it.copy(restUntil = null, restTotal = 0, restRang = false) }
        WorkoutService.update(context)
        RestBeat.tell()
    }

    companion object {
        const val SKIP = "app.liferos.relay.REST_SKIP"
    }
}

/** Tells the open screen that the session changed outside it (rest rang, rest skipped from the notification). */
object RestBeat {
    private val listeners = mutableSetOf<() -> Unit>()
    fun listen(l: () -> Unit): () -> Unit {
        synchronized(listeners) { listeners += l }
        return { synchronized(listeners) { listeners -= l } }
    }
    fun tell() = synchronized(listeners) { listeners.toList() }.forEach { runCatching(it) }
}
