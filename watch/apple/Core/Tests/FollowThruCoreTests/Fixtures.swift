import Foundation

/// Sample payloads copied from docs/watch-api.md.
enum Fixtures {
    static let today = """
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
    """

    static let todayEmpty = """
    { "serverTime": "2026-12-03T14:05:00.000Z", "user": { "name": "Amir" }, "challenges": [] }
    """

    /// A pending-payment bet next to an active one with every task status, plus values
    /// this app version does not know ("paused", "photo", "skipped").
    static let todayMixed = """
    {
      "serverTime": "2026-12-03T14:05:00Z",
      "user": { "name": "Amir" },
      "challenges": [
        {
          "id": "ch_pending",
          "title": "Read every night",
          "status": "pending_payment",
          "demo": true,
          "dayNumber": 0,
          "totalDays": 14,
          "currency": "usd",
          "stakeCents": 5050,
          "atStakeCents": 5050,
          "forfeitedCents": 0,
          "charityName": "American Cancer Society",
          "lifelinesLeft": 2,
          "streak": 0,
          "tasks": [],
          "nextDeadline": null
        },
        {
          "id": "ch_mixed",
          "title": "Everything",
          "status": "paused",
          "demo": false,
          "dayNumber": 9,
          "totalDays": 21,
          "currency": "usd",
          "stakeCents": 2500,
          "atStakeCents": 2000,
          "forfeitedCents": 500,
          "charityName": "Doctors Without Borders",
          "lifelinesLeft": 0,
          "streak": 2,
          "tasks": [
            { "id": "t1", "kind": "task", "title": "A", "dueAt": "2026-12-03T08:00:00.000Z", "dueLabel": "8:00 AM", "status": "done", "penaltyCents": 0, "canCheckIn": false },
            { "id": "t2", "kind": "task", "title": "B", "dueAt": "2026-12-03T09:00:00.000Z", "dueLabel": "9:00 AM", "status": "late", "penaltyCents": 250, "canCheckIn": false },
            { "id": "t3", "kind": "task", "title": "C", "dueAt": "2026-12-03T10:00:00.000Z", "dueLabel": "10:00 AM", "status": "overdue", "penaltyCents": 250, "canCheckIn": true },
            { "id": "t4", "kind": "task", "title": "D", "dueAt": "2026-12-02T10:00:00.000Z", "dueLabel": "10:00 AM", "status": "missed", "penaltyCents": 0, "canCheckIn": false },
            { "id": "t5", "kind": "task", "title": "E", "dueAt": "2026-12-03T06:00:00.000Z", "dueLabel": "6:00 AM", "status": "excused", "penaltyCents": 0, "canCheckIn": false },
            { "id": "t6", "kind": "photo", "title": "F", "dueAt": "2026-12-03T20:00:00.000Z", "dueLabel": "8:00 PM", "status": "skipped", "penaltyCents": 0, "canCheckIn": true }
          ],
          "nextDeadline": null
        }
      ]
    }
    """

    static let pairStart = """
    {
      "pairingId": "pr_7f3c...",
      "code": "482913",
      "pollSecret": "b64url-secret",
      "expiresAt": "2026-12-03T20:25:00.000Z",
      "pollIntervalSeconds": 3
    }
    """

    static let pollPending = #"{ "status": "pending" }"#
    static let pollConfirmed = #"{ "status": "confirmed", "token": "ftw_...", "user": { "name": "Amir" } }"#
    static let pollExpired = #"{ "status": "expired" }"#

    /// The check-in sample exactly as written in the contract (with its `TodayPayload` placeholder).
    static let checkInLiteral = """
    {
      "result": { "status": "done", "message": "On time. $95 still yours." },
      "today": { "...": "TodayPayload" }
    }
    """

    static var checkIn: String {
        """
        {
          "result": { "status": "late", "message": "Late. $90 still yours." },
          "today": \(today)
        }
        """
    }

    static var coach: String {
        """
        { "reply": "That's the work. Stretch tonight...", "today": \(today) }
        """
    }

    static let options = """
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
    """

    static let quickBetActive = """
    {
      "status": "active",
      "challengeId": "ch_33f0...",
      "message": "You're on the hook. First deadline: tomorrow 8:00 PM."
    }
    """

    static let quickBetNeedsPhone = """
    { "status": "needs_phone", "challengeId": "ch_44aa...", "message": "Finish paying on your phone." }
    """

    static let unpair = #"{ "ok": true }"#

    static func error(_ message: String) -> String {
        #"{ "error": "\#(message)" }"#
    }

    static func date(_ iso: String) -> Date {
        guard let date = ISO8601DateFormatter().date(from: iso) else {
            fatalError("Bad fixture date \(iso)")
        }
        return date
    }
}
