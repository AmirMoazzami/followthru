# FollowThru for Apple Watch

Independent watchOS 10 app. It pairs with a code, shows today's goals, checks in, talks to the coach, and starts a quick goal. Alarms fire 30 minutes before each upcoming deadline.

The HTTP client, models, and pairing loop live in `Core` (`FollowThruCore`) and are unit-tested. The SwiftUI app is `FollowThruWatch`. Both speak the contract in `docs/watch-api.md` and `docs/watch-day-api.md`.

## Build

Xcode on a Mac is required. This repo is developed on Linux, so the watch target is not compiled here.

```bash
cd watch/apple
# With XcodeGen installed:
xcodegen generate
open FollowThru.xcodeproj
```

Set `API_BASE_URL` in `FollowThruWatch/Info.plist` to the deployed FollowThru site (https). The watch stores its session token in the keychain. It never sees the Google password: the phone confirms the 6-digit code under Settings → Connect a watch.

Bundle id: `com.advizion.followthru.watch`.

## Core tests

```bash
cd watch/apple/Core
swift test
```
