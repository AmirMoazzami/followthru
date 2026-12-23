# Watch day API

The planner on the wrist: check in through the day, start it, snooze, and talk to change the plan.
Goals and deposits stay in [watch-api.md](watch-api.md). Pairing, the bearer token and error
bodies work the same way as described there.

Every endpoint returns the same **WatchDay** payload:

```json
{
  "serverTime": "2026-12-24T14:10:00.000Z",
  "started": true,
  "message": "2 things today, 1 carried over. First: Finish the report.",
  "wakeAt": "2026-12-25T14:00:00.000Z",
  "todos": [
    {
      "id": "tdo_…",
      "title": "Finish the report",
      "startAt": "2026-12-24T14:10:00.000Z",
      "endAt": "2026-12-24T15:40:00.000Z",
      "timeLabel": "6:10 AM - 7:40 AM",
      "priority": 1,
      "onIt": false
    }
  ],
  "doneCount": 0,
  "checkIns": [
    {
      "id": "start:tdo_…:1798121400000",
      "at": "2026-12-24T14:10:00.000Z",
      "kind": "start",
      "title": "Time for Finish the report",
      "body": "Are you on it? It runs until 7:40 AM.",
      "path": "/today",
      "actions": [
        { "id": "on_it", "label": "I'm on it" },
        { "id": "snooze", "label": "Snooze" },
        { "id": "later", "label": "Can't now" }
      ],
      "todoId": "tdo_…"
    }
  ]
}
```

- `started`: show "Start my day" while this is `false`. It is `true` in the middle of the night.
- `message`: what just changed, in words. Empty on a plain `GET`.
- `wakeAt`: when to ring in the morning, or `null` when the alarm is off. Ring again at 1, 2, 4, 7
  and 10 minutes until the day is started.
- `todos`: open to-dos for today, earlier leftovers included, in order. Goals go above them on screen.
- `priority`: 1 is the most important, 3 the least.
- `onIt`: the user said they started.
- `checkIns`: the next 24 things to ask or say, in order. See below.

| Endpoint | Body | What it does |
| --- | --- | --- |
| `GET /api/watch/day` | | The day as it stands. |
| `POST /api/watch/day/start` | | Lays out today from this moment, most important first. Safe to call twice. |
| `POST /api/watch/day/act` | `{ "action": "snooze", "todoId": "tdo_…" }` | One tap on a check-in. Leave out ids that don't apply; don't send `null`. |
| `POST /api/watch/day/answer` | `{ "todoId": "tdo_…", "answer": "done" }` | The older form of `act`, for to-dos only. |
| `POST /api/watch/day/talk` | `{ "text": "move the gym to 6pm" }` | Changes the plan or remembers something. |

## Check-ins

`GET /api/watch/day` also fits anything missed back into the day first, so a watch that wakes up for a
check-in always asks about the day as it is now.

1. Set one alarm for the first `at` that is still ahead.
2. When it rings, call `GET /api/watch/day`. Offline, use the list you have.
3. Show each check-in whose `at` has passed within the last 10 minutes and whose `id` you haven't shown.
   Show `news` however old it is. Never show `sync`: it only says when to look again.
4. Go to 1.

| `kind` | When | Buttons |
| --- | --- | --- |
| `soon` | The reminder before a to-do | `later`, `done` |
| `start` | A to-do starts. After a snooze it asks "Ready to continue your day?" | `on_it`, `snooze`, `later` |
| `check` | A to-do's time is up | `done`, `more`, `later` |
| `focus` | A focus block's time is up | |
| `goal` | Before a goal deadline, and again after a snooze | `done`, `snooze` (coach check-ins: `snooze`) |
| `goal_late` | A goal deadline passed and the day can still be saved | `done`, `snooze` |
| `rebuilt` | The day was rearranged after a miss, or yesterday carried over | `keep`, or `start_day` after a carry-over |
| `evening` | Time to plan tomorrow | |
| `news` | A missed day, money taken, a goal that ended, or the morning warning about the no-go list | |
| `sync` | Nothing to show | |

`act` takes the `todoId`, `challengeId` and `taskId`, or `rebuildId` of the check-in with the button's `id`:

- `on_it`: starts it now. `done`: marks it done. `more`: 15 more minutes. `later`: the next free time.
- `snooze`: a to-do moves 15 minutes and everything after it makes room. A goal asks again in 10 minutes,
  but its deadline never moves.
- `keep`: puts back every time the last rearranging moved, and leaves them alone for the rest of the day.
- `start_day`: the same as `POST /api/watch/day/start`.

`409` means it no longer applies. Show the `error` text.
