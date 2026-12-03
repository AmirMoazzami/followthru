import type { CapacitorConfig } from "@capacitor/cli";

// The phone apps are a shell around the deployed web app. Money, sign-in, and
// the coach stay on the server. Set CAP_SERVER_URL before `npx cap sync`.
// Android emulator, app on the host machine: http://10.0.2.2:4877
const serverUrl = process.env.CAP_SERVER_URL?.trim();

const config: CapacitorConfig = {
  appId: "com.advizion.followthru",
  appName: "FollowThru",
  webDir: "public",
  server: serverUrl
    ? {
        url: serverUrl,
        cleartext: serverUrl.startsWith("http://"),
        androidScheme: "https",
      }
    : { androidScheme: "https" },
  plugins: {
    SplashScreen: {
      launchShowDuration: 400,
      backgroundColor: "#0A0A0B",
      showSpinner: false,
    },
    StatusBar: {
      style: "DARK",
      backgroundColor: "#0A0A0B",
    },
    PushNotifications: {
      presentationOptions: ["badge", "sound", "alert"],
    },
  },
};

export default config;
