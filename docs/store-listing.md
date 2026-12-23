# Store listing (draft)

Text and answers for Google Play and the App Store. Check it before submitting: whoever submits is the one declaring it.

## Text

- **Name:** FollowThru
- **Subtitle (App Store, 30):** Plan, follow through, win back
- **Short description (Google Play, 80):** Deposit on your goal, plan your day, check in on time, and get your money back.
- **Category:** Productivity
- **Privacy policy:** `https://<site>/privacy` · **Account deletion:** the same page, and in the app under Settings

**Full description**

> Put a deposit on a goal you keep postponing. Do what you promised, on time, and get it back. Miss it and you lose some or all of it: 70% goes to a charity you choose, 30% to FollowThru.
>
> - Goals with daily deadlines. Flexible or rigid. You choose how a miss costs you before you start.
> - A plan for your day that rearranges itself when you fall behind.
> - Journal by typing or talking, and wake up to a plan for tomorrow.
> - Affirmations with a tap counter. Say it, tap, watch it grow.
> - A coach that knows your goals and gives you honest feedback every day.
> - Check-ins on your phone and your watch.

## Answers

- **Data collected:** email, name, photo (Google sign-in), app content (goals, journal, notes, chat), purchase history, voice (used to make text, not stored). Linked to the user, used to run the app, not for ads or tracking.
- **Encrypted in transit:** yes. **Deletion:** yes, in the app.
- **Exact alarms (Google Play, `USE_EXACT_ALARM`):** deadlines, the morning alarm and check-ins ring at times the user sets. Google limits this permission to alarm and calendar apps, so expect a question.
- **Do Not Disturb access (Android):** silences the phone during focus time, only after the user turns it on.
- **Payments:** deposits are real money charged through Stripe, not digital goods. Say so in the review notes, with the rules and the charity split. Either store may treat this as real-money gaming, so have the wording checked by a lawyer first.
- **Reviewer account:** an email account with a sample goal, or leave demo sign-in on.

## Still needed

- The public address of the site, and `SUPPORT_EMAIL` in `src/lib/catalog.ts`
- Screenshots: phone, Wear OS, iPhone, Apple Watch
- Google Play feature graphic (1024 × 500)
