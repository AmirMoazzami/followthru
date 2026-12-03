import Foundation

// `GET /api/watch/options`: everything the quick-bet wizard needs.

public struct WatchOptions: Codable, Hashable, Sendable {
    public var templates: [BetTemplate]
    public var durations: [Int]
    public var stakesCents: [Int]
    /// The first charity is the default.
    public var charities: [Charity]
    public var currency: String
    public var platformFeePercent: Int
    public var paymentMode: PaymentMode

    public init(
        templates: [BetTemplate],
        durations: [Int],
        stakesCents: [Int],
        charities: [Charity],
        currency: String,
        platformFeePercent: Int,
        paymentMode: PaymentMode
    ) {
        self.templates = templates
        self.durations = durations
        self.stakesCents = stakesCents
        self.charities = charities
        self.currency = currency
        self.platformFeePercent = platformFeePercent
        self.paymentMode = paymentMode
    }

    private enum CodingKeys: String, CodingKey {
        case templates, durations, stakesCents, charities, currency, platformFeePercent, paymentMode
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        templates = try container.decodeIfPresent([BetTemplate].self, forKey: .templates) ?? []
        durations = try container.decodeIfPresent([Int].self, forKey: .durations) ?? []
        stakesCents = try container.decodeIfPresent([Int].self, forKey: .stakesCents) ?? []
        charities = try container.decodeIfPresent([Charity].self, forKey: .charities) ?? []
        currency = try container.decodeIfPresent(String.self, forKey: .currency) ?? "usd"
        platformFeePercent = try container.decodeIfPresent(Int.self, forKey: .platformFeePercent) ?? 30
        paymentMode = try container.decodeIfPresent(PaymentMode.self, forKey: .paymentMode) ?? .unknown
    }

    public var defaultCharity: Charity? {
        charities.first
    }

    /// The share that goes to charity when a bet is lost (70 when the platform fee is 30).
    public var charityPercent: Int {
        max(0, 100 - platformFeePercent)
    }
}

public struct BetTemplate: Codable, Hashable, Identifiable, Sendable {
    public var id: String
    public var title: String
    public var tasks: [TemplateTask]

    public init(id: String, title: String, tasks: [TemplateTask]) {
        self.id = id
        self.title = title
        self.tasks = tasks
    }

    private enum CodingKeys: String, CodingKey {
        case id, title, tasks
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        id = try container.decode(String.self, forKey: .id)
        title = try container.decode(String.self, forKey: .title)
        tasks = try container.decodeIfPresent([TemplateTask].self, forKey: .tasks) ?? []
    }
}

public struct TemplateTask: Codable, Hashable, Sendable {
    public var title: String
    public var dueLabel: String

    public init(title: String, dueLabel: String) {
        self.title = title
        self.dueLabel = dueLabel
    }

    private enum CodingKeys: String, CodingKey {
        case title, dueLabel
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        title = try container.decode(String.self, forKey: .title)
        dueLabel = try container.decodeIfPresent(String.self, forKey: .dueLabel) ?? ""
    }
}

public struct Charity: Codable, Hashable, Identifiable, Sendable {
    public var id: String
    public var name: String
    public var cause: String

    public init(id: String, name: String, cause: String) {
        self.id = id
        self.name = name
        self.cause = cause
    }

    private enum CodingKeys: String, CodingKey {
        case id, name, cause
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        id = try container.decode(String.self, forKey: .id)
        name = try container.decode(String.self, forKey: .name)
        cause = try container.decodeIfPresent(String.self, forKey: .cause) ?? ""
    }
}
