# Store listing (draft)

Text and answers for Google Play and the App Store. Check it before submitting: whoever submits is the one declaring it.

## Text

- **Name:** FollowThru
- **Subtitle (App Store, 30):** Plan, follow through, win back
- **Short description (Google Play, 80):** Deposit on your goal, plan your day, check in on time, and get your money back.
- **Category:** Productivity
- **Privacy policy:** `https://followthru.advizion.ai/privacy` · **Terms:** `https://followthru.advizion.ai/terms` · **Account deletion:** the same page, and in the app under Settings

**Full description**

> Put a deposit on a goal you keep postponing. Do what you promised, on time, and get it back. Miss it and you lose some or all of it: 70% goes to a charity you choose, 30% to FollowThru.
>
> - Goals with daily deadlines. Flexible or rigid. You choose how a miss costs you before you start.
> - A plan for your day that rearranges itself when you fall behind.
> - Focus time that learns what distracts you and warns you before it happens again.
> - Journal by typing or talking, and wake up to a plan for tomorrow.
> - Affirmations with a tap counter. Say it, tap, watch it grow.
> - A coach that knows your goals and gives you honest feedback every day.
> - Check-ins on your phone and your watch.
> - You vs. you: a rank that grows with every promise you keep, and a card to share when you win.

## Answers

- **Data collected:** email, name, photo (Google sign-in), app content (goals, profile, journal, notes, focus time and distractions, chat), purchase history, voice (used to make text, not stored). Linked to the user, used to run the app, not for ads or tracking.
- **Third-party AI (App Store 5.1.2):** Google Gemini, for the coach and planner. The app asks on first use, names Google and lists what is sent. Nothing is sent before a yes, and Settings turns it off.
- **Age:** Google only allows Gemini for people 18 and older, so rate the app 18+ in both stores.
- **Encrypted in transit:** yes. **Deletion:** yes, in the app.
- **Exact alarms (Google Play, `USE_EXACT_ALARM`):** deadlines, the morning alarm and check-ins ring at times the user sets. Google limits this permission to alarm and calendar apps, so expect a question.
- **Do Not Disturb access (Android):** silences the phone during focus time, only after the user turns it on.
- **Payments:** deposits are real money charged through Stripe, not digital goods. Say so in the review notes, with the rules and the charity split. Either store may treat this as real-money gaming, so have the wording checked by a lawyer first.
- **Ranks and perks:** earned by finishing goals, never by the size of a deposit. They unlock colors, a coach who mentions past wins and one more free missed day on longer goals. No cash, no prizes, nothing to redeem.
- **Content others can see:** yes, an optional public page, off by default. It shows a name the user picks, their rank and score, and the goals they choose with the reason they wrote. There is no search, feed, comment or message. Both stores want a way to report such content: the page has "Report this page", which writes to `SUPPORT_EMAIL`.
- **Taking a page down:** `update profiles set public = false, slug = null, display_name = '' where slug = '<end of the link>';`
- **Reviewer account:** an email account with a sample goal, or leave demo sign-in on.

## Still needed

- The final name. "Follow Thru" is about to be a registered US trademark for goal and habit apps (serial 50034222), and "Follow Through" already is one for a phone app (registration 8207532).
- Screenshots of the Apple Watch app
- Pictures with the new name, if the name changes. The listing's name, text and pictures can change at any time, the Android application id (`com.advizion.goals`) never.

## Ready in `docs/store`

- `iphone-6.9` (1320 × 2868), `ipad-13` (2064 × 2752), `play-phone` (1080 × 1920), `play-watch` (454 × 454), `play-feature-graphic.png` (1024 × 500), `play-icon-512.png`
- Taken from the app with sample data. The demo label and time machine are hidden, because real accounts don't have them. The coach's answer there is the one written without an AI.

## Google Play, step by step

1. **Create app:** the name above, English (US), App, Free. Tick the two declarations after reading them.
2. **Test and release → Internal testing → Create release:** upload the phone bundle, add your own Google address as a tester, start the rollout. The link on the Testers tab installs it within minutes, without a review.
3. **Advanced settings → Form factors → Add → Wear OS:** then make a release for the watch bundle in the Wear OS track. Watch pictures are in `docs/store/play-watch`.
4. **App content:** privacy policy, app access (reviewer account below), ads: no, target age: 18 and over, data safety and content rating with the answers above. In the content rating, describe the deposit as it is. Don't answer "no" to a money question to get through.
5. **Main store listing:** the text above, `play-icon-512.png`, `play-feature-graphic.png` and `play-phone`.
6. **Closed testing**, then **Production.** An organization account can go straight to production. A personal one needs the 12 testers first.

## Rules to know

- Google Play: a personal account made after 13 November 2023 has to run a closed test with at least 12 people for 14 days in a row before it can ask for a public release.
- App Store: an individual account shows the person's own name as the seller.
- The iPhone app also installs as an iPad app, so Apple wants the iPad screenshots too.
