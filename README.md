# FollowThru

Deposit money on a goal, check in on the tasks you promised, and get the deposit back when you follow through. Quit or fail and the remainder is owed to a charity you choose (American Cancer Society by default). FollowThru keeps 30%. A missed deadline forfeits a slice of the deposit immediately, so the cost of slipping shows up before the day is over.

The phone app is this web app. iOS and Android are a Capacitor shell around the same deployed site. Apple Watch and Wear OS are native apps that share `docs/watch-api.md`. A browser preview of the wrist layout is at `/watch`.

## Run it

```bash
npm install
npm run dev
```

The dev server listens on port **4877**. With no keys configured, **Try the demo** signs you in and the money is sample money, labeled as such. Nothing is charged.

```bash
npm run typecheck
npm test
npm run test:e2e
```

Locally the database is in-memory Postgres (PGlite) whenever `DATABASE_URL` is unset. Production uses Postgres; `scripts/migrate.mjs` runs after `next build`. Migrations are additive.

## Money

- Deposit $5–$1000, 3–180 days, up to 5 tasks, plus a daily coach check-in.
- Up to 3 live goals.
- Late penalty is a percent of the original deposit, taken when the deadline passes. Checking in before local midnight marks the task late and avoids a strike.
- A day still open at local midnight is a strike. Lifelines (0–3, default 1) absorb strikes. One more miss fails the goal.
- Burning the whole deposit on late penalties fails it as drained.
- Finishing refunds whatever is left of the deposit. Quitting an active goal forfeits the rest after you type `QUIT`.
- Of every forfeited dollar, 70% is owed to the chosen charity and 30% to FollowThru. The ledger records what is owed. Charity payouts are sent by the operator from that ledger; the app does not pay charities itself.
- Demo goals can jump the clock from the goal screen. Real goals cannot.

## Plan and journal

`/plan` holds personal to-dos and a journal. No money is attached to either.

- Type a to-do the way you'd say it: "Call mom tomorrow at 3pm for 20 min urgent". Without a time, the planner books the next free gap between 8 AM and 10 PM.
- **Can't now** moves it to the next free time today, or to tomorrow. On a full day, a higher priority to-do takes the place of lower priority ones, which move to their next free gap.
- **Replan my day** lays out what is left by priority. Short items fill the gaps and the rest rolls to the next day with room.
- Goal deadlines never move. The 30 minutes before each one stay free. To-dos marked as an exact time never move by themselves.
- The day counter shows what is done and left today, goal tasks included, and counts down to the next one.
- Reminders come from `/api/cron/tick` (inbox and push), on-device alarms in the phone apps, and in the page while it is open.

Scheduling rules are in `src/lib/planner.ts`. The coach does not read the journal.

## What this shares with AdVision, and what it does not

AdVision (`advision_backend`) keeps live Stripe keys in AWS Secrets Manager. Its checkout sells credit packs and team plans through Stripe **price IDs**. FollowThru does not use those prices. It charges a PaymentIntent for a deposit and tags every Stripe object with `metadata.app=followthru` and `metadata.category=followthru` (override with `STRIPE_CATEGORY`). Use the same Stripe account. Add a **new** webhook for this app. Do not point AdVision's existing webhook here, and do not reuse AdVision price IDs.

AdVision user login is Amazon Cognito. The Google OAuth client in that repo is for Google Ads, not for signing people in. FollowThru needs three new Google OAuth clients (web, iOS, Android). Do not put the Ads client id or client secret into this app.

The handoff for linking those on a Mac is `docs/claude-code-handoff.md`.

## Sign-in and Stripe (Advizion account, separate category)

Google sign-in verifies ID tokens for the web, iOS, and Android client IDs. Create three OAuth clients in the same Google Cloud project and set the web client's authorized JavaScript origins to the site origin.

Every Stripe object is tagged `metadata.app=followthru` and `metadata.category` (default `followthru`, override with `STRIPE_CATEGORY`) so this product can be filtered apart from Advizion's other Stripe data in the same account.

Webhook endpoint: `POST /api/stripe/webhook` (signed with `STRIPE_WEBHOOK_SECRET`).

| Variable | What it does |
| --- | --- |
| `COGNITO_REGION` / `COGNITO_USER_POOL_ID` / `COGNITO_CLIENT_ID` | Email sign-in, FollowThru's own user pool |
| `COGNITO_CLIENT_SECRET` | Secret of that pool's app client |
| `GOOGLE_WEB_CLIENT_ID` | Google Identity Services on the web |
| `GOOGLE_IOS_CLIENT_ID` | Native iOS sign-in audience |
| `GOOGLE_ANDROID_CLIENT_ID` | Native Android sign-in audience |
| `STRIPE_SECRET_KEY` | Live charges, saved cards, refunds |
| `STRIPE_PUBLISHABLE_KEY` | Payment Element in the browser |
| `STRIPE_WEBHOOK_SECRET` | Verifies `payment_intent.succeeded` |
| `STRIPE_CATEGORY` | Stripe metadata category. Default `followthru` |
| `OPENAI_API_KEY` / `OPENAI_MODEL` | Coach. Default model `gpt-5-mini` |
| `ANTHROPIC_API_KEY` / `ANTHROPIC_MODEL` | Coach if OpenAI is unset |
| `CRON_SECRET` | `Authorization: Bearer` for `GET` or `POST /api/cron/tick` |
| `ADMIN_EMAILS` | Comma-separated account emails allowed on `/admin` |
| `APNS_KEY_P8` | APNs auth key (`.p8` contents) |
| `APNS_KEY_ID` / `APNS_TEAM_ID` | APNs token auth |
| `APNS_BUNDLE_ID` | Default `com.advizion.followthru` |
| `APNS_PRODUCTION` | `true` for production APNs, otherwise sandbox |
| `DEMO_LOGIN` | Set to `off` to hide demo sign-in |
| `DATABASE_URL` | Postgres. In AWS Secrets Manager as `followthru/DATABASE_URL`. Leave unset locally |

Without an AI key the coach is a built-in one that still knows the user's goals, deadlines, and money. Crisis language gets a 988 response and the coach stops.

Call `/api/cron/tick` about once a minute with `Authorization: Bearer $CRON_SECRET`. It applies penalties and strikes, sends due reminders, retries refunds, and drops expired pairing codes.

## AWS (sign-in and database)

FollowThru runs in Advizion's AWS account (`us-west-2`) with its own CloudFormation stack, `followthru`: a Cognito user pool, a private Postgres database, their secrets (`followthru/...`) and a small ECS cluster for one-off tasks. It shares no users, tables or security groups with AdVizion. Codes are emailed from `no-reply@advizion.ai` through Advizion's SES.

```bash
./infra/deploy.sh    # create or update the stack, then print the user pool and client ids
./infra/migrate.sh   # apply migrations/ to the database, from inside AWS
```

The database only accepts connections from the stack's `AppSecurityGroup`, so a server that needs it must run in that group.

## Phone apps (iOS and Android)

The Capacitor CLI wants Node 24. The web app itself runs on Node 22.

```bash
CAP_SERVER_URL=https://your-followthru-host npx cap sync
npx cap open android   # or ios
```

`CAP_SERVER_URL` is the deployed site. The shell does not bundle the app, because payments, sign-in, and the coach are server-side. For an Android emulator pointed at this machine: `CAP_SERVER_URL=http://10.0.2.2:4877`.

Bundle id: `com.advizion.followthru`.

This cloud environment is Linux and has no Xcode. On a Mac, after the site is deployed:

```bash
CAP_SERVER_URL=https://your-followthru-host npx cap sync ios
npx cap open ios
```

In Xcode, pick your Apple team, then run the FollowThru scheme on a device or simulator. The Apple Watch app is separate: `cd watch/apple && xcodegen generate && open FollowThru.xcodeproj`, set `API_BASE_URL` in `FollowThruWatch/Info.plist` to that same site, and sign `com.advizion.followthru.watch`.

There is no Firebase. Alarms for the next 7 days are scheduled on the device each time the app opens. iPhones can also get push straight from Apple (APNs). Android phones don't get server push, so news such as a failed payment waits in the app's inbox.

## Watches

- Wear OS: `watch/wear-os/README.md`
- Apple Watch: `watch/apple/README.md` (Xcode on a Mac; the shared client in `watch/apple/Core` has unit tests)
- API: `docs/watch-api.md`
- Pair from the phone: Settings → Connect a watch, enter the 6-digit code. The watch gets a token once and never sees the Google password.

## Admin

`/admin` is visible to accounts listed in `ADMIN_EMAILS`. It shows live versus demo totals, what is owed to each charity, and the platform's 30%.
