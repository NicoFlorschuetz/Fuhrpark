import Foundation
import Testing
@testable import CalendarLogic

@Suite @MainActor
struct CalendarTargetsTests {
    private func date(_ string: String) throws -> Date { try #require(CalendarDates.parse(string)) }

    private func draft(_ api: CalendarFixture, target: CalendarTarget = .fleet) throws -> CalendarEntryDraft {
        let draft = CalendarEntryDraft(day: try date("2026-12-12"), options: CalendarTargetOptions(Record(api.targetOptions)))
        draft.title = "Ausbildung"
        draft.start = try date("2026-12-12T18:00")
        draft.finish = try date("2026-12-12T20:00")
        draft.selectTarget(target)
        return draft
    }

    @Test func fleetCreationAndRequestIdentity() async throws {
        let api = CalendarFixture()
        api.entries = []
        let draft = try draft(api)
        await draft.perform(.save, using: api, authorized: true)
        let sent = try #require(api.writes.first).input
        #expect(sent["start"] as? String == "2026-12-12T18:00")
        #expect(sent["end"] as? String == "2026-12-12T20:00")
        #expect(sent["calendarTarget"] as? String == "fleet")
        #expect(draft.requestKey.range(of: "^[a-f0-9]{32}$", options: .regularExpression) != nil)
        #expect(sent["requestKey"] as? String == draft.requestKey)
        #expect(draft.completed && draft.record.text("syncState") == "local")
        #expect(api.entries.count == 1)
    }

    @Test func allDayExclusiveEndAndSummerTime() async throws {
        let api = CalendarFixture()
        let draft = try draft(api)
        draft.allDay = true
        draft.start = try date("2027-03-28T18:00")
        draft.finish = try date("2027-03-29T20:00")
        await draft.perform(.save, using: api, authorized: true)
        let sent = Record(try #require(api.writes.first).input)
        #expect(sent.text("start") == "2027-03-28T00:00")
        #expect(sent.text("end") == "2027-03-30T00:00")
        #expect(try date(sent.text("end")).timeIntervalSince(date(sent.text("start"))) == 47 * 3600)
    }

    @Test func commonDefaultsAndGoogleWritePermission() async throws {
        let api = CalendarFixture()
        let preferences = CalendarPreferences()
        await preferences.load(using: api)
        await preferences.setTarget(kind: "workshop", target: .google, using: api)
        #expect(preferences.targets?.workshop == .google)
        #expect(preferences.targets?.booking == .fleet)
        #expect(api.writes.last?.input["kind"] as? String == "workshop")
        api.googleWritable = false
        await preferences.load(using: api)
        let count = api.writes.count
        await preferences.setTarget(kind: "entry", target: .both, using: api)
        #expect(api.writes.count == count)
        await preferences.setTarget(kind: "workshop", target: .fleet, using: api)
        #expect(preferences.targets?.workshop == .fleet)
    }

    @Test func defaultsFailureReloadsServerState() async {
        let api = CalendarFixture()
        let preferences = CalendarPreferences()
        await preferences.load(using: api)
        api.defaults["booking"] = "both"
        api.failNextSave = true
        await preferences.setTarget(kind: "entry", target: .google, using: api)
        #expect(!preferences.error.isEmpty)
        #expect(preferences.targets?.booking == .both)
        #expect(preferences.targets?.entry == .fleet)
    }

    @Test func existingTargetSurvivesDefaultChanges() async throws {
        let api = CalendarFixture()
        let created = try draft(api, target: .google)
        await created.perform(.save, using: api, authorized: true)
        api.defaults["entry"] = "fleet"
        let editor = CalendarEntryDraft(day: created.start, record: created.record)
        await editor.loadOptions(using: api)
        editor.selectTarget(.fleet)
        #expect(editor.target == .google)
        editor.title = "Nachbesprechung"
        await editor.perform(.save, using: api, authorized: true)
        #expect(api.writes.last?.input["calendarTarget"] == nil)
        #expect(editor.record.text("calendarTarget") == "google")
        #expect(editor.record.number("version") == 2)
        let newDraft = CalendarEntryDraft(day: created.start)
        await newDraft.loadOptions(using: api)
        #expect(newDraft.target == .fleet)
        api.defaults["entry"] = "both"
        await newDraft.loadOptions(using: api)
        #expect(newDraft.target == .both)
        newDraft.selectTarget(.fleet)
        await newDraft.loadOptions(using: api)
        #expect(newDraft.target == .fleet)
    }

    @Test func lostResponseRetriesExactCreation() async throws {
        let api = CalendarFixture()
        api.entries = []
        let draft = try draft(api, target: .both)
        api.loseNextResponse = true
        await draft.perform(.save, using: api, authorized: true)
        #expect(draft.uncertain && draft.fieldsLocked && !draft.completed)
        #expect(api.entries.count == 1)
        let first = try JSONSerialization.data(withJSONObject: #require(api.writes.first).input, options: .sortedKeys)
        api.readFailure = false
        await draft.perform(.save, using: api, authorized: true)
        let second = try JSONSerialization.data(withJSONObject: #require(api.writes.last).input, options: .sortedKeys)
        #expect(first == second)
        #expect(api.entries.count == 1)
        #expect(draft.completed && !draft.uncertain)
    }

    @Test func pendingGoogleAndPendingDeletionCanRetry() async throws {
        let api = CalendarFixture()
        api.googleOffline = true
        let draft = try draft(api, target: .google)
        await draft.perform(.save, using: api, authorized: true)
        #expect(!draft.isNew && draft.pending && !draft.completed)
        #expect(!draft.record.text("syncError").isEmpty)
        api.googleOffline = false
        await draft.perform(.retry, using: api, authorized: true)
        #expect(draft.completed && draft.record.text("syncState") == "synced")
        let editor = CalendarEntryDraft(day: draft.start, record: draft.record)
        api.googleOffline = true
        await editor.perform(.delete, using: api, authorized: true)
        #expect(editor.deletePending && editor.pending && !editor.canSave)
        let payload = try await api.calendarRead("/api/calendar?month=2026-12&view=display")
        #expect(payload.rows("managedEntries").contains { $0.id == editor.record.id })
        #expect(!payload.rows("entries").contains { $0.id == editor.record.id })
        api.googleOffline = false
        await editor.perform(.retry, using: api, authorized: true)
        #expect(editor.completed && editor.record.flag("deleted"))
        #expect(!api.entries.contains { Record($0).id == editor.record.id })
        #expect(Set(try #require(api.writes.last).input.keys) == ["id", "version", "action"])
    }

    @Test(arguments: [CalendarTarget.google, .both])
    func targetsDoNotDuplicateManagedEntries(_ target: CalendarTarget) async throws {
        let api = CalendarFixture()
        api.entries = []
        let draft = try draft(api, target: target)
        await draft.perform(.save, using: api, authorized: true)
        for visible: Set<String> in [["fleet", "google"], ["fleet"], ["google"], []] {
            api.visible = visible
            let payload = try await api.calendarRead("/api/calendar?month=2026-12&view=display")
            let events = CalendarProjection.events(payload: payload, bootstrap: api.bootstrap, week: false,
                sources: CalendarProjection.sources(payload: payload, settings: api.settings))
            let expected = visible.contains("google") || (target == .both && visible.contains("fleet"))
            #expect(events.filter { $0.title == "Ausbildung" }.count == (expected ? 1 : 0))
        }
    }

    @Test func workshopTargetAndWeekAreIndependent() {
        let bootstrap = Record(["visits": [
            ["id": "google", "calendar_target": "google", "start": "2026-12-12T18:00", "finish": "2026-12-12T20:00"],
            ["id": "both", "calendar_target": "both", "start": "2026-12-12T18:00", "finish": "2026-12-12T20:00"],
            ["id": "legacy", "start": "2026-12-12T18:00", "finish": "2026-12-12T20:00"]
        ]])
        let sources = [CalendarSource(Record(["id": "fleet", "visible": true, "available": true]))]
        let month = CalendarProjection.events(payload: Record(), bootstrap: bootstrap, week: false, sources: sources)
        #expect(Set(month.map { $0.record.id }) == ["both", "legacy"])
        let week = CalendarProjection.events(payload: Record(), bootstrap: bootstrap, week: true, sources: [])
        #expect(week.count == 3)
    }

    @Test func unauthorizedCreationDoesNotWrite() async throws {
        let api = CalendarFixture()
        let draft = try draft(api)
        await draft.perform(.save, using: api, authorized: false)
        #expect(api.writes.isEmpty)
        #expect(!draft.error.isEmpty)
        api.materialRole = true
        await #expect(throws: (any Error).self) {
            _ = try await api.calendarWrite("/api/calendar/targets", ["kind": "entry", "target": "fleet"])
        }
    }
}
