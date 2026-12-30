package app.liferos.relay

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob

class RelayApp : Application() {
    companion object {
        /** Work that outlives a notification's button press (the connection's foreground service keeps the app running). */
        val work = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    }

    override fun onCreate() {
        super.onCreate()
        Pictures.init(this)
        // The phone's own LiferOS (the website, signed in), for when the computer is off: opened only when it's needed
        // (OnlineRunner), except on a phone with no computer, where it's the only LiferOS there is.
        val store = Store(this)
        OnlineRunner.init(this, store)
        if (!store.paired) OnlineRunner.start(this, store)
        // What's new while nothing is open (a mission, a message), told every quarter of an hour or so.
        NewsJob.schedule(this)
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(
            NotificationChannel(Notifications.SERVICE, "Connection to LiferOS", NotificationManager.IMPORTANCE_MIN).apply {
                description = "Shows that LiferCompanion is passing your texts and calls with CRM people to LiferOS."
                setShowBadge(false)
            },
        )
        manager.createNotificationChannel(
            NotificationChannel(Notifications.NOTES, "Notes after calls", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "After a call with someone in your CRM, asks if there's anything to note."
            },
        )
        // New versions show on screen. Relay before 1.0.399910 had a channel that only made a sound: it goes.
        manager.deleteNotificationChannel(Notifications.OLD_UPDATES)
        manager.createNotificationChannel(
            NotificationChannel(Notifications.UPDATES, "New versions", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "When LiferOS on your computer has a newer LiferCompanion, and when it has updated."
            },
        )
        manager.createNotificationChannel(
            NotificationChannel(ChatNotes.CHANNEL, "Chat", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "When an agent in The Business answers, or someone in LiferOS writes to you."
            },
        )
        manager.createNotificationChannel(
            NotificationChannel(GameNotes.CHANNEL, "Games", NotificationManager.IMPORTANCE_DEFAULT).apply {
                description = "When someone in LiferOS invites you to play together, and when one of your games ends."
            },
        )
        manager.createNotificationChannel(
            NotificationChannel(ApprovalNotes.CHANNEL, "Approvals", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "When an agent asks you to approve something it would send, share or run, with your yes or no."
            },
        )
        manager.createNotificationChannel(
            NotificationChannel(Notifications.WORKOUT, "Workouts", NotificationManager.IMPORTANCE_LOW).apply {
                description = "A workout running on this phone: its time, and rest counting down. The end of rest rings from LiferCompanion itself."
                setShowBadge(false)
            },
        )
        manager.createNotificationChannel(
            NotificationChannel(Notifications.READING, "Reading", NotificationManager.IMPORTANCE_LOW).apply {
                description = "A reading session running, counting up, so it's one tap back to end it."
                setShowBadge(false)
                setSound(null, null)
            },
        )
        manager.createNotificationChannel(
            NotificationChannel(Notifications.RITUAL, "Rituals", NotificationManager.IMPORTANCE_LOW).apply {
                description = "The time left in a ritual, and when it's done. Its bells ring as alarm sounds."
                setShowBadge(false)
                setSound(null, null)
            },
        )
    }
}
