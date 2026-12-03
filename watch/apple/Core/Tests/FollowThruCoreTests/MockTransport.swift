import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
@testable import FollowThruCore

/// Scripted HTTP transport. Responses are queued per URL path and served in order;
/// the last response for a path is repeated once its queue runs dry.
final class MockTransport: HTTPTransport, @unchecked Sendable {
    enum Reply {
        case json(status: Int, body: String)
        case failure(URLError.Code)
    }

    private let lock = NSLock()
    private var replies: [String: [Reply]] = [:]
    private var recorded: [URLRequest] = []

    func enqueue(_ path: String, status: Int = 200, _ body: String) {
        withLock { replies[path, default: []].append(.json(status: status, body: body)) }
    }

    func enqueueFailure(_ path: String, _ code: URLError.Code) {
        withLock { replies[path, default: []].append(.failure(code)) }
    }

    var requests: [URLRequest] {
        withLock { recorded }
    }

    func requests(to path: String) -> [URLRequest] {
        requests.filter { $0.url?.path == path }
    }

    func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        let reply = nextReply(for: request)
        switch reply {
        case .json(let status, let body):
            let url = request.url ?? URL(string: "https://invalid.example")!
            guard let response = HTTPURLResponse(
                url: url,
                statusCode: status,
                httpVersion: "HTTP/1.1",
                headerFields: ["Content-Type": "application/json"]
            ) else {
                throw URLError(.badServerResponse)
            }
            return (Data(body.utf8), response)
        case .failure(let code):
            throw URLError(code)
        }
    }

    private func nextReply(for request: URLRequest) -> Reply {
        withLock {
            recorded.append(request)
            let path = request.url?.path ?? ""
            guard var queue = replies[path], let first = queue.first else {
                return .failure(.notConnectedToInternet)
            }
            if queue.count > 1 {
                queue.removeFirst()
                replies[path] = queue
            }
            return first
        }
    }

    private func withLock<T>(_ body: () -> T) -> T {
        lock.lock()
        defer { lock.unlock() }
        return body()
    }
}

extension URLRequest {
    /// The JSON body as a dictionary, for asserting on what the client sent.
    var jsonBody: [String: Any]? {
        guard let data = httpBody else { return nil }
        return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
    }
}
