#if targetEnvironment(simulator)
import SwiftUI

// Explicit simulator-only fixture mode. No requests reach the production API.
@MainActor @Observable
final class CalendarFixture: FleetCalendarAPI {
    static let active: CalendarFixture? = {
        let process = ProcessInfo.processInfo
        let testing = process.environment["XCTestConfigurationFilePath"] != nil
            || process.environment["XCTestBundlePath"] != nil
        return process.arguments.contains("--calendar-fixtures") || testing ? CalendarFixture() : nil
    }()
    var connected = true
    var googleWritable = true
    var googleOffline = false
    var loseNextResponse = false
    var readFailure = false
    var defaults: [String: String] = ["booking": "fleet", "workshop": "fleet", "entry": "fleet"]
    var writes: [(path: String, input: Fields)] = []
    var targetOptions: Fields { ["defaults": defaults, "googleWritable": connected && googleWritable] }
    var failNextSave = false
    var materialRole = false
    var sourceFailure = false
    var visible: Set<String> = ["fleet", "google", "ics-demo"]
    var calls: [String] = []
    var entries: [Fields] = [
        ["id": "entry-demo", "version": 1, "title": "Ausbildung", "start": "2026-12-05T13:00", "end": "2026-12-05T14:00", "allDay": false, "calendarTarget": "fleet", "syncState": "local"]
    ]
    var sources: [Fields] = [
        ["id": "ics-demo", "version": 1, "name": "Dienstplan", "vehicleId": "car-demo", "color": "#7854A8"]
    ]
    var links: [Fields] = []

    var bootstrap: Record {
        Record([
            "vehicles": [["id": "car-demo", "name": "Testfahrzeug", "type": "RTW"]],
            "requests": [["id": "booking-demo", "vehicleId": "car-demo", "vehicle": "Testfahrzeug",
                          "purpose": "Sanitätsdienst", "status": "Freigegeben", "start": "2026-12-05T09:00",
                          "end": "2026-12-05T11:00", "syncState": "local"]],
            "visits": [["id": "visit-demo", "vehicle_id": "car-demo", "callsign": "Testfahrzeug",
                        "shop": "Werkstatt", "status": "Geplant", "start": "2026-12-05T11:00",
                        "finish": "2026-12-05T12:00", "calendarRange": ["start": "2026-12-05T11:00", "end": "2026-12-05T12:00"]]]
        ])
    }

    var settings: Record {
        let display: [Fields] = [
            ["id": "fleet", "name": "Eigener Fuhrparkkalender", "available": true, "visible": visible.contains("fleet")],
            ["id": "google", "name": "Google Kalender", "available": connected, "visible": visible.contains("google")]
        ] + sources.map { fields -> Fields in
            let source = Record(fields)
            return ["id": source.id, "name": source.text("name"), "available": true, "visible": visible.contains(source.id)]
        }
        return Record(["displaySources": display, "targetOptions": targetOptions, "sources": sources, "links": links])
    }

    func calendarRead(_ path: String) async throws -> Record {
        calls.append(path)
        guard !materialRole else { throw FleetError("Fuhrpark-Zugang erforderlich.") }
        if readFailure { throw URLError(.notConnectedToInternet) }
        if path == "/api/calendar/settings" { return settings }
        let selected = path.contains("view=display") ? visible : Set(["fleet", "google", "ics-demo"])
        let fleet = selected.contains("fleet")
        let google = selected.contains("google") && connected
        let external = selected.contains("ics-demo") && !sources.isEmpty
        var googleEvents: [Fields] = google ? [
            ["title": "Google-Original", "start": "2026-12-05T15:00:00+01:00", "end": "2026-12-05T16:00:00+01:00"]
        ] : []
        if google && !fleet {
            googleEvents += [
                ["title": "Google-Kopie Buchung", "start": "2026-12-05T09:00:00+01:00", "end": "2026-12-05T11:00:00+01:00"],
                ["title": "Google-Kopie Werkstatt", "start": "2026-12-05T11:00:00+01:00", "end": "2026-12-05T12:00:00+01:00"]
            ]
        }
        let display = path.contains("view=display")
        let localEntries = entries.filter {
            let entry = Record($0)
            return fleet && !entry.flag("deletePending") && (!display || entry.text("calendarTarget") != "google")
        }
        if google {
            googleEvents += entries.compactMap { fields -> Fields? in
                let entry = Record(fields)
                guard ["google", "both"].contains(entry.text("calendarTarget")),
                      entry.text("syncState") == "synced", !entry.flag("deletePending"),
                      !localEntries.contains(where: { Record($0).id == entry.id }) else { return nil }
                return ["title": entry.text("title"), "start": entry.text("start"), "end": entry.text("end"), "allDay": entry.flag("allDay")]
            }
        }
        var result: Fields = [
            "reservations": fleet ? [["id": "booking-demo", "title": "Testfahrzeug · Sanitätsdienst",
                "start": "2026-12-05T09:00", "end": "2026-12-05T11:00", "syncState": "local"]] : [],
            "entries": localEntries,
            "events": googleEvents,
            "externalEvents": external && !sourceFailure ? [
                ["id": "ics-event", "sourceId": "ics-demo", "source": "Dienstplan", "color": "#7854A8",
                 "title": "Ganztägiger Dienst", "start": "2026-12-05", "end": "2026-12-06",
                 "assetIds": ["car-demo"], "blocks": true]
            ] : [],
            "sourceWarnings": external && sourceFailure ? [
                ["sourceId": "ics-demo", "source": "Dienstplan", "vehicleId": "car-demo", "message": "Kalender konnte nicht vollständig geprüft werden."]
            ] : []
        ]
        if display {
            result["displaySources"] = settings.fields["displaySources"]
            result["targetOptions"] = targetOptions
            result["managedEntries"] = entries.filter {
                let entry = Record($0)
                return entry.text("syncState") == "pending" || (fleet && entry.text("calendarTarget") != "google")
                    || (google && ["google", "both"].contains(entry.text("calendarTarget")))
            }
        }
        return Record(result)
    }

    func calendarWrite(_ path: String, _ input: Fields) async throws -> Record {
        calls.append(path)
        writes.append((path, input))
        guard !materialRole else { throw FleetError("Fuhrpark-Zugang erforderlich.", statusCode: 403) }
        if failNextSave { failNextSave = false; throw FleetError("Simulierter Speicherfehler.") }
        if path == "/api/calendar/display" {
            let id = input["sourceId"] as? String ?? ""
            if input["visible"] as? Bool == true { visible.insert(id) } else { visible.remove(id) }
            return Record(input)
        }
        if path == "/api/calendar/targets" {
            let kind = input["kind"] as? String ?? ""
            let target = input["target"] as? String ?? ""
            guard defaults[kind] != nil, CalendarTarget(rawValue: target) != nil,
                  target == "fleet" || (connected && googleWritable) else {
                throw FleetError("Google-Schreibzugriff fehlt.", statusCode: 400)
            }
            defaults[kind] = target
            return Record(targetOptions)
        }
        if path == "/api/calendar/entries" { return try changeEntry(input) }
        let id = input["id"] as? String
        var rows = path.hasSuffix("entries") ? entries : path.hasSuffix("sources") ? sources : links
        if let id {
            guard let existing = rows.first(where: { $0["id"] as? String == id }),
                  existing["version"] as? Int == input["version"] as? Int else { throw FleetError("Eintrag wurde geändert.") }
        }
        if input["action"] as? String == "delete" {
            rows.removeAll { $0["id"] as? String == id }
        } else {
            var record = input
            record["id"] = id ?? UUID().uuidString
            record["version"] = (input["version"] as? Int ?? 0) + 1
            record.removeValue(forKey: "url")
            if let id { rows.removeAll { $0["id"] as? String == id } }
            rows.append(record)
            if path.hasSuffix("sources"), let newID = record["id"] as? String { visible.insert(newID) }
        }
        if path.hasSuffix("entries") { entries = rows }
        else if path.hasSuffix("sources") { sources = rows }
        else { links = rows }
        if path.hasSuffix("links"), input["action"] as? String != "delete" {
            return Record(["id": rows.last?["id"] ?? "", "version": 1, "url": "https://fixture.invalid/private-calendar.ics"])
        }
        return Record(["saved": true])
    }

    private func changeEntry(_ input: Fields) throws -> Record {
        let request = Record(input)
        let editing = !request.id.isEmpty
        let id = editing ? request.id : request.text("requestKey", key())
        let old = entries.first(where: { Record($0).id == id }).map(Record.init)
        if editing && (old == nil || old?.number("version") != request.number("version")) {
            throw FleetError("Eintrag wurde geändert. Bitte neu laden.", statusCode: 400)
        }
        if !editing, let old { return receipt(old) }
        let target = old?.text("calendarTarget", "fleet") ?? request.text("calendarTarget", defaults["entry"] ?? "fleet")
        guard editing || target == "fleet" || (connected && googleWritable) else {
            throw FleetError("Google-Schreibzugriff fehlt.", statusCode: 400)
        }
        var fields = old?.fields ?? [:]
        if request.text("action").isEmpty {
            for field in ["title", "start", "end", "allDay"] { fields[field] = input[field] }
        }
        fields["id"] = id
        fields["version"] = (old?.number("version") ?? 0) + 1
        fields["calendarTarget"] = target
        fields["deletePending"] = request.text("action") == "delete" || old?.flag("deletePending") == true
        fields["syncState"] = target == "fleet" ? "local" : googleOffline ? "pending" : "synced"
        fields["syncError"] = target != "fleet" && googleOffline ? "Google ist momentan nicht erreichbar." : ""
        let record = Record(fields)
        entries.removeAll { Record($0).id == id }
        if !record.flag("deletePending") || record.text("syncState") == "pending" { entries.append(fields) }
        if loseNextResponse {
            loseNextResponse = false
            readFailure = true
            throw URLError(.networkConnectionLost)
        }
        return receipt(record)
    }

    private func receipt(_ record: Record) -> Record {
        Record(["id": record.id, "version": record.number("version"),
                "calendarTarget": record.text("calendarTarget"), "syncState": record.text("syncState"),
                "syncError": record.text("syncError"),
                "deleted": record.flag("deletePending") && record.text("syncState") != "pending"])
    }

}

struct CalendarFixtureRoot: View {
    @State private var store = FleetStore()
    let fixture: CalendarFixture
    var body: some View {
        TabView {
            NavigationStack {
                Agenda(initialDate: CalendarDates.parse("2026-12-05") ?? Date(), initialWeek: false)
            }.tabItem { Label("Kalender", systemImage: "calendar") }
            NavigationStack { CalendarSettingsPage() }
                .tabItem { Label("Einstellungen", systemImage: "gearshape") }
            NavigationStack {
                Form {
                    @Bindable var fixture = fixture
                    Toggle("Google verbunden", isOn: $fixture.connected)
                    Toggle("Google-Schreibzugriff", isOn: $fixture.googleWritable)
                    Toggle("Google nicht erreichbar", isOn: $fixture.googleOffline)
                    Toggle("Nächste Antwort geht verloren", isOn: $fixture.loseNextResponse)
                    Toggle("Lesen nicht erreichbar", isOn: $fixture.readFailure)
                    Toggle("Nächstes Speichern scheitert", isOn: $fixture.failNextSave)
                    Toggle("ICS nicht erreichbar", isOn: $fixture.sourceFailure)
                    Toggle("Materialwart-Rolle", isOn: $fixture.materialRole)
                    Button("Parallele Terminänderung") {
                        if !fixture.entries.isEmpty {
                            fixture.entries[0]["version"] = (fixture.entries[0]["version"] as? Int ?? 1) + 1
                            fixture.entries[0]["title"] = "Parallel geändert"
                        }
                    }
                    Text("Lokale Testdaten · keine Serververbindung")
                }.navigationTitle("Testdaten")
            }.tabItem { Label("Testdaten", systemImage: "wrench") }
        }
        .environment(store)
        .environment(\.locale, Locale(identifier: "de_DE"))
        .environment(\.calendar, fleetCalendar)
        .environment(\.timeZone, berlinZone)
        .onAppear { store.data = fixture.bootstrap }
    }
}
#endif
