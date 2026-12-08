import Foundation
import SwiftUI

@MainActor
protocol FleetCalendarAPI {
    func calendarRead(_ path: String) async throws -> Record
    func calendarWrite(_ path: String, _ input: Fields) async throws -> Record
}

extension FleetStore: FleetCalendarAPI {
    func calendarRead(_ path: String) async throws -> Record {
        Record(try await result(path) as? Fields ?? [:])
    }

    func calendarWrite(_ path: String, _ input: Fields) async throws -> Record {
        guard canManageCalendar else { throw FleetError("Nur für Fuhrparkadministratoren.") }
        return try await action(path, input)
    }

    var calendarAPI: any FleetCalendarAPI {
        #if targetEnvironment(simulator)
        if let fixture = CalendarFixture.active { return fixture }
        #endif
        return self
    }
}

struct CalendarSource: Identifiable, Equatable {
    let id: String
    let name: String
    let available: Bool
    let visible: Bool

    init(_ record: Record) {
        id = record.id
        name = record.text("name")
        available = record.flag("available")
        visible = record.flag("visible")
    }
}

@MainActor @Observable
final class CalendarPreferences {
    private(set) var settings = Record()
    private(set) var sources: [CalendarSource] = []
    private(set) var targets: CalendarTargetOptions?
    private(set) var loading = false
    private(set) var saving = false
    private(set) var loaded = false
    var error = ""
    private var revision = 0

    func load(using api: any FleetCalendarAPI) async {
        guard !saving else { return }
        revision += 1
        let current = revision
        loading = true
        defer { if current == revision { loading = false } }
        do {
            let response = try await api.calendarRead("/api/calendar/settings")
            guard current == revision, !Task.isCancelled else { return }
            apply(response)
            error = ""
        } catch {
            guard current == revision, !Task.isCancelled else { return }
            self.error = "Kalendereinstellungen konnten nicht geladen werden."
        }
    }

    func setVisible(_ source: CalendarSource, _ visible: Bool, using api: any FleetCalendarAPI) async {
        guard source.available, loaded, !saving, !loading else { return }
        revision += 1
        saving = true
        defer { saving = false }
        do {
            _ = try await api.calendarWrite("/api/calendar/display", ["sourceId": source.id, "visible": visible])
            apply(try await api.calendarRead("/api/calendar/settings"))
            error = ""
        } catch {
            // Recover the authoritative shared selection, including changes by another device.
            do {
                apply(try await api.calendarRead("/api/calendar/settings"))
                self.error = "Auswahl konnte nicht gespeichert werden. Die aktuelle Auswahl wurde neu geladen."
            } catch {
                loaded = false
                self.error = "Speichern und erneutes Laden fehlgeschlagen. Bitte erneut laden."
            }
        }
    }

    func setTarget(kind: String, target: CalendarTarget, using api: any FleetCalendarAPI) async {
        guard loaded, !saving, !loading, targets?.allows(target) == true else { return }
        revision += 1
        saving = true
        defer { saving = false }
        do {
            // This endpoint returns targetOptions directly, without a wrapper.
            let response = try await api.calendarWrite("/api/calendar/targets", ["kind": kind, "target": target.rawValue])
            guard response.fields["defaults"] != nil else { throw FleetError("Zielvorgaben fehlen.") }
            targets = CalendarTargetOptions(response)
            error = ""
        } catch {
            if let fresh = try? await api.calendarRead("/api/calendar/settings") { apply(fresh) }
            else { loaded = false }
            self.error = "Zielkalender konnte nicht gespeichert werden. Bitte aktuelle Vorgaben prüfen und erneut versuchen."
        }
    }

    private func apply(_ response: Record) {
        settings = response
        targets = response.fields["targetOptions"] == nil ? nil : CalendarTargetOptions(response.object("targetOptions"))
        sources = response.rows("displaySources").map(CalendarSource.init)
        loaded = true
    }
}

enum CalendarDates {
    static func display(_ date: Date, format: String) -> String {
        let formatter = dateFormat(format)
        formatter.locale = Locale(identifier: "de_DE")
        return formatter.string(from: date)
    }

    static func parse(_ value: String) -> Date? {
        if value.count == 10 { return dateFormat("yyyy-MM-dd").date(from: value) }
        if value.count == 16 { return dateFormat("yyyy-MM-dd'T'HH:mm").date(from: value) }
        let iso = ISO8601DateFormatter()
        iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let date = iso.date(from: value) { return date }
        iso.formatOptions = [.withInternetDateTime]
        return iso.date(from: value)
    }

    static func label(start: Date, end: Date, allDay: Bool) -> String {
        if allDay {
            let last = fleetCalendar.date(byAdding: .day, value: -1, to: end) ?? start
            let firstText = dateFormat("dd.MM.yyyy").string(from: start)
            return fleetCalendar.isDate(start, inSameDayAs: last)
                ? firstText + " · Ganztägig"
                : firstText + " – " + dateFormat("dd.MM.yyyy").string(from: last) + " · Ganztägig"
        }
        return dateFormat("dd.MM.yyyy, HH:mm").string(from: start)
            + " – " + dateFormat("dd.MM.yyyy, HH:mm").string(from: end)
    }
}

struct FleetCalendarEvent: Identifiable {
    enum Kind { case reservation, visit, entry, google, external }
    let id: String
    let kind: Kind
    let record: Record
    let sourceID: String
    let source: String
    let start: Date
    let end: Date
    let allDay: Bool
    var title: String { record.text("title", "Termin") }
    var color: Color {
        switch kind {
        case .reservation, .entry: FleetTheme.accent
        case .visit: FleetTheme.amber
        case .google: FleetTheme.green
        case .external: Self.color(hex: record.text("color"))
        }
    }
    var kindLabel: String {
        switch kind {
        case .reservation: "Buchung"
        case .visit: "Werkstatt"
        case .entry: "Planung"
        case .google, .external: "Schreibgeschützt"
        }
    }
    func occurs(on day: Date) -> Bool {
        let begin = fleetCalendar.startOfDay(for: day)
        let next = fleetCalendar.date(byAdding: .day, value: 1, to: begin) ?? begin
        return start < next && end > begin
    }
    static func color(hex: String) -> Color {
        guard hex.count == 7, hex.hasPrefix("#"), let value = UInt32(hex.dropFirst(), radix: 16) else {
            return FleetTheme.accent
        }
        return Color(red: Double((value >> 16) & 255) / 255,
                     green: Double((value >> 8) & 255) / 255, blue: Double(value & 255) / 255)
    }
}

enum CalendarProjection {
    static func sources(payload: Record, settings: Record) -> [CalendarSource] {
        let response = payload.fields["displaySources"] != nil ? payload : settings
        return response.rows("displaySources").map(CalendarSource.init)
    }

    static func events(payload: Record, bootstrap: Record, week: Bool, asset: String = "",
                       sources: [CalendarSource]) -> [FleetCalendarEvent] {
        let visible = Set(sources.filter { $0.visible && $0.available }.map(\.id))
        let showFleet = week || visible.contains("fleet")
        var result: [FleetCalendarEvent] = []
        func append(_ records: [Record], kind: FleetCalendarEvent.Kind, sourceID: String, source: String) {
            for (index, record) in records.enumerated() {
                guard let start = CalendarDates.parse(record.text("start")),
                      let end = CalendarDates.parse(record.text("end")), end > start else { continue }
                let actualID = record.text("sourceId", sourceID)
                if !week && !visible.contains(actualID) { continue }
                if week && !asset.isEmpty {
                    switch kind {
                    case .reservation:
                        guard bootstrap.rows("requests").contains(where: {
                            $0.id == record.id && [$0.text("vehicleId"), $0.text("towVehicleId")].contains(asset)
                        }) else { continue }
                    case .visit:
                        guard record.text("vehicle_id") == asset else { continue }
                    case .google, .external:
                        guard (record.fields["assetIds"] as? [String] ?? []).contains(asset) else { continue }
                    case .entry: break
                    }
                }
                // Google currently supplies no IDs; use content plus occurrence index to preserve duplicates.
                let key = record.id.isEmpty
                    ? [record.text("start"), record.text("end"), record.text("title"), String(index)].joined(separator: "|")
                    : record.id
                result.append(FleetCalendarEvent(
                    id: String(describing: kind) + ":" + actualID + ":" + key, kind: kind, record: record,
                    sourceID: actualID, source: record.text("source", source),
                    start: start, end: end,
                    allDay: record.flag("allDay") || record.flag("all_day") || record.text("start").count == 10))
            }
        }
        if showFleet {
            append(payload.rows("reservations"), kind: .reservation, sourceID: "fleet", source: "Eigener Fuhrparkkalender")
            append(payload.rows("entries"), kind: .entry, sourceID: "fleet", source: "Eigener Fuhrparkkalender")
            let visits = bootstrap.rows("visits").filter {
                $0.text("status") != "Abgesagt" && (week || $0.text("calendar_target") != "google")
            }.map { visit in
                var fields = visit.fields
                let range = visit.object("calendarRange")
                fields["start"] = range.text("start", visit.text("start"))
                fields["end"] = range.text("end", visit.text("finish"))
                fields["title"] = visit.text("callsign") + " · " + visit.text("shop")
                return Record(fields)
            }
            append(visits, kind: .visit, sourceID: "fleet", source: "Eigener Fuhrparkkalender")
        }
        // The server removes Google copies only when fleet is visible. Do not remove them here.
        append(payload.rows("events"), kind: .google, sourceID: "google", source: "Google Kalender")
        append(payload.rows("externalEvents"), kind: .external, sourceID: "", source: "Externer Kalender")
        return result.sorted { $0.start == $1.start ? $0.id < $1.id : $0.start < $1.start }
    }

    static func warnings(payload: Record, sources: [CalendarSource], week: Bool) -> [String] {
        let visible = Set(sources.filter { $0.available && $0.visible }.map(\.id))
        var warnings = payload.rows("sourceWarnings").filter { week || visible.contains($0.text("sourceId")) }
            .map { $0.text("source") + ": " + $0.text("message") }
        if (week || visible.contains("google")) && !payload.text("googleError").isEmpty {
            // Provider errors can contain private subscription URLs; keep UI messages generic.
            warnings.append("Google Kalender: Termine konnten nicht vollständig geladen werden.")
        }
        return warnings
    }
}
