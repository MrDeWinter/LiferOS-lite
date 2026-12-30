package app.liferos.relay

import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build
import android.util.Log
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/** Where updating LiferCompanion is. */
sealed interface UpdateStep {
    data object Idle : UpdateStep
    data class Downloading(val percent: Int) : UpdateStep
    data object Installing : UpdateStep
    /** Android asks the person first. */
    data object Confirming : UpdateStep
    data class Failed(val why: String) : UpdateStep
}

/**
 * LiferCompanion updating itself: it downloads the newest LiferCompanion from LiferOS on the computer, checks it against the
 * fingerprint LiferOS sent in its sealed answer, and installs it over itself with Android's package
 * installer. The new version keeps everything (the connection, what's waiting to go), and Android starts
 * it again by itself (BootReceiver), which says it's up to date.
 */
object Updater {
    const val TAG = "LiferCompanion"
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val current = MutableStateFlow<UpdateStep>(UpdateStep.Idle)
    val step: StateFlow<UpdateStep> = current.asStateFlow()
    private var job: Job? = null

    /** Android's question, kept for LiferCompanion's screen when the person wasn't on it. */
    @Volatile
    private var question: Intent? = null

    /** The newest LiferCompanion LiferOS hands out, when it's newer than this one. */
    fun newer(store: Store): JSONObject? = store.newest?.takeIf { it.optInt("versionCode") > BuildConfig.VERSION_CODE }

    /** Downloads and installs the newest LiferCompanion (Update on LiferCompanion's screen, or in the notification). */
    fun start(context: Context) {
        val app = context.applicationContext
        if (job?.isActive == true) return
        job = scope.launch {
            try {
                install(app)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Log.w(TAG, "The update didn't finish", e)
                set(UpdateStep.Failed(e.message ?: "The update didn’t finish. Try again."))
            }
        }
    }

    private fun set(step: UpdateStep) {
        current.value = step
        // LiferOS hears how it's going (Settings → Phone).
        RelayService.nudge()
    }

    private fun install(context: Context) {
        val store = Store(context)
        val newest = newer(store) ?: return set(UpdateStep.Idle)
        // From the website (WebsiteUpdates: a phone with no computer), else from LiferOS on the computer.
        val fromWebsite = newest.optString("url").takeIf { it.startsWith("https://") && it.startsWith(store.website.trimEnd('/') + "/download/") }
        val host = store.host
        if (fromWebsite == null && host == null) throw IOException("LiferCompanion isn’t connected to LiferOS.")
        set(UpdateStep.Downloading(0))
        val installer = context.packageManager.packageInstaller
        // An update that didn't finish before is let go of.
        for (old in installer.mySessions) runCatching { installer.abandonSession(old.sessionId) }
        val connection = (URL(fromWebsite ?: "http://$host/relay/LiferCompanion.apk").openConnection() as HttpURLConnection).apply {
            connectTimeout = 8_000
            readTimeout = 30_000
        }
        try {
            val code = try {
                connection.responseCode
            } catch (e: IOException) {
                throw IOException(if (fromWebsite != null) "The LiferOS website didn’t answer. Try again in a moment." else "LiferOS didn’t answer at $host. Is this phone on the same Wi‑Fi as your computer?")
            }
            if (code == 404) throw IOException(if (fromWebsite != null) "The website doesn’t have that LiferCompanion any more. Try again later." else "LiferCompanion isn’t built on your computer any more. Build it again in LiferOS: Settings → Phone.")
            if (code != 200) throw IOException("LiferOS answered $code.")
            val size = connection.contentLengthLong
            val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
                setAppPackageName(context.packageName)
                if (size > 0) setSize(size)
                // An app updating itself: from Android 12 on, without asking again once LiferCompanion may install its updates.
                if (Build.VERSION.SDK_INT >= 31) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
            }
            val id = installer.createSession(params)
            installer.openSession(id).use { session ->
                try {
                    val digest = MessageDigest.getInstance("SHA-256")
                    session.openWrite("relay.apk", 0, size).use { out ->
                        connection.inputStream.use { input ->
                            val buffer = ByteArray(64 * 1024)
                            var done = 0L
                            while (true) {
                                val n = input.read(buffer)
                                if (n < 0) break
                                out.write(buffer, 0, n)
                                digest.update(buffer, 0, n)
                                done += n
                                if (size > 0) current.value = UpdateStep.Downloading((done * 100 / size).toInt().coerceIn(0, 100))
                            }
                        }
                        session.fsync(out)
                    }
                    // What's installed is exactly the LiferCompanion built on the computer: LiferOS said which, sealed.
                    val expected = newest.optString("sha256")
                    val got = digest.digest().joinToString("") { (it.toInt() and 0xff).toString(16).padStart(2, '0') }
                    if (expected.isNotEmpty() && !expected.equals(got, ignoreCase = true)) throw IOException("The download didn’t arrive whole. Try again.")
                    set(UpdateStep.Installing)
                    // Android fills in how it went, so the answer's intent is mutable (and explicit: only LiferCompanion hears it).
                    val answer = PendingIntent.getBroadcast(context, id, Intent(context, UpdateReceiver::class.java), PendingIntent.FLAG_MUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
                    Log.i(TAG, "Installing LiferCompanion ${newest.optString("versionName")}")
                    session.commit(answer.intentSender)
                } catch (e: Exception) {
                    runCatching { session.abandon() }
                    throw e
                }
            }
        } finally {
            connection.disconnect()
        }
    }

    /** Android asks the person first: its question comes up on LiferCompanion's screen, or a notification leads to it. */
    fun confirm(context: Context, asked: Intent?) {
        if (asked == null) return set(UpdateStep.Failed("Android didn’t say what it needs. Try again."))
        set(UpdateStep.Confirming)
        if (MainActivity.shown && runCatching { context.startActivity(Intent(asked).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }.isSuccess) return
        question = asked
        Notifications.confirmUpdate(context)
    }

    /** LiferCompanion's screen, opened from that notification: Android's question comes up. */
    fun showQuestion(activity: Activity) {
        val asked = question ?: return
        question = null
        runCatching { activity.startActivity(asked) }
    }

    /** Installed (LiferCompanion is usually closed for its update before it hears this; BootReceiver says it then). */
    fun finished() = set(UpdateStep.Idle)

    fun failed(status: Int, message: String?) {
        Log.w(TAG, "Install status $status: $message")
        set(
            UpdateStep.Failed(
                when (status) {
                    PackageInstaller.STATUS_FAILURE_ABORTED -> "The update was cancelled. Tap Update to try again."
                    PackageInstaller.STATUS_FAILURE_BLOCKED -> "Android blocked the update" + (message?.let { ": $it" } ?: ".")
                    PackageInstaller.STATUS_FAILURE_CONFLICT -> "Android couldn’t install it over this LiferCompanion. It may have been built on another computer, with another key."
                    PackageInstaller.STATUS_FAILURE_INCOMPATIBLE -> "This phone can’t run that LiferCompanion."
                    PackageInstaller.STATUS_FAILURE_INVALID -> "The download wasn’t a whole app. Try again."
                    PackageInstaller.STATUS_FAILURE_STORAGE -> "The phone is out of space. Make some room, then try again."
                    PackageInstaller.STATUS_FAILURE_TIMEOUT -> "Android took too long. Try again."
                    else -> "Android couldn’t update LiferCompanion" + (message?.let { ": $it" } ?: ".")
                },
            ),
        )
    }

    /** What LiferOS is told about updating, with each sync (Settings → Phone shows it). */
    fun report(context: Context, store: Store): JSONObject = JSONObject()
        .put("offered", store.updateOffered)
        .put("offeredAt", store.updateOfferedAt)
        .put("notices", Notifications.updatesShown(context))
        .put("canInstall", context.packageManager.canRequestPackageInstalls())
        .apply {
            when (val step = current.value) {
                is UpdateStep.Downloading -> put("step", "downloading")
                UpdateStep.Installing -> put("step", "installing")
                UpdateStep.Confirming -> put("step", "confirming")
                is UpdateStep.Failed -> put("step", "failed").put("problem", step.why)
                UpdateStep.Idle -> Unit
            }
        }
}

/** Android says how installing went. */
class UpdateReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> Updater.confirm(context, question(intent))
            PackageInstaller.STATUS_SUCCESS -> Updater.finished()
            else -> Updater.failed(status, intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE))
        }
    }

    private fun question(intent: Intent): Intent? =
        if (Build.VERSION.SDK_INT >= 33) {
            intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
        } else {
            @Suppress("DEPRECATION")
            intent.getParcelableExtra(Intent.EXTRA_INTENT)
        }
}
