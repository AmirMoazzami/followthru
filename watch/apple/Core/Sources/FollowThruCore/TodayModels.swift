import Foundation

// Models for `GET /api/watch/today` (the TodayPayload, also embedded in the
// check-in and coach responses). Field names and types follow docs/watch-api.md.
// Decoding is lenient about optional extras so a partial payload still renders.

public struct WatchUser: Codable, Hashable, Sendable {
    public var name: String

    public init(name: String) {
        self.name = name
    }

    private enum CodingKeys: String, CodingKey {
        case name
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        name = try container.decodeIfPresent(String.self, forKey: .name) ?? ""
    }
}

public struct TodayPayload: Codable, Hashable, Sendable {
    public var serverTime: Date
    public var user: WatchUser
    /// Active bets and bets waiting for payment, most urgent first. Empty when no bet is running.
    public var challenges: [Challenge]

    public init(serverTime: Date, user: WatchUser, challenges: [Challenge]) {
        self.serverTime = serverTime
        self.user = user
        self.challenges = challenges
    }

    private enum CodingKeys: String, CodingKey {
        case serverTime, user, challenges
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        serverTime = try container.decodeIfPresent(Date.self, forKey: .serverTime) ?? Date()
        user = try container.decodeIfPresent(WatchUser.self, forKey: .user) ?? WatchUser(name: "")
        challenges = try container.decodeIfPresent([Challenge].self, forKey: .challenges) ?? []
    }

    /// Tasks across all active challenges that can still be checked in and whose deadline is ahead.
    public func upcomingTasks(after date: Date) -> [(challenge: Challenge, task: ChallengeTask)] {
        var result: [(challenge: Challenge, task: ChallengeTask)] = []
        for challenge in challenges where challenge.status == .active {
            for task in challenge.tasks where task.status == .upcoming && task.dueAt > date {
                result.append((challenge: challenge, task: task))
            }
        }
        return result.sorted { $0.task.dueAt < $1.task.dueAt }
    }
}

public struct Challenge: Codable, Hashable, Identifiable, Sendable {
    public var id: String
    public var title: String
    public var status: ChallengeStatus
    /// Sample money: nothing was charged.
    public var demo: Bool
    public var dayNumber: Int
    public var totalDays: Int
    public var currency: String
    public var stakeCents: Int
    /// What the user still gets back if they finish.
    public var atStakeCents: Int
    public var forfeitedCents: Int
    public var charityName: String
    public var lifelinesLeft: Int
    public var streak: Int
    /// Today's tasks sorted by `dueAt`.
    public var tasks: [ChallengeTask]
    /// The soonest upcoming deadline, or `nil`.
    public var nextDeadline: NextDeadline?

    public init(
        id: String,
        title: String,
        status: ChallengeStatus,
        demo: Bool,
        dayNumber: Int,
        totalDays: Int,
        currency: String,
        stakeCents: Int,
        atStakeCents: Int,
        forfeitedCents: Int,
        charityName: String,
        lifelinesLeft: Int,
        streak: Int,
        tasks: [ChallengeTask],
        nextDeadline: NextDeadline?
    ) {
        self.id = id
        self.title = title
        self.status = status
        self.demo = demo
        self.dayNumber = dayNumber
        self.totalDays = totalDays
        self.currency = currency
        self.stakeCents = stakeCents
        self.atStakeCents = atStakeCents
        self.forfeitedCents = forfeitedCents
        self.charityName = charityName
        self.lifelinesLeft = lifelinesLeft
        self.streak = streak
        self.tasks = tasks
        self.nextDeadline = nextDeadline
    }

    private enum CodingKeys: String, CodingKey {
        case id, title, status, demo, dayNumber, totalDays, currency, stakeCents, atStakeCents,
             forfeitedCents, charityName, lifelinesLeft, streak, tasks, nextDeadline
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        id = try container.decode(String.self, forKey: .id)
        title = try container.decode(String.self, forKey: .title)
        status = try container.decodeIfPresent(ChallengeStatus.self, forKey: .status) ?? .unknown
        demo = try container.decodeIfPresent(Bool.self, forKey: .demo) ?? false
        dayNumber = try container.decodeIfPresent(Int.self, forKey: .dayNumber) ?? 0
        totalDays = try container.decodeIfPresent(Int.self, forKey: .totalDays) ?? 0
        currency = try container.decodeIfPresent(String.self, forKey: .currency) ?? "usd"
        stakeCents = try container.decodeIfPresent(Int.self, forKey: .stakeCents) ?? 0
        atStakeCents = try container.decodeIfPresent(Int.self, forKey: .atStakeCents) ?? stakeCents
        forfeitedCents = try container.decodeIfPresent(Int.self, forKey: .forfeitedCents) ?? 0
        charityName = try container.decodeIfPresent(String.self, forKey: .charityName) ?? ""
        lifelinesLeft = try container.decodeIfPresent(Int.self, forKey: .lifelinesLeft) ?? 0
        streak = try container.decodeIfPresent(Int.self, forKey: .streak) ?? 0
        tasks = try container.decodeIfPresent([ChallengeTask].self, forKey: .tasks) ?? []
        nextDeadline = try container.decodeIfPresent(NextDeadline.self, forKey: .nextDeadline)
    }

    /// "Day 5/30"
    public var dayLabel: String {
        "Day \(dayNumber)/\(totalDays)"
    }

    public var isPendingPayment: Bool {
        status == .pendingPayment
    }
}

public struct ChallengeTask: Codable, Hashable, Identifiable, Sendable {
    public var id: String
    public var kind: TaskKind
    public var title: String
    public var dueAt: Date
    /// Already formatted in the bet's timezone, e.g. "7:30 AM".
    public var dueLabel: String
    public var status: TaskStatus
    public var penaltyCents: Int
    /// `true` for `upcoming` and `overdue` tasks.
    public var canCheckIn: Bool

    public init(
        id: String,
        kind: TaskKind,
        title: String,
        dueAt: Date,
        dueLabel: String,
        status: TaskStatus,
        penaltyCents: Int,
        canCheckIn: Bool
    ) {
        self.id = id
        self.kind = kind
        self.title = title
        self.dueAt = dueAt
        self.dueLabel = dueLabel
        self.status = status
        self.penaltyCents = penaltyCents
        self.canCheckIn = canCheckIn
    }

    private enum CodingKeys: String, CodingKey {
        case id, kind, title, dueAt, dueLabel, status, penaltyCents, canCheckIn
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        id = try container.decode(String.self, forKey: .id)
        kind = try container.decodeIfPresent(TaskKind.self, forKey: .kind) ?? .unknown
        title = try container.decode(String.self, forKey: .title)
        dueAt = try container.decode(Date.self, forKey: .dueAt)
        dueLabel = try container.decodeIfPresent(String.self, forKey: .dueLabel) ?? ""
        status = try container.decodeIfPresent(TaskStatus.self, forKey: .status) ?? .unknown
        penaltyCents = try container.decodeIfPresent(Int.self, forKey: .penaltyCents) ?? 0
        canCheckIn = try container.decodeIfPresent(Bool.self, forKey: .canCheckIn) ?? false
    }

    /// A normal task the watch can check in with `POST /api/watch/checkin`.
    public var isCheckInTask: Bool {
        kind == .task && canCheckIn
    }

    /// A pending coach check-in, completed with `POST /api/watch/coach`.
    public var isCoachCheckIn: Bool {
        kind == .coach && canCheckIn
    }
}

public struct NextDeadline: Codable, Hashable, Sendable {
    public var taskId: String
    public var title: String
    public var dueAt: Date

    public init(taskId: String, title: String, dueAt: Date) {
        self.taskId = taskId
        self.title = title
        self.dueAt = dueAt
    }
}
