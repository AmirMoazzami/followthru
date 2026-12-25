# FollowThru

Deposit money on a goal, check in on the tasks you promised, and get the deposit back when you follow through. Quit or fail and the remainder is owed to a charity you choose (American Cancer Society by default). FollowThru keeps 30%. A missed deadline forfeits a slice of the deposit immediately, so the cost of slipping shows up before the day is over.

The phone app is this web app. iOS and Android are a Capacitor shell around the same deployed site. Apple Watch and Wear OS are native apps that share `docs/watch-api.md` and `docs/watch-day-api.md`. A browser preview of the wrist layout is at `/watch`.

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
- A day still open at local midnight is one missed day, however many tasks were open. Lifelines (0–3, default 1, or 4 once earned) absorb missed days for free.
- After that, the deposit is taken the way the user chose at the start: **all at once** (the goal ends), **in 2–5 steps** with a warning before each (the last step ends the goal), or **a share (5–25%) for every missed day** until nothing is left. What was taken is never returned.
- A goal is **flexible** (it can be quit) or **rigid** (it can't, and `POST /api/challenges/:id/quit` answers 403). Neither choice can be changed after the goal is created.
- Up to 3 goals can run at once, each with its own deposit and rules.
- Burning the whole deposit on late penalties fails it as drained.
- Finishing refunds whatever is left of the deposit. Quitting an active flexible goal forfeits the rest after you type `QUIT`.
- Of every forfeited dollar, 70% is owed to the chosen charity and 30% to FollowThru. The ledger records what is owed. Charity payouts are sent by the operator from that ledger; the app does not pay charities itself.
- Demo goals can jump the clock from the goal screen. Real goals cannot.

## You vs. you

`/profile` (the picture in the header) is a score against yourself: goals won against goals lost, promises kept, longest streak, kept days and comebacks. It is worked out from goals and check-ins on every look, so there is nothing to keep in step. The rules are in `src/lib/reputation.ts`, the reading in `src/lib/server/profile.ts`.

- **Won:** the goal reached its end and at least half of its tasks were done, late ones included. Quitting, failing or reaching the end with less counts as lost.
- **Kept day:** a day in a won goal on which everything was done on time. Ranks come from kept days: Contender (first win), Word Keeper (30), Unshaken (90), Living Proof (200). A rank never drops and the deposit's size never counts.
- **Perks:** the coach brings up past wins, color themes, a 4th lifeline on goals of 14 days or more, gold cards. No money and no prizes, because Stripe and Google Play restrict contests that have them.
- **Real and practice:** only goals paid in Stripe's live mode count for others. Until live keys are set, and always for demo accounts, the app shows a practice score that only its owner sees.
- **"I told you so" card:** the day-1 reason, drawn as a picture on the device by `src/lib/client/win-card.ts`. iPhones and browsers share it with the web's share sheet, Android through the Capacitor share plugin.
- **Public page:** `/p/<random link>`, off by default. `publicProfile` returns the only fields it can show. Goals go on it one by one.

## Affirmations

`/affirmations` (linked from Today) is a tap counter: write an affirmation, say it, tap anywhere on the big card to count up, or take one back. Each has an optional daily goal, a count for today and an all-time count. Taps are kept on the device until the server has them, so they survive being offline or closing the app.

`/affirm` is the same counter for anyone, without an account. It keeps everything in the browser and sends nothing to the server.

## Focus time and the no-go list

`/focus` (linked from Today and from a running to-do) times a block of work or study, 5 to 240 minutes, one at a time.

- **I got distracted** takes one tap to say what it was, and optionally how long it took. "I lost 20 minutes on YouTube", said to the app or to the coach, counts too.
- Everything named lands on the **no-go list**, with how often it happened in 30 days, the minutes lost and the hours it usually strikes. The user can add to it, write a plan for each entry, and remove any of it. It also shows under Notes.
- **Warnings come first:** on Today, before a block starts, when a to-do of 25 minutes or more begins, and once each morning as a coach message with a notification. The one that usually strikes at that hour is named first. After 30 days without a slip an entry goes quiet, unless the user added it by hand.
- Notifications only name everyday things such as Phone or Instagram. Anything typed by hand stays inside the app, off the lock screen.
- The coach knows the list, uses it in its answers, and brings up the day's slips in the evening feedback.

## Plan, journal and memory

`/plan` holds to-dos, a journal and notes. No money is attached to any of them.

- **Talk or type.** The button in the header takes anything: "move the gym to 6pm", "I finished the report", "remember the garage code is 4412". Every change it makes can be undone for 15 minutes.
- **Evening.** Tell the journal how the day went and what tomorrow needs. **Save and plan tomorrow** saves the entry, then gives every task a time box, most important first.
- **Start my day**, on the phone or the watch, lays out today from that moment, with whatever was left over.
- **Did you do it?** is asked when a box ends: done, 15 more minutes, or not now. With no answer for 15 minutes the rest of the day is rebuilt by priority. A time the user picked holds until it passes. Appointments and goal deadlines never move.
- **Notes** shows everything the app remembers. Struggles (a sore back, bad sleep, a habit) are checked on after 1, 2, 3 and then every 7 days until marked better.
- The planner works between waking up and winding down, set under Settings → Your day (8 AM to 10 PM at first).

Scheduling rules are in `src/lib/planner.ts`, the day in `src/lib/server/todos.ts` and `day.ts`, and talking in `src/lib/server/talk.ts`. Without AI, `src/lib/talk.ts` still understands plain requests.

The coach sees goals, today's to-dos, the last three days of journal entries and the notes. With an AI provider on, that text is sent to it, but only for people who allowed it. It gives feedback every evening and on request. It is not a therapist: it doesn't diagnose, and crisis language always gets the 988 answer.

### The coach's AI

Set `GEMINI_API_KEY` to run the coach, the planner and talking on Google Gemini. It is used before every other provider. Use a key from a project with billing: on the free tier Google may use what people write. Online, the key is the secret `followthru/GEMINI_API_KEY`, which `infra/deploy.sh` copies from AdVizion's Google key. The two apps then share one Google bill and one rate limit. To separate them, put a new key in another secret and run `GEMINI_KEY_SOURCE=<that secret> infra/deploy.sh`.

Each person is asked once, on a screen that names the company and what it is sent, before any of their text goes out. Until they allow it, or if they don't, they get the built-in answers. `src/lib/server/ai.ts` checks the saved answer on every call, evening feedback and watch included. A yes only covers the provider it was given for: switch providers and everyone is asked again. If you do, check the wording for it in `src/components/app/ai-permission.tsx`. Google's terms only allow Gemini for people 18 and older.

### Voice and AI on AWS

Set `AWS_AI_REGION=us-west-2` to turn on talking (Amazon Transcribe) and, without a Gemini key, Claude (Amazon Bedrock) with the server's own IAM role. No API keys. The role needs `transcribe:StartStreamTranscription` and `bedrock:InvokeModel`. Audio is transcribed and dropped, never stored.

### Google Calendar

Two-way sync with a calendar named FollowThru that the app creates. Moving or deleting an event in Google changes the to-do. Meetings on the main calendar block time: the app sees when the user is busy, not what it is about.

1. In a Google Cloud project for FollowThru (not AdVizion's Ads client), turn on the Google Calendar API and create a **web** OAuth client.
2. Add the redirect address `https://your-followthru-host/api/connect/google/callback`.
3. On the consent screen add the scopes `calendar.app.created` and `calendar.freebusy`.
4. Set `GOOGLE_CALENDAR_CLIENT_ID`, `GOOGLE_CALENDAR_CLIENT_SECRET` and `CONNECTIONS_KEY` (a long random string that encrypts the stored tokens; changing it disconnects everyone).

While the Google project is in testing mode, Google ends each connection after 7 days.

### Waking up, music and Do Not Disturb

The alarm is FollowThru's own sound and repeats for 10 minutes until the day is started. Starting the day opens the user's playlist link in Spotify, Apple Music or YouTube. Spotify's developer policy doesn't allow alarms built on its API, so the app only opens a link.

On Android the alarm rings on silent, and Do Not Disturb follows the time boxes once the user allows it (`PhoneQuiet.java`). iPhone apps can't turn on a Focus, and an iPhone in silent mode silences the alarm.

## What this shares with AdVision, and what it does not

AdVision (`advision_backend`) keeps live Stripe keys in AWS Secrets Manager. Its checkout sells credit packs and team plans through Stripe **price IDs**. FollowThru does not use those prices. It charges a PaymentIntent for a deposit and tags every Stripe object with `metadata.app=followthru` and `metadata.category=followthru` (override with `STRIPE_CATEGORY`). Use the same Stripe account. Add a **new** webhook for this app. Do not point AdVision's existing webhook here, and do not reuse AdVision price IDs.

AdVision user login is Amazon Cognito. The Google OAuth client in that repo is for Google Ads, not for signing people in. FollowThru needs three new Google OAuth clients (web, iOS, Android). Do not put the Ads client id or client secret into this app.

The handoff for linking those on a Mac is `docs/claude-code-handoff.md`.

## Sign-in and Stripe (Advizion account, separate category)

Google sign-in verifies ID tokens for the web, iOS, and Android client IDs. Create three OAuth clients in the same Google Cloud project and set the web client's authorized JavaScript origins to the site origin.

Every Stripe object is tagged `metadata.app=followthru` and `metadata.category` (default `followthru`, override with `STRIPE_CATEGORY`) so this product can be filtered apart from Advizion's other Stripe data in the same account.

Webhook endpoint: `POST /api/stripe/webhook` (signed with `STRIPE_WEBHOOK_SECRET`).

### Turning on real deposits

Until the keys are in, every deposit is sample money. To add them, run this yourself. It asks for the keys without showing them, makes the app's own webhook, and saves everything in Secrets Manager as `followthru/STRIPE`:

```bash
./infra/stripe-keys.sh   # test keys first, then again with the live ones
./infra/deploy-site.sh   # the server reads keys when it starts
```

- **Test mode:** the payment form says so and takes card `4242 4242 4242 4242`. Test customers and payments are kept apart from real ones.
- **Cards only:** with Apple Pay and Google Pay on top. Other kinds can bounce later or can't be refunded in time.
- **Refunds:** sent when a goal is finished, and retried every minute until Stripe takes them. They come out of the Stripe balance, so don't pay deposits out to the bank before their goals have ended. Stripe keeps its fee on a refund.
- **Paid, but nothing to pay for:** a payment for a discarded or already paid goal is refunded by itself.
- **Needs you:** refunds the bank refused and disputes are listed on `/admin`.
- **Before live keys:** ask Stripe to confirm in writing that it accepts this kind of deposit, and have a lawyer read `/terms`.

| Variable | What it does |
| --- | --- |
| `COGNITO_REGION` / `COGNITO_USER_POOL_ID` / `COGNITO_CLIENT_ID` | Email sign-in, FollowThru's own user pool |
| `COGNITO_CLIENT_SECRET` | Secret of that pool's app client |
| `GOOGLE_WEB_CLIENT_ID` | Google Identity Services on the web |
| `GOOGLE_IOS_CLIENT_ID` | Native iOS sign-in audience |
| `GOOGLE_ANDROID_CLIENT_ID` | Native Android sign-in audience |
| `STRIPE_SECRET_KEY` | Charges, saved cards, refunds. A test key means test mode |
| `STRIPE_PUBLISHABLE_KEY` | Payment Element in the browser |
| `STRIPE_WEBHOOK_SECRET` | Checks that webhook messages come from Stripe |
| `STRIPE_CATEGORY` | Stripe metadata category. Default `followthru` |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | Coach, planner and talking. Default model `gemini-helium` |
| `OPENAI_API_KEY` / `OPENAI_MODEL` | Coach without Gemini or AWS. Default model `gpt-5-mini` |
| `ANTHROPIC_API_KEY` / `ANTHROPIC_MODEL` | Coach if OpenAI is unset |
| `AWS_AI_REGION` | Voice through AWS, and Claude if there is no Gemini key |
| `AWS_AI_MODEL` | Bedrock model. Default `global.anthropic.claude-opus-4-6-v1` |
| `GOOGLE_CALENDAR_CLIENT_ID` / `GOOGLE_CALENDAR_CLIENT_SECRET` | FollowThru's own web OAuth client for calendars |
| `CONNECTIONS_KEY` | Encrypts stored calendar tokens. Long random string |
| `CRON_SECRET` | `Authorization: Bearer` for `GET` or `POST /api/cron/tick` |
| `ADMIN_EMAILS` | Comma-separated account emails allowed on `/admin` |
| `APNS_KEY_P8` | APNs auth key (`.p8` contents) |
| `APNS_KEY_ID` / `APNS_TEAM_ID` | APNs token auth |
| `APNS_BUNDLE_ID` | Default `com.advizion.followthru` |
| `APNS_PRODUCTION` | `true` for production APNs, otherwise sandbox |
| `DEMO_LOGIN` | Set to `off` to hide demo sign-in |
| `DATABASE_URL` | Postgres. In AWS Secrets Manager as `followthru/DATABASE_URL`. Leave unset locally |

Without an AI key the coach is a built-in one that still knows the user's goals, deadlines, and money. Crisis language gets a 988 response and the coach stops.

Call `/api/cron/tick` about once a minute with `Authorization: Bearer $CRON_SECRET`. It applies penalties and strikes, sends due reminders, rebuilds missed days, runs the coach's check-ins and evening feedback, syncs calendars, retries refunds, and drops expired pairing codes.

## AWS (sign-in and database)

FollowThru runs in Advizion's AWS account (`us-west-2`) with its own CloudFormation stack, `followthru`: a Cognito user pool, a private Postgres database, their secrets (`followthru/...`) and a small ECS cluster for one-off tasks. It shares no users, tables or security groups with AdVizion. Codes are emailed from `no-reply@advizion.ai` through Advizion's SES.

```bash
./infra/deploy.sh    # create or update the stack, then print the user pool and client ids
./infra/migrate.sh   # apply migrations/ to the database, from inside AWS
```

The website is a second stack, `followthru-site` (`infra/site.yaml`): the address `followthru.advizion.ai`, its certificate, a load balancer and one server that also runs the once-a-minute job. It holds no data. To put the current commit online:

```bash
./infra/deploy-site.sh   # build the image, apply migrations, swap the server, roll back if it isn't healthy
```

`CRON_SECRET` and `CONNECTIONS_KEY` were generated in Secrets Manager. Logs are in CloudWatch under `/ecs/followthru`.

The database only accepts connections from the stack's `AppSecurityGroup`, so a server that needs it must run in that group.

## Phone apps (iOS and Android)

The Capacitor CLI wants Node 24. The web app itself runs on Node 22.

```bash
CAP_SERVER_URL=https://your-followthru-host npx cap sync
npx cap open android   # or ios
```

`CAP_SERVER_URL` is the deployed site. The shell does not bundle the app, because payments, sign-in, and the coach are server-side. For an Android emulator pointed at this machine: `CAP_SERVER_URL=http://10.0.2.2:4877`.

iPhone bundle id: `com.advizion.followthru`. Android application id, phone and watch: `com.advizion.goals`. Google Play fixes it with the first upload, so it leaves out the name.

This cloud environment is Linux and has no Xcode. On a Mac, after the site is deployed:

```bash
CAP_SERVER_URL=https://your-followthru-host npx cap sync ios
npx cap open ios
```

In Xcode, pick your Apple team for both targets (`App` and `FollowThruWatch`), then run the App scheme on a device or simulator. The watch app reads the site address from `API_BASE_URL` in `watch/apple/FollowThruWatch/Info.plist`.

There is no Firebase. Alarms for the next 7 days are scheduled on the device each time the app opens. iPhones can also get push straight from Apple (APNs). Android phones don't get server push, so news such as a failed payment waits in the app's inbox.

## Publishing

The site has to be live first: every app points at it. Then, with the same address everywhere:

1. **Upload key (once).** `scripts/make-upload-key.sh` makes `~/followthru-upload.jks` and `android/keystore.properties` (never committed) without printing the password. Back both files up: without them you have to ask Google for a new upload key.
2. **Google Play, phone.** `CAP_SERVER_URL=https://… npx cap sync android && cd android && ./gradlew :app:bundleRelease`
3. **Google Play, Wear OS.** `cd watch/wear-os && ./gradlew :app:bundleRelease -PfollowthruApiBaseUrl=https://…`
4. **App Store.** `CAP_SERVER_URL=https://… npx cap sync ios` (Node 24 or newer), `open ios/App/App.xcodeproj`, choose Any iOS Device, then Product → Archive → Distribute. The Apple Watch app is inside it: one archive covers both.

Raise `versionCode` in both `build.gradle` files, and the build number in Xcode, for every upload. The watch counts from 1000001.

Both stores ask for a privacy policy address, a support contact, data-safety answers and a test account for the reviewer. People can delete their account under Settings; records of real payments stay, without a name or email.

## Watches

- Wear OS: `watch/wear-os/README.md`
- Apple Watch: `watch/apple/README.md` (Xcode on a Mac; the shared client in `watch/apple/Core` has unit tests)
- API: `docs/watch-api.md` (goals), `docs/watch-day-api.md` (the day)
- Pair from the phone: Settings → Connect a watch, enter the 6-digit code. The watch gets a token once and never sees the Google password.

## Admin

`/admin` is visible to accounts listed in `ADMIN_EMAILS`. It shows live versus demo and test totals, refunds and disputes that need someone, what is owed to each charity, and the platform's 30%.
