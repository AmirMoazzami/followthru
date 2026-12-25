import SwiftUI

@main
struct FollowThruWatchApp: App {
    @StateObject private var model = WatchModel()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(model)
        }
        #if os(watchOS)
        .backgroundTask(.appRefresh("check-ins")) { await model.backgroundRefresh() }
        #endif
    }
}

struct RootView: View {
    @EnvironmentObject private var model: WatchModel

    var body: some View {
        Group {
            switch model.route {
            case .loading:
                ProgressView("Loading…")
            case .pairing:
                PairingView()
            case .today:
                TodayView()
            case .checkIn(let challengeId, let taskId):
                CheckInView(challengeId: challengeId, taskId: taskId)
            case .coach(let challengeId, let taskId):
                CoachView(challengeId: challengeId, taskId: taskId)
            case .todo(let id):
                TodoView(id: id)
            case .talk:
                TalkView()
            case .bet:
                QuickBetView()
            case .settings:
                SettingsView()
            }
        }
        .background(Color(red: 0.04, green: 0.04, blue: 0.043))
    }
}
