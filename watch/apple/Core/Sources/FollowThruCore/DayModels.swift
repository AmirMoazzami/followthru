import Foundation

// Models for /api/watch/day (docs/watch-day-api.md): today's to-dos, starting the day,
// answering "did you do it?" and talking to change the plan.

public struct WatchDay: Codable, Hashable, Sendable {
    public var started: Bool
    /// What just changed, in words. Empty on a plain refresh.
    public var message: String
    /// The next wake-up alarm, or nil when it is off.
    public var wakeAt: Date?
    public var todos: [WatchTodo]
    public var doneCount: Int
    /// What to ask or say, and when, in order.
    public var checkIns: [CheckIn]

    public init(started: Bool, message: String = "", wakeAt: Date? = nil, todos: [WatchTodo] = [], doneCount: Int = 0, checkIns: [CheckIn] = []) {
        self.started = started
        self.message = message
        self.wakeAt = wakeAt
        self.todos = todos
        self.doneCount = doneCount
        self.checkIns = checkIns
    }

    private enum CodingKeys: String, CodingKey {
        case started, message, wakeAt, todos, doneCount, checkIns
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        started = try container.decodeIfPresent(Bool.self, forKey: .started) ?? true
        message = try container.decodeIfPresent(String.self, forKey: .message) ?? ""
        wakeAt = try container.decodeIfPresent(Date.self, forKey: .wakeAt)
        todos = try container.decodeIfPresent([WatchTodo].self, forKey: .todos) ?? []
        doneCount = try container.decodeIfPresent(Int.self, forKey: .doneCount) ?? 0
        checkIns = try container.decodeIfPresent([CheckIn].self, forKey: .checkIns) ?? []
    }
}

public struct WatchTodo: Codable, Hashable, Identifiable, Sendable {
    public var id: String
    public var title: String
    public var startAt: Date
    public var endAt: Date
    /// "9:00 AM - 10:00 AM" in the user's own time zone.
    public var timeLabel: String
    /// 1 is the most important, 3 the least.
    public var priority: Int
    /// The user said they were on it.
    public var onIt: Bool?

    public init(id: String, title: String, startAt: Date, endAt: Date, timeLabel: String, priority: Int, onIt: Bool? = nil) {
        self.id = id
        self.title = title
        self.startAt = startAt
        self.endAt = endAt
        self.timeLabel = timeLabel
        self.priority = priority
        self.onIt = onIt
    }
}

/// One question or message for a certain moment. Its id changes whenever the moment does.
public struct CheckIn: Codable, Hashable, Identifiable, Sendable {
    public var id: String
    public var at: Date
    /// "sync" shows nothing: the day may look different after that moment.
    public var kind: String
    public var title: String
    public var body: String
    public var actions: [CheckInButton]
    public var todoId: String?
    public var challengeId: String?
    public var taskId: String?
    public var rebuildId: String?
}

public struct CheckInButton: Codable, Hashable, Sendable {
    public var id: String
    public var label: String
}

public enum DayAction: String, Codable, CaseIterable, Sendable {
    case onIt = "on_it", done, more, snooze, later, keep, startDay = "start_day"

    public var label: String {
        switch self {
        case .onIt: return "I'm on it"
        case .done: return "Did it"
        case .more: return "15 more min"
        case .snooze: return "Snooze"
        case .later: return "Can't now"
        case .keep: return "Keep my times"
        case .startDay: return "Start my day"
        }
    }

    /// Every set of buttons a check-in can have. The system wants to know them ahead of time.
    /// The same as CHECK_IN_BUTTONS in src/lib/check-in-buttons.ts.
    public static let sets: [[DayAction]] = [
        [.later, .done], [.onIt, .snooze, .later], [.done, .more, .later], [.done, .snooze], [.snooze], [.keep], [.startDay],
    ]
}

/// One tap on a check-in, for POST /api/watch/day/act.
public struct DayAct: Codable, Hashable, Sendable {
    public var action: DayAction
    public var todoId: String?
    public var challengeId: String?
    public var taskId: String?
    public var rebuildId: String?

    public init(action: DayAction, todoId: String? = nil, challengeId: String? = nil, taskId: String? = nil, rebuildId: String? = nil) {
        self.action = action
        self.todoId = todoId
        self.challengeId = challengeId
        self.taskId = taskId
        self.rebuildId = rebuildId
    }
}

public struct DayTalkRequest: Codable, Hashable, Sendable {
    public var text: String

    public init(text: String) {
        self.text = String(text.trimmingCharacters(in: .whitespacesAndNewlines).prefix(500))
    }
}
