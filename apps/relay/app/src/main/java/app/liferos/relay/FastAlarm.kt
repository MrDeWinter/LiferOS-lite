package app.liferos.relay

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * A fast reaching its goal (the food log's fasting timer, Stage 5): Android's alarm rings this at the goal time,
 * whichever device started the fast (the phone learns of it from LiferOS's answer), and it says so in a notification.
 * An inexact alarm is enough (a few minutes either way), so no exact-alarm permission is needed.
 */
class FastAlarm : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val hours = intent.getIntExtra("hours", 16)
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel(CHANNEL, "Fasting", NotificationManager.IMPORTANCE_DEFAULT).apply { description = "When a fast reaches its goal." })
        if (!manager.areNotificationsEnabled()) return
        val open = PendingIntent.getActivity(context, 7, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        manager.notify(
            ID,
            Notification.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat_relay)
                .setContentTitle("$hours hours: your fast reached its goal")
                .setContentText("End it in the Temple’s Food view when you eat.")
                .setContentIntent(open)
                .setAutoCancel(true)
                .build(),
        )
    }

    companion object {
        const val CHANNEL = "companion-fasting"
        private const val ID = 8

        private fun pending(context: Context, hours: Int) = PendingIntent.getBroadcast(context, 8, Intent(context, FastAlarm::class.java).putExtra("hours", hours), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

        /** Rings at the fast's goal (or not at all, with no fast or one past its goal). */
        fun schedule(context: Context, fast: FastV?) {
            val alarms = context.getSystemService(AlarmManager::class.java) ?: return
            val goalAt = fast?.let { it.startedAt + it.goalHours * 3_600_000L }
            if (fast == null || fast.endedAt != null || goalAt == null || goalAt <= System.currentTimeMillis()) {
                alarms.cancel(pending(context, 16))
                return
            }
            alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, goalAt, pending(context, fast.goalHours))
        }
    }
}
