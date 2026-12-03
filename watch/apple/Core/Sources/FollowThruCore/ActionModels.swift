import Foundation

// Request and response bodies for the authenticated watch actions.

// MARK: - POST /api/watch/checkin

public struct CheckInRequest: Codable, Hashable, Sendable {
    public var challengeId: String
    public var taskId: String

    public init(challengeId: String, taskId: String) {
        self.challengeId = challengeId
        self.taskId = taskId
    }
}

public struct CheckInResult: Codable, Hashable, Sendable {
    /// `done` (on time) or `late`.
    public var status: TaskStatus
    /// e.g. "On time. $95 still yours."
    public var message: String

    public init(status: TaskStatus, message: String) {
        self.status = status
        self.message = message
    }

    private enum CodingKeys: String, CodingKey {
        case status, message
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        status = try container.decodeIfPresent(TaskStatus.self, forKey: .status) ?? .unknown
        message = try container.decodeIfPresent(String.self, forKey: .message) ?? ""
    }
}

public struct CheckInResponse: Codable, Hashable, Sendable {
    public var result: CheckInResult
    public var today: TodayPayload?

    public init(result: CheckInResult, today: TodayPayload?) {
        self.result = result
        self.today = today
    }
}

// MARK: - POST /api/watch/coach

public struct CoachRequest: Codable, Hashable, Sendable {
    public static let maxMessageLength = 500

    /// 1-500 characters.
    public var message: String
    /// `true` makes this message today's coach check-in for every active bet with a pending coach task.
    public var checkin: Bool

    public init(message: String, checkin: Bool) {
        self.message = String(message.trimmingCharacters(in: .whitespacesAndNewlines).prefix(Self.maxMessageLength))
        self.checkin = checkin
    }
}

public struct CoachResponse: Codable, Hashable, Sendable {
    public var reply: String
    public var today: TodayPayload?

    public init(reply: String, today: TodayPayload?) {
        self.reply = reply
        self.today = today
    }
}

// MARK: - POST /api/watch/quick-bet

public struct QuickBetRequest: Codable, Hashable, Sendable {
    public var templateId: String
    public var days: Int
    public var stakeCents: Int
    public var charityId: String
    public var startTomorrow: Bool

    public init(templateId: String, days: Int, stakeCents: Int, charityId: String, startTomorrow: Bool) {
        self.templateId = templateId
        self.days = days
        self.stakeCents = stakeCents
        self.charityId = charityId
        self.startTomorrow = startTomorrow
    }
}

public struct QuickBetResponse: Codable, Hashable, Sendable {
    /// `active` or `needs_phone`.
    public var status: QuickBetStatus
    public var challengeId: String?
    public var message: String

    public init(status: QuickBetStatus, challengeId: String?, message: String) {
        self.status = status
        self.challengeId = challengeId
        self.message = message
    }

    private enum CodingKeys: String, CodingKey {
        case status, challengeId, message
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        status = try container.decodeIfPresent(QuickBetStatus.self, forKey: .status) ?? .unknown
        challengeId = try container.decodeIfPresent(String.self, forKey: .challengeId)
        message = try container.decodeIfPresent(String.self, forKey: .message) ?? ""
    }
}

// MARK: - POST /api/watch/unpair

public struct UnpairResponse: Codable, Hashable, Sendable {
    public var ok: Bool

    public init(ok: Bool) {
        self.ok = ok
    }
}

// MARK: - Errors

/// Body of every non-2xx response: `{ "error": "Human readable message" }`.
public struct APIErrorBody: Codable, Hashable, Sendable {
    public var error: String

    public init(error: String) {
        self.error = error
    }
}
