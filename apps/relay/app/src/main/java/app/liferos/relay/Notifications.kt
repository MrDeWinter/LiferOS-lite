package app.liferos.relay

import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import android.util.Log
import org.json.JSONObject

/** LiferCompanion's notifications: the connection's own (Android requires one), notes after calls, updates, and a ritual. */
object Notifications {
    const val SERVICE = "relay-connection"
    const val NOTES = "relay-notes"
    /** New versions. Relay before 1.0.399910 offered them on "relay-updates", which only made a sound. */
    const val UPDATES = "relay-new-versions"
    const val OLD_UPDATES = "relay-updates"
    /** A ritual running on the phone (its time left), and when it's done. */
    const val RITUAL = "companion-ritual"
    /** A workout running on the phone (its time, rest counting down). */
    const val WORKOUT = "companion-workout"
    const val SERVICE_ID = 1
    const val RITUAL_ID = 4
    const val WORKOUT_ID = 5
    /** A reading session running on the phone (counting up). */
    const val READING = "companion-reading"
    const val READING_ID = 7
    /** The offer (and "Finish updating"), and "up to date" after an update. */
    private const val UPDATE_ID = 2
    private const val UPDATED_ID = 3

    fun service(context: Context, text: String): Notification {
        val open = PendingIntent.getActivity(context, 0, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        return Notification.Builder(context, SERVICE)
            .setSmallIcon(R.drawable.ic_stat_relay)
            .setContentTitle("LiferCompanion")
            .setContentText(text)
            .setStyle(Notification.BigTextStyle().bigText(text))
            .setContentIntent(open)
            .setOngoing(true)
            .setShowWhen(false)
            .build()
    }

    /** LiferCompanion's notifications about new versions show (Android lets LiferCompanion notify, and New versions isn't turned off). */
    fun updatesShown(context: Context): Boolean {
        val manager = context.getSystemService(NotificationManager::class.java)
        val channel = manager.getNotificationChannel(UPDATES)
        return manager.areNotificationsEnabled() && (channel == null || channel.importance != NotificationManager.IMPORTANCE_NONE)
    }

    private fun opens(context: Context, code: Int, action: String? = null): PendingIntent =
        PendingIntent.getActivity(context, code, Intent(context, MainActivity::class.java).setAction(action), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    /**
     * LiferOS has a newer LiferCompanion: offered once per version, and again whenever LiferOS offers it again
     * (Settings → Phone → Offer again). It only counts as offered once Android has taken the notification;
     * LiferCompanion's screen offers it as long as it's newer, whatever happened to the notification.
     */
    fun offerUpdate(context: Context, store: Store, apk: JSONObject) {
        val manager = context.getSystemService(NotificationManager::class.java)
        val newest = apk.optInt("versionCode")
        if (newest <= BuildConfig.VERSION_CODE) {
            // Updated meanwhile (from the browser, say): an offer still showing goes.
            if (store.updateOffered > 0) {
                manager.cancel(UPDATE_ID)
                store.updateOffered = 0
            }
            return
        }
        val offer = apk.optLong("offer")
        if (store.updateOffered == newest && store.updateOfferStamp >= offer) return
        val notification = Notification.Builder(context, UPDATES)
            .setSmallIcon(R.drawable.ic_stat_relay)
            .setContentTitle("A newer LiferCompanion is ready")
            .setContentText("Version ${apk.optString("versionName")}. Tap Update to install it over this one.")
            .setContentIntent(opens(context, UPDATE_ID))
            .addAction(Notification.Action.Builder(Icon.createWithResource(context, R.drawable.ic_stat_relay), "Update", opens(context, UPDATE_ID + 1, MainActivity.UPDATE)).build())
            .setAutoCancel(true)
            .build()
        manager.notify(UPDATE_ID, notification)
        store.updateOffered = newest
        store.updateOfferStamp = offer
        store.updateOfferedAt = System.currentTimeMillis()
        Log.i(Updater.TAG, "Offered LiferCompanion ${apk.optString("versionName")} (notifications for new versions ${if (updatesShown(context)) "show" else "are off"})")
    }

    /** Android wants the person to confirm the update while LiferCompanion's screen isn't open: a tap brings its question up. */
    fun confirmUpdate(context: Context) {
        val notification = Notification.Builder(context, UPDATES)
            .setSmallIcon(R.drawable.ic_stat_relay)
            .setContentTitle("Finish updating LiferCompanion")
            .setContentText("Tap, then Update when Android asks.")
            .setContentIntent(opens(context, UPDATE_ID + 2, MainActivity.CONFIRM))
            .setAutoCancel(true)
            .build()
        context.getSystemService(NotificationManager::class.java).notify(UPDATE_ID, notification)
    }

    /** LiferCompanion was just updated (by itself, or by hand): it says so, so it's clear the update went through. */
    fun updated(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.cancel(UPDATE_ID)
        val notification = Notification.Builder(context, UPDATES)
            .setSmallIcon(R.drawable.ic_stat_relay)
            .setContentTitle("LiferCompanion is up to date")
            .setContentText("Version ${BuildConfig.VERSION_NAME}.")
            .setContentIntent(opens(context, UPDATE_ID))
            .setAutoCancel(true)
            .setTimeoutAfter(10 * 60_000L)
            .build()
        manager.notify(UPDATED_ID, notification)
    }
}
