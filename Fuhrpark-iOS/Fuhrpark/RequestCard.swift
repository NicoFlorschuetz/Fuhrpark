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

    /// Offene Einzelanfrage mit zugeteiltem Fahrzeug: lässt sich direkt aus der Liste entscheiden.
    /// Alles andere (Sammelanfragen, Änderungswünsche, Anhänger, fehlendes Fahrzeug) öffnet die Details.
    static func quickDecidable(_ record: Record) -> Bool {
        record.text("status") == "Offen" && !record.text("vehicleId").isEmpty
            && record.object("proposal").fields.isEmpty && record.text("towVehicleId").isEmpty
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


/// Schnelle Entscheidung aus der Anfragenliste; der Server prüft Verfügbarkeit und Version wie im Editor.
@MainActor
func decideRequest(_ record: Record, status: String, store: FleetStore) async throws {
    let token = key()
    var input: Fields = [
        "start": record.text("start"), "end": record.text("end"), "allDay": record.flag("allDay"),
        "name": record.text("name"), "purpose": record.text("purpose"), "notes": record.text("notes"),
        "admin": record.text("admin"), "location": record.text("location"),
        "type": record.text("requestedType"), "vehicleId": record.text("vehicleId"), "towVehicleId": "",
        "requestKey": token, "editToken": token, "version": record.number("version"), "status": status,
    ]
    if status == "Abgelehnt" && record.text("admin").isEmpty { input["admin"] = "" }
    try await store.action("/api/requests/" + record.id, input)
    try await store.refresh()
}

/// Wischen nach rechts gibt frei, nach links lehnt ab. Funktioniert in einer ScrollView,
/// weil nur deutlich waagerechte Bewegungen die Karte verschieben.
struct SwipeDecision<Content: View>: View {
    let enabled: Bool
    let approve: () -> Void
    let reject: () -> Void
    @ViewBuilder let content: Content
    @State private var offset: CGFloat = 0
    @State private var horizontal: Bool?
    /// Während und kurz nach dem Wischen öffnet ein Loslassen nicht die Details.
    @State private var swiping = false
    private let threshold: CGFloat = 96

    var body: some View {
        if enabled {
            ZStack {
                HStack {
                    Label("Freigeben", systemImage: "checkmark.circle.fill")
                        .opacity(offset > 12 ? 1 : 0)
                    Spacer()
                    Label("Ablehnen", systemImage: "xmark.circle.fill")
                        .opacity(offset < -12 ? 1 : 0)
                }
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(.white)
                .padding(.horizontal, 22)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(offset >= 0 ? FleetTheme.green : FleetTheme.red, in: RoundedRectangle(cornerRadius: 20))
                .opacity(offset == 0 ? 0 : 1)
                .accessibilityHidden(true)
                content
                    .disabled(swiping)
                    .offset(x: offset)
                    .simultaneousGesture(
                        DragGesture(minimumDistance: 18)
                            .onChanged { value in
                                if horizontal == nil {
                                    horizontal = abs(value.translation.width) > abs(value.translation.height) * 1.6
                                }
                                guard horizontal == true else { return }
                                swiping = true
                                offset = value.translation.width
                            }
                            .onEnded { value in
                                defer {
                                    horizontal = nil
                                    Task { try? await Task.sleep(for: .milliseconds(350)); swiping = false }
                                }
                                guard horizontal == true else { return }
                                let width = value.translation.width
                                withAnimation(.snappy) { offset = 0 }
                                if width > threshold { approve() } else if width < -threshold { reject() }
                            })
            }
            .sensoryFeedback(.selection, trigger: abs(offset) > threshold)
        } else {
            content
        }
    }
}
