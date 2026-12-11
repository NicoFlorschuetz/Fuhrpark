import SwiftUI

/// Eine Karte pro Anfrage, egal ob einzeln oder Sammelanfrage: immer Datum, Anlass, Status, Zeitraum und Fahrzeug.
/// Einzelne Anfragen öffnen direkt die Details, Sammelanfragen klappen ihre Termine auf.
struct RequestCard: View {
    @Environment(FleetStore.self) private var store
    @Environment(\.fleetReadOnly) private var readOnly
    let groupID: String
    let items: [Record]
    let summary: RequestSummary
    var batch: SuggestionBatch? = nil

    private var sorted: [Record] { items.sorted { ($0.text("start"), $0.text("vehicle")) < ($1.text("start"), $1.text("vehicle")) } }
    private var isGroup: Bool { items.count > 1 }

    var body: some View {
        if let first = sorted.first {
            if isGroup {
                DisclosureGroup {
                    ForEach(sorted) { item in
                        Divider()
                        NavigationLink { BookingEditor(record: item) } label: { PositionRow(record: item) }
                            .buttonStyle(.plain)
                    }
                    if !readOnly && !items.first!.text("requestGroup").isEmpty {
                        ActionButton(title: summary.title + " löschen", role: .destructive, confirm: true) {
                            try await deleteGroup()
                        }
                    }
                } label: {
                    RequestHeader(record: first, items: sorted, summary: summary, suggestion: "")
                }
            } else {
                NavigationLink { BookingEditor(record: first) } label: {
                    HStack(alignment: .top, spacing: 12) {
                        RequestHeader(record: first, items: sorted, summary: summary,
                                      suggestion: readOnly ? "" : batch?.labels[first.id] ?? "")
                        Image(systemName: "chevron.right").font(.subheadline.weight(.semibold))
                            .foregroundStyle(.tertiary).padding(.top, 4)
                    }
                    .contentShape(Rectangle())
                }.buttonStyle(.plain)
            }
        }
    }

    private func deleteGroup() async throws {
        let positions = store.data.rows("requests").filter { $0.text("requestGroup") == groupID }.map(\.identity)
        var remaining = positions.count
        while remaining > 0 {
            let r = try await store.action("/api/requests/delete-group", ["groupId": groupID, "positions": positions])
            let next = r.number("remaining")
            guard next < remaining else { throw FleetError("Löschung unterbrochen. Bitte neu laden.") }
            remaining = next
        }
        try await store.refresh()
    }
}

/// Kopf jeder Anfragekarte.
private struct RequestHeader: View {
    let record: Record
    let items: [Record]
    let summary: RequestSummary
    let suggestion: String
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    private var status: String {
        let states = items.map { $0.text("status") }
        if Set(states).count == 1 { return states.first ?? "" }
        let open = states.filter { $0 == "Offen" }.count
        return open > 0 ? "\(open) von \(states.count) offen" : "Teilweise freigegeben"
    }
    private var when: String {
        let first = readable(items.first?.text("start") ?? "")
        guard summary.appointmentCount > 1, let last = items.last?.text("start") else { return first }
        return String(first.prefix(10)) + " – " + String(readable(last).prefix(10)) + " · \(summary.appointmentCount) Termine"
    }
    private var vehicles: String {
        let names = Set(items.map { $0.text("vehicle") }.filter { !$0.isEmpty })
        if items.count == 1 { return names.first ?? record.text("requestedType") }
        let missing = items.filter { $0.text("vehicle").isEmpty }.count
        let list = names.count <= 3 ? " · " + names.sorted().joined(separator: ", ") : ""
        return "\(items.count) Positionen" + (names.isEmpty ? "" : list) + (missing > 0 ? " · \(missing) ohne Fahrzeug" : "")
    }

    var body: some View {
        let layout = dynamicTypeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 10))
            : AnyLayout(HStackLayout(alignment: .top, spacing: 14))
        layout {
            DateEmblem(value: record.text("start"))
            VStack(alignment: .leading, spacing: 8) {
                Text(record.text("purpose")).font(.headline).foregroundStyle(.primary)
                    .multilineTextAlignment(.leading)
                StatusBadge(title: status)
                Text(when).font(.subheadline).foregroundStyle(.secondary)
                if !vehicles.isEmpty {
                    Label(vehicles, systemImage: "car.side").font(.caption).foregroundStyle(.secondary)
                }
                if !suggestion.isEmpty {
                    Text(suggestion).font(.caption.weight(.medium)).foregroundStyle(FleetTheme.accent)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

/// Eine Zeile innerhalb einer aufgeklappten Sammelanfrage.
private struct PositionRow: View {
    let record: Record
    var body: some View {
        HStack(alignment: .center, spacing: 12) {
            VStack(alignment: .leading, spacing: 4) {
                Text(readable(record.text("start"))).font(.subheadline.weight(.medium))
                Text(record.text("vehicle", record.text("requestedType", "Fahrzeug offen")))
                    .font(.caption).foregroundStyle(.secondary)
            }
            Spacer(minLength: 8)
            StatusBadge(title: record.text("status"))
            Image(systemName: "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(.tertiary)
        }
        .padding(.vertical, 2)
        .contentShape(Rectangle())
    }
}

/// Nur-Lese-Ansicht einer Anfrage für die Rolle Einsicht: dieselben Angaben, keine Knöpfe.
struct RequestDetail: View {
    let record: Record
    private var r: Record { record }
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                ContentCard {
                    HStack(alignment: .top, spacing: 14) {
                        DateEmblem(value: r.text("start"))
                        VStack(alignment: .leading, spacing: 8) {
                            Text(r.text("purpose")).font(.headline)
                            StatusBadge(title: r.text("status"))
                        }
                        Spacer(minLength: 0)
                    }
                }
                ContentCard(title: "Zeitraum", symbol: "calendar") {
                    LabeledContent("Beginn", value: readable(r.text("start")))
                    LabeledContent("Ende", value: readable(r.text("end")))
                }
                ContentCard(title: "Fahrzeug", symbol: "car.side") {
                    LabeledContent("Fahrzeug", value: r.text("vehicle", r.text("requestedType", "Noch offen")))
                }
                ContentCard(title: "Einsatz", symbol: "person.text.rectangle") {
                    LabeledContent("Verantwortlich", value: r.text("name", "–"))
                    LabeledContent("Einsatzort", value: r.text("location", "–"))
                    if !r.text("notes").isEmpty {
                        VStack(alignment: .leading, spacing: 4) {
                            Text("Hinweise").font(.subheadline).foregroundStyle(.secondary)
                            Text(r.text("notes"))
                        }
                    }
                }
                ReadOnlyNotice()
            }.padding(20)
        }
        .background(FleetTheme.canvas)
        .navigationBarTitleDisplayMode(.inline)
        .navigationTitle("Anfrage")
    }
}

/// Hinweis für die Rolle Einsicht, im selben Stil wie die übrigen Karten.
struct ReadOnlyNotice: View {
    var body: some View {
        Label("Nur Ansicht – Änderungen machen Disposition und Verwaltung.", systemImage: "eye")
            .font(.footnote.weight(.semibold))
            .foregroundStyle(.secondary)
            .padding(.horizontal, 14).padding(.vertical, 10)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(.secondary.opacity(0.10), in: RoundedRectangle(cornerRadius: 12))
    }
}
