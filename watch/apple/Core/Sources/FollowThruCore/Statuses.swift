import Foundation

// Every server-provided status/kind string decodes into one of these enums.
// Values the app does not know yet decode to `.unknown` instead of failing the
// whole payload, so a newer backend never breaks an older watch build.

/// `challenge.status`
public enum ChallengeStatus: String, Codable, Hashable, Sendable {
    case active
    /// Paid on the phone, waiting for the payment to finish. No tasks yet.
    case pendingPayment = "pending_payment"
    case unknown

    public init(from decoder: Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        self = ChallengeStatus(rawValue: raw) ?? .unknown
    }
}

/// `task.kind`
public enum TaskKind: String, Codable, Hashable, Sendable {
    /// A normal promise, completed with `POST /api/watch/checkin`.
    case task
    /// The daily AI coach check-in, completed with `POST /api/watch/coach`.
    case coach
    case unknown

    public init(from decoder: Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        self = TaskKind(rawValue: raw) ?? .unknown
    }
}

/// `task.status`, also used for `result.status` of a check-in (`done` or `late`).
public enum TaskStatus: String, Codable, Hashable, Sendable {
    /// Not done yet; the deadline is ahead.
    case upcoming
    /// Checked in on time.
    case done
    /// Checked in after the deadline; the late penalty was taken.
    case late
    /// Deadline passed and not done. Checking in before midnight still avoids a strike.
    case overdue
    /// The day ended without a check-in (a strike).
    case missed
    /// The deadline was before the bet started.
    case excused
    case unknown

    public init(from decoder: Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        self = TaskStatus(rawValue: raw) ?? .unknown
    }
}

/// `status` of `POST /api/watch/pair/poll`.
public enum PairingStatus: String, Codable, Hashable, Sendable {
    case pending
    case confirmed
    case expired
    case unknown

    public init(from decoder: Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        self = PairingStatus(rawValue: raw) ?? .unknown
    }
}

/// `status` of `POST /api/watch/quick-bet`.
public enum QuickBetStatus: String, Codable, Hashable, Sendable {
    /// The bet is live.
    case active
    /// A notification was sent to the phone to finish the payment.
    case needsPhone = "needs_phone"
    case unknown

    public init(from decoder: Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        self = QuickBetStatus(rawValue: raw) ?? .unknown
    }
}

/// `paymentMode` of `GET /api/watch/options`: what happens when a bet is placed.
public enum PaymentMode: String, Codable, Hashable, Sendable {
    /// Sample money; the bet starts immediately.
    case demo
    /// Charges the card the user saved on the phone; the bet starts immediately.
    case savedCard = "saved_card"
    /// The user finishes paying on the phone.
    case phone
    case unknown

    public init(from decoder: Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        self = PaymentMode(rawValue: raw) ?? .unknown
    }
}
