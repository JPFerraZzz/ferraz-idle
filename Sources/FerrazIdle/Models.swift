import Foundation

struct ServerStatus: Codable, Equatable {
    var state: String
    var steamId: String?
    var persona: String?
    var desired: [Int]
    var active: Bool
    var blockedBy: Int
    var lastError: String?
    var gameSeconds: Int
    // Optional so the app still works with a server that has no breaks.
    var resting: Bool?
    var pauseEndsAt: Int?

    var stateLabel: String {
        switch state {
        case "online": return "online"
        case "connecting": return "connecting"
        case "needs-login": return "server needs login"
        default: return "error"
        }
    }
}

struct Game: Codable, Identifiable, Hashable {
    var appid: Int
    var name: String
    var minutes: Int
    var icon: String?

    var id: Int { appid }

    var hoursText: String {
        String(format: "%.1f h", Double(minutes) / 60.0)
    }
}

struct GamesResponse: Codable {
    var games: [Game]
}

struct ErrorBody: Codable {
    var error: String
}
