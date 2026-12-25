import Foundation
import UserNotifications
#if os(watchOS)
import WatchKit
#endif
#if canImport(FollowThruCore)
import FollowThruCore
#endif

/// Session token in the watch keychain. The watch never stores a Google password.
enum WatchKeychain {
    private static let service = "com.advizion.followthru.watch"
    private static let tokenAccount = "token"
    private static let nameAccount = "name"

    static func save(token: String, name: String) {
        write(token, account: tokenAccount)
        write(name, account: nameAccount)
    }

    static func load() -> (token: String, name: String)? {
        guard let token = read(tokenAccount), !token.isEmpty else { return nil }
        return (token, read(nameAccount) ?? "")
    }

    static func clear() {
        delete(tokenAccount)
        delete(nameAccount)
    }

    private static func write(_ value: String, account: String) {
        delete(account)
        let data = Data(value.utf8)
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecValueData as String: data,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlock,
        ]
        SecItemAdd(query as CFDictionary, nil)
    }

    private static func read(_ account: String) -> String? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var item: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess,
              let data = item as? Data,
              let value = String(data: data, encoding: .utf8) else {
            return nil
        }
        return value
    }

    private static func delete(_ account: String) {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
        SecItemDelete(query as CFDictionary)
    }
}

enum WatchConfig {
    static var baseURL: URL {
        let raw = Bundle.main.object(forInfoDictionaryKey: "API_BASE_URL") as? String
        let trimmed = raw?.trimmingCharacters(in: .whitespacesAndNewlines).trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        if let trimmed, let url = URL(string: trimmed), url.scheme == "https" || url.scheme == "http" {
            return url
        }
        return URL(string: "https://followthru.advizion.ai")!
    }
}

@MainActor
final class WatchModel: ObservableObject {
    enum Route: Equatable {
        case loading
        case pairing
        case today
        case checkIn(challengeId: String, taskId: String)
        case coach(challengeId: String, taskId: String)
        case todo(id: String)
        case talk
        case bet
        case settings
    }

    enum BetStep: Equatable {
        case goal, days, stake, charity, confirm
    }

    @Published var route: Route = .loading
    @Published var pairingCode: String = ""
    @Published var pairingError: String?
    @Published var userName: String = ""
    @Published var today: TodayPayload?
    @Published var todayError: String?
    /// Nil until it loads, and with a server that has no day plan yet.
    @Published var day: WatchDay?
    @Published var busy = false
    @Published var banner: String?
    @Published var options: WatchOptions?
    @Published var template: BetTemplate?
    @Published var days: Int?
    @Published var stakeCents: Int?
    @Published var charity: Charity?
    @Published var startTomorrow = true

    private var client: APIClient
    private var pairingTask: Task<Void, Never>?
    private var taps: CheckInTaps?

    init() {
        client = APIClient(baseURL: WatchConfig.baseURL)
        let taps = CheckInTaps { [weak self] action, info in await self?.tapped(action, info: info) }
        self.taps = taps
        UNUserNotificationCenter.current().delegate = taps
        if let stored = WatchKeychain.load() {
            client = client.withToken(stored.token)
            userName = stored.name
            route = .today
            Task { await refresh() }
        } else {
            route = .pairing
            startPairing()
        }
    }

    func startPairing() {
        pairingTask?.cancel()
        pairingError = nil
        pairingCode = ""
        route = .pairing
        let poller = PairingPoller(client: client.withToken(nil), deviceName: "Apple Watch")
        pairingTask = Task {
            do {
                let result = try await poller.run { session in
                    await MainActor.run { self.pairingCode = PairingCode.grouped(session.code) }
                }
                WatchKeychain.save(token: result.token, name: result.user?.name ?? "")
                client = client.withToken(result.token)
                userName = result.user?.name ?? ""
                route = .today
                await refresh()
            } catch is CancellationError {
                return
            } catch {
                pairingError = (error as? LocalizedError)?.errorDescription ?? "Couldn't connect. Try again."
            }
        }
    }

    func refresh() async {
        todayError = nil
        do {
            let payload = try await client.today()
            today = payload
            if !payload.user.name.isEmpty { userName = payload.user.name }
            // Goals still show when the day can't load.
            if let next = try? await client.day() { day = next }
            scheduleCheckIns()
        } catch APIError.unauthorized {
            signOutLocally()
        } catch {
            todayError = (error as? LocalizedError)?.errorDescription ?? "Couldn't refresh."
        }
    }

    func startDay() async {
        await changeDay { try await $0.startDay() }
    }

    func act(_ act: DayAct) async {
        await changeDay { try await $0.act(act) }
    }

    func talk(_ text: String) async {
        guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        await changeDay { try await $0.talk(text) }
    }

    private func changeDay(_ change: (APIClient) async throws -> WatchDay) async {
        busy = true
        defer { busy = false }
        do {
            let next = try await change(client)
            day = next
            banner = next.message
            route = .today
            scheduleCheckIns()
        } catch APIError.unauthorized {
            signOutLocally()
        } catch {
            banner = (error as? LocalizedError)?.errorDescription
            route = .today
        }
    }

    func confirmCheckIn(challengeId: String, taskId: String) async {
        busy = true
        defer { busy = false }
        do {
            let response = try await client.checkIn(challengeId: challengeId, taskId: taskId)
            if let payload = response.today { today = payload }
            banner = response.result.message
            route = .today
        } catch APIError.unauthorized {
            signOutLocally()
        } catch {
            banner = (error as? LocalizedError)?.errorDescription
        }
    }

    func sendCoach(_ message: String) async {
        let trimmed = message.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        busy = true
        defer { busy = false }
        do {
            let response = try await client.coach(message: trimmed, checkin: true)
            if let payload = response.today { today = payload }
            banner = response.reply
            route = .today
        } catch APIError.unauthorized {
            signOutLocally()
        } catch {
            banner = (error as? LocalizedError)?.errorDescription
        }
    }

    func loadOptions() async {
        busy = true
        defer { busy = false }
        template = nil
        days = nil
        stakeCents = nil
        charity = nil
        startTomorrow = true
        do {
            options = try await client.options()
            charity = options?.charities.first
        } catch APIError.unauthorized {
            signOutLocally()
        } catch {
            banner = (error as? LocalizedError)?.errorDescription
        }
    }

    var betStep: BetStep {
        if template == nil { return .goal }
        if days == nil { return .days }
        if stakeCents == nil { return .stake }
        if charity == nil { return .charity }
        return .confirm
    }

    func placeBet() async {
        guard let template, let days, let stakeCents, let charity else { return }
        busy = true
        defer { busy = false }
        do {
            let response = try await client.quickBet(
                QuickBetRequest(
                    templateId: template.id,
                    days: days,
                    stakeCents: stakeCents,
                    charityId: charity.id,
                    startTomorrow: startTomorrow
                )
            )
            banner = response.message
            route = .today
            await refresh()
        } catch APIError.unauthorized {
            signOutLocally()
        } catch {
            banner = (error as? LocalizedError)?.errorDescription
        }
    }

    func unpair() async {
        busy = true
        defer { busy = false }
        do { try await client.unpair() } catch { /* drop the token locally either way */ }
        signOutLocally()
    }

    func signOutLocally() {
        WatchKeychain.clear()
        UNUserNotificationCenter.current().removeAllPendingNotificationRequests()
        client = APIClient(baseURL: WatchConfig.baseURL)
        today = nil
        day = nil
        route = .pairing
        startPairing()
    }

    func task(challengeId: String, taskId: String) -> (Challenge, ChallengeTask)? {
        guard let challenge = today?.challenges.first(where: { $0.id == challengeId }),
              let task = challenge.tasks.first(where: { $0.id == taskId }) else {
            return nil
        }
        return (challenge, task)
    }

    // MARK: Check-ins

    /// Sets every check-in the watch knows about, so they ring with the app closed and offline.
    private func scheduleCheckIns() {
        guard let day else { return }
        let center = UNUserNotificationCenter.current()
        center.requestAuthorization(options: [.alert, .sound]) { _, _ in }
        center.setNotificationCategories(Set(DayAction.sets.map { set in
            UNNotificationCategory(
                identifier: category(set),
                actions: set.map { UNNotificationAction(identifier: $0.rawValue, title: $0.label) },
                intentIdentifiers: []
            )
        }))
        center.removeAllPendingNotificationRequests()
        for checkIn in day.checkIns where checkIn.kind != "sync" {
            ring(center, checkIn)
        }
        if let wakeAt = day.wakeAt {
            // Keeps ringing until the day is started, which schedules everything again.
            for minutes in [0, 1, 2, 4, 7, 10] {
                let at = wakeAt.addingTimeInterval(Double(minutes) * 60)
                ring(center, id: "wake-\(minutes)", at: at, title: "Time to get up", body: "Tap to start your day.", actions: [.startDay], info: [:])
            }
        }
        // After a miss the server lays the day out again, so look then.
        #if os(watchOS)
        if let next = day.checkIns.first(where: { $0.at.timeIntervalSinceNow > 5 && ($0.kind == "sync" || $0.kind == "start") }) {
            WKApplication.shared().scheduleBackgroundRefresh(withPreferredDate: next.at.addingTimeInterval(5), userInfo: "check-ins" as NSString) { _ in }
        }
        #endif
    }

    /// Runs with the app closed, when the system gives the watch a moment.
    func backgroundRefresh() async {
        guard client.hasToken, let next = try? await client.day() else { return }
        let known = Set((day?.checkIns ?? []).map(\.id))
        day = next
        scheduleCheckIns()
        // Something that happened just now, such as a rearranged day, has no alarm of its own yet.
        for checkIn in next.checkIns where !known.contains(checkIn.id) && ["rebuilt", "news"].contains(checkIn.kind) && checkIn.at <= Date() {
            ring(.current(), checkIn, now: true)
        }
    }

    private func category(_ actions: [DayAction]) -> String {
        actions.map(\.rawValue).joined(separator: "-")
    }

    private func ring(_ center: UNUserNotificationCenter, _ checkIn: CheckIn, now: Bool = false) {
        let ids = ["todoId": checkIn.todoId, "challengeId": checkIn.challengeId, "taskId": checkIn.taskId, "rebuildId": checkIn.rebuildId]
        ring(
            center,
            id: checkIn.id,
            at: now ? Date().addingTimeInterval(6) : checkIn.at,
            title: checkIn.title,
            body: checkIn.body,
            actions: checkIn.actions.compactMap { DayAction(rawValue: $0.id) },
            info: ids.compactMapValues { $0 }
        )
    }

    private func ring(_ center: UNUserNotificationCenter, id: String, at: Date, title: String, body: String, actions: [DayAction], info: [String: String]) {
        let delay = at.timeIntervalSinceNow
        guard delay > 5 else { return }
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.sound = .default
        content.userInfo = info
        if !actions.isEmpty { content.categoryIdentifier = category(actions) }
        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: delay, repeats: false)
        center.add(UNNotificationRequest(identifier: id, content: content, trigger: trigger))
    }

    /// A button on a notification, or a tap on it.
    fileprivate func tapped(_ actionId: String, info: [String: String]) async {
        guard client.hasToken else { return }
        guard let action = DayAction(rawValue: actionId) else {
            await refresh()
            return
        }
        await act(DayAct(action: action, todoId: info["todoId"], challengeId: info["challengeId"], taskId: info["taskId"], rebuildId: info["rebuildId"]))
        // The goal list may have changed too.
        if info["challengeId"] != nil { await refresh() }
    }
}

/// Passes taps on notifications to the model. The system keeps only a weak reference, so the model holds it.
final class CheckInTaps: NSObject, UNUserNotificationCenterDelegate {
    private let onTap: @MainActor (String, [String: String]) async -> Void

    init(onTap: @escaping @MainActor (String, [String: String]) async -> Void) {
        self.onTap = onTap
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        let info = response.notification.request.content.userInfo as? [String: String] ?? [:]
        await onTap(response.actionIdentifier, info)
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        [.banner, .sound]
    }
}
