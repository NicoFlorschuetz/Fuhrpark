import SwiftUI

/// Arbeitsbereich Materialwart: Tab-Leiste unten wie im Fuhrparkbereich.
struct MaterialHome: View {
    @Environment(FleetStore.self) private var store
    let changeArea: () -> Void
    @State private var selectedTab = 0
    var body: some View {
        TabView(selection: $selectedTab) {
            MaterialReports()
                .tabItem { Label("Material", systemImage: "shippingbox") }.tag(0)
            NavigationStack { ChecklistOverview() }
                .tabItem { Label("Checklisten", systemImage: "checklist.checked") }.tag(1)
                .badge(store.checklistAttention)
            NavigationStack { ReportCenter(initialArea: "material") }
                .tabItem { Label("Melden", systemImage: "qrcode.viewfinder") }.tag(2)
            NavigationStack { MaterialMore(changeArea: changeArea) }
                .tabItem { Label("Mehr", systemImage: "ellipsis.circle") }.tag(3)
        }
        .tint(FleetTheme.accent)
        .task(id: store.signedIn) { if store.signedIn { await store.refreshChecklistAttention() } }
    }
}

/// „Mehr“ im Materialwart-Bereich: Bereich wechseln, Übergaben, Mitteilungen, Konto.
struct MaterialMore: View {
    let changeArea: () -> Void
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Button(action: changeArea) {
                    Label("Arbeitsbereich wechseln", systemImage: "arrow.left.arrow.right")
                }
                .buttonStyle(FleetActionStyle())
                if FleetFeatures.handover {
                    SectionHeading(title: "Betrieb")
                    MenuList {
                        NavigationLink { HandoverVehicleList(role: "material") } label: {
                            MenuListRow(title: "Fahrzeugübergaben", detail: "Übergaben bestätigen", symbol: "checklist", color: FleetTheme.green)
                        }
                    }
                }
                SectionHeading(title: "Für dich")
                MenuList {
                    NavigationLink { NotificationSettings() } label: {
                        MenuListRow(title: "Benachrichtigungen", detail: "Materialmeldungen und Sperren", symbol: "bell.badge")
                    }
                    MenuDivider()
                    NavigationLink { SettingsPage(mail: false, accountOnly: true) } label: {
                        MenuListRow(title: "Konto", detail: "Rolle: Materialwart · Abmelden", symbol: "person.crop.circle")
                    }
                }
            }.padding(20).buttonStyle(.plain)
        }.background(FleetTheme.canvas).navigationTitle("Mehr")
    }
}

/// Materialmeldungen und Materialsperren (erster Tab des Materialwarts).
struct MaterialReports: View {
    @Environment(FleetStore.self) private var store
    @State private var snapshot = ReliableSnapshot()
    private var viewKey: String { store.sessionEpoch.uuidString }
    private var reports: [Record] { snapshot.matches(viewKey) ? snapshot.value.rows("reports") : [] }
    private var loading: Bool { snapshot.loading }
    private var error: String { snapshot.selection == viewKey ? snapshot.error : "" }
    @State private var query = ""
    @State private var filter = "Alle"
    @State private var vehicle = ""

    private var visible: [Record] {
        reports.filter { report in
            (vehicle.isEmpty || report.text("vehicleId") == vehicle)
                && (query.isEmpty || [report.text("item"), report.text("callsign"), report.text("description"), report.text("issue")]
                    .joined(separator: " ").localizedCaseInsensitiveContains(query))
                && (filter == "Alle"
                    || (filter == "Offen" && report.text("status") != "Behoben")
                    || (filter == "Gesperrt" && report.flag("blocked"))
                    || filter == report.text("status"))
        }
    }

    var body: some View {
        NavigationStack {
            Group {
                // AppEntry shows the sign-in screen, so this view only appears with an active session.
                if store.signedIn {
                    ScrollView {
                        LazyVStack(alignment: .leading, spacing: 18) {
                            ContentCard {
                                HStack {
                                    FleetIcon(symbol: "shippingbox.fill", color: FleetTheme.green)
                                    RowTitle(title: "Material im Blick", detail: "Meldungen prüfen und Einsatzbereitschaft sichern")
                                }
                                HStack {
                                    Label("\(reports.filter { $0.text("status") != "Behoben" }.count) offen", systemImage: "tray")
                                    Spacer()
                                    Label("\(Set(reports.filter { $0.flag("blocked") }.map { $0.text("vehicleId") }).count) gesperrt",
                                          systemImage: "lock")
                                }.font(.subheadline)
                            }
                            RefreshStatus(loading: loading, updatedAt: snapshot.updatedAt, error: error, retry: load)
                            if loading && !snapshot.matches(viewKey) {
                                ProgressView("Materialmeldungen laden …").frame(maxWidth: .infinity).padding()
                            } else if !error.isEmpty && !snapshot.matches(viewKey) {
                                ContentCard {
                                    Label("Laden nicht möglich", systemImage: "exclamationmark.triangle")
                                        .font(.headline)
                                    Text(error).font(.subheadline).foregroundStyle(.secondary)
                                    Button("Erneut versuchen") { Task { await load() } }
                                        .buttonStyle(FleetActionStyle())
                                }
                            } else {
                                MaterialLocks(reports: reports, saved: { await load() })
                                NavigationLink {
                                    ReportCenter(initialArea: "material")
                                } label: {
                                    Label("Materialmangel melden", systemImage: "plus.circle.fill")
                                }.buttonStyle(FleetActionStyle())
                                SectionHeading(title: "Materialmeldungen", detail: "\(visible.count) angezeigt")
                                FilterChips(options: ["Alle", "Offen", "Neu", "In Bearbeitung", "Gesperrt", "Behoben"],
                                            selection: $filter)
                                FleetSelection(title: "Fahrzeug", selection: $vehicle, choices: vehicleChoices)
                                if visible.isEmpty {
                                    if reports.isEmpty {
                                        ContentUnavailableView {
                                            Label("Alles in Ordnung", systemImage: "checkmark.circle").foregroundStyle(FleetTheme.green)
                                        } description: { Text("Aktuell liegen keine Materialmeldungen vor.") }
                                    } else {
                                        ContentUnavailableView("Keine Materialmeldungen", systemImage: "shippingbox",
                                            description: Text("Passe deine Suche oder Filter an."))
                                    }
                                }
                                ForEach(visible) { report in
                                    VStack(alignment: .leading, spacing: 8) {
                                    NavigationLink {
                                        MaterialEditor(record: report, saved: { await load() })
                                    } label: {
                                        ContentCard {
                                            HStack {
                                                StatusBadge(title: report.text("status"))
                                                Spacer()
                                                if report.flag("blocked") {
                                                    Label("Materialsperre", systemImage: "lock.fill")
                                                        .font(.caption.bold()).foregroundStyle(FleetTheme.red)
                                                }
                                            }
                                            RowTitle(title: report.text("item"), detail: report.text("callsign"))
                                            Text(materialDate(report.number("createdAt"))).font(.caption).foregroundStyle(.secondary)
                                            HStack {
                                                Text(report.text("issue")).font(.subheadline).foregroundStyle(.secondary)
                                                Spacer()
                                                Image(systemName: "chevron.right").font(.caption).foregroundStyle(.tertiary)
                                            }
                                        }.foregroundStyle(.primary)
                                    }.buttonStyle(.plain)
                                    if report.text("status") != "Behoben" {
                                        NavigationLink {
                                            MaterialEditor(record: report, resolving: true, saved: { await load() })
                                        } label: {
                                            Label("Als behoben melden", systemImage: "checkmark.circle")
                                        }.buttonStyle(FleetActionStyle())
                                    }
                                    }
                                }
                            }
                        }.padding(20)
                            .fleetListMotion(visible.map(\.id))
                    }
                    .searchable(text: $query, prompt: "Material oder Funkrufname")
                    .refreshable { await load() }
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(FleetTheme.canvas.ignoresSafeArea())
            .navigationTitle(store.signedIn ? "Materialwart" : "")
            .toolbar {
                if store.signedIn {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button("Aktualisieren", systemImage: "arrow.clockwise") { Task { await load() } }
                    }
                }
            }
            .task(id: store.signedIn) {
                if store.signedIn { await load() } else { snapshot.clear() }
            }
        }
    }

    private var vehicleChoices: [SelectionChoice] {
        var names: [String: String] = [:]
        for report in reports where !report.text("vehicleId").isEmpty {
            names[report.text("vehicleId")] = report.text("callsign")
        }
        return [SelectionChoice(id: "", title: "Alle Fahrzeuge")]
            + names.sorted { $0.value < $1.value }.map { SelectionChoice(id: $0.key, title: $0.value) }
    }

    @MainActor private func load() async {
        let epoch = store.sessionEpoch
        await snapshot.load(key: viewKey) {
            guard let rows = try await store.result("/api/material/list") as? [Fields] else {
                throw FleetError("Materialdaten fehlen in der Antwort.")
            }
            guard epoch == store.sessionEpoch, store.signedIn else { throw CancellationError() }
            let reports = rows.map(Record.init).sorted {
                if ($0.text("status") == "Behoben") != ($1.text("status") == "Behoben") {
                    return $0.text("status") != "Behoben"
                }
                return $0.number("createdAt") > $1.number("createdAt")
            }
            return Record(["reports": reports.map(\.fields)])
        }
        await store.refreshChecklistAttention()
    }

}

struct MaterialEditor: View {
    @Environment(FleetStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let record: Record
    let saved: () async -> Void
    @State private var status: String
    @State private var blocked: Bool
    @State private var title: String
    @State private var note = ""
    @State private var replacement = ""
    @State private var photo: UIImage?
    @State private var photoError = ""
    @State private var showingPhoto = false
    @State private var working = false
    @State private var conflict = false

    init(record: Record, resolving: Bool = false, saved: @escaping () async -> Void) {
        self.record = record
        self.saved = saved
        _status = State(initialValue: resolving ? "Behoben" : record.text("status"))
        _blocked = State(initialValue: resolving ? false : record.flag("blocked"))
        _title = State(initialValue: record.text("publicTitle"))
    }

    private var requiresNote: Bool {
        (status == "Behoben" && record.text("status") != "Behoben") || blocked != record.flag("blocked")
    }

    private var changed: Bool {
        status != record.text("status") || blocked != record.flag("blocked")
            || title != record.text("publicTitle") || !note.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                ContentCard {
                    StatusBadge(title: record.text("status"))
                    if record.flag("blocked") {
                        Label("Materialsperre aktiv", systemImage: "lock.fill").foregroundStyle(FleetTheme.red)
                    }
                    Text(record.text("item")).font(.title2.bold())
                    Label(record.text("callsign"), systemImage: "car.side").foregroundStyle(.secondary)
                    Text(record.text("issue")).font(.headline)
                    Text(record.text("description"))
                    Text("Gemeldet: " + materialDate(record.number("createdAt")))
                        .font(.caption).foregroundStyle(.secondary)
                    LabeledContent("Weiter einsetzbar laut Meldung", value: record.text("assessment"))
                    if !record.text("contact").isEmpty {
                        LabeledContent("Kontakt", value: record.text("contact"))
                    }
                    if let photo {
                        Button { showingPhoto = true } label: {
                            Image(uiImage: photo).resizable().scaledToFit()
                                .clipShape(RoundedRectangle(cornerRadius: 14))
                        }.buttonStyle(.plain).accessibilityLabel("Foto zum Materialmangel vergrößern")
                    }
                    if !photoError.isEmpty { Text(photoError).font(.footnote).foregroundStyle(.secondary) }
                }
                if record.text("status") != "Behoben" && status != "Behoben" {
                    Button {
                        status = "Behoben"
                        blocked = false
                    } label: {
                        Label("Als behoben melden", systemImage: "checkmark.circle.fill")
                    }.buttonStyle(FleetActionStyle())
                }
                if FleetFeatures.handover {
                    NavigationLink("Fahrzeugübergabe – Material") {
                        VehicleHandover(vehicleID: record.text("vehicleId"), role: "material")
                    }
                }
                ContentCard(title: "Bearbeitung", symbol: "slider.horizontal.3") {
                    StringPicker(title: "Status", value: $status, options: ["Neu", "In Bearbeitung", "Behoben"])
                    Toggle("Fahrzeug wegen Materialmangel sperren", isOn: $blocked)
                        .disabled(status == "Behoben")
                    FleetTextField(title: "Öffentliche Kurzbezeichnung", text: $title)
                    Text("Nur den Mangel nennen. Diese Bezeichnung ist öffentlich sichtbar.")
                        .font(.caption).foregroundStyle(.secondary)
                    FleetTextField(title: status == "Behoben" ? "Wie wurde der Mangel behoben?" : "Bearbeitungsvermerk",
                                   text: $note, multiline: true)
                    if requiresNote {
                        Text("Bitte die Behebung oder Änderung der Materialsperre begründen.")
                            .font(.caption).foregroundStyle(.secondary)
                    }
                    ActionButton(title: status == "Behoben" && record.text("status") != "Behoben" ? "Behebung speichern" : "Änderungen speichern", prominent: true) {
                        var input = record.identity
                        input.merge(["status": status, "blocked": blocked, "publicTitle": title, "note": note]) { $1 }
                        try await save(input)
                    }
                    .disabled(!changed || (requiresNote && note.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty))
                }
                if record.text("status") != "Behoben" {
                    ContentCard(title: "Ersatz verlasten", symbol: "shippingbox") {
                        Text("Ersatz dokumentieren und die Materialsperre dieser Meldung aufheben. Die Meldung bleibt in Bearbeitung.")
                            .font(.subheadline).foregroundStyle(.secondary)
                        FleetTextField(title: "Verlastetes Ersatzmaterial", text: $replacement)
                        if changed {
                            Text("Bearbeitungsänderungen bitte zuerst speichern.")
                                .font(.caption).foregroundStyle(.secondary)
                        }
                        ActionButton(title: "Ersatz bestätigen", confirm: true) {
                            var input = record.identity
                            input.merge(["action": "replacement", "replacementItem": replacement]) { $1 }
                            try await save(input)
                        }.disabled(changed || replacement.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    }
                }
                ContentCard(title: "Verlauf", symbol: "clock.arrow.circlepath") {
                    let entries = Array(record.rows("history").reversed())
                    if entries.isEmpty { Text("Noch keine Einträge.").foregroundStyle(.secondary) }
                    ForEach(Array(entries.enumerated()), id: \.offset) { _, entry in
                        VStack(alignment: .leading, spacing: 6) {
                            Text(entry.text("kind") == "replacement" ? "Ersatz verlastet"
                                 : entry.text("kind") == "observation" ? "Weitere Beobachtung" : entry.text("status"))
                                .font(.headline)
                            Text(materialDate(entry.number("at"))).font(.caption).foregroundStyle(.secondary)
                            if entry.fields["blocked"] != nil {
                                Label(entry.flag("blocked") ? "Materialsperre aktiv" : "Keine Sperre durch diesen Mangel",
                                      systemImage: entry.flag("blocked") ? "lock.fill" : "lock.open")
                                    .foregroundStyle(entry.flag("blocked") ? FleetTheme.red : Color.secondary)
                            }
                            if !entry.text("note").isEmpty { Text(entry.text("note")) }
                            if !entry.text("contact").isEmpty { Text(entry.text("contact")).font(.caption) }
                        }.padding(.vertical, 6)
                    }
                }
            }.padding(20).disabled(working || conflict)
        }
        .navigationBarBackButtonHidden(working)
        .interactiveDismissDisabled(working)
        .alert("Meldung wurde geändert", isPresented: $conflict) {
            Button("Liste aktualisieren") { Task { await saved(); dismiss() } }
        } message: { Text("Die Meldung wurde inzwischen bearbeitet. Öffne sie erneut mit dem aktuellen Stand.") }
        .fullScreenCover(isPresented: $showingPhoto) {
            if let photo { MaterialPhotoViewer(photo: photo) }
        }
        .background(FleetTheme.canvas)
        .navigationTitle("Materialmeldung")
        .navigationBarTitleDisplayMode(.inline)
        .onChange(of: status) { _, value in if value == "Behoben" { blocked = false } }
        .task {
            if record.flag("hasPhoto") {
                do { photo = UIImage(data: try await store.bytes("/api/material/photo/" + record.id)) }
                catch { photoError = error.localizedDescription }
            }
        }
    }
    private func save(_ input: Fields) async throws {
        guard !working else { return }
        guard title.count <= 120, note.count <= 1500, replacement.count <= 200 else {
            throw FleetError("Bitte die Eingabe kürzen: Kurzbezeichnung höchstens 120, Vermerk 1500 und Ersatzmaterial 200 Zeichen.")
        }
        working = true
        defer { working = false }
        do {
            try await store.action("/api/material/review", input)
            await saved()
            dismiss()
        } catch let error as FleetError where error.statusCode == 409 {
            conflict = true
        }
    }
}

func materialDate(_ milliseconds: Int) -> String {
    Date(timeIntervalSince1970: Double(milliseconds) / 1000)
        .formatted(.dateTime.day().month().year().hour().minute().locale(Locale(identifier: "de_DE")))
}
