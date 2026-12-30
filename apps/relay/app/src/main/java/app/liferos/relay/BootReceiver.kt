package app.liferos.relay

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** The phone started (or LiferCompanion was updated): the connection to LiferOS starts again. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            Intent.ACTION_BOOT_COMPLETED -> RelayService.start(context)
            Intent.ACTION_MY_PACKAGE_REPLACED -> {
                RelayService.start(context)
                // Updated (by LiferCompanion itself, or by hand): it says so, so it's clear the update went through.
                if (Store(context).paired) Notifications.updated(context)
            }
        }
    }
}
