import SwiftUI

struct RootView: View {
    @EnvironmentObject var store: Store
    @Environment(\.scenePhase) private var scenePhase
    @State private var showSettings = false

    var body: some View {
        NavigationStack {
            Group {
                if store.isConfigured {
                    GamesView()
                } else {
                    WelcomeView { showSettings = true }
                }
            }
            .navigationTitle("Ferraz Idle")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        showSettings = true
                    } label: {
                        Image(systemName: "gearshape")
                    }
                }
            }
        }
        .sheet(isPresented: $showSettings) {
            SettingsView()
                .environmentObject(store)
        }
        .task { await store.bootstrap() }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active {
                store.startPolling()
            } else {
                store.stopPolling()
            }
        }
    }
}

struct WelcomeView: View {
    let openSettings: () -> Void

    var body: some View {
        VStack(spacing: 16) {
            Image(systemName: "gamecontroller")
                .font(.system(size: 48))
                .foregroundStyle(.secondary)
            Text("Not connected to a server yet")
                .font(.title3.bold())
            Text("Enter your Ferraz Idle server address and API token.")
                .multilineTextAlignment(.center)
                .foregroundStyle(.secondary)
            Button("Open settings", action: openSettings)
                .buttonStyle(.borderedProminent)
        }
        .padding(32)
    }
}
