import Foundation

// Device-code pairing: `POST /api/watch/pair/start` and `POST /api/watch/pair/poll`.

public struct PairStartRequest: Codable, Hashable, Sendable {
    public static let maxDeviceNameLength = 60

    /// `"watchos"` or `"wearos"`.
    public var platform: String
    /// Optional, at most 60 characters. Omitted from the JSON when `nil`.
    public var deviceName: String?

    public init(platform: String = "watchos", deviceName: String?) {
        self.platform = platform
        let trimmed = deviceName?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        self.deviceName = trimmed.isEmpty ? nil : String(trimmed.prefix(Self.maxDeviceNameLength))
    }
}

public struct PairStartResponse: Codable, Hashable, Sendable {
    public var pairingId: String
    /// Six digits, e.g. "482913". Display it with `PairingCode.grouped(_:)`.
    public var code: String
    public var pollSecret: String
    public var expiresAt: Date
    public var pollIntervalSeconds: TimeInterval

    public init(pairingId: String, code: String, pollSecret: String, expiresAt: Date, pollIntervalSeconds: TimeInterval) {
        self.pairingId = pairingId
        self.code = code
        self.pollSecret = pollSecret
        self.expiresAt = expiresAt
        self.pollIntervalSeconds = pollIntervalSeconds
    }

    private enum CodingKeys: String, CodingKey {
        case pairingId, code, pollSecret, expiresAt, pollIntervalSeconds
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        pairingId = try container.decode(String.self, forKey: .pairingId)
        code = try container.decode(String.self, forKey: .code)
        pollSecret = try container.decode(String.self, forKey: .pollSecret)
        expiresAt = try container.decode(Date.self, forKey: .expiresAt)
        pollIntervalSeconds = try container.decodeIfPresent(TimeInterval.self, forKey: .pollIntervalSeconds) ?? 3
    }
}

public struct PairPollRequest: Codable, Hashable, Sendable {
    public var pairingId: String
    public var pollSecret: String

    public init(pairingId: String, pollSecret: String) {
        self.pairingId = pairingId
        self.pollSecret = pollSecret
    }
}

public struct PairPollResponse: Codable, Hashable, Sendable {
    public var status: PairingStatus
    /// Present only when `status` is `confirmed`. It is returned only once.
    public var token: String?
    public var user: WatchUser?

    public init(status: PairingStatus, token: String? = nil, user: WatchUser? = nil) {
        self.status = status
        self.token = token
        self.user = user
    }

    private enum CodingKeys: String, CodingKey {
        case status, token, user
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        status = try container.decodeIfPresent(PairingStatus.self, forKey: .status) ?? .unknown
        token = try container.decodeIfPresent(String.self, forKey: .token)
        user = try container.decodeIfPresent(WatchUser.self, forKey: .user)
    }
}
