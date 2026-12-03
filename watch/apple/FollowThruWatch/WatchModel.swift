import Foundation
import UserNotifications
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
        return URL(string: "https://followthru.example.com")!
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

    init() {
        client = APIClient(baseURL: WatchConfig.baseURL)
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
            scheduleAlarms(payload)
        } catch APIError.unauthorized {
            signOutLocally()
        } catch {
            todayError = (error as? LocalizedError)?.errorDescription ?? "Couldn't refresh."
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
        client = APIClient(baseURL: WatchConfig.baseURL)
        today = nil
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

    private func scheduleAlarms(_ payload: TodayPayload) {
        let center = UNUserNotificationCenter.current()
        center.requestAuthorization(options: [.alert, .sound]) { _, _ in }
        center.removeAllPendingNotificationRequests()
        let now = Date()
        let upcoming = payload.upcomingTasks(after: now).prefix(12)
        for (index, item) in upcoming.enumerated() {
            let fire = item.task.dueAt.addingTimeInterval(-30 * 60)
            let delay = fire.timeIntervalSince(now)
            guard delay > 5 else { continue }
            let content = UNMutableNotificationContent()
            content.title = item.task.title
            content.body = item.challenge.title
            content.sound = .default
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: delay, repeats: false)
            let request = UNNotificationRequest(identifier: "deadline-\(index)", content: content, trigger: trigger)
            center.add(request)
        }
    }
}
