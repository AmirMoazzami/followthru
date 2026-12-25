import Foundation

/// Money is integer cents on the wire. Shown as "$95" when whole and "$95.50" otherwise.
public enum Money {
    public static func format(cents: Int, currency: String = "usd") -> String {
        let magnitude = cents.magnitude
        let whole = magnitude / 100
        let fraction = magnitude % 100
        var text = symbol(for: currency) + grouped(whole)
        if fraction != 0 {
            text += fraction < 10 ? ".0\(fraction)" : ".\(fraction)"
        }
        return cents < 0 ? "-" + text : text
    }

    static func symbol(for currency: String) -> String {
        switch currency.lowercased() {
        case "usd", "": return "$"
        case "eur": return "€"
        case "gbp": return "£"
        default: return currency.uppercased() + " "
        }
    }

    /// 2500 -> "2,500"
    static func grouped(_ value: UInt) -> String {
        let digits = Array(String(value))
        var result = ""
        for (index, digit) in digits.enumerated() {
            if index > 0 && (digits.count - index) % 3 == 0 {
                result.append(",")
            }
            result.append(digit)
        }
        return result
    }
}

/// Time left until a deadline: "1d 3h", "2h 14m", "14m", or "Due now" under a minute (or past).
public enum Countdown {
    public static func format(until deadline: Date, now: Date = Date()) -> String {
        format(remaining: deadline.timeIntervalSince(now))
    }

    public static func format(remaining seconds: TimeInterval) -> String {
        guard seconds.isFinite, seconds >= 60 else {
            return "Due now"
        }
        let totalMinutes = Int(min(seconds, 9_999 * 86_400) / 60)
        let days = totalMinutes / (24 * 60)
        let hours = (totalMinutes % (24 * 60)) / 60
        let minutes = totalMinutes % 60
        if days > 0 {
            return "\(days)d \(hours)h"
        }
        if hours > 0 {
            return "\(hours)h \(minutes)m"
        }
        return "\(minutes)m"
    }
}

public enum PairingCode {
    /// "482913" -> "482 913"
    public static func grouped(_ code: String) -> String {
        let characters = Array(code.filter { !$0.isWhitespace })
        var groups: [String] = []
        var index = 0
        while index < characters.count {
            let end = min(index + 3, characters.count)
            groups.append(String(characters[index..<end]))
            index = end
        }
        return groups.joined(separator: " ")
    }
}

/// User-facing copy shared by the quick-bet flow.
public enum BetCopy {
    /// "Deposit $50 for 14 days. Quit or fail and it goes to American Cancer Society (70%) and FollowThru (30%)."
    public static func confirmation(
        stakeCents: Int,
        days: Int,
        charityName: String,
        platformFeePercent: Int,
        currency: String = "usd"
    ) -> String {
        let fee = min(max(platformFeePercent, 0), 100)
        let stake = Money.format(cents: stakeCents, currency: currency)
        let dayWord = days == 1 ? "day" : "days"
        return "Deposit \(stake) for \(days) \(dayWord). Quit or fail and it goes to \(charityName) (\(100 - fee)%) and FollowThru (\(fee)%)."
    }

    public static func paymentNote(for mode: PaymentMode) -> String {
        switch mode {
        case .demo: return "Demo money: nothing is charged."
        case .savedCard: return "Charges the card saved on your phone."
        case .phone: return "You'll finish paying on your phone."
        case .unknown: return "You may need to finish on your phone."
        }
    }

    /// "1 day" / "14 days"
    public static func days(_ count: Int) -> String {
        count == 1 ? "1 day" : "\(count) days"
    }
}
