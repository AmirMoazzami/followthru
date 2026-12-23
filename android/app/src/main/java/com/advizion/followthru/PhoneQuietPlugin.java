package com.advizion.followthru;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.provider.Settings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** What src/lib/client/native.ts calls to quiet the phone and to make the wake-up alarm a real alarm. */
@CapacitorPlugin(name = "PhoneQuiet")
public class PhoneQuietPlugin extends Plugin {

    private NotificationManager manager() {
        return getContext().getSystemService(NotificationManager.class);
    }

    @PluginMethod
    public void status(PluginCall call) {
        call.resolve(new JSObject().put("granted", manager().isNotificationPolicyAccessGranted()));
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        getActivity().startActivity(new Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS));
        call.resolve();
    }

    @PluginMethod
    public void schedule(PluginCall call) {
        PhoneQuiet.save(getContext(), call.getArray("windows", new JSArray()));
        call.resolve();
    }

    /** Uses the phone's alarm sound and alarm volume, so it rings on silent. */
    @PluginMethod
    public void prepareWakeChannel(PluginCall call) {
        NotificationChannel channel = new NotificationChannel("followthru-wake", "Wake-up alarm", NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("Rings until you start your day");
        channel.setSound(
            RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM),
            new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build()
        );
        channel.enableVibration(true);
        channel.setVibrationPattern(new long[] { 0, 800, 400, 800, 400, 800 });
        channel.setBypassDnd(true);
        manager().createNotificationChannel(channel);
        call.resolve();
    }
}
