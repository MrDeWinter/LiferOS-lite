package app.liferos.relay

import android.Manifest
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.location.Location
import android.os.Build
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.speech.tts.TextToSpeech
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.Locale

/** What the recording screen shows, a second at a time (ActivityService keeps it). */
data class LiveView(
    val recording: Recording? = null,
    val timer: Double = 0.0,
    val elapsed: Double = 0.0,
    val distance: Double = 0.0,
    val moving: Double = 0.0,
    val paceNow: Double? = null,
    val paceAvg: Double? = null,
    val ascent: Double = 0.0,
    val hr: Int? = null,
    val cad: Int? = null,
    val pw: Int? = null,
    /** GPS: off, finding (no fix good enough yet), ok, or weak (a fix, but a poor one). */
    val gps: String = "off",
    val accuracy: Float? = null,
    val position: Pair<Double, Double>? = null,
    val route: List<Pair<Double, Double>> = emptyList(),
    val splits: List<LiveSplit> = emptyList(),
    /** Where the lap going now began: the timer and distance. */
    val lapTimer: Double = 0.0,
    val lapDistance: Double = 0.0,
    val steps: Long? = null,
    val unit: String = "km",
)

/**
 * A run, walk, hike or ride while it records, with the screen off too: a foreground
 * service of type location (Android lets GPS run with the screen off only so), with a partial wake lock while it goes.
 * GPS through Android's fused location every second (fixes worse than 30 m are left out of the route), the phone's
 * barometer for altitude and its step sensor for cadence where it has them, and the Bluetooth sensors paired in the
 * Train view. Each point goes into the points' file as it comes (Recording.kt); auto-pause when standing still; a buzz
 * and, if wanted, a spoken split at each km or mile; the notification with the timer and the distance. Everything it
 * does is read from and kept in the store (Store.recording), so the app or the service starting again carries on.
 */
class ActivityService : Service(), SensorEventListener {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private lateinit var store: Store
    private var wake: PowerManager.WakeLock? = null
    private var locating = false
    private var sensing = false
    private var ticker: Job? = null
    private var speech: TextToSpeech? = null
    private var speechReady = false
    private var stats: LiveStats? = null
    private var statsFor: String? = null
    private var unit = "km"
    // GPS fixes over the last few seconds (ms, lat, lng), for auto-pause.
    private val fixes = ArrayDeque<Triple<Long, Double, Double>>()
    private var lastMovingAt = 0L
    private var gpsAlt: Double? = null
    private var gpsAltAt = 0L
    // The barometer's altitude, averaged over the last second.
    private var pressureSum = 0.0
    private var pressureCount = 0
    private var baroAlt: Double? = null
    private val stepTimes = ArrayDeque<Long>()
    private var stepCounter: Long? = null
    private var lastNotified = 0L

    private val location = object : LocationCallback() {
        override fun onLocationResult(result: LocationResult) {
            for (loc in result.locations) onFix(loc)
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        store = Store(this)
        unit = store.training?.distanceUnit ?: "km"
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            PAUSE -> store.recording?.let { pause(it) }
            RESUME -> store.recording?.let { resume(it) }
            LAP -> store.recording?.let { lap(it) }
        }
        val r = store.recording
        // Android wants the notification first, every time it's asked to start (even just to stop again). Started
        // again by Android after the app was closed, it may refuse GPS's type: then as a timer, which keeps it going.
        val shown = runCatching { startForeground(NOTIFICATION_ID, notification(r), types(r)) }.isSuccess ||
            runCatching { startForeground(NOTIFICATION_ID, notification(r), if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK else 0) }.isSuccess
        if (!shown) {
            stopSelf()
            return START_NOT_STICKY
        }
        if (r == null || r.state == "finished") {
            stopEverything()
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
            Live.view.value = Live.view.value.copy(recording = r, gps = "off")
            return START_NOT_STICKY
        }
        unit = store.training?.distanceUnit ?: "km"
        ensureStats(r)
        if (!r.indoor) startLocation()
        if (r.started) startSensing(r) else stopSensing()
        if (r.going) acquire() else release()
        if (r.going && r.indoor) startTicker() else if (!r.going) stopTicker()
        if (store.spokenSplits && r.started && speech == null) speech = TextToSpeech(this) { status -> speechReady = status == TextToSpeech.SUCCESS }.also { tts -> runCatching { tts.language = if (Locale.getDefault().language == "en") Locale.getDefault() else Locale.UK } }
        publish(r)
        return START_STICKY
    }

    /** The foreground service's types: location when it may use GPS, the paired sensors' connection, else a timer. */
    private fun types(r: Recording?): Int {
        if (Build.VERSION.SDK_INT < 29) return 0
        var types = 0
        val fine = checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
        if (r != null && !r.indoor && fine) types = types or ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
        if (Build.VERSION.SDK_INT >= 34 && store.sensors.isNotEmpty() && Sensors.allowed(this)) types = types or ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE
        if (types == 0) types = ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
        return types
    }

    /** The numbers so far: kept in memory, or rebuilt from the points' file when the app started again mid-activity. */
    private fun ensureStats(r: Recording) {
        // Another sport chosen before Start counts moving by its own speed.
        val key = "${r.id}:${r.sport}:${r.started}:$unit"
        if (statsFor == key && stats != null) return
        stats = LiveStats.replay(store, r, unit)
        statsFor = key
    }

    @SuppressLint("MissingPermission")
    private fun startLocation() {
        if (locating || checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) return
        val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 1000).setMinUpdateIntervalMillis(1000).setWaitForAccurateLocation(false).build()
        runCatching {
            LocationServices.getFusedLocationProviderClient(this).requestLocationUpdates(request, location, Looper.getMainLooper())
            locating = true
            Live.view.value = Live.view.value.copy(gps = "finding")
        }
    }

    private fun stopLocation() {
        if (!locating) return
        runCatching { LocationServices.getFusedLocationProviderClient(this).removeLocationUpdates(location) }
        locating = false
    }

    private fun startSensing(r: Recording) {
        if (sensing) return
        sensing = true
        val sm = getSystemService(SensorManager::class.java)
        sm.getDefaultSensor(Sensor.TYPE_PRESSURE)?.let { sm.registerListener(this, it, SensorManager.SENSOR_DELAY_NORMAL) }
        if (checkSelfPermission(Manifest.permission.ACTIVITY_RECOGNITION) == PackageManager.PERMISSION_GRANTED) {
            sm.getDefaultSensor(Sensor.TYPE_STEP_DETECTOR)?.let { sm.registerListener(this, it, SensorManager.SENSOR_DELAY_UI) }
            sm.getDefaultSensor(Sensor.TYPE_STEP_COUNTER)?.let { sm.registerListener(this, it, SensorManager.SENSOR_DELAY_NORMAL) }
        }
        Sensors.connect(this, store.sensors)
    }

    private fun stopSensing() {
        if (!sensing) return
        sensing = false
        runCatching { getSystemService(SensorManager::class.java).unregisterListener(this) }
        Sensors.disconnect()
    }

    private fun stopEverything() {
        stopLocation()
        stopSensing()
        stopTicker()
        release()
        speech?.shutdown()
        speech = null
        stats = null
        statsFor = null
    }

    private fun acquire() {
        if (wake?.isHeld == true) return
        wake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "LiferCompanion:activity").apply { acquire(12 * 3600_000L) }
    }

    private fun release() {
        wake?.takeIf { it.isHeld }?.release()
        wake = null
    }

    /** Indoors there are no fixes to hang points on: one a second from the clock. */
    private fun startTicker() {
        if (ticker?.isActive == true) return
        ticker = scope.launch {
            while (isActive) {
                delay(1000)
                // On the main thread, as GPS's fixes are: one writer of the recording at a time.
                withContext(Dispatchers.Main) {
                    val r = store.recording
                    if (r != null && r.going) record(r, System.currentTimeMillis(), null, null, null)
                }
                if (store.recording == null) break
            }
        }
    }

    private fun stopTicker() {
        ticker?.cancel()
        ticker = null
    }

    // ---- What comes in ----------------------------------------------------------------------------------------------

    private fun onFix(loc: Location) {
        val now = System.currentTimeMillis()
        val good = loc.accuracy <= 30f
        Live.view.value = Live.view.value.copy(gps = if (loc.accuracy <= 15f) "ok" else if (good) "weak" else "finding", accuracy = loc.accuracy, position = loc.latitude to loc.longitude)
        if (!good) return
        // Height above the sea: Android's own figure where it has one, else GPS's (above the ellipsoid).
        if (loc.hasAltitude()) {
            gpsAlt = if (Build.VERSION.SDK_INT >= 34 && loc.hasMslAltitude()) loc.mslAltitudeMeters else loc.altitude
            gpsAltAt = now
        }
        val r = store.recording ?: return
        if (!r.started || r.state == "paused" || r.state == "finished") return
        fixes.addLast(Triple(now, loc.latitude, loc.longitude))
        while (fixes.size > 2 && now - fixes.first().first > 8_000) fixes.removeFirst()
        // Auto-pause: standing still for six seconds stops the timer; moving again starts it.
        val speed = recentSpeed(now)
        if (speed >= Sports.movingSpeed(r.sport)) lastMovingAt = now
        if (r.autoPause && r.going && lastMovingAt > 0 && speed < Sports.stoppedSpeed(r.sport) && now - lastMovingAt > 6_000) {
            val at = ((lastMovingAt - r.startedAt) / 1000.0).coerceAtLeast(0.0)
            val next = r.copy(state = "stopped", pauses = r.pauses + (at to null))
            store.recording = next
            update(this)
            return
        }
        if (r.state == "stopped") {
            if (speed < Sports.movingSpeed(r.sport)) return
            val at = (now - r.startedAt) / 1000.0
            val next = r.copy(state = "going", pauses = r.pauses.map { (a, b) -> if (b == null) a to at else a to b })
            store.recording = next
            stats?.breakSegment()
            update(this)
            record(next, now, loc.latitude, loc.longitude, loc)
            return
        }
        record(r, now, loc.latitude, loc.longitude, loc)
    }

    private fun recentSpeed(now: Long): Double {
        val end = fixes.lastOrNull() ?: return 0.0
        val start = fixes.firstOrNull { now - it.first <= 6_000 } ?: return 0.0
        val dt = (end.first - start.first) / 1000.0
        return if (dt >= 2) Geo.metres(start.second, start.third, end.second, end.third) / dt else Sports.movingSpeed("run")
    }

    /** One point into the file and the numbers. */
    private fun record(r: Recording, now: Long, lat: Double?, lng: Double?, loc: Location?) {
        val t = (now - r.startedAt) / 1000.0
        val alt = baroAlt ?: gpsAlt?.takeIf { now - gpsAltAt < 5_000 }
        val phoneCadence = stepCadence(now)
        val cad = Sensors.fresh(Sensors.cadence, now) ?: phoneCadence
        val point = RecPoint(
            t = Math.round(t * 10) / 10.0,
            lat = lat,
            lng = lng,
            alt = alt,
            hr = Sensors.fresh(Sensors.heart, now),
            cad = cad,
            pw = Sensors.fresh(Sensors.power, now),
            d = if (r.indoor) Sensors.distance else null,
            gpsAlt = if (baroAlt != null && loc != null && loc.hasAltitude() && (Build.VERSION.SDK_INT < 26 || !loc.hasVerticalAccuracy() || loc.verticalAccuracyMeters <= 10f)) gpsAlt else null,
        )
        TrackFile.append(store, r.id, point)
        // What recorded it, said on the activity's page.
        val used = r.sensors + listOfNotNull(
            if (lat != null) "gps" else null,
            if (baroAlt != null) "barometer" else null,
            if (point.hr != null) "strap" else null,
            if (phoneCadence != null && Sensors.fresh(Sensors.cadence, now) == null) "steps" else null,
            if (Sensors.fresh(Sensors.cadence, now) != null || (r.indoor && Sensors.distance != null)) (if (Sensors.cadenceFrom == "bike" || Sensors.distanceFrom == "bike") "bike" else "footpod") else null,
            if (point.pw != null) (if (Sensors.powerFrom == "meter") "meter" else "footpod") else null,
        )
        val barometer = r.barometer || baroAlt != null
        val now2 = if (used != r.sensors || barometer != r.barometer) r.copy(sensors = used, barometer = barometer).also { store.recording = it } else r
        val split = stats?.add(point, now2.timerAt(now))
        if (split != null) announce(split)
        publish(now2)
    }

    private fun stepCadence(now: Long): Int? {
        while (stepTimes.isNotEmpty() && now - stepTimes.first() > 10_000) stepTimes.removeFirst()
        return if (stepTimes.size >= 4) (stepTimes.size * 6).coerceAtMost(260) else null
    }

    override fun onSensorChanged(event: SensorEvent) {
        when (event.sensor.type) {
            Sensor.TYPE_PRESSURE -> {
                pressureSum += event.values[0]
                pressureCount += 1
                if (pressureCount >= 5) {
                    baroAlt = SensorManager.getAltitude(SensorManager.PRESSURE_STANDARD_ATMOSPHERE, (pressureSum / pressureCount).toFloat()).toDouble()
                    pressureSum = 0.0
                    pressureCount = 0
                }
            }
            Sensor.TYPE_STEP_DETECTOR -> stepTimes.addLast(System.currentTimeMillis())
            Sensor.TYPE_STEP_COUNTER -> {
                val total = event.values[0].toLong()
                stepCounter = total
                val r = store.recording ?: return
                if (r.started && r.stepsAtStart == null) store.recording = r.copy(stepsAtStart = total)
                else if (r.stepsAtStart != null && r.state != "finished") Live.view.value = Live.view.value.copy(steps = (total - r.stepsAtStart).coerceAtLeast(0))
            }
        }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit

    // ---- Pause, resume, lap (from the notification too) ---------------------------------------------------------------

    private fun pause(r: Recording) {
        if (!r.started || r.state == "paused" || r.state == "finished") return
        val at = (System.currentTimeMillis() - r.startedAt) / 1000.0
        // Auto-paused already: that pause carries on as one by hand.
        store.recording = if (r.state == "stopped") r.copy(state = "paused") else r.copy(state = "paused", pauses = r.pauses + (at to null))
    }

    private fun resume(r: Recording) {
        if (!r.pausedNow) return
        val at = (System.currentTimeMillis() - r.startedAt) / 1000.0
        store.recording = r.copy(state = "going", pauses = r.pauses.map { (a, b) -> if (b == null) a to at else a to b })
        lastMovingAt = System.currentTimeMillis()
        fixes.clear()
        stats?.breakSegment()
    }

    private fun lap(r: Recording) {
        if (!r.started || r.state == "finished") return
        val at = (System.currentTimeMillis() - r.startedAt) / 1000.0
        store.recording = r.copy(laps = r.laps + Math.round(at * 10) / 10.0)
        val s = stats ?: return
        Live.view.value = Live.view.value.copy(lapTimer = s.timer, lapDistance = s.distance)
        buzz(longArrayOf(0, 120))
    }

    // ---- Telling the person ---------------------------------------------------------------------------------------------

    private fun announce(split: LiveSplit) {
        if (store.splitBuzz) buzz(longArrayOf(0, 200, 120, 200))
        if (!store.spokenSplits || !speechReady) return
        val unitWord = if (unit == "mi") "Mile" else "Kilometre"
        val m = (split.seconds / 60).toInt()
        val s = Math.round(split.seconds % 60).toInt()
        val words = "$unitWord ${split.n}. $m ${if (m == 1) "minute" else "minutes"} $s ${if (s == 1) "second" else "seconds"}."
        runCatching { speech?.speak(words, TextToSpeech.QUEUE_ADD, null, "split-${split.n}") }
    }

    private fun buzz(pattern: LongArray) = runCatching {
        val vibrator = if (Build.VERSION.SDK_INT >= 31) getSystemService(VibratorManager::class.java).defaultVibrator else @Suppress("DEPRECATION") getSystemService(Vibrator::class.java)
        vibrator.vibrate(VibrationEffect.createWaveform(pattern, -1))
    }

    /** The screen's numbers, and the notification now and then. */
    private fun publish(r: Recording) {
        val now = System.currentTimeMillis()
        val s = stats
        Live.view.value = Live.view.value.copy(
            recording = r,
            timer = r.timerAt(now),
            elapsed = if (r.started) (now - r.startedAt) / 1000.0 else 0.0,
            distance = s?.distance ?: 0.0,
            moving = s?.moving ?: 0.0,
            paceNow = if (r.going) s?.paceNow() else null,
            paceAvg = s?.paceAverage(),
            ascent = s?.ascent ?: 0.0,
            hr = Sensors.fresh(Sensors.heart, now),
            cad = Sensors.fresh(Sensors.cadence, now) ?: stepCadence(now),
            pw = Sensors.fresh(Sensors.power, now),
            route = s?.route?.toList() ?: emptyList(),
            splits = s?.splits?.toList() ?: emptyList(),
            unit = unit,
        )
        if (now - lastNotified >= 5_000) {
            lastNotified = now
            runCatching { getSystemService(NotificationManager::class.java).notify(NOTIFICATION_ID, notification(r)) }
        }
    }

    private fun intent(action: String, code: Int): PendingIntent = PendingIntent.getService(this, code, Intent(this, ActivityService::class.java).setAction(action), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    private fun notification(r: Recording?): Notification {
        val open = PendingIntent.getActivity(this, 21, Intent(this, MainActivity::class.java).setAction(MainActivity.ACTIVITY), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val b = Notification.Builder(this, Notifications.WORKOUT).setSmallIcon(R.drawable.ic_stat_relay).setContentIntent(open).setOngoing(true).setOnlyAlertOnce(true).setCategory(Notification.CATEGORY_WORKOUT)
        if (Build.VERSION.SDK_INT >= 31) b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
        if (r == null) return b.setContentTitle("Activity").build()
        val v = Live.view.value
        val name = Sports.name(r.sport)
        val title = when {
            !r.started -> "$name: ready when you are"
            r.state == "paused" -> "$name paused"
            r.state == "stopped" -> "$name: stopped (auto-pause)"
            else -> "$name · ${Moves.distanceWords(v.distance, unit)}"
        }
        val pace = if (r.sport == "ride") "${Moves.speed(v.paceAvg)} ${Moves.speedUnit(unit)}" else "${Moves.pace(v.paceAvg)} /$unit"
        val text = when {
            !r.started -> if (r.indoor) "Indoors, no GPS." else if (v.gps == "ok") "GPS ready." else "Finding GPS…"
            else -> "${Moves.clock(r.timerAt(System.currentTimeMillis()))} · $pace average"
        }
        b.setContentTitle(title).setContentText(text)
        if (r.going) {
            b.setShowWhen(true).setUsesChronometer(true).setWhen(System.currentTimeMillis() - (r.timerAt(System.currentTimeMillis()) * 1000).toLong())
            b.addAction(Notification.Action.Builder(null, "Pause", intent(PAUSE, 22)).build())
            b.addAction(Notification.Action.Builder(null, "Lap", intent(LAP, 23)).build())
        } else if (r.started) {
            b.setShowWhen(false)
            b.addAction(Notification.Action.Builder(null, "Resume", intent(RESUME, 24)).build())
        }
        if (Build.VERSION.SDK_INT >= 36) runCatching { b.setRequestPromotedOngoing(true) }
        return b.build()
    }

    override fun onDestroy() {
        stopEverything()
        scope.cancel()
        super.onDestroy()
    }

    companion object {
        const val NOTIFICATION_ID = 6
        const val PAUSE = "app.liferos.relay.ACTIVITY_PAUSE"
        const val RESUME = "app.liferos.relay.ACTIVITY_RESUME"
        const val LAP = "app.liferos.relay.ACTIVITY_LAP"

        /** Starts, or brings up to date, the recording (after any change to Store.recording). */
        fun update(context: Context) {
            runCatching { context.startForegroundService(Intent(context, ActivityService::class.java)) }
        }

        fun send(context: Context, action: String) {
            runCatching { context.startForegroundService(Intent(context, ActivityService::class.java).setAction(action)) }
        }
    }
}

/** The recording's numbers for the screen (process-wide: the service writes them, the screen reads them). */
object Live {
    val view = MutableStateFlow(LiveView())
}
