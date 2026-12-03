import XCTest
@testable import FollowThruCore

final class PairingPollerTests: XCTestCase {
    private let baseURL = URL(string: "https://followthru.example.com")!
    private let startPath = "/api/watch/pair/start"
    private let pollPath = "/api/watch/pair/poll"

    private func start(code: String, expiresAt: String, interval: Int = 3) -> String {
        """
        { "pairingId": "pr_\(code)", "code": "\(code)", "pollSecret": "secret_\(code)",
          "expiresAt": "\(expiresAt)", "pollIntervalSeconds": \(interval) }
        """
    }

    private func makePoller(
        _ transport: MockTransport,
        clock: TestClock = TestClock(Fixtures.date("2026-12-03T20:20:00Z")),
        sleeps: SleepRecorder = SleepRecorder()
    ) -> PairingPoller {
        PairingPoller(
            client: APIClient(baseURL: baseURL, transport: transport),
            deviceName: "Test Watch",
            now: { clock.now },
            sleep: { seconds in await sleeps.record(seconds) }
        )
    }

    func testPollsUntilConfirmed() async throws {
        let transport = MockTransport()
        transport.enqueue(startPath, start(code: "482913", expiresAt: "2026-12-03T20:25:00.000Z"))
        transport.enqueue(pollPath, Fixtures.pollPending)
        transport.enqueue(pollPath, Fixtures.pollPending)
        transport.enqueue(pollPath, Fixtures.pollConfirmed)
        let codes = CodeRecorder()
        let sleeps = SleepRecorder()

        let result = try await makePoller(transport, sleeps: sleeps).run { await codes.record($0.code) }

        XCTAssertEqual(result, PairingResult(token: "ftw_...", user: WatchUser(name: "Amir")))
        let shownCodes = await codes.values
        XCTAssertEqual(shownCodes, ["482913"])
        XCTAssertEqual(transport.requests(to: pollPath).count, 3)
        let slept = await sleeps.values
        XCTAssertEqual(slept, [3, 3, 3], "waits pollIntervalSeconds before every poll")
        XCTAssertEqual(transport.requests(to: startPath).first?.jsonBody?["deviceName"] as? String, "Test Watch")
    }

    func testServerExpiryStartsOverWithANewCode() async throws {
        let transport = MockTransport()
        transport.enqueue(startPath, start(code: "111111", expiresAt: "2026-12-03T20:25:00.000Z"))
        transport.enqueue(startPath, start(code: "222222", expiresAt: "2026-12-03T20:30:00.000Z"))
        transport.enqueue(pollPath, Fixtures.pollPending)
        transport.enqueue(pollPath, status: 410, Fixtures.pollExpired)
        transport.enqueue(pollPath, Fixtures.pollConfirmed)
        let codes = CodeRecorder()

        let result = try await makePoller(transport).run { await codes.record($0.code) }

        XCTAssertEqual(result.token, "ftw_...")
        let shownCodes = await codes.values
        XCTAssertEqual(shownCodes, ["111111", "222222"])
        let pollIds = transport.requests(to: pollPath).compactMap { $0.jsonBody?["pairingId"] as? String }
        XCTAssertEqual(pollIds, ["pr_111111", "pr_111111", "pr_222222"])
    }

    func testLocalExpiryStartsOverWithoutPolling() async throws {
        let transport = MockTransport()
        transport.enqueue(startPath, start(code: "111111", expiresAt: "2026-12-03T20:25:00.000Z"))
        transport.enqueue(startPath, start(code: "222222", expiresAt: "2026-12-03T20:40:00.000Z"))
        transport.enqueue(pollPath, Fixtures.pollConfirmed)
        let codes = CodeRecorder()
        let clock = TestClock(Fixtures.date("2026-12-03T20:30:00Z"))

        let result = try await makePoller(transport, clock: clock).run { await codes.record($0.code) }

        XCTAssertEqual(result.token, "ftw_...")
        let shownCodes = await codes.values
        XCTAssertEqual(shownCodes, ["111111", "222222"])
        let pollIds = transport.requests(to: pollPath).compactMap { $0.jsonBody?["pairingId"] as? String }
        XCTAssertEqual(pollIds, ["pr_222222"])
    }

    func testTransientPollFailuresKeepPolling() async throws {
        let transport = MockTransport()
        transport.enqueue(startPath, start(code: "482913", expiresAt: "2026-12-03T20:25:00.000Z"))
        transport.enqueueFailure(pollPath, .timedOut)
        transport.enqueue(pollPath, status: 503, Fixtures.error("Try later"))
        transport.enqueue(pollPath, Fixtures.pollConfirmed)

        let result = try await makePoller(transport).run { _ in }

        XCTAssertEqual(result.token, "ftw_...")
        XCTAssertEqual(transport.requests(to: startPath).count, 1)
        XCTAssertEqual(transport.requests(to: pollPath).count, 3)
    }

    func testConfirmedWithoutTokenStartsOver() async throws {
        let transport = MockTransport()
        transport.enqueue(startPath, start(code: "111111", expiresAt: "2026-12-03T20:25:00.000Z"))
        transport.enqueue(startPath, start(code: "222222", expiresAt: "2026-12-03T20:30:00.000Z"))
        transport.enqueue(pollPath, #"{ "status": "confirmed" }"#)
        transport.enqueue(pollPath, Fixtures.pollConfirmed)
        let codes = CodeRecorder()

        let result = try await makePoller(transport).run { await codes.record($0.code) }

        XCTAssertEqual(result.token, "ftw_...")
        let shownCodes = await codes.values
        XCTAssertEqual(shownCodes, ["111111", "222222"])
    }

    func testStartFailureIsThrown() async {
        let transport = MockTransport()
        transport.enqueueFailure(startPath, .notConnectedToInternet)

        do {
            _ = try await makePoller(transport).run { _ in }
            XCTFail("Expected an error")
        } catch let error as APIError {
            XCTAssertTrue(error.isTransient)
        } catch {
            XCTFail("Unexpected error \(error)")
        }
    }

    func testRespectsMinimumPollInterval() async throws {
        let transport = MockTransport()
        transport.enqueue(startPath, start(code: "482913", expiresAt: "2026-12-03T20:25:00.000Z", interval: 0))
        transport.enqueue(pollPath, Fixtures.pollConfirmed)
        let sleeps = SleepRecorder()

        _ = try await makePoller(transport, sleeps: sleeps).run { _ in }

        let slept = await sleeps.values
        XCTAssertEqual(slept, [1])
    }

    func testCancellationStopsPolling() async throws {
        let transport = MockTransport()
        transport.enqueue(startPath, start(code: "482913", expiresAt: "2026-12-03T20:25:00.000Z", interval: 1))
        transport.enqueue(pollPath, Fixtures.pollPending)
        let poller = PairingPoller(
            client: APIClient(baseURL: baseURL, transport: transport),
            deviceName: nil,
            now: { Fixtures.date("2026-12-03T20:20:00Z") },
            sleep: { _ in try await Task.sleep(nanoseconds: 20_000_000) }
        )

        let task = Task { try await poller.run { _ in } }
        try await Task.sleep(nanoseconds: 100_000_000)
        task.cancel()

        do {
            _ = try await task.value
            XCTFail("Expected cancellation")
        } catch {
            XCTAssertTrue(error is CancellationError, "got \(error)")
        }
        XCTAssertGreaterThan(transport.requests(to: pollPath).count, 0)
    }
}

// MARK: - Helpers

actor CodeRecorder {
    private(set) var values: [String] = []

    func record(_ code: String) {
        values.append(code)
    }
}

actor SleepRecorder {
    private(set) var values: [TimeInterval] = []

    func record(_ seconds: TimeInterval) {
        values.append(seconds)
    }
}

final class TestClock: @unchecked Sendable {
    private let lock = NSLock()
    private var current: Date

    init(_ date: Date) {
        current = date
    }

    var now: Date {
        lock.lock()
        defer { lock.unlock() }
        return current
    }
}
