import type { CapacitorConfig } from "@capacitor/cli";

// The phone apps are a shell around the deployed web app. Money, sign-in, and
// the coach stay on the server. Set CAP_SERVER_URL before `npx cap sync`.
// Android emulator, app on the host machine: http://10.0.2.2:4877
const serverUrl = process.env.CAP_SERVER_URL?.trim();

const config: CapacitorConfig = {
  appId: "com.advizion.followthru",
  appName: "FollowThru",
  webDir: "public",
  // Everything except push-notifications, which pulls Firebase into the Android app.
  // Android reminders are scheduled on the device instead. iOS push goes straight to Apple.
  android: {
    includePlugins: [
      "@capacitor/app",
      "@capacitor/browser",
      // Android's web view has no share sheet. The app writes the picture to its cache and opens one.
      "@capacitor/filesystem",
      "@capacitor/haptics",
      "@capacitor/local-notifications",
      "@capacitor/share",
      "@capacitor/splash-screen",
      "@capacitor/status-bar",
      "@capgo/capacitor-social-login",
    ],
  },
  // Everything except those two: an iPhone's web view opens the share sheet by itself.
  ios: {
    includePlugins: [
      "@capacitor/app",
      "@capacitor/browser",
      "@capacitor/haptics",
      "@capacitor/local-notifications",
      "@capacitor/push-notifications",
      "@capacitor/splash-screen",
      "@capacitor/status-bar",
      "@capgo/capacitor-social-login",
    ],
  },
  server: serverUrl
    ? {
        url: serverUrl,
        cleartext: serverUrl.startsWith("http://"),
        androidScheme: "https",
      }
    : { androidScheme: "https" },
  plugins: {
    // Only Google sign-in is used. The rest, Facebook's kit above all, stays out of the apps.
    SocialLogin: {
      providers: { google: true, facebook: false, apple: false, twitter: false },
    },
    SplashScreen: {
      launchShowDuration: 400,
      backgroundColor: "#F6F7F3",
      showSpinner: false,
    },
    // The app is light whatever the phone's theme is, so the clock and battery have to be dark.
    // On Android this one wins over StatusBar below.
    SystemBars: {
      style: "LIGHT",
      initialViewportFitValueHint: "cover",
    },
    StatusBar: {
      style: "LIGHT",
      backgroundColor: "#F6F7F3",
    },
    PushNotifications: {
      presentationOptions: ["badge", "sound", "alert"],
    },
  },
};

export default config;
