# FollowThru for Apple Watch

Independent watchOS 10 app. It pairs with a code, shows today's goals, checks in, talks to the coach, and starts a quick goal. Alarms fire 30 minutes before each upcoming deadline.

The HTTP client, models, and pairing loop live in `Core` (`FollowThruCore`) and are unit-tested. The SwiftUI app is `FollowThruWatch`. Both speak the contract in `docs/watch-api.md` and `docs/watch-day-api.md`.

## Build

Xcode on a Mac is required. The watch app is a target in the iPhone project and ships inside the iPhone app, so one archive and one App Store listing cover both. Open `ios/App/App.xcodeproj` and pick the `FollowThruWatch` target. A new Swift file has to be added to that target.

`project.yml` makes a project with only the watch app, for working on it alone (`xcodegen generate`).

Set `API_BASE_URL` in `FollowThruWatch/Info.plist` to the deployed FollowThru site (https). The watch stores its session token in the keychain. It never sees the Google password: the phone confirms the 6-digit code under Settings → Connect a watch.

Bundle id: `com.advizion.followthru.watch`.

## Core tests

```bash
cd watch/apple/Core
swift test
```
