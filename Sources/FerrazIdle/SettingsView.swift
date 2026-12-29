import SwiftUI

struct SettingsView: View {
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) private var dismiss
    @State private var testResult: String?
    @State private var testing = false

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("http://100.x.y.z:8787", text: $store.baseURLText)
                        .keyboardType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    SecureField("API token", text: $store.token)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                } header: {
                    Text("Server")
                } footer: {
                    Text("Use the server's IP (Tailscale or local network). Public hostnames need HTTPS.")
                }

                Section {
                    Button {
                        Task { await runTest() }
                    } label: {
                        HStack {
                            Text("Save and test")
                            if testing {
                                Spacer()
                                ProgressView()
                            }
                        }
                    }
                    if let result = testResult {
                        Text(result)
                            .font(.footnote)
                    }
                }
            }
            .navigationTitle("Settings")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Close") { dismiss() }
                }
            }
        }
        .onDisappear { store.saveSettings() }
    }

    private func runTest() async {
        testing = true
        defer { testing = false }
        store.saveSettings()
        testResult = await store.testConnection()
        if store.isConfigured {
            store.startPolling()
            await store.loadGames(refresh: true)
        }
    }
}
