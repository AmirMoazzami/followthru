package com.advizion.followthru;

import android.app.AlarmManager;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Turns Do Not Disturb on for each planned time box and off again after it, with the app closed too. */
public class PhoneQuiet extends BroadcastReceiver {

    private static final String PREFS = "phone_quiet";
    private static final String WINDOWS = "windows";
    private static final String OURS = "ours";

    @Override
    public void onReceive(Context context, Intent intent) {
        apply(context);
    }

    static void save(Context context, JSONArray windows) {
        prefs(context).edit().putString(WINDOWS, windows.toString()).apply();
        apply(context);
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** Sets the phone to what it should be right now, then wakes up again at the next change. */
    private static void apply(Context context) {
        long now = System.currentTimeMillis();
        boolean quiet = false;
        long next = Long.MAX_VALUE;
        try {
            JSONArray windows = new JSONArray(prefs(context).getString(WINDOWS, "[]"));
            for (int i = 0; i < windows.length(); i++) {
                JSONObject window = windows.getJSONObject(i);
                long start = window.getLong("start");
                long end = window.getLong("end");
                if (start <= now && now < end) quiet = true;
                if (start > now) next = Math.min(next, start);
                if (end > now) next = Math.min(next, end);
            }
        } catch (JSONException e) {
            // Nothing readable is planned, so nothing stays quiet.
        }
        setQuiet(context, quiet);

        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        PendingIntent wake = PendingIntent.getBroadcast(
            context,
            0,
            new Intent(context, PhoneQuiet.class),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        alarms.cancel(wake);
        if (next == Long.MAX_VALUE) return;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()) {
            alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, wake);
        } else {
            alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, wake);
        }
    }

    private static void setQuiet(Context context, boolean quiet) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (!manager.isNotificationPolicyAccessGranted()) return;
        boolean ours = prefs(context).getBoolean(OURS, false);
        if (quiet && !ours && manager.getCurrentInterruptionFilter() == NotificationManager.INTERRUPTION_FILTER_ALL) {
            manager.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_PRIORITY);
            prefs(context).edit().putBoolean(OURS, true).apply();
        } else if (!quiet && ours) {
            // Only undo what we turned on. Someone who switched it on by hand keeps it.
            manager.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_ALL);
            prefs(context).edit().putBoolean(OURS, false).apply();
        }
    }
}
