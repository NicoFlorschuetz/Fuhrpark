import SwiftUI

/// Änderungsprotokoll für die Rolle Verwaltung: wer hat wann was geändert (GET /api/audit).
struct AuditLog: View {
    @Environment(FleetStore.self) private var store
    @State private var entries: [Record] = []
    @State private var next = 0
    @State private var area = ""
    @State private var loading = false
    @State private var error = ""
    private static let areas = ["Anfragen", "Fahrzeuge", "Instandhaltung", "Aufgaben", "Material", "Benutzer", "Einstellungen"]

    /// Einträge nach Kalendertag gruppiert, neueste zuerst.
    private var days: [(day: String, items: [Record])] {
        var result: [(day: String, items: [Record])] = []
        for entry in entries {
            let day = Self.dayFormat.string(from: Self.date(entry))
            if result.last?.day == day { result[result.count - 1].items.append(entry) }
            else { result.append((day, [entry])) }
        }
        return result
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Picker("Bereich", selection: $area) {
                    Text("Alle Bereiche").tag("")
                    ForEach(Self.areas, id: \.self) { Text($0).tag($0) }
                }
                .pickerStyle(.menu)
                if !error.isEmpty {
                    ContentCard { Text(error).foregroundStyle(FleetTheme.red) }
                } else if entries.isEmpty && !loading {
                    ContentUnavailableView("Noch keine Einträge", systemImage: "clock.arrow.circlepath",
                        description: Text("Änderungen erscheinen hier, sobald jemand etwas speichert."))
                }
                ForEach(days, id: \.day) { group in
                    SectionHeading(title: group.day)
                    ContentCard {
                        ForEach(Array(group.items.enumerated()), id: \.offset) { index, entry in
                            if index > 0 { Divider() }
                            AuditRow(entry: entry)
                        }
                    }
                }
                if next > 0 {
                    Button("Ältere Einträge laden") { Task { await load(reset: false) } }
                        .buttonStyle(FleetActionStyle()).disabled(loading)
                }
                if loading { ProgressView().frame(maxWidth: .infinity) }
                Text("Einträge werden nach einem Jahr gelöscht.")
                    .font(.caption).foregroundStyle(.secondary)
            }.padding(20)
        }
        .background(FleetTheme.canvas)
        .navigationTitle("Änderungsprotokoll")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await load(reset: true) }
        .task(id: area) { await load(reset: true) }
    }

    private func load(reset: Bool) async {
        var query = [URLQueryItem]()
        if !area.isEmpty { query.append(URLQueryItem(name: "area", value: area)) }
        if !reset && next > 0 { query.append(URLQueryItem(name: "before", value: String(next))) }
        var components = URLComponents()
        components.queryItems = query
        let filter = area
        loading = true
        defer { loading = false }
        do {
            let page = Record(try await store.result("/api/audit" + (query.isEmpty ? "" : components.string ?? "")) as? Fields ?? [:])
            guard filter == area else { return }
            entries = (reset ? [] : entries) + page.rows("entries")
            next = page.number("next")
            error = ""
        } catch is CancellationError {
        } catch {
            self.error = error.localizedDescription
        }
    }

    private static let dayFormat: DateFormatter = {
        let f = dateFormat("EEEE, dd.MM.yyyy")
        f.locale = Locale(identifier: "de_DE")
        return f
    }()

    static func date(_ entry: Record) -> Date {
        Date(timeIntervalSince1970: Double(entry.number("at")) / 1000)
    }
}

private struct AuditRow: View {
    let entry: Record
    private var person: String {
        let name = entry.text("actorName")
        return !name.isEmpty ? name : entry.text("actor", "Öffentliches Formular")
    }
    private var symbol: String {
        switch entry.text("area") {
        case "Anfragen": "tray"
        case "Fahrzeuge": "car.2"
        case "Instandhaltung": "wrench.and.screwdriver"
        case "Aufgaben": "checklist"
        case "Material": "shippingbox"
        case "Benutzer": "person.2"
        default: "slider.horizontal.3"
        }
    }
    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: symbol).foregroundStyle(FleetTheme.accent).frame(width: 24)
                .accessibilityLabel(entry.text("area"))
            VStack(alignment: .leading, spacing: 3) {
                Text(entry.text("action")).font(.subheadline.weight(.semibold))
                if !entry.text("target").isEmpty { Text(entry.text("target")).font(.subheadline) }
                if !entry.text("detail").isEmpty {
                    Text(entry.text("detail")).font(.caption).foregroundStyle(.secondary)
                }
                Text(dateFormat("HH:mm").string(from: AuditLog.date(entry)) + " · " + person)
                    .font(.caption).foregroundStyle(.secondary)
            }
            Spacer(minLength: 0)
        }
        .padding(.vertical, 6)
        .accessibilityElement(children: .combine)
    }
}
