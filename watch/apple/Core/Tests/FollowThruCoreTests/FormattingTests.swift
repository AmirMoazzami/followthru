import XCTest
@testable import FollowThruCore

final class FormattingTests: XCTestCase {
    func testMoneyWholeDollarsHaveNoCents() {
        XCTAssertEqual(Money.format(cents: 9500), "$95")
        XCTAssertEqual(Money.format(cents: 10000), "$100")
        XCTAssertEqual(Money.format(cents: 0), "$0")
        XCTAssertEqual(Money.format(cents: 5000, currency: "usd"), "$50")
    }

    func testMoneyWithCents() {
        XCTAssertEqual(Money.format(cents: 9550), "$95.50")
        XCTAssertEqual(Money.format(cents: 9505), "$95.05")
        XCTAssertEqual(Money.format(cents: 5), "$0.05")
        XCTAssertEqual(Money.format(cents: 99), "$0.99")
    }

    func testMoneyGroupsThousandsAndHandlesSignAndCurrency() {
        XCTAssertEqual(Money.format(cents: 250_000), "$2,500")
        XCTAssertEqual(Money.format(cents: 123_456_789), "$1,234,567.89")
        XCTAssertEqual(Money.format(cents: 100_000_000), "$1,000,000")
        XCTAssertEqual(Money.format(cents: -500), "-$5")
        XCTAssertEqual(Money.format(cents: -1), "-$0.01")
        XCTAssertEqual(Money.format(cents: 5000, currency: "USD"), "$50")
        XCTAssertEqual(Money.format(cents: 5000, currency: "eur"), "€50")
        XCTAssertEqual(Money.format(cents: 5050, currency: "chf"), "CHF 50.50")
    }

    func testCountdownHoursAndMinutes() {
        XCTAssertEqual(Countdown.format(remaining: 2 * 3600 + 14 * 60), "2h 14m")
        XCTAssertEqual(Countdown.format(remaining: 2 * 3600 + 14 * 60 + 59), "2h 14m")
        XCTAssertEqual(Countdown.format(remaining: 3600), "1h 0m")
        XCTAssertEqual(Countdown.format(remaining: 23 * 3600 + 59 * 60), "23h 59m")
    }

    func testCountdownMinutesOnly() {
        XCTAssertEqual(Countdown.format(remaining: 14 * 60), "14m")
        XCTAssertEqual(Countdown.format(remaining: 14 * 60 + 30), "14m")
        XCTAssertEqual(Countdown.format(remaining: 60), "1m")
        XCTAssertEqual(Countdown.format(remaining: 59 * 60 + 59), "59m")
    }

    func testCountdownDueNow() {
        XCTAssertEqual(Countdown.format(remaining: 59), "Due now")
        XCTAssertEqual(Countdown.format(remaining: 0), "Due now")
        XCTAssertEqual(Countdown.format(remaining: -600), "Due now")
        XCTAssertEqual(Countdown.format(remaining: .nan), "Due now")
    }

    func testCountdownDays() {
        XCTAssertEqual(Countdown.format(remaining: 27 * 3600), "1d 3h")
        XCTAssertEqual(Countdown.format(remaining: 48 * 3600 + 59 * 60), "2d 0h")
        XCTAssertEqual(Countdown.format(remaining: .infinity), "Due now")
        XCTAssertEqual(Countdown.format(remaining: 1e300), "9999d 0h")
    }

    func testCountdownBetweenDates() {
        let now = Fixtures.date("2026-12-03T14:05:00Z")
        let deadline = Fixtures.date("2026-12-03T15:30:00Z")
        XCTAssertEqual(Countdown.format(until: deadline, now: now), "1h 25m")
        XCTAssertEqual(Countdown.format(until: now, now: deadline), "Due now")
    }

    func testPairingCodeGrouping() {
        XCTAssertEqual(PairingCode.grouped("482913"), "482 913")
        XCTAssertEqual(PairingCode.grouped("482 913"), "482 913")
        XCTAssertEqual(PairingCode.grouped("1234"), "123 4")
        XCTAssertEqual(PairingCode.grouped("123"), "123")
        XCTAssertEqual(PairingCode.grouped(""), "")
    }

    func testConfirmationCopyMatchesContract() {
        XCTAssertEqual(
            BetCopy.confirmation(stakeCents: 5000, days: 14, charityName: "American Cancer Society", platformFeePercent: 30),
            "Deposit $50 for 14 days. Quit or fail and it goes to American Cancer Society (70%) and FollowThru (30%)."
        )
        XCTAssertEqual(
            BetCopy.confirmation(stakeCents: 2550, days: 1, charityName: "Red Cross", platformFeePercent: 25),
            "Deposit $25.50 for 1 day. Quit or fail and it goes to Red Cross (75%) and FollowThru (25%)."
        )
        XCTAssertEqual(BetCopy.days(1), "1 day")
        XCTAssertEqual(BetCopy.days(14), "14 days")
    }

    func testPaymentNotes() {
        XCTAssertEqual(BetCopy.paymentNote(for: .demo), "Demo money: nothing is charged.")
        XCTAssertEqual(BetCopy.paymentNote(for: .savedCard), "Charges the card saved on your phone.")
        XCTAssertEqual(BetCopy.paymentNote(for: .phone), "You'll finish paying on your phone.")
    }
}
