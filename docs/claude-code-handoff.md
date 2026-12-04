# Claude Code handoff

Paste this whole file into Claude Code on the Mac, with this FollowThru project open.

The product is already built. Do not rebuild it. Do the blocked steps below, then stop.

## What was already done

FollowThru is a Next.js app (port 4877). A person stakes money on a goal, checks in on promised tasks, and gets the stake back if they finish. Quit or fail and 70% of the forfeited amount is owed to the charity they chose. FollowThru keeps 30%. A late deadline forfeits a percent of the original stake immediately. Demo mode works with no keys and must keep working. Demo bets can jump the clock. Real bets cannot.

Already implemented and tested:

- Bet engine, Postgres schema (`migrations/001_init.sql`), sessions, coach, calendar feed, watch API (`docs/watch-api.md`).
- Stripe code in `src/lib/server/stripe.ts` and `src/app/api/stripe/webhook/route.ts`. It creates PaymentIntents, saves a card for watch quick-bets, refunds, and verifies the webhook signature. It does **not** use Stripe Products or Prices. The amount is the stake in cents.
- Every Stripe object is tagged `metadata.app=followthru` and `metadata.category` from `STRIPE_CATEGORY` (default `followthru`), plus `user_id`, `challenge_id`, and `kind` (`stake` or `refund`).
- Google ID-token check in `src/lib/server/google.ts` for three audiences: `GOOGLE_WEB_CLIENT_ID`, `GOOGLE_IOS_CLIENT_ID`, `GOOGLE_ANDROID_CLIENT_ID`.
- Capacitor shells in `android/` and `ios/`, bundle id `com.advizion.followthru`. They load `CAP_SERVER_URL`. They do not bundle the server.
- Wear OS in `watch/wear-os` (debug APK builds on Linux). Apple Watch sources in `watch/apple` (not compiled; this environment has no Xcode).
- Unit tests and a Playwright bet flow pass. `npm test` and `npm run test:e2e`.

## What this session could not do

Do these. They were blocked here.

1. **Push to GitHub.** `https://github.com/AmirMoazzami/followthru` exists, is public, and was empty when checked. The GitHub account on this Cursor connection has admin on that repo, but the tools are read-only and `git push` to github.com has no credentials (`could not read Username`). The code is on this agent's `main` branch, not on GitHub.
2. **Stripe.** No Stripe MCP is connected in this session, and no Stripe secret is available here. Nothing was created in the Advizion Stripe account: no webhook, no products, no keys copied. Do not invent keys.
3. **Google sign-in clients.** No Google Cloud access. AdVision's Google OAuth client is for Google Ads and must not be reused. AdVision user login is Cognito, not Google.
4. **Read AdVision's live Stripe keys.** They are in AWS Secrets Manager for `AmirMoazzami/advision_backend`, not in git. This session cannot read Secrets Manager.
5. **Xcode.** This machine is Linux. The iOS shell and the Apple Watch app were not signed or run.
6. **Put secrets on the host.** Cursor's secret form is waiting on the user. Do not paste secrets into chat or into the repo.
7. **Confirm publish.** The Cursor publish dialog for slug `followthru` is waiting on the user.

## Prompt

You are finishing deployment of FollowThru. The app code is done. Link it. Do not change the 70/30 split, the demo time machine, the watch API, or AdVision's existing Stripe prices.

### 1. Put the code on GitHub

The remote to update is `https://github.com/AmirMoazzami/followthru.git`. Work from this project directory.

```bash
git remote add github https://github.com/AmirMoazzami/followthru.git 2>/dev/null || true
git fetch github
git push -u github main
```

If `github/main` already has an initial README commit and the push is rejected, merge that commit and push again. Do not force-push. Do not commit `.env` files, `google-services.json`, `GoogleService-Info.plist`, or key files.

### 2. Stripe, same Advizion account, separate category

Use the existing Advizion Stripe account. Do not create a second Stripe account. Do not create Products or Prices. Do not reuse AdVision price IDs (`STRIPE_PRICE_ID_CREDITS`, `STRIPE_PRICE_ID_PREMIUM_MONTHLY`, or the v2 catalog prices in `advision_backend`). Those sell credits and subscriptions. FollowThru only creates PaymentIntents.

If a Stripe MCP or the Stripe CLI is available, do only this:

- Read the account so you know it is the Advizion account. Do not print the secret key.
- Create one webhook endpoint whose URL is `https://<deployed-followthru-host>/api/stripe/webhook`.
- Subscribe that endpoint only to `payment_intent.succeeded` and `payment_intent.payment_failed`.
- Leave AdVision's existing webhook endpoints unchanged. Do not add FollowThru events to them.
- Save the new endpoint's signing secret as `STRIPE_WEBHOOK_SECRET` in the host environment or Cursor secrets. Do not write it into a file in git.
- Set `STRIPE_SECRET_KEY` and `STRIPE_PUBLISHABLE_KEY` from that same account.
- Leave `STRIPE_CATEGORY` as `followthru`.

The code already sends this metadata on customers, PaymentIntents, and refunds:

```text
app=followthru
category=followthru
kind=stake | refund
user_id=<followthru user id>
challenge_id=<bet id>
```

In the Stripe dashboard, a filter on `metadata["app"]:"followthru"` is how this product stays out of AdVision's credit and subscription reports.

After the keys are set, prove both paths:

- With the keys unset, demo sign-in and a demo bet must still complete and must not call Stripe.
- With the keys set, placing a bet must create a PaymentIntent with that metadata. A webhook with a bad signature must be rejected. A correctly signed `payment_intent.succeeded` must activate the bet.

### 3. Google sign-in, three new clients

In Google Cloud, create three OAuth clients used only by FollowThru. Do not use AdVision's `GOOGLE_OAUTH_CLIENT_ID` (that is Google Ads). Do not request Ads scopes.

- Web client. Authorized JavaScript origins: the deployed origin. Env: `GOOGLE_WEB_CLIENT_ID`.
- iOS client. Bundle id `com.advizion.followthru`. Env: `GOOGLE_IOS_CLIENT_ID`.
- Android client. Package `com.advizion.followthru` plus the app signing SHA-1. Env: `GOOGLE_ANDROID_CLIENT_ID`.

Put the ids in the host environment. They are public client ids. Do not commit a client secret. This app verifies ID tokens. It does not use a Google client secret.

### 4. Other host values

Set these on the host when you have them. The app already runs without them.

| Name | Purpose |
| --- | --- |
| `CRON_SECRET` | `Authorization: Bearer` for `GET` or `POST /api/cron/tick`, about once a minute |
| `ADMIN_EMAILS` | Comma-separated Google emails allowed on `/admin` |
| `OPENAI_API_KEY` | Coach. If unset, the built-in coach is used |
| `ANTHROPIC_API_KEY` | Coach if OpenAI is unset |
| `FCM_SERVICE_ACCOUNT_JSON` | Android push |
| `APNS_KEY_P8`, `APNS_KEY_ID`, `APNS_TEAM_ID` | Apple push |
| `APNS_BUNDLE_ID` | Default `com.advizion.followthru` |
| `APNS_PRODUCTION` | `true` for production APNs |
| `DEMO_LOGIN` | `off` to hide demo sign-in once Google works |
| `DATABASE_URL` | Set by the host when Postgres is attached. Do not invent one |

### 5. On the Mac, sign the native apps

Xcode was not available where the app was written.

```bash
CAP_SERVER_URL=https://<deployed-host> npx cap sync ios
npx cap open ios
```

In Xcode, select the Apple team and run the FollowThru scheme. Bundle id `com.advizion.followthru`.

```bash
cd watch/apple
xcodegen generate
open FollowThru.xcodeproj
```

Set `API_BASE_URL` in `FollowThruWatch/Info.plist` to that same host. Sign `com.advizion.followthru.watch`.

Wear OS, from `watch/wear-os`:

```bash
./gradlew :app:assembleDebug -PfollowthruApiBaseUrl=https://<deployed-host>
```

### 6. Do not

- Do not migrate AdVision customers into FollowThru.
- Do not point AdVision's webhook at this app.
- Do not store secrets in git, logs, or chat.
- Do not turn off demo mode until a real Google sign-in and a real PaymentIntent have both succeeded.
