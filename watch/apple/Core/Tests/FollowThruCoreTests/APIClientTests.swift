import XCTest
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
@testable import FollowThruCore

final class APIClientTests: XCTestCase {
    private let baseURL = URL(string: "https://followthru.example.com")!

    private func makeClient(token: String? = "ftw_test", transport: MockTransport) -> APIClient {
        APIClient(baseURL: baseURL, token: token, transport: transport)
    }

    func testTodaySendsBearerTokenAndDecodes() async throws {
        let transport = MockTransport()
        transport.enqueue("/api/watch/today", Fixtures.today)

        let today = try await makeClient(transport: transport).today()

        XCTAssertEqual(today.challenges.first?.atStakeCents, 9500)
        let request = try XCTUnwrap(transport.requests.first)
        XCTAssertEqual(request.httpMethod, "GET")
        XCTAssertEqual(request.url?.absoluteString, "https://followthru.example.com/api/watch/today")
        XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer ftw_test")
        XCTAssertEqual(request.value(forHTTPHeaderField: "Accept"), "application/json")
        XCTAssertNil(request.httpBody)
    }

    func testStartingTheDayDecodesTodosAndAnswerSendsTheChoice() async throws {
        let body = """
        {"serverTime":"2026-12-24T14:10:00.000Z","started":true,"message":"1 thing today. First: Run.","wakeAt":"2026-12-25T14:00:00.000Z",
         "todos":[{"id":"todo_1","title":"Run","startAt":"2026-12-24T14:10:00.000Z","endAt":"2026-12-24T14:40:00.000Z","timeLabel":"6:10 AM - 6:40 AM","priority":1,"onIt":false}],"doneCount":0,
         "checkIns":[{"id":"start:todo_1:1","at":"2026-12-24T14:10:00.000Z","kind":"start","title":"Time for Run","body":"Are you on it?","path":"/today","todoId":"todo_1",
         "actions":[{"id":"on_it","label":"I'm on it"},{"id":"snooze","label":"Snooze"},{"id":"later","label":"Can't now"}]}]}
        """
        let transport = MockTransport()
        transport.enqueue("/api/watch/day/start", body)
        transport.enqueue("/api/watch/day/act", body)
        let client = makeClient(transport: transport)

        let day = try await client.startDay()
        XCTAssertEqual(day.todos.first?.title, "Run")
        XCTAssertNotNil(day.wakeAt)
        XCTAssertEqual(day.checkIns.first?.actions.compactMap { DayAction(rawValue: $0.id) }, [.onIt, .snooze, .later])
        _ = try await client.act(DayAct(action: .onIt, todoId: "todo_1"))

        XCTAssertEqual(transport.requests.first?.httpMethod, "POST")
        let sent = try XCTUnwrap(transport.requests.last?.httpBody)
        // A null field would be refused.
        XCTAssertEqual(try JSONSerialization.jsonObject(with: sent) as? [String: String], ["action": "on_it", "todoId": "todo_1"])
    }

    func testBaseURLWithPathOrTrailingSlash() async throws {
        let transport = MockTransport()
        transport.enqueue("/app/api/watch/options", Fixtures.options)
        let client = APIClient(baseURL: URL(string: "https://example.com/app/")!, token: "t", transport: transport)

        _ = try await client.options()

        XCTAssertEqual(transport.requests.first?.url?.absoluteString, "https://example.com/app/api/watch/options")
    }

    func testUnauthorizedMapsToDedicatedError() async {
        let transport = MockTransport()
        transport.enqueue("/api/watch/today", status: 401, Fixtures.error("Token revoked"))

        do {
            _ = try await makeClient(transport: transport).today()
            XCTFail("Expected unauthorized")
        } catch let error as APIError {
            XCTAssertEqual(error, .unauthorized)
            XCTAssertTrue(error.isUnauthorized)
            XCTAssertEqual(error.statusCode, 401)
        } catch {
            XCTFail("Unexpected error \(error)")
        }
    }

    func testMissingTokenIsUnauthorizedWithoutHittingTheNetwork() async {
        let transport = MockTransport()
        do {
            _ = try await makeClient(token: nil, transport: transport).today()
            XCTFail("Expected unauthorized")
        } catch {
            XCTAssertEqual(error as? APIError, .unauthorized)
        }
        XCTAssertTrue(transport.requests.isEmpty)
    }

    func testErrorBodyMessageIsSurfaced() async {
        let transport = MockTransport()
        transport.enqueue("/api/watch/checkin", status: 409, Fixtures.error("You already checked in today."))

        do {
            _ = try await makeClient(transport: transport).checkIn(challengeId: "ch_91ab...", taskId: "tk_55de...")
            XCTFail("Expected a server error")
        } catch let error as APIError {
            XCTAssertEqual(error, .server(status: 409, message: "You already checked in today."))
            XCTAssertEqual(error.localizedDescription, "You already checked in today.")
            XCTAssertFalse(error.isTransient)
        } catch {
            XCTFail("Unexpected error \(error)")
        }
    }

    func testNonJSONErrorFallsBackToFriendlyMessage() async {
        let transport = MockTransport()
        transport.enqueue("/api/watch/today", status: 502, "<html>Bad gateway</html>")

        do {
            _ = try await makeClient(transport: transport).today()
            XCTFail("Expected a server error")
        } catch let error as APIError {
            XCTAssertEqual(error.statusCode, 502)
            XCTAssertTrue(error.isTransient)
            XCTAssertEqual(error.localizedDescription, "FollowThru is having trouble. Try again in a minute.")
        } catch {
            XCTFail("Unexpected error \(error)")
        }
    }

    func testNetworkFailureIsTransient() async {
        let transport = MockTransport()
        transport.enqueueFailure("/api/watch/today", .notConnectedToInternet)

        do {
            _ = try await makeClient(transport: transport).today()
            XCTFail("Expected a network error")
        } catch let error as APIError {
            guard case .network = error else {
                return XCTFail("Expected .network, got \(error)")
            }
            XCTAssertTrue(error.isTransient)
            XCTAssertEqual(error.localizedDescription, "Can't reach FollowThru. Check your connection and try again.")
        } catch {
            XCTFail("Unexpected error \(error)")
        }
    }

    func testCancelledRequestBecomesCancellationError() async {
        let transport = MockTransport()
        transport.enqueueFailure("/api/watch/today", .cancelled)

        do {
            _ = try await makeClient(transport: transport).today()
            XCTFail("Expected cancellation")
        } catch {
            XCTAssertTrue(error is CancellationError, "got \(error)")
        }
    }

    func testUnexpectedJSONIsADecodingError() async {
        let transport = MockTransport()
        transport.enqueue("/api/watch/options", #"{ "templates": "nope" }"#)

        do {
            _ = try await makeClient(transport: transport).options()
            XCTFail("Expected a decoding error")
        } catch let error as APIError {
            guard case .decoding = error else {
                return XCTFail("Expected .decoding, got \(error)")
            }
        } catch {
            XCTFail("Unexpected error \(error)")
        }
    }

    func testCheckInPostsIdsAndDecodesResult() async throws {
        let transport = MockTransport()
        transport.enqueue("/api/watch/checkin", Fixtures.checkIn)

        let response = try await makeClient(transport: transport).checkIn(challengeId: "ch_91ab...", taskId: "tk_55de...")

        XCTAssertEqual(response.result.status, .late)
        XCTAssertNotNil(response.today)
        let request = try XCTUnwrap(transport.requests.first)
        XCTAssertEqual(request.httpMethod, "POST")
        XCTAssertEqual(request.value(forHTTPHeaderField: "Content-Type"), "application/json")
        XCTAssertEqual(request.jsonBody?["challengeId"] as? String, "ch_91ab...")
        XCTAssertEqual(request.jsonBody?["taskId"] as? String, "tk_55de...")
    }

    func testCoachSendsCheckinFlag() async throws {
        let transport = MockTransport()
        transport.enqueue("/api/watch/coach", Fixtures.coach)

        let response = try await makeClient(transport: transport).coach(message: "Ran 3k, legs are dead but I did it")

        XCTAssertEqual(response.reply, "That's the work. Stretch tonight...")
        let body = try XCTUnwrap(transport.requests.first?.jsonBody)
        XCTAssertEqual(body["message"] as? String, "Ran 3k, legs are dead but I did it")
        XCTAssertEqual(body["checkin"] as? Bool, true)
    }

    func testQuickBetPostsSelection() async throws {
        let transport = MockTransport()
        transport.enqueue("/api/watch/quick-bet", Fixtures.quickBetNeedsPhone)
        let request = QuickBetRequest(templateId: "workout", days: 14, stakeCents: 5000, charityId: "american-cancer-society", startTomorrow: true)

        let response = try await makeClient(transport: transport).quickBet(request)

        XCTAssertEqual(response.status, .needsPhone)
        let body = try XCTUnwrap(transport.requests.first?.jsonBody)
        XCTAssertEqual(body["templateId"] as? String, "workout")
        XCTAssertEqual(body["days"] as? Int, 14)
        XCTAssertEqual(body["stakeCents"] as? Int, 5000)
        XCTAssertEqual(body["charityId"] as? String, "american-cancer-society")
        XCTAssertEqual(body["startTomorrow"] as? Bool, true)
    }

    func testUnpairPostsWithToken() async throws {
        let transport = MockTransport()
        transport.enqueue("/api/watch/unpair", Fixtures.unpair)

        try await makeClient(transport: transport).unpair()

        let request = try XCTUnwrap(transport.requests.first)
        XCTAssertEqual(request.httpMethod, "POST")
        XCTAssertEqual(request.url?.path, "/api/watch/unpair")
        XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer ftw_test")
    }

    func testPairingEndpointsDoNotSendAToken() async throws {
        let transport = MockTransport()
        transport.enqueue("/api/watch/pair/start", Fixtures.pairStart)
        transport.enqueue("/api/watch/pair/poll", Fixtures.pollPending)
        let client = makeClient(token: nil, transport: transport)

        let start = try await client.startPairing(deviceName: "Amir's Apple Watch")
        let poll = try await client.pollPairing(pairingId: start.pairingId, pollSecret: start.pollSecret)

        XCTAssertEqual(poll.status, .pending)
        let startRequest = try XCTUnwrap(transport.requests(to: "/api/watch/pair/start").first)
        XCTAssertNil(startRequest.value(forHTTPHeaderField: "Authorization"))
        XCTAssertEqual(startRequest.jsonBody?["platform"] as? String, "watchos")
        XCTAssertEqual(startRequest.jsonBody?["deviceName"] as? String, "Amir's Apple Watch")
        let pollRequest = try XCTUnwrap(transport.requests(to: "/api/watch/pair/poll").first)
        XCTAssertEqual(pollRequest.jsonBody?["pairingId"] as? String, "pr_7f3c...")
        XCTAssertEqual(pollRequest.jsonBody?["pollSecret"] as? String, "b64url-secret")
    }

    func testPollGoneOrNotFoundMeansExpired() async throws {
        for status in [410, 404] {
            let transport = MockTransport()
            transport.enqueue("/api/watch/pair/poll", status: status, Fixtures.pollExpired)
            let poll = try await makeClient(token: nil, transport: transport).pollPairing(pairingId: "pr", pollSecret: "s")
            XCTAssertEqual(poll.status, .expired, "HTTP \(status)")
        }
    }

    func testWithTokenReturnsCopy() {
        let client = APIClient(baseURL: baseURL, token: nil, transport: MockTransport())
        XCTAssertFalse(client.hasToken)
        XCTAssertTrue(client.withToken("ftw_x").hasToken)
        XCTAssertFalse(client.withToken("").hasToken)
    }
}
