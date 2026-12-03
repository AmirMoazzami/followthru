import Foundation

public struct PairingResult: Hashable, Sendable {
    public var token: String
    public var user: WatchUser?

    public init(token: String, user: WatchUser?) {
        self.token = token
        self.user = user
    }
}

/// The device-code pairing loop: `pair/start`, then `pair/poll` every `pollIntervalSeconds`
/// until the phone confirms. An expired code (410/404, or `expiresAt` passed) starts over
/// with a fresh code. Connectivity hiccups while polling are retried at the next tick.
public struct PairingPoller: Sendable {
    public typealias Sleep = @Sendable (TimeInterval) async throws -> Void

    /// The default sleep. Throws `CancellationError` when the surrounding task is cancelled.
    public static let taskSleep: Sleep = { seconds in
        try await Task.sleep(nanoseconds: UInt64(max(0, seconds) * 1_000_000_000))
    }

    private let client: APIClient
    private let deviceName: String?
    private let now: @Sendable () -> Date
    private let sleep: Sleep
    /// Never poll faster than this, whatever the server says.
    public var minimumPollInterval: TimeInterval = 1

    public init(
        client: APIClient,
        deviceName: String?,
        now: @escaping @Sendable () -> Date = { Date() },
        sleep: @escaping Sleep = PairingPoller.taskSleep
    ) {
        self.client = client
        self.deviceName = deviceName
        self.now = now
        self.sleep = sleep
    }

    /// Runs until the phone confirms a code and returns the token.
    ///
    /// `onCode` is called each time a code is issued (first, and again after every expiry)
    /// so the UI can show it. Throws `CancellationError` when the task is cancelled, and the
    /// underlying `APIError` when no code can be obtained (e.g. offline).
    public func run(onCode: @Sendable (PairStartResponse) async -> Void) async throws -> PairingResult {
        while true {
            try Task.checkCancellation()
            let session = try await client.startPairing(deviceName: deviceName)
            await onCode(session)
            if let result = try await poll(session) {
                return result
            }
        }
    }

    /// Polls one code. Returns the result once confirmed, or `nil` when the code expired.
    public func poll(_ session: PairStartResponse) async throws -> PairingResult? {
        let interval = max(minimumPollInterval, session.pollIntervalSeconds)
        while true {
            try await sleep(interval)
            try Task.checkCancellation()
            if now() >= session.expiresAt {
                return nil
            }
            let response: PairPollResponse
            do {
                response = try await client.pollPairing(pairingId: session.pairingId, pollSecret: session.pollSecret)
            } catch let error as APIError where error.isTransient {
                continue
            }
            switch response.status {
            case .confirmed:
                guard let token = response.token, !token.isEmpty else {
                    return nil
                }
                return PairingResult(token: token, user: response.user)
            case .expired:
                return nil
            case .pending, .unknown:
                continue
            }
        }
    }
}
