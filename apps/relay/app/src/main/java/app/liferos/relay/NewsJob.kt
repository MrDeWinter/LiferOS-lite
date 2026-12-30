package app.liferos.relay

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.util.Log
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * What's new while nothing is open (a computer that's off can't tell the phone). About every quarter of an hour (Android picks the moment, and waits longer while the phone sleeps), when
 * the phone is online, the phone's own LiferOS opens for half a minute if it isn't open, so a message, an invitation
 * or a request that came meanwhile is told: each of its hosts tells what's waiting at its first look, and
 * the phone shows each once (ChatNotes.show). Then it closes again. Nothing opens when it's already open, or when the
 * computer answered a moment ago (its LiferOS window tells the phone itself).
 *
 * Android's own JobScheduler, so nothing more is added to the app; kept across restarts (setPersisted).
 */
class NewsJob : JobService() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    @Volatile private var running: Job? = null

    override fun onStartJob(params: JobParameters): Boolean {
        val store = Store(this)
        if (store.website.isBlank()) return false
        if (store.paired && store.reachable && System.currentTimeMillis() - store.lastContact < COMPUTER_FRESH_MS) return false
        val wasOpen = OnlineRunner.openForCheck(applicationContext, store)
        // Open and signed in already: it tells what's new as it comes.
        if (wasOpen && OnlineRunner.ready) return false
        // Not open, or just opening (a phone with no computer opens it as the app starts, which this check may have done):
        // the check waits for it to read the account and tell, so Android doesn't end it first.
        running = scope.launch {
            try {
                if (OnlineRunner.whenReady(READY_MS)) {
                    // How texts written in the online account went, if the phone couldn't tell it yet.
                    kotlinx.coroutines.withContext(Dispatchers.IO) { runCatching { TextReports.flush(Store(applicationContext)) } }
                    // A newer LiferCompanion on the website, for a phone with no computer (at most every six hours).
                    kotlinx.coroutines.withContext(Dispatchers.IO) { runCatching { WebsiteUpdates.check(applicationContext, Store(applicationContext)) } }
                    // Its own questions don't count as the app using it: it still closes after the check.
                    if (!wasOpen) OnlineRunner.stillForCheck()
                    delay(SETTLE_MS)
                }
            } catch (e: Exception) {
                Log.w(Updater.TAG, "The news check stopped", e)
            } finally {
                if (!wasOpen) OnlineRunner.closeAfterCheck()
                jobFinished(params, false)
            }
        }
        return true
    }

    override fun onStopJob(params: JobParameters): Boolean {
        running?.cancel()
        OnlineRunner.closeAfterCheck()
        // It comes again at its next quarter of an hour anyway.
        return false
    }

    companion object {
        private const val ID = 4_201
        private const val READY_MS = 45_000L
        /** Long enough for the page to read the account and tell what's waiting (chat, games, requests). */
        private const val SETTLE_MS = 25_000L
        /** The computer's round reached LiferOS this recently: it tells the phone what's new itself. */
        private const val COMPUTER_FRESH_MS = 5 * 60_000L

        /** Scheduled once; scheduling again would only move its next run. */
        fun schedule(context: Context) {
            val scheduler = context.getSystemService(JobScheduler::class.java) ?: return
            if (scheduler.getPendingJob(ID) != null) return
            val job = JobInfo.Builder(ID, ComponentName(context, NewsJob::class.java))
                .setPeriodic(15 * 60_000L)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPersisted(true)
                .build()
            runCatching { scheduler.schedule(job) }.onFailure { Log.w(Updater.TAG, "The news check couldn't be scheduled", it) }
        }
    }
}
