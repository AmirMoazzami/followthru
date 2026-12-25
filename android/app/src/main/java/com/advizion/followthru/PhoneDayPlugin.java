package com.advizion.followthru;

import com.getcapacitor.JSArray;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** What src/lib/client/native.ts calls to keep the phone's check-ins the same as the server's. */
@CapacitorPlugin(name = "PhoneDay")
public class PhoneDayPlugin extends Plugin {

    @PluginMethod
    public void sync(PluginCall call) {
        String origin = call.getString("origin");
        if (origin == null) {
            call.reject("origin is missing");
            return;
        }
        PhoneDay.sync(getContext(), origin, call.getArray("checkIns", new JSArray()));
        call.resolve();
    }

    @PluginMethod
    public void clear(PluginCall call) {
        PhoneDay.clear(getContext());
        call.resolve();
    }

    @Override
    protected void handleOnResume() {
        PhoneDay.appOpen = true;
    }

    @Override
    protected void handleOnPause() {
        PhoneDay.appOpen = false;
    }
}
