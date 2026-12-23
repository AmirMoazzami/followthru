package com.advizion.followthru.wear.ui

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import com.advizion.followthru.wear.MainActivity
import com.advizion.followthru.wear.R
import com.advizion.followthru.wear.data.TaskStatus
import com.advizion.followthru.wear.data.TodayPayload
import com.advizion.followthru.wear.data.WatchDay
import java.time.Duration
import java.time.Instant

/**
 * Alarms on the wrist: waking up, the end of each time box, and 30 minutes before each goal
 * deadline. They fire even when the watch is offline.
 */
object DeadlineAlarms {
    private const val LEAD_MINUTES = 30L
    private const val MAX_ALARMS = 24

    /** Minutes after waking time. Starting the day reschedules, which cancels the rest. */
    private val WAKE_RINGS = listOf(0L, 1L, 2L, 4L, 7L, 10L)

    private data class Alarm(val title: String, val body: String, val fireAt: Instant, val wake: Boolean = false)

    fun schedule(context: Context, today: TodayPayload, day: WatchDay?) {
        val alarmManager = context.getSystemService(AlarmManager::class.java) ?: return
        cancel(context, alarmManager)
        val now = Instant.now()

        val deadlines = today.challenges.flatMap { challenge ->
            challenge.tasks.filter { it.status == TaskStatus.UPCOMING }.mapNotNull { task ->
                parseInstantOrNull(task.dueAt)?.let { Alarm(task.title, challenge.title, it.minus(Duration.ofMinutes(LEAD_MINUTES))) }
            }
        }
        val checks = day?.todos.orEmpty().mapNotNull { todo ->
            parseInstantOrNull(todo.endAt)?.let { Alarm(context.getString(R.string.day_did_you), todo.title, it) }
        }
        val wakeAt = parseInstantOrNull(day?.wakeAt)
        val wakes = if (wakeAt == null) {
            emptyList()
        } else {
            WAKE_RINGS.map {
                Alarm(
                    context.getString(R.string.alarm_wake_title),
                    context.getString(R.string.alarm_wake_body),
                    wakeAt.plus(Duration.ofMinutes(it)),
                    wake = true,
                )
            }
        }

        val upcoming = wakes + (deadlines + checks).sortedBy { it.fireAt }
        upcoming.filter { it.fireAt.isAfter(now) }.take(MAX_ALARMS).forEachIndexed { index, alarm ->
            val intent = Intent(context, DeadlineReceiver::class.java).apply {
                putExtra(DeadlineReceiver.EXTRA_TITLE, alarm.title)
                putExtra(DeadlineReceiver.EXTRA_BODY, alarm.body)
                putExtra(DeadlineReceiver.EXTRA_ID, if (alarm.wake) DeadlineReceiver.WAKE_ID else index + 1)
            }
            val pending = PendingIntent.getBroadcast(
                context,
                index + 1,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            val at = alarm.fireAt.toEpochMilli()
            if (Build.VERSION.SDK_INT < 31 || alarmManager.canScheduleExactAlarms()) {
                alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending)
            } else {
                alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending)
            }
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
        val channel = if (id == WAKE_ID) wakeChannel(context) else {
            NotificationChannel("deadlines", context.getString(R.string.app_name), NotificationManager.IMPORTANCE_HIGH)
        }
        manager.createNotificationChannel(channel)
        val open = PendingIntent.getActivity(
            context,
            0,
            Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val notification = Notification.Builder(context, channel.id)
            .setSmallIcon(R.drawable.ic_schedule)
            .setContentTitle(title)
            .setContentText(body)
            .setContentIntent(open)
            .setAutoCancel(true)
            .build()
        manager.notify(id, notification)
    }

    private fun wakeChannel(context: Context) = NotificationChannel(
        "wake",
        context.getString(R.string.alarm_wake_channel),
        NotificationManager.IMPORTANCE_HIGH,
    ).apply {
        setSound(
            RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM),
            AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build(),
        )
        enableVibration(true)
        vibrationPattern = longArrayOf(0, 800, 400, 800, 400, 800)
    }

    companion object {
        const val EXTRA_TITLE = "title"
        const val EXTRA_BODY = "body"
        const val EXTRA_ID = "id"
        const val WAKE_ID = 100
    }
}
