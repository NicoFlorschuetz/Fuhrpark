import SwiftUI

/// A snapshot belongs to exactly one selection and one session. Older responses cannot replace it.
@MainActor @Observable
final class ReliableSnapshot {
    private(set) var selection = ""
    private(set) var value = Record()
    private(set) var updatedAt: Date?
    private(set) var loading = false
    private(set) var error = ""
    private var revision = 0

    func matches(_ key: String) -> Bool { selection == key && updatedAt != nil }

    func load(key: String, fetch: () async throws -> Record) async {
        revision += 1
        let request = revision
        if key != selection {
            selection = key
            value = Record()
            updatedAt = nil
        }
        loading = true
        error = ""
        defer { if request == revision { loading = false } }
        do {
            let result = try await fetch()
            guard request == revision, key == selection, !Task.isCancelled else { return }
            value = result
            updatedAt = Date()
        } catch is CancellationError {
        } catch {
            guard request == revision, key == selection, !Task.isCancelled else { return }
            self.error = "Aktueller Stand nicht verfügbar"
        }
    }

    func clear() {
        revision += 1
        selection = ""
        value = Record()
        updatedAt = nil
        loading = false
        error = ""
    }
}

struct RefreshStatus: View {
    let loading: Bool
    let updatedAt: Date?
    let error: String
    let retry: () async -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if loading { ProgressView("Wird aktualisiert …").font(.caption) }
            if let updatedAt {
                Text("Stand: " + updatedAt.formatted(date: .abbreviated, time: .shortened))
                    .font(.caption).foregroundStyle(.secondary)
            }
            if !error.isEmpty {
                Label("Aktueller Stand nicht verfügbar", systemImage: "wifi.exclamationmark")
                    .font(.subheadline).foregroundStyle(FleetTheme.amber)
                Button("Wiederholen") { Task { await retry() } }
            }
        }.frame(maxWidth: .infinity, alignment: .leading)
    }
}
