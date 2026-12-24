# Claude Code prompt: deploy FollowThru

Paste this whole file into Claude Code on the Mac, with the FollowThru repo open (`https://github.com/AmirMoazzami/followthru`).

The app is built. Do not rebuild it. Do not change the 70/30 split, the demo time machine, or `docs/watch-api.md`. Do not migrate AdVision customers. Do not commit secrets.

## Already done

- Code is on `main` at `https://github.com/AmirMoazzami/followthru`.
- A clean checkout on the agent machine is `/agent/projects/followthru`.
- Demo mode works with no keys: sample money, built-in coach, no card charge.
- Stripe code creates PaymentIntents (not Products or Prices), saves a card for watch quick-bets, refunds, and checks the webhook signature. Files: `src/lib/server/stripe.ts`, `src/app/api/stripe/webhook/route.ts`.
- Every Stripe object is tagged `metadata.app=followthru`, `metadata.category` (default `followthru`), `user_id`, `challenge_id`, and `kind` (`stake` or `refund`).
- Google ID tokens are verified for three client IDs. AdVision login is Cognito. AdVision's Google OAuth client is for Google Ads. Do not reuse either.

## What could not be done here

No Stripe MCP is connected, and Advizion's live keys are in AWS Secrets Manager for `AmirMoazzami/advision_backend`. Nothing was created in Stripe: no webhook, no products, no keys copied. Google Cloud, Xcode, and the host secret values are also not available here. Do those steps below.

## Values to set

Put these on the host that runs the web app (Cursor secrets or the host environment). Never write them into git, never print them, never paste them into chat.

The web app reads them in `src/lib/server/config.ts` and `src/lib/server/push.ts`. `DATABASE_URL` is in Secrets Manager as `followthru/DATABASE_URL`; run `./infra/migrate.sh` to migrate it. `DATABASE_URL_UNPOOLED` is optional; migrations use it when set, otherwise `DATABASE_URL`.

### Required before real money and real sign-in

| Name | Where it comes from | Notes |
| --- | --- | --- |
| `STRIPE_SECRET_KEY` | Existing Advizion Stripe account, secret key (`sk_live_...` or `sk_test_...` while testing) | Same account as AdVision. Do not create a second Stripe account. |
| `STRIPE_PUBLISHABLE_KEY` | Same account, publishable key (`pk_live_...` or `pk_test_...`) | The server exposes this from `/api/config` only when the secret key is also set. |
| `STRIPE_WEBHOOK_SECRET` | Signing secret of a **new** webhook, this app only | See Stripe steps. Do not reuse AdVision's webhook secret. |
| `COGNITO_REGION`, `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID` | Printed by `./infra/deploy.sh` | FollowThru's own user pool. Do not use AdVizion's. |
| `COGNITO_CLIENT_SECRET` | Secrets Manager, `followthru/COGNITO_CLIENT_SECRET` | |
| `GOOGLE_WEB_CLIENT_ID` | New Google OAuth **web** client | Authorized JavaScript origins = the deployed site origin. |
| `GOOGLE_IOS_CLIENT_ID` | New Google OAuth **iOS** client | Bundle id `com.advizion.followthru`. |
| `GOOGLE_ANDROID_CLIENT_ID` | New Google OAuth **Android** client | Package `com.advizion.followthru` plus the app signing SHA-1. |

### Required for the parts they turn on

| Name | Where it comes from | If unset |
| --- | --- | --- |
| `STRIPE_CATEGORY` | You choose. Leave `followthru` | Defaults to `followthru`. This is the filter that keeps FollowThru out of AdVision's credit and subscription reports. |
| `CRON_SECRET` | Generate a long random string | `/api/cron/tick` returns 404 until this is set. Penalties, strikes, reminders, and refund retries will not run. |
| `ADMIN_EMAILS` | Comma-separated Google account emails | `/admin` stays closed. Demo accounts are never admins. |
| `AWS_AI_REGION` | `us-west-2` | Turns on voice and Claude with the server's IAM role. Unset, talking is hidden and the built-in rules are used. |
| `GOOGLE_CALENDAR_CLIENT_ID`, `GOOGLE_CALENDAR_CLIENT_SECRET`, `CONNECTIONS_KEY` | See "Google Calendar" in `README.md` | Calendar sync shows as not set up. |
| `GEMINI_API_KEY` | `followthru/GEMINI_API_KEY`, made by `infra/deploy.sh` | The next AI provider that is set is used, or the built-in rules. Either way people are asked before their text is sent. |
| `OPENAI_API_KEY` | OpenAI | Built-in coach is used. It still knows the user's bets and deadlines. |
| `OPENAI_MODEL` | Optional. Default `gpt-5-mini` | Only used when `OPENAI_API_KEY` is set. |
| `ANTHROPIC_API_KEY` | Anthropic | Used only when OpenAI is unset. |
| `ANTHROPIC_MODEL` | Optional. Default `claude-haiku-4-5` | Only used when `ANTHROPIC_API_KEY` is set. |
| `APNS_KEY_P8` | Contents of the Apple `.p8` auth key | iOS push is skipped. |
| `APNS_KEY_ID` | Key id of that `.p8` | Required with `APNS_KEY_P8`. |
| `APNS_TEAM_ID` | Apple developer team id | Required with `APNS_KEY_P8`. |
| `APNS_BUNDLE_ID` | Optional. Default `com.advizion.followthru` | APNs topic. |
| `APNS_PRODUCTION` | `true` for production APNs, otherwise sandbox | Default is sandbox. |
| `DEMO_LOGIN` | `off` to hide "Try the demo" | Default is on. Leave it on until a real Google sign-in and a real PaymentIntent have both succeeded. |

### Build-time only (not server secrets)

| Name | Where | Notes |
| --- | --- | --- |
| `CAP_SERVER_URL` | Shell, before `npx cap sync` | The deployed site URL. Android emulator talking to a computer: `http://10.0.2.2:4877`. |
| `API_BASE_URL` | `watch/apple/FollowThruWatch/Info.plist` | Same deployed site, `https`. |
| `followthruApiBaseUrl` | Wear OS Gradle property | `./gradlew :app:assembleDebug -PfollowthruApiBaseUrl=https://<host>` |

## What you must do

### 1. Stripe, same Advizion account

Do not create Products or Prices. FollowThru charges a PaymentIntent for the stake in cents.

Do not touch AdVision price IDs (`STRIPE_PRICE_ID_CREDITS`, `STRIPE_PRICE_ID_PREMIUM_MONTHLY`, or the v2 catalog prices in `advision_backend`).

1. Confirm the secret key belongs to the existing Advizion Stripe account.
2. Create one webhook endpoint: `https://<deployed-host>/api/stripe/webhook`.
3. Subscribe it only to `payment_intent.succeeded`, `payment_intent.payment_failed`, `refund.failed` and `charge.dispute.created`, `.updated` and `.closed`. `infra/stripe-keys.sh` does steps 2 to 6.
4. Leave every existing AdVision webhook unchanged.
5. Store that endpoint's signing secret as `STRIPE_WEBHOOK_SECRET`.
6. Set `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`, and `STRIPE_CATEGORY=followthru`.

In the Stripe dashboard, `metadata["app"]:"followthru"` is how this product is separated from AdVision.

Prove it:

- With the keys unset, a demo bet completes and never calls Stripe.
- With the keys set, a live bet creates a PaymentIntent with `app=followthru` and `category=followthru`.
- A webhook with a bad signature is rejected.
- A correctly signed `payment_intent.succeeded` whose amount matches the stake activates the bet.

### 2. Google sign-in, three new clients

In Google Cloud, create three OAuth clients used only by FollowThru. Do not use AdVision's `GOOGLE_OAUTH_CLIENT_ID`. Do not request Ads scopes. This app does not use a Google client secret.

- Web: JavaScript origin is the deployed origin. `GOOGLE_WEB_CLIENT_ID`.
- iOS: bundle id `com.advizion.followthru`. `GOOGLE_IOS_CLIENT_ID`.
- Android: package `com.advizion.followthru` plus the signing SHA-1. `GOOGLE_ANDROID_CLIENT_ID`.

### 3. Web host

The app listens on port **4877**. Locally, `npm install` then `npm run dev`. With no keys, use **Try the demo**.

Production needs Postgres. Migrations in `migrations/` are additive and run after `next build` via `scripts/migrate.mjs`.

Call `GET` or `POST /api/cron/tick` about once a minute with `Authorization: Bearer <CRON_SECRET>`.

`/admin` is only for Google emails listed in `ADMIN_EMAILS`. It shows what is owed to each charity and the platform's 30%. The app records the ledger. It does not pay charities by itself.

If deploying through Cursor's publish dialog, the suggested name is `followthru`. Choose public if other people should open it. Add the values in Cursor's secret form. Do not paste them into chat.

### 4. iPhone and Android

On the Mac, after the site is live:

```bash
CAP_SERVER_URL=https://<deployed-host> npx cap sync ios
npx cap open ios
```

Sign and run bundle id `com.advizion.followthru` in Xcode with the Apple team.

Android, with `ANDROID_HOME` set:

```bash
CAP_SERVER_URL=https://<deployed-host> npx cap sync android
```

The Capacitor CLI needs Node 24. The Next.js app runs on Node 22.

### 5. Watches

Apple Watch needs Xcode on the Mac:

```bash
cd watch/apple
xcodegen generate
open FollowThru.xcodeproj
```

Set `API_BASE_URL` in `FollowThruWatch/Info.plist` to the deployed host. Sign `com.advizion.followthru.watch`.

Wear OS:

```bash
cd watch/wear-os
./gradlew :app:assembleDebug -PfollowthruApiBaseUrl=https://<deployed-host>
```

Application id `com.advizion.followthru` (same as the phone, so it can share a Play listing). The watch pairs with a 6-digit code from the phone: Settings, Connect a watch. The watch never sees the Google password.

### 6. Stop when

- Demo bet still works with keys unset.
- Live PaymentIntent metadata is `app=followthru` and `category=followthru`.
- The new webhook activates a paid bet and rejects a bad signature.
- Google sign-in works on the web client.
- `DEMO_LOGIN` is still on until that live payment and that Google sign-in have both succeeded.
