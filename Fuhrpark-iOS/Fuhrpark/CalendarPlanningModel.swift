import Foundation
import Observation

enum CalendarTarget: String, CaseIterable, Identifiable {
    case fleet, google, both
    var id: String { rawValue }
    var title: String {
        switch self {
        case .fleet: "Eigener Fuhrparkkalender"
        case .google: "Google Kalender"
        case .both: "Beide Kalender"
        }
    }
}

struct CalendarTargetOptions: Equatable {
    let booking: CalendarTarget
    let workshop: CalendarTarget
    let entry: CalendarTarget
    let googleWritable: Bool

    init(_ record: Record) {
        let defaults = record.object("defaults")
        booking = CalendarTarget(rawValue: defaults.text("booking")) ?? .fleet
        workshop = CalendarTarget(rawValue: defaults.text("workshop")) ?? .fleet
        entry = CalendarTarget(rawValue: defaults.text("entry")) ?? .fleet
        googleWritable = record.flag("googleWritable")
    }

    func target(for kind: String) -> CalendarTarget {
        switch kind {
        case "booking": booking
        case "workshop": workshop
        default: entry
        }
    }

    func allows(_ target: CalendarTarget) -> Bool { target == .fleet || googleWritable }
}

@MainActor @Observable
final class CalendarEntryDraft {
    enum Operation { case save, delete, retry }
    private(set) var record: Record
    var title: String
    var start: Date
    var finish: Date
    var allDay: Bool
    private(set) var target: CalendarTarget
    private(set) var options: CalendarTargetOptions?
    private(set) var working = false
    private(set) var missing = false
    private(set) var completed = false
    private(set) var error = ""
    private(set) var message = ""
    private(set) var uncertain = false
    let requestKey = key()
    private var submittedCreate: Fields?
    private var targetWasSelected = false

    init(day: Date, record: Record = Record(), options: CalendarTargetOptions? = nil) {
        self.record = record
        title = record.text("title")
        let dayStart = fleetCalendar.date(bySettingHour: 9, minute: 0, second: 0, of: day) ?? day
        let beginning = CalendarDates.parse(record.text("start")) ?? dayStart
        let end = CalendarDates.parse(record.text("end")) ?? beginning.addingTimeInterval(3600)
        let isAllDay = record.flag("allDay")
        start = beginning
        allDay = isAllDay
        finish = isAllDay ? shift(end, -1) : end
        target = CalendarTarget(rawValue: record.text("calendarTarget")) ?? options?.entry ?? .fleet
        if !record.id.isEmpty { target = CalendarTarget(rawValue: record.text("calendarTarget")) ?? .fleet }
        self.options = options
        targetWasSelected = !record.id.isEmpty
    }

    var isNew: Bool { record.id.isEmpty }
    var pending: Bool { record.text("syncState") == "pending" }
    var deletePending: Bool { record.flag("deletePending") }
    var fieldsLocked: Bool { working || uncertain || missing || deletePending || completed }
    var canSave: Bool {
        !working && !missing && !deletePending && !title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && (!isNew || uncertain || options?.allows(target) == true)
    }

    func configure(_ value: CalendarTargetOptions) {
        options = value
        if !targetWasSelected && isNew && submittedCreate == nil {
            target = value.entry
        }
    }

    func selectTarget(_ value: CalendarTarget) {
        guard isNew, !fieldsLocked, options?.allows(value) == true else { return }
        target = value
        targetWasSelected = true
    }

    func loadOptions(using api: any FleetCalendarAPI) async {
        do {
            let response = try await api.calendarRead("/api/calendar/settings")
            guard response.fields["targetOptions"] != nil else {
                throw FleetError("Zielkalender sind auf dem Server noch nicht verfügbar.")
            }
            configure(CalendarTargetOptions(response.object("targetOptions")))
        } catch {
            self.error = "Zielkalender konnten nicht geladen werden. Bitte erneut laden."
        }
    }

    func perform(_ operation: Operation, using api: any FleetCalendarAPI, authorized: Bool) async {
        guard authorized else { error = "Nur für Fuhrparkadministratoren."; return }
        guard !working, !missing, !completed else { return }
        if operation != .save && isNew { return }
        var input: Fields
        if operation == .save {
            let beginning = allDay ? fleetCalendar.startOfDay(for: start) : start
            let ending = allDay ? shift(fleetCalendar.startOfDay(for: finish), 1) : finish
            guard ending > beginning, !title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
                error = "Titel ausfüllen und ein Ende nach dem Beginn wählen."
                return
            }
            if isNew && !uncertain && options?.allows(target) != true {
                error = "Bitte die Google-Schreibberechtigung prüfen oder den Fuhrparkkalender wählen."
                return
            }
            input = ["title": title, "start": timestamp(beginning), "end": timestamp(ending), "allDay": allDay]
            if isNew {
                input["calendarTarget"] = target.rawValue
                input["requestKey"] = requestKey
                // Freeze the exact creation request until its outcome is known.
                input = submittedCreate ?? input
                submittedCreate = input
            } else {
                input["id"] = record.id
                input["version"] = record.number("version")
            }
        } else {
            input = record.identity
            input["action"] = operation == .delete ? "delete" : "retry"
        }
        working = true
        error = ""
        message = ""
        defer { working = false }
        do {
            let response = try await api.calendarWrite("/api/calendar/entries", input)
            guard !response.id.isEmpty, response.number("version") > 0 else {
                throw FleetError("Unvollständige Serverantwort.")
            }
            var fields = record.fields.merging(input) { _, new in new }
            fields.merge(response.fields) { _, new in new }
            fields.removeValue(forKey: "action")
            fields["deletePending"] = response.flag("deleted") || operation == .delete || record.flag("deletePending")
            record = Record(fields)
            target = CalendarTarget(rawValue: response.text("calendarTarget")) ?? target
            uncertain = false
            submittedCreate = nil
            if response.flag("deleted") {
                completed = true
                message = "Termin gelöscht."
            } else if pending {
                message = deletePending ? "Löschung angenommen. Die Löschung bei Google steht noch aus."
                    : "Änderung lokal angenommen. Der Google-Abgleich steht noch aus."
            } else {
                completed = true
                message = "Gespeichert in: " + target.title
            }
        } catch {
            let wasNew = isNew
            uncertain = wasNew && !((error as? FleetError)?.statusCode.map { (400..<500).contains($0) } ?? false)
            self.error = uncertain
                ? "Die Serverantwort ist unklar. Erneut senden verwendet denselben Terminschlüssel und legt keinen zweiten Termin an."
                : "Änderung nicht bestätigt. Bitte aktuelle Daten prüfen und erneut versuchen."
            await reconcile(using: api, id: wasNew ? requestKey : record.id, wasNew: wasNew)
            if wasNew && !uncertain { submittedCreate = nil }
        }
    }

    private func reconcile(using api: any FleetCalendarAPI, id: String, wasNew: Bool) async {
        // Unfiltered entries also include Google-only entries hidden in the month view.
        let originalStart = CalendarDates.parse(record.text("start")) ?? start
        let month = dateFormat("yyyy-MM").string(from: originalStart)
        do {
            let all = try await api.calendarRead("/api/calendar?month=" + month)
            let display = try await api.calendarRead("/api/calendar?month=" + month + "&view=display")
            let records = display.rows("managedEntries") + all.rows("entries")
            if let fresh = records.first(where: { $0.id == id }) {
                record = fresh
                title = fresh.text("title")
                start = CalendarDates.parse(fresh.text("start")) ?? start
                allDay = fresh.flag("allDay")
                let end = CalendarDates.parse(fresh.text("end")) ?? finish
                finish = allDay ? shift(end, -1) : end
                target = CalendarTarget(rawValue: fresh.text("calendarTarget")) ?? .fleet
                uncertain = false
                submittedCreate = nil
                error = wasNew ? "" : "Die aktuellen Werte wurden neu geladen. Bitte prüfen und die gewünschte Aktion erneut ausführen."
                if wasNew {
                    message = pending ? "Termin angenommen. Google-Abgleich ausstehend." : "Der Termin wurde bereits gespeichert."
                    completed = !pending
                }
            } else if !wasNew {
                missing = true
                error = "Der Termin ist in diesem Zeitraum nicht mehr vorhanden. Bitte Kalender neu laden."
            }
        } catch {
            // Keep the original payload and key when the server cannot confirm the outcome.
        }
    }
}

