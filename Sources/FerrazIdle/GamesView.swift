import SwiftUI

struct GamesView: View {
    @EnvironmentObject var store: Store

    var body: some View {
        List {
            Section {
                StatusCard()
            }

            Section {
                Button("Pick the \(Store.maxGames) least played") {
                    store.selectLeastPlayed()
                }
                .disabled(store.games.isEmpty)
            }

            Section {
                ForEach(store.visibleGames) { game in
                    Button {
                        store.toggle(game.appid)
                    } label: {
                        GameRow(game: game, selected: store.selection.contains(game.appid))
                    }
                    .buttonStyle(.plain)
                }
            } header: {
                HStack {
                    Text("\(store.selection.count)/\(Store.maxGames) selected")
                    Spacer()
                    if !store.selection.isEmpty {
                        Button("Clear") { store.selection = [] }
                            .font(.footnote)
                    }
                }
            }
        }
        .listStyle(.insetGrouped)
        .searchable(text: $store.search, prompt: "Search games")
        .refreshable {
            await store.loadGames(refresh: true)
            await store.refreshStatus()
        }
        .overlay {
            if store.loadingGames && store.games.isEmpty {
                ProgressView()
            }
        }
        .toolbar {
            ToolbarItem(placement: .topBarLeading) {
                Menu {
                    Picker("Sort", selection: $store.sort) {
                        ForEach(GameSort.allCases) { option in
                            Text(option.rawValue).tag(option)
                        }
                    }
                } label: {
                    Image(systemName: "arrow.up.arrow.down")
                }
            }
        }
        .safeAreaInset(edge: .bottom) {
            ActionBar()
        }
    }
}

struct GameRow: View {
    let game: Game
    let selected: Bool

    var body: some View {
        HStack(spacing: 12) {
            AsyncImage(url: game.icon.flatMap { URL(string: $0) }) { image in
                image.resizable().scaledToFit()
            } placeholder: {
                Image(systemName: "gamecontroller")
                    .foregroundStyle(.secondary)
            }
            .frame(width: 32, height: 32)
            .clipShape(RoundedRectangle(cornerRadius: 6))

            VStack(alignment: .leading, spacing: 2) {
                Text(game.name)
                    .lineLimit(1)
                Text(game.hoursText)
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }

            Spacer()

            Image(systemName: selected ? "checkmark.circle.fill" : "circle")
                .foregroundStyle(selected ? Color.accentColor : Color.secondary)
        }
        .contentShape(Rectangle())
    }
}

struct ActionBar: View {
    @EnvironmentObject var store: Store

    private var hasActiveRequest: Bool {
        !(store.status?.desired.isEmpty ?? true)
    }

    var body: some View {
        HStack(spacing: 12) {
            Button {
                Task { await store.start() }
            } label: {
                Text(store.selection.isEmpty ? "Pick games" : "Idle \(store.selection.count) games")
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .disabled(store.selection.isEmpty || store.busy)

            if hasActiveRequest {
                Button(role: .destructive) {
                    Task { await store.stop() }
                } label: {
                    Text("Stop")
                }
                .buttonStyle(.bordered)
                .disabled(store.busy)
            }
        }
        .padding()
        .background(.bar)
    }
}
