# FollowThru for Wear OS

Standalone Wear OS app (`minSdk 30`). Same application id as the phone app (`com.advizion.followthru`) so it can ship on the same Play listing. It pairs with a 6-digit code, shows today, checks in, talks to the coach, starts a quick goal, and schedules a local alarm 30 minutes before each upcoming deadline.

The phone confirms the code under Settings → Connect a watch. The watch never sees the Google password.

## Build

```bash
cd watch/wear-os
# Point the app at the deployed site (https). For an emulator talking to a
# computer on the same network, an http URL is allowed in the debug build.
echo 'sdk.dir=/path/to/android-sdk' > local.properties
./gradlew :app:assembleDebug -PfollowthruApiBaseUrl=https://your-followthru-host
```

`local.properties` is gitignored. The default base URL is `https://followthru.example.com`.

Contract: `docs/watch-api.md` and `docs/watch-day-api.md`.
