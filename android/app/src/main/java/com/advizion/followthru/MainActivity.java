package com.advizion.followthru;

import android.graphics.Color;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import androidx.activity.SystemBarStyle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(PhoneQuietPlugin.class);
        registerPlugin(PhoneDayPlugin.class);
        super.onCreate(savedInstanceState);
        SystemBarStyle light = SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT);
        EdgeToEdge.enable(this, light, light);
    }
}
