package com.advizion.followthru;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.service.notification.StatusBarNotification;
import android.webkit.CookieManager;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Checks in with the app closed. It wakes at the next check-in, asks the server what the day looks
 * like now (which also rearranges it after a miss), shows what is due, and sends the button tapped on
 * a notification without opening the app. Offline it shows what it last knew.
 */
public class PhoneDay extends BroadcastReceiver {

    /** The app is on screen and asks there, so the phone doesn't ring as well. */
    static volatile boolean appOpen = false;

    private static final String ACTION_TAP = "com.advizion.followthru.TAP";
    private static final String CHANNEL = "followthru-check-ins";
    private static final String TAG_ASK = "check-in";
    private static final String TAG_NEWS = "news";
    private static final long LATE_MS = 10 * 60_000;
    private static final int TIMEOUT_MS = 7_000;
    private static final int MAX_SEEN = 200;

    /** Two alarms close together must not both write the list. */
    private static final Object LOCK = new Object();

    private static final class SignedOut extends IOException {}

    /** The server said no, in words meant for the user. */
    private static final class Refused extends IOException {

        Refused(String message) {
            super(message);
        }
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        Context app = context.getApplicationContext();
        PendingResult result = goAsync();
        new Thread(() -> {
            try {
                synchronized (LOCK) {
                    if (ACTION_TAP.equals(intent.getAction())) tap(app, intent);
                    else ring(app);
                }
            } finally {
                result.finish();
            }
        }).start();
    }

    /** The app just loaded the list, so whatever is already due has been seen there. */
    static void sync(Context context, String origin, JSONArray checkIns) {
        synchronized (LOCK) {
            save(context, origin, checkIns);
            show(context, checkIns, true);
            NotificationManager manager = context.getSystemService(NotificationManager.class);
            for (StatusBarNotification shown : manager.getActiveNotifications()) {
                if (TAG_ASK.equals(shown.getTag())) manager.cancel(TAG_ASK, shown.getId());
            }
            schedule(context, checkIns);
        }
    }

    static void clear(Context context) {
        synchronized (LOCK) {
            prefs(context).edit().remove("origin").remove("checkIns").apply();
            context.getSystemService(AlarmManager.class).cancel(alarm(context));
        }
    }

    private static void ring(Context context) {
        if (prefs(context).getString("origin", null) == null) return;
        JSONArray checkIns = stored(context);
        try {
            checkIns = post(context, "/api/day/check-ins", null).getJSONArray("checkIns");
            save(context, null, checkIns);
        } catch (SignedOut e) {
            clear(context);
            return;
        } catch (IOException | JSONException e) {
            // Offline: the questions it already knows are better than silence.
        }
        show(context, checkIns, appOpen);
        schedule(context, checkIns);
    }

    private static void tap(Context context, Intent intent) {
        int id = intent.getIntExtra("id", 0);
        String title = intent.getStringExtra("title");
        String message;
        try {
            JSONObject answer = post(context, "/api/day/act", intent.getStringExtra("body"));
            message = answer.getString("message");
            JSONArray checkIns = answer.getJSONArray("checkIns");
            save(context, null, checkIns);
            schedule(context, checkIns);
        } catch (SignedOut e) {
            message = "You're signed out. Open FollowThru to sign in.";
        } catch (Refused e) {
            message = e.getMessage();
        } catch (IOException | JSONException e) {
            message = "That didn't go through. Open FollowThru to try again.";
        }
        Notification note = builder(context, title, message, "/today", id).setTimeoutAfter(20_000).setOnlyAlertOnce(true).build();
        context.getSystemService(NotificationManager.class).notify(TAG_ASK, id, note);
    }

    /** Shows what is due and hasn't been shown. When {@code seen}, only remembers it, except news about money. */
    private static void show(Context context, JSONArray checkIns, boolean seen) {
        List<String> shown = new ArrayList<>();
        try {
            JSONArray before = new JSONArray(prefs(context).getString("shown", "[]"));
            for (int i = 0; i < before.length(); i++) shown.add(before.getString(i));
        } catch (JSONException e) {
            // Start over: a repeated question is better than none.
        }
        long now = System.currentTimeMillis();
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        for (int i = 0; i < checkIns.length(); i++) {
            JSONObject c = checkIns.optJSONObject(i);
            if (c == null || c.optString("title").isEmpty() || shown.contains(c.optString("id"))) continue;
            long at = time(c);
            boolean news = "news".equals(c.optString("kind"));
            if (at > now || (!news && at <= now - LATE_MS)) continue;
            shown.add(c.optString("id"));
            if (!seen || news) manager.notify(news ? TAG_NEWS : TAG_ASK, idOf(c), notification(context, c));
        }
        List<String> recent = shown.subList(Math.max(0, shown.size() - MAX_SEEN), shown.size());
        prefs(context).edit().putString("shown", new JSONArray(recent).toString()).apply();
    }

    private static Notification notification(Context context, JSONObject c) {
        int id = idOf(c);
        String title = c.optString("title");
        Notification.Builder builder = builder(context, title, c.optString("body"), c.optString("path", "/today"), id);
        JSONArray actions = c.optJSONArray("actions");
        for (int i = 0; actions != null && i < actions.length(); i++) {
            JSONObject action = actions.optJSONObject(i);
            if (action == null) continue;
            JSONObject body = new JSONObject();
            try {
                body.put("action", action.getString("id"));
                for (String key : new String[] { "todoId", "challengeId", "taskId", "rebuildId" }) {
                    if (c.has(key)) body.put(key, c.getString(key));
                }
            } catch (JSONException e) {
                continue;
            }
            Intent tap = new Intent(context, PhoneDay.class)
                .setAction(ACTION_TAP)
                // Makes each button its own intent, so one doesn't replace another.
                .setData(Uri.fromParts("tap", c.optString("id"), action.optString("id")))
                .putExtra("id", id)
                .putExtra("title", title)
                .putExtra("body", body.toString());
            PendingIntent pending = PendingIntent.getBroadcast(context, 0, tap, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            builder.addAction(new Notification.Action.Builder(null, action.optString("label"), pending).build());
        }
        return builder.build();
    }

    private static Notification.Builder builder(Context context, String title, String body, String path, int id) {
        NotificationChannel channel = new NotificationChannel(CHANNEL, "Check-ins", NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("Asks if you're on it, and tells you when your day changes");
        context.getSystemService(NotificationManager.class).createNotificationChannel(channel);
        Uri link = new Uri.Builder().scheme("com.advizion.followthru").authority("open").appendQueryParameter("path", path).build();
        Intent open = new Intent(Intent.ACTION_VIEW, link, context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return new Notification.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_check_in)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new Notification.BigTextStyle().bigText(body))
            .setContentIntent(PendingIntent.getActivity(context, id, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE))
            .setAutoCancel(true);
    }

    /** One alarm at a time: each one that rings sets the next. */
    private static void schedule(Context context, JSONArray checkIns) {
        long now = System.currentTimeMillis();
        long next = Long.MAX_VALUE;
        for (int i = 0; i < checkIns.length(); i++) {
            JSONObject c = checkIns.optJSONObject(i);
            long at = c == null ? 0 : time(c);
            if (at > now) next = Math.min(next, at);
        }
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        PendingIntent alarm = alarm(context);
        alarms.cancel(alarm);
        if (next == Long.MAX_VALUE) return;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()) {
            alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, alarm);
        } else {
            alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, alarm);
        }
    }

    private static PendingIntent alarm(Context context) {
        Intent intent = new Intent(context, PhoneDay.class);
        return PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** Signed in the same way as the app: with its own cookie, and only to the server the app came from. */
    private static JSONObject post(Context context, String path, String body) throws IOException, JSONException {
        String origin = prefs(context).getString("origin", null);
        String cookie = origin == null ? null : CookieManager.getInstance().getCookie(origin);
        if (cookie == null) throw new SignedOut();
        HttpURLConnection connection = (HttpURLConnection) new URL(origin + path).openConnection();
        try {
            connection.setRequestMethod("POST");
            connection.setConnectTimeout(TIMEOUT_MS);
            connection.setReadTimeout(TIMEOUT_MS);
            connection.setInstanceFollowRedirects(false);
            connection.setRequestProperty("Cookie", cookie);
            connection.setRequestProperty("Content-Type", "application/json");
            connection.setDoOutput(true);
            connection.getOutputStream().write((body == null ? "{}" : body).getBytes(StandardCharsets.UTF_8));
            int status = connection.getResponseCode();
            if (status == 401) throw new SignedOut();
            String text = read(status < 400 ? connection.getInputStream() : connection.getErrorStream());
            if (status >= 400 && status < 500) throw new Refused(new JSONObject(text).getString("error"));
            if (status != 200) throw new IOException("HTTP " + status);
            return new JSONObject(text);
        } finally {
            connection.disconnect();
        }
    }

    private static String read(InputStream stream) throws IOException {
        if (stream == null) return "";
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        for (int n; (n = stream.read(buffer)) > 0; ) out.write(buffer, 0, n);
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("phone_day", Context.MODE_PRIVATE);
    }

    private static void save(Context context, String origin, JSONArray checkIns) {
        SharedPreferences.Editor editor = prefs(context).edit().putString("checkIns", checkIns.toString());
        if (origin != null) editor.putString("origin", origin);
        editor.apply();
    }

    private static JSONArray stored(Context context) {
        try {
            return new JSONArray(prefs(context).getString("checkIns", "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    private static long time(JSONObject c) {
        try {
            return Instant.parse(c.optString("at")).toEpochMilli();
        } catch (java.time.format.DateTimeParseException e) {
            return 0;
        }
    }

    /** A newer question about the same thing takes the place of the older one. */
    private static int idOf(JSONObject c) {
        for (String key : new String[] { "todoId", "taskId" }) if (c.has(key)) return c.optString(key).hashCode();
        return c.has("rebuildId") ? "rebuilt".hashCode() : c.optString("id").hashCode();
    }
}
