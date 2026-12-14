import SwiftUI

struct CalendarSettingsPage: View {
    @Environment(FleetStore.self) private var store
    @Environment(\.scenePhase) private var phase
    @State private var preferences = CalendarPreferences()
    @State private var editingSource: Record?
    @State private var creatingLink = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                CalendarDisplaySelection(preferences: preferences)
                CalendarTargetDefaults(preferences: preferences)
                ContentCard(title: "Eingebundene Kalender", symbol: "link") {
                    Text("ICS-Kalender von Google, Outlook oder iCloud. Zugeordnete Fahrzeugkalender können auch ausgeblendet die Verfügbarkeit sperren.")
                        .font(.subheadline).foregroundStyle(.secondary)
                    ForEach(preferences.settings.rows("sources")) { source in
                        Button { editingSource = source } label: {
                            Label(source.text("name"), systemImage: "calendar")
                                .foregroundStyle(FleetCalendarEvent.color(hex: source.text("color")))
                        }
                    }
                    Button("Kalenderquelle hinzufügen", systemImage: "plus") { editingSource = Record() }
                }
                ContentCard(title: "Kalender-Abos", symbol: "calendar.badge.clock") {
                    Text("Ein privater Abo-Link gewährt fortlaufenden Lesezugang. Beim Widerruf wird er ungültig. Eine exportierte Kalenderdatei aktualisiert sich dagegen nicht.")
                        .font(.subheadline).foregroundStyle(.secondary)
                    ForEach(preferences.settings.rows("links")) { link in
                        VStack(alignment: .leading, spacing: 8) {
                            Text(link.text("name")).font(.headline)
                            ActionButton(title: "Abo widerrufen", role: .destructive, confirm: true) {
                                do {
                                    _ = try await store.calendarAPI.calendarWrite("/api/calendar/links",
                                        ["action": "delete", "id": link.id, "version": link.number("version")])
                                    await preferences.load(using: store.calendarAPI)
                                } catch {
                                    await preferences.load(using: store.calendarAPI)
                                    throw FleetError("Abo konnte nicht widerrufen werden. Die Liste wurde neu geladen; bitte erneut prüfen.")
                                }
                            }
                        }
                    }
                    Button("Abo erstellen", systemImage: "plus") { creatingLink = true }
                }
            }.padding(20)
                .disabled(!store.canManageCalendar)
        }
        .background(FleetTheme.canvas)
        .navigationTitle("Kalender")
        .navigationBarTitleDisplayMode(.inline)
        .task { await preferences.load(using: store.calendarAPI) }
        .refreshable { await preferences.load(using: store.calendarAPI) }
        .onChange(of: phase) { _, value in
            if value == .active { Task { await preferences.load(using: store.calendarAPI) } }
        }
        .sheet(item: $editingSource, onDismiss: { Task { await preferences.load(using: store.calendarAPI) } }) { source in
            NavigationStack { CalendarSourceEditor(record: source) }
        }
        .sheet(isPresented: $creatingLink, onDismiss: { Task { await preferences.load(using: store.calendarAPI) } }) {
            NavigationStack { CalendarLinkCreator() }
        }
    }
}

struct CalendarTargetDefaults: View {
    @Environment(FleetStore.self) private var store
    let preferences: CalendarPreferences
    private let categories = [
        SelectionChoice(id: "booking", title: "Fahrzeugbuchungen und freigegebene Anfragen"),
        SelectionChoice(id: "workshop", title: "Werkstatttermine"),
        SelectionChoice(id: "entry", title: "Planungstermine")
    ]

    var body: some View {
        ContentCard(title: "Zielkalender für neue Termine", symbol: "calendar.badge.plus") {
            Text("Gemeinsame Vorgaben für Web und iOS. Bereits gespeicherte Termine behalten ihr Ziel. Offene Anfragen erzeugen keinen Kalendereintrag.")
                .font(.subheadline).foregroundStyle(.secondary)
            if let options = preferences.targets {
                ForEach(categories) { category in
                    CalendarTargetPicker(title: category.title, selection: Binding(
                        get: { options.target(for: category.id) },
                        set: { target in
                            Task {
                                guard store.canManageCalendar else { return }
                                await preferences.setTarget(kind: category.id, target: target, using: store.calendarAPI)
                            }
                        }), googleWritable: options.googleWritable)
                }
                .disabled(preferences.loading || preferences.saving || !preferences.loaded || !store.canManageCalendar)
                if !options.googleWritable {
                    Label("Google-Schreibziele sind deaktiviert. Bitte unter Einstellungen → Google Kalender die Verbindung prüfen.",
                          systemImage: "info.circle")
                        .font(.caption).foregroundStyle(.secondary)
                }
            } else {
                Text("Zielvorgaben sind noch nicht geladen.").foregroundStyle(.secondary)
                Button("Erneut laden") { Task { await preferences.load(using: store.calendarAPI) } }
            }
        }
    }
}

struct CalendarDisplaySelection: View {
    @Environment(FleetStore.self) private var store
    let preferences: CalendarPreferences

    var body: some View {
        ContentCard(title: "Angezeigte Kalender", symbol: "eye") {
            Text("Diese Auswahl gilt für die Monatsansicht der gesamten Fuhrparkverwaltung – auch im Web und auf anderen Geräten.")
                .font(.subheadline).foregroundStyle(.secondary)
            if preferences.loading { ProgressView("Auswahl laden …") }
            ForEach(preferences.sources) { source in
                Toggle(isOn: Binding(
                    get: { source.available && source.visible },
                    set: { visible in Task { await preferences.setVisible(source, visible, using: store.calendarAPI) } }
                )) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(source.name)
                        if !source.available {
                            Text(source.id == "google" ? "Nicht verbunden" : "Nicht verfügbar")
                                .font(.caption).foregroundStyle(.secondary)
                        }
                    }
                }
                .disabled(!source.available || !preferences.loaded || preferences.loading || preferences.saving)
                .accessibilityIdentifier("calendar-source-" + source.id)
            }
            if preferences.saving { ProgressView("Auswahl speichern …") }
            if !preferences.error.isEmpty {
                Text(preferences.error).font(.subheadline).foregroundStyle(FleetTheme.red)
                Button("Erneut laden") { Task { await preferences.load(using: store.calendarAPI) } }
            }
            Text("Auch eine leere Auswahl ist möglich. Wochenplan, Abos und Fahrzeugverfügbarkeit bleiben unverändert.")
                .font(.caption).foregroundStyle(.secondary)
        }
    }
}

struct CalendarSourceEditor: View {
    @Environment(FleetStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var record: Record
    @State private var name: String
    @State private var url = ""
    @State private var color: String
    @State private var vehicle: String
    @State private var error = ""

    init(record: Record) {
        _record = State(initialValue: record)
        _name = State(initialValue: record.text("name"))
        _color = State(initialValue: record.text("color", "#526fba"))
        _vehicle = State(initialValue: record.text("vehicleId"))
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 20) {
                ContentCard(title: "Kalenderquelle", symbol: "link") {
                    FleetTextField(title: "Name", text: $name)
                    SecureField(record.id.isEmpty ? "ICS-Abonnementlink" : "Neuer Link (optional)", text: $url)
                        .textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL)
                    Text(record.id.isEmpty ? "Lesbaren ICS-Link von Google, Outlook oder iCloud verwenden." : "Leer lassen, um den bisherigen Link beizubehalten.")
                        .font(.caption).foregroundStyle(.secondary)
                    FleetTextField(title: "Farbe (#RRGGBB)", text: $color)
                        .textInputAutocapitalization(.never).autocorrectionDisabled()
                        .textInputAutocapitalization(.never).autocorrectionDisabled()
                    FleetSelection(title: "Zuordnung", selection: $vehicle,
                        choices: [SelectionChoice(id: "", title: "Nur anzeigen")]
                            + store.data.rows("vehicles").map { SelectionChoice(id: $0.id, title: $0.text("name")) })
                    ActionButton(title: "Quelle speichern", prominent: true) { await save(delete: false) }
                        .disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    if !record.id.isEmpty {
                        ActionButton(title: "Quelle entfernen", role: .destructive, confirm: true) { await save(delete: true) }
                    }
                    if !error.isEmpty { Text(error).foregroundStyle(FleetTheme.red) }
                }
            }.padding(20)
        }.background(FleetTheme.canvas).navigationTitle("Kalenderquelle")
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Schließen") { dismiss() } } }
    }

    private func save(delete: Bool) async {
        var input: Fields = ["name": name, "url": url, "color": color, "vehicleId": vehicle]
        if !record.id.isEmpty { input["id"] = record.id; input["version"] = record.number("version") }
        if delete { input["action"] = "delete" }
        do {
            _ = try await store.calendarAPI.calendarWrite("/api/calendar/sources", input)
            dismiss()
        } catch {
            // URLs are intentionally never included in an error or log.
            self.error = "Quelle konnte nicht gespeichert werden. Link, Farbe und Verbindung prüfen."
            if !record.id.isEmpty,
               let settings = try? await store.calendarAPI.calendarRead("/api/calendar/settings"),
               let fresh = settings.rows("sources").first(where: { $0.id == record.id }) {
                record = fresh; name = fresh.text("name"); color = fresh.text("color"); vehicle = fresh.text("vehicleId"); url = ""
                self.error += " Die aktuellen Werte wurden neu geladen. Bitte erneut prüfen."
            }
        }
    }
}

struct CalendarLinkCreator: View {
    @Environment(FleetStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var vehicle = ""
    @State private var createdURL: URL?
    @State private var copied = false

    var body: some View {
        ScrollView {
            ContentCard(title: createdURL == nil ? "Privates Kalender-Abo" : "Abo-Link erstellt", symbol: "calendar") {
                if let createdURL {
                    Text("Der Link wird nur jetzt angezeigt. Jeder mit diesem Link kann den Kalender lesen. Zum Sperren das Abo in den Kalendereinstellungen widerrufen.")
                    Text(createdURL.absoluteString).font(.caption).textSelection(.enabled).privacySensitive()
                    ShareLink("Abo-Link teilen", item: createdURL)
                    Button(copied ? "Kopiert" : "Abo-Link kopieren") {
                        UIPasteboard.general.setItems([[UIPasteboard.typeAutomatic: createdURL.absoluteString]],
                            options: [.localOnly: true, .expirationDate: Date().addingTimeInterval(120)])
                        copied = true
                    }
                    Button("Fertig") { dismiss() }
                } else {
                    FleetTextField(title: "Name", text: $name)
                    FleetSelection(title: "Umfang", selection: $vehicle,
                        choices: [SelectionChoice(id: "", title: "Gesamter Fuhrpark")]
                            + store.data.rows("vehicles").map { SelectionChoice(id: $0.id, title: $0.text("name")) })
                    ActionButton(title: "Abo erstellen", prominent: true) {
                        do {
                            let response = try await store.calendarAPI.calendarWrite("/api/calendar/links", ["name": name, "vehicleId": vehicle])
                            guard let url = URL(string: response.text("url")), url.scheme == "https" else {
                                throw FleetError("Ungültige Antwort.")
                            }
                            createdURL = url
                        } catch { throw FleetError("Abo konnte nicht erstellt werden. Bitte erneut versuchen.") }
                    }.disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }.padding(20)
        }.background(FleetTheme.canvas).navigationTitle("Kalender-Abo")
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Schließen") { dismiss() } } }
    }
}
