package com.advizion.followthru.wear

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
import android.net.Uri
import android.os.Build
import androidx.core.content.edit
import com.advizion.followthru.wear.data.ApiException
import com.advizion.followthru.wear.data.CheckIn
import com.advizion.followthru.wear.data.CheckInButton
import com.advizion.followthru.wear.data.DayAct
import com.advizion.followthru.wear.data.FollowThruJson
import com.advizion.followthru.wear.data.WatchDay
import com.advizion.followthru.wear.ui.parseInstantOrNull
import java.time.Duration
import java.time.Instant
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.serializer

/**
 * Checks in on the wrist with the app closed: wakes at the next check-in, looks at the day again
 * (which also rearranges it after a miss), shows what is due, and sends the tapped button without
 * opening the app. Offline it shows what it last knew.
 */
object CheckIns {
    private const val WAKE = "wake"
    private const val SYNC = "sync"
    private const val NEWS = "news"
    private const val TAG = "check-in"
    private const val MAX_SHOWN = 200
    private const val FETCH_TIMEOUT_MILLIS = 8_000L

    /** After this, a question is too old to be worth asking. */
    private val LATE = Duration.ofMinutes(10)

    /** Minutes after waking time. Starting the day drops the rest. */
    private val WAKE_RINGS = listOf(0L, 1L, 2L, 4L, 7L, 10L)

    private val listSerializer = ListSerializer(CheckIn.serializer())
    private val idsSerializer = ListSerializer(String.serializer())
    private val mutex = Mutex()

    private fun prefs(context: Context) = context.getSharedPreferences("check_ins", Context.MODE_PRIVATE)
    private fun api(context: Context) = (context.applicationContext as FollowThruApplication).container.apiClient
    private fun time(c: CheckIn): Instant = parseInstantOrNull(c.at) ?: Instant.EPOCH

    /** The app just showed this day, so whatever is already due has been seen there. */
    suspend fun sync(context: Context, day: WatchDay) = mutex.withLock {
        val list = save(context, day)
        show(context, list, seen = true)
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.activeNotifications.filter { it.tag == TAG }.forEach { manager.cancel(TAG, it.id) }
        schedule(context, list)
    }

    suspend fun ring(context: Context) = mutex.withLock {
        val fresh = try {
            withTimeoutOrNull(FETCH_TIMEOUT_MILLIS) { api(context).day() }
        } catch (e: ApiException.Unauthorized) {
            prefs(context).edit(commit = true) { clear() }
            return@withLock
        } catch (e: ApiException) {
            null
        }
        val list = if (fresh != null) save(context, fresh) else stored(context)
        show(context, list, seen = false)
        schedule(context, list)
    }

    suspend fun act(context: Context, act: DayAct, id: Int, title: String) = mutex.withLock {
        val message = try {
            val day = withTimeoutOrNull(FETCH_TIMEOUT_MILLIS) { api(context).act(act) }
            if (day != null) schedule(context, save(context, day))
            day?.message
        } catch (e: ApiException.Http) {
            e.message
        } catch (e: ApiException) {
            null
        } ?: context.getString(R.string.alarm_failed)
        val note = builder(context, checkInChannel(context), title, message, id)
            .setTimeoutAfter(20_000)
            .setOnlyAlertOnce(true)
            .build()
        context.getSystemService(NotificationManager::class.java).notify(TAG, id, note)
    }

    private fun stored(context: Context): List<CheckIn> = runCatching {
        FollowThruJson.decodeFromString(listSerializer, prefs(context).getString("list", "[]")!!)
    }.getOrDefault(emptyList())

    private fun save(context: Context, day: WatchDay): List<CheckIn> {
        val wakeAt = parseInstantOrNull(day.wakeAt)
        val wakes = if (wakeAt == null) emptyList() else WAKE_RINGS.map { minutes ->
            val at = wakeAt.plus(Duration.ofMinutes(minutes)).toString()
            CheckIn(
                id = "$WAKE:$at",
                at = at,
                kind = WAKE,
                title = context.getString(R.string.alarm_wake_title),
                body = context.getString(R.string.alarm_wake_body),
                actions = listOf(CheckInButton(DayAct.START_DAY, context.getString(R.string.day_start))),
            )
        }
        // Once it rang, the server names tomorrow's wake-up, so today's keep ringing from here.
        val ringing = if (day.started || wakeAt == null) emptyList() else stored(context).filter { it.kind == WAKE && time(it).isAfter(Instant.now().minus(LATE)) }
        val list = (ringing + wakes + day.checkIns).distinctBy { it.id }.sortedBy(::time)
        prefs(context).edit(commit = true) { putString("list", FollowThruJson.encodeToString(listSerializer, list)) }
        return list
    }

    private fun show(context: Context, list: List<CheckIn>, seen: Boolean) {
        val before = runCatching {
            FollowThruJson.decodeFromString(idsSerializer, prefs(context).getString("shown", "[]")!!)
        }.getOrDefault(emptyList())
        val now = Instant.now()
        val due = list.filter {
            it.kind != SYNC && it.id !in before && !time(it).isAfter(now) && (it.kind == NEWS || time(it).isAfter(now.minus(LATE)))
        }
        // News about money is always shown, even when the app was opened first.
        due.filter { !seen || it.kind == NEWS }.forEach { notify(context, it) }
        val shown = (before + due.map { it.id }).takeLast(MAX_SHOWN)
        prefs(context).edit(commit = true) { putString("shown", FollowThruJson.encodeToString(idsSerializer, shown)) }
    }

    private fun notify(context: Context, c: CheckIn) {
        // A newer question about the same thing takes the place of the older one.
        val id = (c.todoId ?: c.taskId ?: if (c.kind == WAKE) WAKE else c.rebuildId?.let { "rebuilt" } ?: c.id).hashCode()
        val channel = if (c.kind == WAKE) wakeChannel(context) else checkInChannel(context)
        val builder = builder(context, channel, c.title, c.body, id)
        c.actions.forEach { button ->
            val act = DayAct(button.id, c.todoId, c.challengeId, c.taskId, c.rebuildId)
            val intent = Intent(context, CheckInReceiver::class.java)
                .setAction(CheckInReceiver.ACTION_TAP)
                // Makes each button its own intent, so one doesn't replace another.
                .setData(Uri.fromParts("tap", c.id, button.id))
                .putExtra(CheckInReceiver.EXTRA_ID, id)
                .putExtra(CheckInReceiver.EXTRA_TITLE, c.title)
                .putExtra(CheckInReceiver.EXTRA_ACT, FollowThruJson.encodeToString(DayAct.serializer(), act))
            val pending = PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            builder.addAction(Notification.Action.Builder(null, button.label, pending).build())
        }
        context.getSystemService(NotificationManager::class.java).notify(if (c.kind == NEWS) NEWS else TAG, id, builder.build())
    }

    private fun builder(context: Context, channel: NotificationChannel, title: String, body: String, id: Int): Notification.Builder {
        context.getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        val open = PendingIntent.getActivity(
            context,
            id,
            Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        return Notification.Builder(context, channel.id)
            .setSmallIcon(R.drawable.ic_schedule)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(Notification.BigTextStyle().bigText(body))
            .setContentIntent(open)
            .setAutoCancel(true)
    }

    /** One alarm at a time: each one that rings sets the next. */
    private fun schedule(context: Context, list: List<CheckIn>) {
        val alarms = context.getSystemService(AlarmManager::class.java) ?: return
        val pending = PendingIntent.getBroadcast(
            context,
            0,
            Intent(context, CheckInReceiver::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        alarms.cancel(pending)
        val now = Instant.now()
        val next = list.map(::time).filter { it.isAfter(now) }.minOrNull()?.toEpochMilli() ?: return
        if (Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms()) {
            alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, pending)
        } else {
            alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, pending)
        }
    }

    private fun checkInChannel(context: Context) =
        NotificationChannel("check-ins", context.getString(R.string.alarm_channel), NotificationManager.IMPORTANCE_HIGH).apply { enableVibration(true) }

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
}

class CheckInReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val app = context.applicationContext
        val result = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            try {
                val tapped = intent.getStringExtra(EXTRA_ACT).takeIf { intent.action == ACTION_TAP }
                if (tapped == null) {
                    CheckIns.ring(app)
                } else {
                    val act = FollowThruJson.decodeFromString(DayAct.serializer(), tapped)
                    CheckIns.act(app, act, intent.getIntExtra(EXTRA_ID, 0), intent.getStringExtra(EXTRA_TITLE).orEmpty())
                }
            } finally {
                result.finish()
            }
        }
    }

    companion object {
        const val ACTION_TAP = "com.advizion.followthru.wear.TAP"
        const val EXTRA_ID = "id"
        const val EXTRA_TITLE = "title"
        const val EXTRA_ACT = "act"
    }
}
