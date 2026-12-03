import Foundation

/// JSON encoders/decoders configured for the watch API: ISO-8601 UTC dates such as
/// `2026-12-03T15:30:00.000Z`. Decoding also accepts dates without fractional seconds.
public enum FollowThruJSON {
    public static func makeDecoder() -> JSONDecoder {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .custom { decoder in
            let container = try decoder.singleValueContainer()
            let string = try container.decode(String.self)
            guard let date = ISO8601DateCoder.shared.date(from: string) else {
                throw DecodingError.dataCorruptedError(
                    in: container,
                    debugDescription: "Expected an ISO-8601 date, got \(string)"
                )
            }
            return date
        }
        return decoder
    }

    public static func makeEncoder() -> JSONEncoder {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .custom { date, encoder in
            var container = encoder.singleValueContainer()
            try container.encode(ISO8601DateCoder.shared.string(from: date))
        }
        encoder.outputFormatting = [.sortedKeys]
        return encoder
    }
}

/// Thread-safe ISO-8601 parsing/formatting shared by the JSON coders.
public final class ISO8601DateCoder: @unchecked Sendable {
    public static let shared = ISO8601DateCoder()

    private let lock = NSLock()
    private let fractional: ISO8601DateFormatter
    private let whole: ISO8601DateFormatter

    public init() {
        fractional = ISO8601DateFormatter()
        fractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        whole = ISO8601DateFormatter()
        whole.formatOptions = [.withInternetDateTime]
    }

    /// Parses `2026-12-03T15:30:00.000Z` or `2026-12-03T15:30:00Z`.
    public func date(from string: String) -> Date? {
        lock.lock()
        defer { lock.unlock() }
        let trimmed = string.trimmingCharacters(in: .whitespaces)
        return fractional.date(from: trimmed) ?? whole.date(from: trimmed)
    }

    /// Formats as `2026-12-03T15:30:00.000Z`.
    public func string(from date: Date) -> String {
        lock.lock()
        defer { lock.unlock() }
        return fractional.string(from: date)
    }
}
