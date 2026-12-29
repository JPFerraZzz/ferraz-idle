import SwiftUI

struct StatusCard: View {
    @EnvironmentObject var store: Store

    private var dotColor: Color {
        guard let s = store.status else { return .gray }
        switch s.state {
        case "online":
            if s.active { return .green }
            return s.desired.isEmpty ? .gray : .orange
        case "connecting":
            return .orange
        default:
            return .red
        }
    }

    private var title: String {
        guard let s = store.status else { return "Can't reach the server" }
        switch s.state {
        case "online":
            if s.active { return "Idling \(s.desired.count) games" }
            return s.desired.isEmpty ? "Connected, nothing idling" : "Idling paused"
        case "connecting":
            return "Connecting to Steam"
        case "needs-login":
            return "Log in on the server"
        default:
            return "Server error"
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Circle()
                    .fill(dotColor)
                    .frame(width: 10, height: 10)
                Text(title)
                    .font(.headline)
                Spacer()
                if let persona = store.status?.persona {
                    Text(persona)
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
            }

            if let s = store.status {
                if s.blockedBy != 0 {
                    Text("Playing on another device (app \(s.blockedBy)). Idling resumes when you quit the game.")
                        .font(.footnote)
                        .foregroundStyle(.orange)
                }

                if s.resting == true, let end = s.pauseEndsAt {
                    Text("Automatic break until \(Date(timeIntervalSince1970: TimeInterval(end)).formatted(date: .omitted, time: .shortened)).")
                        .font(.footnote)
                        .foregroundStyle(.orange)
                }

                if s.gameSeconds > 0 || s.active {
                    TimelineView(.periodic(from: .now, by: 1)) { context in
                        Text(estimate(for: s, at: context.date))
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                    }
                }

                if let err = s.lastError, s.state != "online" {
                    Text(err)
                        .font(.footnote)
                        .foregroundStyle(.red)
                }
            }

            if let msg = store.errorMessage {
                Text(msg)
                    .font(.footnote)
                    .foregroundStyle(.red)
            }
        }
        .padding(.vertical, 4)
    }

    private func estimate(for s: ServerStatus, at date: Date) -> String {
        var seconds = Double(s.gameSeconds)
        if s.active {
            seconds += date.timeIntervalSince(store.statusReceivedAt) * Double(s.desired.count)
        }
        return String(format: "≈ %.1f h added since the server started (estimate)", seconds / 3600.0)
    }
}
