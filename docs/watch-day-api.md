# Watch day API

The planner on the wrist: start the day, answer "did you do it?", and talk to change the plan.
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
      "priority": 1
    }
  ],
  "doneCount": 0
}
```

- `started`: show "Start my day" while this is `false`. It is `true` in the middle of the night.
- `message`: what just changed, in words. Empty on a plain `GET`.
- `wakeAt`: when to ring in the morning, or `null` when the alarm is off. Ring again at 1, 2, 4, 7
  and 10 minutes until the day is started.
- `todos`: open to-dos for today, earlier leftovers included, in order. Ask "Did you do it?" at `endAt`.
- `priority`: 1 is the most important, 3 the least.

| Endpoint | Body | What it does |
| --- | --- | --- |
| `GET /api/watch/day` | | The day as it stands. |
| `POST /api/watch/day/start` | | Lays out today from this moment, most important first. Safe to call twice. |
| `POST /api/watch/day/answer` | `{ "todoId": "tdo_…", "answer": "done" \| "more" \| "later" }` | Done, 15 more minutes, or the next free time. |
| `POST /api/watch/day/talk` | `{ "text": "move the gym to 6pm" }` | Changes the plan or remembers something. |
