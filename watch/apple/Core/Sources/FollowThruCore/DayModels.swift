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

    public init(started: Bool, message: String = "", wakeAt: Date? = nil, todos: [WatchTodo] = [], doneCount: Int = 0) {
        self.started = started
        self.message = message
        self.wakeAt = wakeAt
        self.todos = todos
        self.doneCount = doneCount
    }

    private enum CodingKeys: String, CodingKey {
        case started, message, wakeAt, todos, doneCount
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        started = try container.decodeIfPresent(Bool.self, forKey: .started) ?? true
        message = try container.decodeIfPresent(String.self, forKey: .message) ?? ""
        wakeAt = try container.decodeIfPresent(Date.self, forKey: .wakeAt)
        todos = try container.decodeIfPresent([WatchTodo].self, forKey: .todos) ?? []
        doneCount = try container.decodeIfPresent(Int.self, forKey: .doneCount) ?? 0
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

    public init(id: String, title: String, startAt: Date, endAt: Date, timeLabel: String, priority: Int) {
        self.id = id
        self.title = title
        self.startAt = startAt
        self.endAt = endAt
        self.timeLabel = timeLabel
        self.priority = priority
    }
}

public enum DayAnswer: String, Codable, Sendable {
    case done, more, later
}

public struct DayAnswerRequest: Codable, Hashable, Sendable {
    public var todoId: String
    public var answer: DayAnswer

    public init(todoId: String, answer: DayAnswer) {
        self.todoId = todoId
        self.answer = answer
    }
}

public struct DayTalkRequest: Codable, Hashable, Sendable {
    public var text: String

    public init(text: String) {
        self.text = String(text.trimmingCharacters(in: .whitespacesAndNewlines).prefix(500))
    }
}
