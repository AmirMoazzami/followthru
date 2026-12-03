# Claude Code handoff

Paste the prompt below into Claude Code on the Mac, in this FollowThru repo, after the site is deployed and you have the AdVision Stripe keys available locally (they live in AWS Secrets Manager for `advision_backend`; do not commit them).

---

You are linking FollowThru to the existing Advizion Stripe account and to new Google sign-in clients. Do not rebuild the product. Do not create a second Stripe account. Do not reuse AdVision price IDs.

## What already exists

FollowThru is a Next.js app. People stake money on a goal. If they finish, the stake is refunded. If they quit or fail, 70% of the forfeited amount is owed to a charity they chose and 30% stays with FollowThru. Demo mode runs with no keys and must keep working.

Money, auth, and the coach are server-side:

- Stripe PaymentIntents, saved cards, refunds, and a signed webhook are in `src/lib/server/stripe.ts` and `src/app/api/stripe/webhook`.
- Every Stripe object is tagged `metadata.app=followthru` and `metadata.category` from `STRIPE_CATEGORY` (default `followthru`), plus `user_id`, `challenge_id`, and `kind` (`stake`, `refund`).
- Google ID tokens are verified in `src/lib/server/google.ts` for the web, iOS, and Android client IDs.
- Phone shells are Capacitor (`android/`, `ios/`), bundle id `com.advizion.followthru`. They load `CAP_SERVER_URL`. They do not bundle the server.
- Wear OS is `watch/wear-os` (debug APK already builds). Apple Watch is `watch/apple` (SwiftUI + `FollowThruCore`). Contract: `docs/watch-api.md`.
- Cron is `GET` or `POST /api/cron/tick` with `Authorization: Bearer $CRON_SECRET`.

## What AdVision actually uses

Read-only findings from `AmirMoazzami/advision_backend`. Do not copy secrets out of that repo.

- Stripe there sells credits and subscriptions through price IDs (`STRIPE_PRICE_ID_CREDITS`, `STRIPE_PRICE_ID_PREMIUM_MONTHLY`, and the v2 catalog prices). Those prices must stay untouched. FollowThru does not use Checkout Sessions or those prices. It uses PaymentIntents.
- Live keys are in AWS Secrets Manager, not in git. `.env.example` says never paste live IDs into the repo.
- User login is Cognito (`NEXT_PUBLIC_COGNITO_*`), not Google sign-in.
- `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET` are the Google Ads connection. Do not use that client for FollowThru. Do not request Ads scopes.

## What to do

1. Use the existing Advizion Stripe secret key and publishable key as `STRIPE_SECRET_KEY` and `STRIPE_PUBLISHABLE_KEY`. Leave `STRIPE_CATEGORY=followthru`.
2. In the Stripe dashboard, add a webhook endpoint that is only for this app: `https://<deployed-host>/api/stripe/webhook`. Subscribe to `payment_intent.succeeded` and `payment_intent.payment_failed`. Put the signing secret in `STRIPE_WEBHOOK_SECRET`. Do not add FollowThru events to AdVision's existing webhook, and do not send AdVision subscription events here.
3. In Google Cloud, create three OAuth clients for FollowThru only:
   - Web: authorized JavaScript origins are the deployed origin. Put the client id in `GOOGLE_WEB_CLIENT_ID`.
   - iOS: bundle id `com.advizion.followthru`. Put the client id in `GOOGLE_IOS_CLIENT_ID`.
   - Android: package `com.advizion.followthru` plus the app signing SHA-1. Put the client id in `GOOGLE_ANDROID_CLIENT_ID`.
4. Put those values in the host environment or Cursor secrets. Never commit them, never print them, never put them in `NEXT_PUBLIC_*` except the publishable key, which the server already exposes from `/api/config` only when the secret key is set.
5. Confirm a demo bet still never calls Stripe. Confirm a live bet creates a PaymentIntent whose metadata is `app=followthru` and `category=followthru`, and that a signed webhook activates the bet. A bad signature must be rejected.
6. On this Mac, after the URL is live:
   ```bash
   CAP_SERVER_URL=https://<deployed-host> npx cap sync ios
   npx cap open ios
   ```
   Sign and run `com.advizion.followthru` in Xcode.
   ```bash
   cd watch/apple && xcodegen generate && open FollowThru.xcodeproj
   ```
   Set `API_BASE_URL` in `FollowThruWatch/Info.plist` to that host and sign `com.advizion.followthru.watch`.
7. Schedule `/api/cron/tick` about once a minute with `CRON_SECRET`.

Do not change the 70/30 split, the demo time machine, or the watch API unless a test fails. Do not migrate AdVision customers into FollowThru.
