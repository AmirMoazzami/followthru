package com.advizion.followthru.wear.ui

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.advizion.followthru.wear.R
import com.advizion.followthru.wear.data.TaskStatus
import com.advizion.followthru.wear.data.TodayPayload
import java.time.Duration
import java.time.Instant

/**
 * Local wrist alarms 30 minutes before each upcoming deadline. The phone still sends push;
 * these fire even when the watch is offline.
 */
object DeadlineAlarms {
    private const val CHANNEL_ID = "deadlines"
    private const val LEAD_MINUTES = 30L
    private const val MAX_ALARMS = 12

    fun schedule(context: Context, today: TodayPayload) {
        val alarmManager = context.getSystemService(AlarmManager::class.java) ?: return
        cancel(context, alarmManager)
        val now = Instant.now()
        val upcoming = today.challenges
            .flatMap { challenge -> challenge.tasks.map { task -> challenge.title to task } }
            .mapNotNull { (bet, task) ->
                if (task.status != TaskStatus.UPCOMING) return@mapNotNull null
                val due = parseInstantOrNull(task.dueAt) ?: return@mapNotNull null
                val fireAt = due.minus(Duration.ofMinutes(LEAD_MINUTES))
                if (!fireAt.isAfter(now)) return@mapNotNull null
                Triple(bet, task.title, fireAt)
            }
            .sortedBy { it.third }
            .take(MAX_ALARMS)

        upcoming.forEachIndexed { index, (bet, title, fireAt) ->
            val intent = Intent(context, DeadlineReceiver::class.java).apply {
                putExtra(DeadlineReceiver.EXTRA_TITLE, title)
                putExtra(DeadlineReceiver.EXTRA_BODY, bet)
                putExtra(DeadlineReceiver.EXTRA_ID, index + 1)
            }
            val pending = PendingIntent.getBroadcast(
                context,
                index + 1,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, fireAt.toEpochMilli(), pending)
        }
    }

    private fun cancel(context: Context, alarmManager: AlarmManager) {
        for (index in 1..MAX_ALARMS) {
            val intent = Intent(context, DeadlineReceiver::class.java)
            val pending = PendingIntent.getBroadcast(
                context,
                index,
                intent,
                PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE,
            ) ?: continue
            alarmManager.cancel(pending)
            pending.cancel()
        }
    }
}

class DeadlineReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val title = intent.getStringExtra(EXTRA_TITLE) ?: return
        val body = intent.getStringExtra(EXTRA_BODY).orEmpty()
        val id = intent.getIntExtra(EXTRA_ID, 1)
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        val channel = NotificationChannel("deadlines", context.getString(R.string.app_name), NotificationManager.IMPORTANCE_HIGH)
        manager.createNotificationChannel(channel)
        val notification = android.app.Notification.Builder(context, "deadlines")
            .setSmallIcon(R.drawable.ic_schedule)
            .setContentTitle(title)
            .setContentText(body)
            .setAutoCancel(true)
            .build()
        manager.notify(id, notification)
    }

    companion object {
        const val EXTRA_TITLE = "title"
        const val EXTRA_BODY = "body"
        const val EXTRA_ID = "id"
    }
}
