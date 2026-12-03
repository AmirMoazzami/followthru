# FollowThru Watch API (v1)

The Apple Watch (`watch/apple`) and Wear OS (`watch/wear-os`) apps talk to the
same backend as the phone app. This document is the contract between them.

- **Base URL**: the deployed FollowThru web app, e.g. `https://followthru.example.com`.
  Each watch app reads it from build configuration (see the app READMEs).
- **Format**: JSON request and response bodies (`Content-Type: application/json`).
- **Times**: ISO-8601 UTC strings (`2026-12-03T15:30:00.000Z`).
- **Money**: integer cents (`9500` = $95.00). Currency is `usd`.
- **Errors**: any non-2xx response has a body `{ "error": "Human readable message" }`.
  A `401` means the watch token is missing, invalid or revoked: delete the stored
  token and return to the pairing screen.

## Pairing (device-code flow)

The watch never sees the user's Google password. It shows a 6-digit code that the
signed-in phone app confirms.

1. Watch: `POST /api/watch/pair/start`

   ```json
   { "platform": "watchos", "deviceName": "Amir's Apple Watch" }
   ```

   `platform` is `"watchos"` or `"wearos"`. `deviceName` is optional (max 60 chars).

   Response `200`:

   ```json
   {
     "pairingId": "pr_7f3c...",
     "code": "482913",
     "pollSecret": "b64url-secret",
     "expiresAt": "2026-12-03T20:25:00.000Z",
     "pollIntervalSeconds": 3
   }
   ```

   Show the code grouped as `482 913` with the instruction
   "On your phone: FollowThru → Settings → Connect a watch".

2. The user enters the code in the phone app (`POST /api/watch/pair/confirm`,
   phone-only, cookie session).

3. Watch polls `POST /api/watch/pair/poll` every `pollIntervalSeconds`:

   ```json
   { "pairingId": "pr_7f3c...", "pollSecret": "b64url-secret" }
   ```

   | Response | Meaning |
   | --- | --- |
   | `200 { "status": "pending" }` | Keep polling. |
   | `200 { "status": "confirmed", "token": "ftw_...", "user": { "name": "Amir" } }` | Store the token securely and open Today. The token is returned only once. |
   | `410 { "status": "expired" }` or `404` | Start over with a new `pair/start`. |

Every endpoint below requires `Authorization: Bearer <token>`.

## `GET /api/watch/today`

Response `200` — **TodayPayload**:

```json
{
  "serverTime": "2026-12-03T14:05:00.000Z",
  "user": { "name": "Amir" },
  "challenges": [
    {
      "id": "ch_91ab...",
      "title": "Run every morning",
      "status": "active",
      "demo": false,
      "dayNumber": 5,
      "totalDays": 30,
      "currency": "usd",
      "stakeCents": 10000,
      "atStakeCents": 9500,
      "forfeitedCents": 500,
      "charityName": "American Cancer Society",
      "lifelinesLeft": 1,
      "streak": 4,
      "tasks": [
        {
          "id": "tk_55de...",
          "kind": "task",
          "title": "Run 3 km",
          "dueAt": "2026-12-03T15:30:00.000Z",
          "dueLabel": "7:30 AM",
          "status": "upcoming",
          "penaltyCents": 0,
          "canCheckIn": true
        },
        {
          "id": "tk_77aa...",
          "kind": "coach",
          "title": "Check in with your coach",
          "dueAt": "2026-12-04T05:00:00.000Z",
          "dueLabel": "9:00 PM",
          "status": "upcoming",
          "penaltyCents": 0,
          "canCheckIn": true
        }
      ],
      "nextDeadline": {
        "taskId": "tk_55de...",
        "title": "Run 3 km",
        "dueAt": "2026-12-03T15:30:00.000Z"
      }
    }
  ]
}
```

- `challenges` holds active bets and bets waiting for payment, most urgent first.
  It is an empty array when the user has no bet running.
- `status` (challenge): `"active"` or `"pending_payment"` (paid on the phone; no tasks yet).
- `demo: true` means sample money: nothing was charged. Show a small "Demo" tag.
- `atStakeCents` is what the user still gets back if they finish.
- `tasks` are today's tasks sorted by `dueAt`. `dueLabel` is already formatted in the
  bet's timezone; `dueAt` can be used for countdowns.
- `nextDeadline` is the soonest upcoming deadline, or `null`.

Task `kind`:

- `"task"` — a normal promise. Check in with `POST /api/watch/checkin`.
- `"coach"` — the daily check-in with the AI coach. Complete it with
  `POST /api/watch/coach` and `"checkin": true` (dictation works well here).

Task `status`:

| Status | Meaning |
| --- | --- |
| `upcoming` | Not done yet; deadline is ahead. |
| `done` | Checked in on time. |
| `late` | Checked in after the deadline; the late penalty was taken. |
| `overdue` | Deadline passed and not done. The late penalty was taken; checking in before midnight still avoids a strike. |
| `missed` | The day ended without a check-in (a strike). |
| `excused` | The deadline was before the bet started. |

`canCheckIn` is `true` for `upcoming` and `overdue` tasks.

## `POST /api/watch/checkin`

```json
{ "challengeId": "ch_91ab...", "taskId": "tk_55de..." }
```

Response `200`:

```json
{
  "result": { "status": "done", "message": "On time. $95 still yours." },
  "today": { "...": "TodayPayload" }
}
```

`result.status` is `"done"` (on time) or `"late"`. Errors: `409` already checked in or
the day is over, `400` for coach tasks.

## `POST /api/watch/coach`

```json
{ "message": "Ran 3k, legs are dead but I did it", "checkin": true }
```

`message` is 1–500 characters. With `"checkin": true` it counts as today's coach
check-in for every active bet with a pending coach task.

Response `200`:

```json
{ "reply": "That's the work. Stretch tonight...", "today": { "...": "TodayPayload" } }
```

## `GET /api/watch/options`

Everything the quick-bet wizard needs:

```json
{
  "templates": [
    {
      "id": "workout",
      "title": "Work out every day",
      "tasks": [{ "title": "Work out 30 min", "dueLabel": "8:00 PM" }]
    }
  ],
  "durations": [7, 14, 21, 30],
  "stakesCents": [2500, 5000, 10000, 25000],
  "charities": [
    { "id": "american-cancer-society", "name": "American Cancer Society", "cause": "Cancer research" }
  ],
  "currency": "usd",
  "platformFeePercent": 30,
  "paymentMode": "demo"
}
```

- The first charity is the default (cancer research).
- `paymentMode` says what happens when the bet is placed:
  `"demo"` (sample money, starts immediately), `"saved_card"` (charges the card the
  user saved on the phone, starts immediately) or `"phone"` (the user finishes paying
  on the phone).

## `POST /api/watch/quick-bet`

```json
{
  "templateId": "workout",
  "days": 14,
  "stakeCents": 5000,
  "charityId": "american-cancer-society",
  "startTomorrow": true
}
```

Response `200`:

```json
{
  "status": "active",
  "challengeId": "ch_33f0...",
  "message": "You're on the hook. First deadline: tomorrow 8:00 PM."
}
```

`status` is `"active"` or `"needs_phone"` (a notification was sent to the phone to
finish the payment). Errors: `400` invalid input, `409` too many active bets (max 3).

Before calling this endpoint the watch must show a confirmation that says, in short:
"Stake $50 for 14 days. Quit or fail and it goes to American Cancer Society
(70%) and FollowThru (30%)."

## `POST /api/watch/unpair`

Revokes the token. Response `200 { "ok": true }`.

## Brand

| Token | Value |
| --- | --- |
| Name | FollowThru — "Bet on yourself." |
| Background | `#0A0A0B` |
| Surface | `#1A1A1E` |
| Primary (volt) | `#C6F135` (use black text on it) |
| Text | `#F5F5F5` |
| Muted text | `#9A9AA2` |
| Success (done) | `#34D399` |
| Warning (late/overdue) | `#FBBF24` |
| Danger (missed, money lost) | `#F87171` |

Money is shown as `$95` when whole and `$95.50` otherwise.
