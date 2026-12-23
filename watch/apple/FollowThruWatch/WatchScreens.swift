import SwiftUI

private let volt = Color(red: 0.776, green: 0.945, blue: 0.208)
private let muted = Color(red: 0.604, green: 0.604, blue: 0.635)
private let warning = Color(red: 0.984, green: 0.749, blue: 0.141)
private let danger = Color(red: 0.973, green: 0.443, blue: 0.443)
private let success = Color(red: 0.204, green: 0.827, blue: 0.600)

struct PairingView: View {
    @EnvironmentObject private var model: WatchModel

    var body: some View {
        ScrollView {
            VStack(spacing: 8) {
                Text("Connect your watch")
                    .font(.headline)
                if model.pairingCode.isEmpty {
                    ProgressView("Getting a code…")
                } else {
                    Text(model.pairingCode)
                        .font(.system(size: 28, weight: .bold, design: .rounded))
                        .foregroundStyle(volt)
                    Text("On your phone: FollowThru → Settings → Connect a watch")
                        .font(.caption2)
                        .foregroundStyle(muted)
                        .multilineTextAlignment(.center)
                    Text("Waiting for your phone…")
                        .font(.caption2)
                }
                if let error = model.pairingError {
                    Text(error).font(.caption2).foregroundStyle(danger)
                    Button("Retry") { model.startPairing() }
                }
            }
            .padding()
        }
    }
}

struct TodayView: View {
    @EnvironmentObject private var model: WatchModel

    var body: some View {
        List {
            if let error = model.todayError {
                Text(error).foregroundStyle(warning)
            }
            if let banner = model.banner {
                Text(banner).font(.caption2).foregroundStyle(volt)
            }
            if let day = model.day, !day.started {
                Button("Start my day") { Task { await model.startDay() } }
                    .foregroundStyle(volt)
                    .disabled(model.busy)
            }
            if model.today?.challenges.isEmpty != false && model.today != nil {
                Text("No active goal").font(.headline)
                Text("Put money on a goal and follow through.")
                    .font(.caption2)
                    .foregroundStyle(muted)
            }
            // The most money first, and goals before to-dos.
            ForEach((model.today?.challenges ?? []).sorted { $0.atStakeCents > $1.atStakeCents }) { challenge in
                Section {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(challenge.title).font(.headline)
                        if challenge.status == .pendingPayment {
                            Text(Money.format(cents: challenge.stakeCents, currency: challenge.currency))
                                .foregroundStyle(volt)
                            Text("Finish payment on your phone")
                                .font(.caption2)
                                .foregroundStyle(warning)
                        } else {
                            Text(Money.format(cents: challenge.atStakeCents, currency: challenge.currency))
                                .foregroundStyle(volt)
                            Text("Day \(challenge.dayNumber)/\(challenge.totalDays) · \(challenge.lifelinesLeft) lifelines")
                                .font(.caption2)
                                .foregroundStyle(muted)
                            if challenge.demo {
                                Text("Demo").font(.caption2).foregroundStyle(volt)
                            }
                        }
                    }
                    if challenge.status == .active {
                        ForEach(challenge.tasks) { task in
                            Button {
                                if task.kind == .coach {
                                    model.route = .coach(challengeId: challenge.id, taskId: task.id)
                                } else if task.canCheckIn {
                                    model.route = .checkIn(challengeId: challenge.id, taskId: task.id)
                                }
                            } label: {
                                VStack(alignment: .leading) {
                                    Text(task.title)
                                    Text(taskLine(task, currency: challenge.currency))
                                        .font(.caption2)
                                        .foregroundStyle(statusColor(task.status))
                                }
                            }
                            .disabled(!task.canCheckIn)
                        }
                    }
                }
            }
            if let day = model.day {
                ForEach(day.todos) { todo in
                    Button { model.route = .todo(id: todo.id) } label: {
                        VStack(alignment: .leading) {
                            Text(todo.title)
                            Text(todo.timeLabel).font(.caption2).foregroundStyle(todo.priority == 1 ? warning : muted)
                        }
                    }
                }
                Button("Tell FollowThru") { model.route = .talk }
            }
            Button("New goal") {
                model.route = .bet
                Task { await model.loadOptions() }
            }
            Button("Settings") { model.route = .settings }
        }
        .navigationTitle("Today")
        .refreshable { await model.refresh() }
    }

    private func taskLine(_ task: ChallengeTask, currency: String) -> String {
        switch task.status {
        case .upcoming: return "Due \(task.dueLabel)"
        case .done: return "Done"
        case .late: return task.penaltyCents > 0 ? "Late · −\(Money.format(cents: task.penaltyCents, currency: currency))" : "Late"
        case .overdue: return "Overdue"
        case .missed: return "Missed"
        case .excused: return "Excused"
        case .unknown: return task.dueLabel
        }
    }

    private func statusColor(_ status: TaskStatus) -> Color {
        switch status {
        case .upcoming: return volt
        case .done: return success
        case .late, .overdue: return warning
        case .missed: return danger
        case .excused, .unknown: return muted
        }
    }
}

struct TodoView: View {
    @EnvironmentObject private var model: WatchModel
    let id: String

    var body: some View {
        let todo = model.day?.todos.first { $0.id == id }
        // Until it is started or over, the question is whether to begin.
        let waiting = todo.map { $0.onIt != true && $0.endAt > Date() } ?? false
        List {
            Text(todo?.title ?? "This one is no longer on today's list.").font(.headline)
            if todo != nil {
                ForEach(waiting ? [DayAction.onIt, .snooze, .done, .later] : [.done, .more, .later], id: \.self) { action in
                    Button(action.label) { Task { await model.act(DayAct(action: action, todoId: id)) } }
                }
            }
            Button("Back") { model.route = .today }
        }
        .disabled(model.busy)
        .navigationTitle(waiting ? "Are you on it?" : "Did you do it?")
    }
}

struct TalkView: View {
    @EnvironmentObject private var model: WatchModel
    @State private var said = ""

    var body: some View {
        List {
            // Tapping the field opens dictation.
            TextField("What changed?", text: $said)
            Button("Do it") { Task { await model.talk(said) } }
                .disabled(said.trimmingCharacters(in: .whitespaces).isEmpty)
            Button("Back") { model.route = .today }
        }
        .disabled(model.busy)
        .navigationTitle("Tell FollowThru")
    }
}

struct CheckInView: View {
    @EnvironmentObject private var model: WatchModel
    let challengeId: String
    let taskId: String

    var body: some View {
        ScrollView {
            VStack(spacing: 8) {
                Text("Did you really do it?").font(.headline)
                if let found = model.task(challengeId: challengeId, taskId: taskId) {
                    Text(found.1.title)
                    if found.1.status == .overdue {
                        Text("The late penalty was already taken. Check in before midnight to avoid a strike.")
                            .font(.caption2)
                            .foregroundStyle(warning)
                    }
                    Button("Confirm") {
                        Task { await model.confirmCheckIn(challengeId: challengeId, taskId: taskId) }
                    }
                    .disabled(model.busy)
                } else {
                    Text("This task is no longer on today's list.")
                        .font(.caption2)
                }
                Button("Back") { model.route = .today }
            }
            .padding()
        }
    }
}

struct CoachView: View {
    @EnvironmentObject private var model: WatchModel
    let challengeId: String
    let taskId: String
    @State private var spoken = ""

    private let replies = ["Did it. Felt good.", "Did it, but it was hard.", "Struggled today."]

    var body: some View {
        List {
            Text(model.task(challengeId: challengeId, taskId: taskId)?.1.title ?? "Tell your coach how today went.")
                .font(.caption)
            TextField("How did today go?", text: $spoken)
            Button("Send") {
                Task { await model.sendCoach(spoken) }
            }
            .disabled(model.busy || spoken.trimmingCharacters(in: .whitespaces).isEmpty)
            ForEach(replies, id: \.self) { reply in
                Button(reply) { Task { await model.sendCoach(reply) } }
                    .disabled(model.busy)
            }
            Button("Back") { model.route = .today }
        }
        .navigationTitle("Coach")
    }
}

struct QuickBetView: View {
    @EnvironmentObject private var model: WatchModel

    var body: some View {
        List {
            if model.busy && model.options == nil {
                ProgressView("Loading options…")
            } else if let options = model.options {
                switch model.betStep {
                case .goal:
                    Text("Pick a goal").font(.headline)
                    ForEach(options.templates) { template in
                        Button(template.title) { model.template = template }
                    }
                case .days:
                    Text("How many days?").font(.headline)
                    ForEach(options.durations, id: \.self) { days in
                        Button(BetCopy.days(days)) { model.days = days }
                    }
                case .stake:
                    Text("How much?").font(.headline)
                    ForEach(options.stakesCents, id: \.self) { stake in
                        Button(Money.format(cents: stake, currency: options.currency)) { model.stakeCents = stake }
                    }
                case .charity:
                    Text("If you fail, it goes to").font(.headline)
                    ForEach(options.charities) { charity in
                        Button(charity.name) { model.charity = charity }
                    }
                case .confirm:
                    if let template = model.template, let days = model.days, let stake = model.stakeCents, let charity = model.charity {
                        Text(template.title).font(.headline)
                        Text(BetCopy.confirmation(
                            stakeCents: stake,
                            days: days,
                            charityName: charity.name,
                            platformFeePercent: options.platformFeePercent,
                            currency: options.currency
                        ))
                        .font(.caption2)
                        Button(model.startTomorrow ? "Start tomorrow" : "First day is today") {
                            model.startTomorrow.toggle()
                        }
                        Text(BetCopy.paymentNote(for: options.paymentMode))
                            .font(.caption2)
                            .foregroundStyle(options.paymentMode == .demo ? warning : muted)
                        Button("Make deposit") { Task { await model.placeBet() } }
                            .disabled(model.busy)
                    }
                }
            }
            Button("Back") { model.route = .today }
        }
        .navigationTitle("New goal")
    }
}

struct SettingsView: View {
    @EnvironmentObject private var model: WatchModel
    @State private var confirming = false

    var body: some View {
        List {
            Text("Signed in as").font(.caption2).foregroundStyle(muted)
            Text(model.userName.isEmpty ? "FollowThru user" : model.userName)
            Text(WatchConfig.baseURL.absoluteString)
                .font(.caption2)
                .foregroundStyle(muted)
            if confirming {
                Text("You'll need a new code from your phone to connect again.")
                    .font(.caption2)
                Button("Unpair this watch?") { Task { await model.unpair() } }
                    .disabled(model.busy)
            } else {
                Button("Unpair watch") { confirming = true }
            }
            Button("Back") { model.route = .today }
        }
        .navigationTitle("Settings")
    }
}
