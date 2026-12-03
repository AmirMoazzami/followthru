import XCTest
@testable import FollowThruCore

final class ModelDecodingTests: XCTestCase {
    private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try FollowThruJSON.makeDecoder().decode(T.self, from: Data(json.utf8))
    }

    func testDecodesContractTodayPayload() throws {
        let today = try decode(TodayPayload.self, Fixtures.today)

        XCTAssertEqual(today.serverTime, Fixtures.date("2026-12-03T14:05:00Z"))
        XCTAssertEqual(today.user.name, "Amir")
        XCTAssertEqual(today.challenges.count, 1)

        let challenge = try XCTUnwrap(today.challenges.first)
        XCTAssertEqual(challenge.id, "ch_91ab...")
        XCTAssertEqual(challenge.title, "Run every morning")
        XCTAssertEqual(challenge.status, .active)
        XCTAssertFalse(challenge.demo)
        XCTAssertEqual(challenge.dayNumber, 5)
        XCTAssertEqual(challenge.totalDays, 30)
        XCTAssertEqual(challenge.dayLabel, "Day 5/30")
        XCTAssertEqual(challenge.currency, "usd")
        XCTAssertEqual(challenge.stakeCents, 10000)
        XCTAssertEqual(challenge.atStakeCents, 9500)
        XCTAssertEqual(challenge.forfeitedCents, 500)
        XCTAssertEqual(challenge.charityName, "American Cancer Society")
        XCTAssertEqual(challenge.lifelinesLeft, 1)
        XCTAssertEqual(challenge.streak, 4)

        XCTAssertEqual(challenge.tasks.count, 2)
        let run = challenge.tasks[0]
        XCTAssertEqual(run.id, "tk_55de...")
        XCTAssertEqual(run.kind, .task)
        XCTAssertEqual(run.title, "Run 3 km")
        XCTAssertEqual(run.dueAt, Fixtures.date("2026-12-03T15:30:00Z"))
        XCTAssertEqual(run.dueLabel, "7:30 AM")
        XCTAssertEqual(run.status, .upcoming)
        XCTAssertEqual(run.penaltyCents, 0)
        XCTAssertTrue(run.canCheckIn)
        XCTAssertTrue(run.isCheckInTask)
        XCTAssertFalse(run.isCoachCheckIn)

        let coach = challenge.tasks[1]
        XCTAssertEqual(coach.kind, .coach)
        XCTAssertEqual(coach.dueAt, Fixtures.date("2026-12-04T05:00:00Z"))
        XCTAssertTrue(coach.isCoachCheckIn)
        XCTAssertFalse(coach.isCheckInTask)

        let next = try XCTUnwrap(challenge.nextDeadline)
        XCTAssertEqual(next.taskId, "tk_55de...")
        XCTAssertEqual(next.title, "Run 3 km")
        XCTAssertEqual(next.dueAt, Fixtures.date("2026-12-03T15:30:00Z"))
    }

    func testDecodesEmptyToday() throws {
        let today = try decode(TodayPayload.self, Fixtures.todayEmpty)
        XCTAssertTrue(today.challenges.isEmpty)
        XCTAssertEqual(today.user.name, "Amir")
    }

    func testDecodesEveryStatusAndFallsBackToUnknown() throws {
        let today = try decode(TodayPayload.self, Fixtures.todayMixed)
        XCTAssertEqual(today.challenges.count, 2)

        let pending = today.challenges[0]
        XCTAssertEqual(pending.status, .pendingPayment)
        XCTAssertTrue(pending.isPendingPayment)
        XCTAssertTrue(pending.demo)
        XCTAssertTrue(pending.tasks.isEmpty)
        XCTAssertNil(pending.nextDeadline)

        let mixed = today.challenges[1]
        XCTAssertEqual(mixed.status, .unknown)
        XCTAssertEqual(mixed.tasks.map(\.status), [.done, .late, .overdue, .missed, .excused, .unknown])
        XCTAssertEqual(mixed.tasks.map(\.kind), [.task, .task, .task, .task, .task, .unknown])
        XCTAssertEqual(mixed.tasks[1].penaltyCents, 250)
        XCTAssertTrue(mixed.tasks[2].isCheckInTask, "overdue tasks can still be checked in")
        XCTAssertFalse(mixed.tasks[5].isCheckInTask, "unknown kinds are never checked in from the watch")
        XCTAssertFalse(mixed.tasks[5].isCoachCheckIn)
    }

    func testMissingOptionalFieldsUseDefaults() throws {
        let json = """
        {
          "serverTime": "2026-12-03T14:05:00.000Z",
          "user": { "name": null },
          "challenges": [
            {
              "id": "ch_1",
              "title": "Minimal",
              "stakeCents": 5000,
              "charityName": null,
              "tasks": [{ "id": "t", "title": "T", "dueAt": "2026-12-03T15:30:00.000Z" }]
            }
          ]
        }
        """
        let today = try decode(TodayPayload.self, json)
        XCTAssertEqual(today.user.name, "")
        let challenge = try XCTUnwrap(today.challenges.first)
        XCTAssertEqual(challenge.status, .unknown)
        XCTAssertFalse(challenge.demo)
        XCTAssertEqual(challenge.atStakeCents, 5000, "falls back to the stake")
        XCTAssertEqual(challenge.charityName, "")
        XCTAssertEqual(challenge.currency, "usd")
        XCTAssertNil(challenge.nextDeadline)
        let task = try XCTUnwrap(challenge.tasks.first)
        XCTAssertEqual(task.kind, .unknown)
        XCTAssertEqual(task.status, .unknown)
        XCTAssertFalse(task.canCheckIn)
        XCTAssertEqual(task.dueLabel, "")
    }

    func testDatesWithAndWithoutFractionalSeconds() throws {
        let coder = ISO8601DateCoder()
        let withFraction = try XCTUnwrap(coder.date(from: "2026-12-03T15:30:00.250Z"))
        let without = try XCTUnwrap(coder.date(from: "2026-12-03T15:30:00Z"))
        XCTAssertEqual(withFraction.timeIntervalSince(without), 0.25, accuracy: 0.001)
        XCTAssertNil(coder.date(from: "yesterday"))
        XCTAssertEqual(coder.string(from: without), "2026-12-03T15:30:00.000Z")
    }

    func testInvalidDateFailsDecoding() {
        let json = #"{ "taskId": "t", "title": "T", "dueAt": "not a date" }"#
        XCTAssertThrowsError(try decode(NextDeadline.self, json))
    }

    func testRoundTripsTodayPayload() throws {
        let today = try decode(TodayPayload.self, Fixtures.today)
        let data = try FollowThruJSON.makeEncoder().encode(today)
        let again = try FollowThruJSON.makeDecoder().decode(TodayPayload.self, from: data)
        XCTAssertEqual(today, again)
    }

    func testDecodesPairingPayloads() throws {
        let start = try decode(PairStartResponse.self, Fixtures.pairStart)
        XCTAssertEqual(start.pairingId, "pr_7f3c...")
        XCTAssertEqual(start.code, "482913")
        XCTAssertEqual(start.pollSecret, "b64url-secret")
        XCTAssertEqual(start.expiresAt, Fixtures.date("2026-12-03T20:25:00Z"))
        XCTAssertEqual(start.pollIntervalSeconds, 3)

        XCTAssertEqual(try decode(PairPollResponse.self, Fixtures.pollPending), PairPollResponse(status: .pending))
        XCTAssertEqual(try decode(PairPollResponse.self, Fixtures.pollExpired).status, .expired)

        let confirmed = try decode(PairPollResponse.self, Fixtures.pollConfirmed)
        XCTAssertEqual(confirmed.status, .confirmed)
        XCTAssertEqual(confirmed.token, "ftw_...")
        XCTAssertEqual(confirmed.user?.name, "Amir")
    }

    func testDecodesCheckInResponses() throws {
        let literal = try decode(CheckInResponse.self, Fixtures.checkInLiteral)
        XCTAssertEqual(literal.result, CheckInResult(status: .done, message: "On time. $95 still yours."))

        let full = try decode(CheckInResponse.self, Fixtures.checkIn)
        XCTAssertEqual(full.result.status, .late)
        XCTAssertEqual(full.today?.challenges.first?.atStakeCents, 9500)
    }

    func testDecodesCoachResponse() throws {
        let response = try decode(CoachResponse.self, Fixtures.coach)
        XCTAssertEqual(response.reply, "That's the work. Stretch tonight...")
        XCTAssertEqual(response.today?.challenges.count, 1)

        let replyOnly = try decode(CoachResponse.self, #"{ "reply": "Nice." }"#)
        XCTAssertNil(replyOnly.today)
    }

    func testDecodesOptions() throws {
        let options = try decode(WatchOptions.self, Fixtures.options)
        XCTAssertEqual(options.templates.count, 1)
        XCTAssertEqual(options.templates[0].id, "workout")
        XCTAssertEqual(options.templates[0].title, "Work out every day")
        XCTAssertEqual(options.templates[0].tasks, [TemplateTask(title: "Work out 30 min", dueLabel: "8:00 PM")])
        XCTAssertEqual(options.durations, [7, 14, 21, 30])
        XCTAssertEqual(options.stakesCents, [2500, 5000, 10000, 25000])
        XCTAssertEqual(options.charities, [
            Charity(id: "american-cancer-society", name: "American Cancer Society", cause: "Cancer research"),
        ])
        XCTAssertEqual(options.defaultCharity?.id, "american-cancer-society")
        XCTAssertEqual(options.currency, "usd")
        XCTAssertEqual(options.platformFeePercent, 30)
        XCTAssertEqual(options.charityPercent, 70)
        XCTAssertEqual(options.paymentMode, .demo)
    }

    func testDecodesPaymentModes() throws {
        for (raw, mode) in [("demo", PaymentMode.demo), ("saved_card", .savedCard), ("phone", .phone), ("crypto", .unknown)] {
            let json = #"{ "templates": [], "durations": [], "stakesCents": [], "charities": [], "currency": "usd", "platformFeePercent": 30, "paymentMode": "\#(raw)" }"#
            XCTAssertEqual(try decode(WatchOptions.self, json).paymentMode, mode, raw)
        }
    }

    func testDecodesQuickBetResponses() throws {
        let active = try decode(QuickBetResponse.self, Fixtures.quickBetActive)
        XCTAssertEqual(active.status, .active)
        XCTAssertEqual(active.challengeId, "ch_33f0...")
        XCTAssertEqual(active.message, "You're on the hook. First deadline: tomorrow 8:00 PM.")

        let needsPhone = try decode(QuickBetResponse.self, Fixtures.quickBetNeedsPhone)
        XCTAssertEqual(needsPhone.status, .needsPhone)
    }

    func testDecodesUnpairAndErrorBodies() throws {
        XCTAssertEqual(try decode(UnpairResponse.self, Fixtures.unpair), UnpairResponse(ok: true))
        XCTAssertEqual(try decode(APIErrorBody.self, Fixtures.error("Already checked in")).error, "Already checked in")
    }

    func testEncodesRequestsWithContractKeys() throws {
        let encoder = FollowThruJSON.makeEncoder()
        func json<T: Encodable>(_ value: T) throws -> String {
            String(decoding: try encoder.encode(value), as: UTF8.self)
        }

        XCTAssertEqual(
            try json(PairStartRequest(deviceName: "Amir's Apple Watch")),
            #"{"deviceName":"Amir's Apple Watch","platform":"watchos"}"#
        )
        XCTAssertEqual(try json(PairStartRequest(deviceName: "  ")), #"{"platform":"watchos"}"#)
        XCTAssertEqual(PairStartRequest(deviceName: String(repeating: "x", count: 80)).deviceName?.count, 60)
        XCTAssertEqual(
            try json(PairPollRequest(pairingId: "pr_1", pollSecret: "s")),
            #"{"pairingId":"pr_1","pollSecret":"s"}"#
        )
        XCTAssertEqual(
            try json(CheckInRequest(challengeId: "ch_91ab...", taskId: "tk_55de...")),
            #"{"challengeId":"ch_91ab...","taskId":"tk_55de..."}"#
        )
        XCTAssertEqual(
            try json(CoachRequest(message: " Ran 3k, legs are dead but I did it ", checkin: true)),
            #"{"checkin":true,"message":"Ran 3k, legs are dead but I did it"}"#
        )
        XCTAssertEqual(CoachRequest(message: String(repeating: "a", count: 600), checkin: true).message.count, 500)
        XCTAssertEqual(
            try json(QuickBetRequest(templateId: "workout", days: 14, stakeCents: 5000, charityId: "american-cancer-society", startTomorrow: true)),
            #"{"charityId":"american-cancer-society","days":14,"stakeCents":5000,"startTomorrow":true,"templateId":"workout"}"#
        )
    }

    func testUpcomingTasksSkipsDoneAndPastDeadlines() throws {
        let today = try decode(TodayPayload.self, Fixtures.today)
        let beforeRun = Fixtures.date("2026-12-03T15:00:00Z")
        XCTAssertEqual(today.upcomingTasks(after: beforeRun).map(\.task.id), ["tk_55de...", "tk_77aa..."])
        let afterRun = Fixtures.date("2026-12-03T16:00:00Z")
        XCTAssertEqual(today.upcomingTasks(after: afterRun).map(\.task.id), ["tk_77aa..."])

        let mixed = try decode(TodayPayload.self, Fixtures.todayMixed)
        XCTAssertTrue(mixed.upcomingTasks(after: beforeRun).isEmpty, "pending-payment and unknown-status bets have no reminders")
    }
}
