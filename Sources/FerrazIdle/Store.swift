import Foundation
import SwiftUI

enum GameSort: String, CaseIterable, Identifiable {
    case name = "Name"
    case mostHours = "Most hours"
    case leastHours = "Fewest hours"

    var id: String { rawValue }
}

@MainActor
final class Store: ObservableObject {
    static let maxGames = 32

    @Published var baseURLText: String
    @Published var token: String
    @Published var status: ServerStatus?
    @Published private(set) var statusReceivedAt = Date()
    @Published var games: [Game] = []
    @Published var selection: Set<Int> = []
    @Published var search = ""
    @Published var sort: GameSort = .name
    @Published var busy = false
    @Published var loadingGames = false
    @Published var errorMessage: String?

    private var pollTask: Task<Void, Never>?
    private var selectionSynced = false
    private var gamesLoaded = false

    init() {
        let defaults = UserDefaults.standard
        baseURLText = defaults.string(forKey: "baseURL") ?? ""
        token = Keychain.get("apiToken") ?? defaults.string(forKey: "apiTokenFallback") ?? ""
    }

    // MARK: Settings

    var client: APIClient? {
        let text = baseURLText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !token.isEmpty,
              let url = URL(string: text),
              url.scheme != nil,
              url.host != nil else { return nil }
        return APIClient(baseURL: url, token: token)
    }

    var isConfigured: Bool { client != nil }

    func saveSettings() {
        let defaults = UserDefaults.standard
        defaults.set(baseURLText.trimmingCharacters(in: .whitespacesAndNewlines), forKey: "baseURL")
        if Keychain.set(token, for: "apiToken") {
            defaults.removeObject(forKey: "apiTokenFallback")
        } else {
            defaults.set(token, forKey: "apiTokenFallback")
        }
    }

    func testConnection() async -> String {
        guard let client = client else { return "Enter the address and the token." }
        do {
            let s = try await client.status()
            return "Connected to the server. Steam: \(s.stateLabel)."
        } catch {
            return error.localizedDescription
        }
    }

    // MARK: Lifecycle

    func bootstrap() async {
        guard isConfigured else { return }
        startPolling()
        await loadGames(refresh: false)
    }

    func startPolling() {
        pollTask?.cancel()
        guard isConfigured else { return }
        pollTask = Task { [weak self] in
            while !Task.isCancelled {
                await self?.refreshStatus()
                try? await Task.sleep(nanoseconds: 5_000_000_000)
            }
        }
    }

    func stopPolling() {
        pollTask?.cancel()
        pollTask = nil
    }

    // MARK: Data

    func refreshStatus() async {
        guard let client = client else { return }
        do {
            let s = try await client.status()
            status = s
            statusReceivedAt = Date()
            if !selectionSynced {
                selection = Set(s.desired)
                selectionSynced = true
            }
            errorMessage = nil
            if s.state == "online" && !gamesLoaded && !loadingGames {
                await loadGames(refresh: false)
            }
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    func loadGames(refresh: Bool) async {
        guard let client = client else { return }
        loadingGames = true
        defer { loadingGames = false }
        do {
            games = try await client.games(refresh: refresh)
            gamesLoaded = true
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    var visibleGames: [Game] {
        let q = search.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        var list = q.isEmpty ? games : games.filter { $0.name.lowercased().contains(q) }
        switch sort {
        case .name:
            list.sort { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
        case .mostHours:
            list.sort { $0.minutes > $1.minutes }
        case .leastHours:
            list.sort { $0.minutes < $1.minutes }
        }
        return list
    }

    // MARK: Actions

    func toggle(_ appid: Int) {
        if selection.contains(appid) {
            selection.remove(appid)
        } else if selection.count >= Store.maxGames {
            errorMessage = "Steam allows at most \(Store.maxGames) games at once."
        } else {
            selection.insert(appid)
        }
    }

    /// Replaces the selection with the least played games. Does not start idling.
    func selectLeastPlayed() {
        let ordered = games.sorted {
            if $0.minutes != $1.minutes { return $0.minutes < $1.minutes }
            return $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending
        }
        selection = Set(ordered.prefix(Store.maxGames).map(\.appid))
        errorMessage = nil
    }

    func start() async {
        guard let client = client, !selection.isEmpty else { return }
        busy = true
        defer { busy = false }
        do {
            status = try await client.startIdle(appids: selection.sorted())
            statusReceivedAt = Date()
            errorMessage = nil
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    func stop() async {
        guard let client = client else { return }
        busy = true
        defer { busy = false }
        do {
            status = try await client.stopIdle()
            statusReceivedAt = Date()
            errorMessage = nil
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}
