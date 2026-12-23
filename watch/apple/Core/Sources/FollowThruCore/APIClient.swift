import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

// MARK: - Transport

/// Sends one HTTP request. `URLSessionTransport` is the real implementation; tests inject a fake.
public protocol HTTPTransport: Sendable {
    func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse)
}

public struct URLSessionTransport: HTTPTransport {
    private let session: URLSession

    public init(session: URLSession = .shared) {
        self.session = session
    }

    public func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else {
            throw APIError.invalidResponse
        }
        return (data, http)
    }
}

// MARK: - Errors

public enum APIError: Error, Equatable, Sendable {
    /// 401: the watch token is missing, invalid or revoked. Delete it and pair again.
    case unauthorized
    /// Any other non-2xx response, with the message from its `{ "error": ... }` body.
    case server(status: Int, message: String)
    /// No response at all: offline, timeout, DNS, TLS...
    case network(String)
    /// The response body was not the JSON the contract describes.
    case decoding(String)
    case invalidResponse

    public var isUnauthorized: Bool {
        self == .unauthorized
    }

    public var statusCode: Int? {
        switch self {
        case .unauthorized: return 401
        case .server(let status, _): return status
        case .network, .decoding, .invalidResponse: return nil
        }
    }

    /// Worth retrying as-is: connectivity problems, timeouts, rate limits and server errors.
    public var isTransient: Bool {
        switch self {
        case .network:
            return true
        case .server(let status, _):
            return status >= 500 || status == 408 || status == 429
        case .unauthorized, .decoding, .invalidResponse:
            return false
        }
    }
}

extension APIError: LocalizedError {
    public var errorDescription: String? {
        switch self {
        case .unauthorized:
            return "This watch was disconnected. Pair it again."
        case .server(_, let message):
            return message
        case .network:
            return "Can't reach FollowThru. Check your connection and try again."
        case .decoding, .invalidResponse:
            return "FollowThru sent something this watch doesn't understand. Try again or update the app."
        }
    }
}

// MARK: - Client

/// Async client for the watch API (docs/watch-api.md). A value type: copy it with a new
/// token after pairing. Every endpoint except pairing sends `Authorization: Bearer <token>`.
public struct APIClient: Sendable {
    public static let platform = "watchos"

    public var baseURL: URL
    public var token: String?
    public var timeout: TimeInterval
    private let transport: any HTTPTransport

    public init(
        baseURL: URL,
        token: String? = nil,
        timeout: TimeInterval = 20,
        transport: any HTTPTransport = URLSessionTransport()
    ) {
        self.baseURL = baseURL
        self.token = token
        self.timeout = timeout
        self.transport = transport
    }

    public var hasToken: Bool {
        !(token ?? "").isEmpty
    }

    public func withToken(_ token: String?) -> APIClient {
        var copy = self
        copy.token = token
        return copy
    }

    // MARK: Pairing (no token)

    public func startPairing(deviceName: String?) async throws -> PairStartResponse {
        let body = PairStartRequest(platform: Self.platform, deviceName: deviceName)
        return try await send("POST", "api/watch/pair/start", body: body, authorized: false)
    }

    /// `pending` and `confirmed` come back as-is; `410` and `404` are reported as `.expired`.
    public func pollPairing(pairingId: String, pollSecret: String) async throws -> PairPollResponse {
        let body = PairPollRequest(pairingId: pairingId, pollSecret: pollSecret)
        do {
            return try await send("POST", "api/watch/pair/poll", body: body, authorized: false)
        } catch APIError.server(let status, _) where status == 404 || status == 410 {
            return PairPollResponse(status: .expired)
        }
    }

    // MARK: Authenticated

    public func today() async throws -> TodayPayload {
        try await send("GET", "api/watch/today")
    }

    public func checkIn(challengeId: String, taskId: String) async throws -> CheckInResponse {
        try await send("POST", "api/watch/checkin", body: CheckInRequest(challengeId: challengeId, taskId: taskId))
    }

    public func coach(message: String, checkin: Bool = true) async throws -> CoachResponse {
        try await send("POST", "api/watch/coach", body: CoachRequest(message: message, checkin: checkin))
    }

    public func options() async throws -> WatchOptions {
        try await send("GET", "api/watch/options")
    }

    public func quickBet(_ request: QuickBetRequest) async throws -> QuickBetResponse {
        try await send("POST", "api/watch/quick-bet", body: request)
    }

    public func day() async throws -> WatchDay {
        try await send("GET", "api/watch/day")
    }

    public func startDay() async throws -> WatchDay {
        try await send("POST", "api/watch/day/start")
    }

    public func answerTodo(id: String, answer: DayAnswer) async throws -> WatchDay {
        try await send("POST", "api/watch/day/answer", body: DayAnswerRequest(todoId: id, answer: answer))
    }

    public func talk(_ text: String) async throws -> WatchDay {
        try await send("POST", "api/watch/day/talk", body: DayTalkRequest(text: text))
    }

    public func unpair() async throws {
        let request = try makeRequest("POST", "api/watch/unpair", body: Data("{}".utf8), authorized: true)
        _ = try await perform(request)
    }

    // MARK: Plumbing

    private func send<Response: Decodable>(
        _ method: String,
        _ path: String,
        authorized: Bool = true
    ) async throws -> Response {
        let request = try makeRequest(method, path, body: nil, authorized: authorized)
        let data = try await perform(request)
        return try decode(Response.self, from: data)
    }

    private func send<Body: Encodable, Response: Decodable>(
        _ method: String,
        _ path: String,
        body: Body,
        authorized: Bool = true
    ) async throws -> Response {
        let encoded = try FollowThruJSON.makeEncoder().encode(body)
        let request = try makeRequest(method, path, body: encoded, authorized: authorized)
        let data = try await perform(request)
        return try decode(Response.self, from: data)
    }

    func makeRequest(_ method: String, _ path: String, body: Data?, authorized: Bool) throws -> URLRequest {
        var request = URLRequest(
            url: baseURL.appendingPathComponent(path),
            cachePolicy: .reloadIgnoringLocalCacheData,
            timeoutInterval: timeout
        )
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let body {
            request.httpBody = body
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        if authorized {
            guard let token, !token.isEmpty else {
                throw APIError.unauthorized
            }
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        return request
    }

    /// Sends the request and returns the body of a 2xx response; maps everything else to `APIError`.
    private func perform(_ request: URLRequest) async throws -> Data {
        let result: (Data, HTTPURLResponse)
        do {
            result = try await transport.send(request)
        } catch {
            throw Self.mapTransportError(error)
        }
        let (data, response) = result
        switch response.statusCode {
        case 200..<300:
            return data
        case 401:
            throw APIError.unauthorized
        default:
            let message = Self.errorMessage(from: data) ?? Self.fallbackMessage(for: response.statusCode)
            throw APIError.server(status: response.statusCode, message: message)
        }
    }

    private func decode<T: Decodable>(_ type: T.Type, from data: Data) throws -> T {
        do {
            return try FollowThruJSON.makeDecoder().decode(T.self, from: data)
        } catch {
            throw APIError.decoding(String(describing: error))
        }
    }

    static func mapTransportError(_ error: Error) -> Error {
        if error is CancellationError {
            return error
        }
        if let apiError = error as? APIError {
            return apiError
        }
        if let urlError = error as? URLError {
            return urlError.code == .cancelled ? CancellationError() : APIError.network(urlError.localizedDescription)
        }
        return APIError.network(error.localizedDescription)
    }

    /// The `error` field of a `{ "error": "..." }` body, if there is one.
    static func errorMessage(from data: Data) -> String? {
        guard let body = try? JSONDecoder().decode(APIErrorBody.self, from: data) else {
            return nil
        }
        let message = body.error.trimmingCharacters(in: .whitespacesAndNewlines)
        return message.isEmpty ? nil : message
    }

    static func fallbackMessage(for status: Int) -> String {
        switch status {
        case 400: return "That didn't work. Check the details and try again."
        case 403: return "This watch isn't allowed to do that."
        case 404: return "Not found. Refresh and try again."
        case 409: return "That's already done."
        case 429: return "Too many tries. Wait a moment and try again."
        case 500...: return "FollowThru is having trouble. Try again in a minute."
        default: return "Something went wrong (HTTP \(status))."
        }
    }
}
