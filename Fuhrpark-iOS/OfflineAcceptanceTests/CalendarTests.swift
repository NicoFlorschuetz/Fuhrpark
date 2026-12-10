#if targetEnvironment(simulator)
import Testing
import Foundation
@testable import Fuhrpark

@Suite @MainActor
struct CalendarTests {
    @Test(arguments: [
        ["fleet"], ["google"], ["ics-demo"],
        ["fleet", "google", "ics-demo"], [String]()
    ])
    func selection(_ selection: [String]) async throws {
        let api = CalendarFixture()
        api.visible = Set(selection)
        let payload = try await api.calendarRead("/api/calendar?month=2026-12&view=display")
        let sources = CalendarProjection.sources(payload: payload, settings: api.settings)
        let events = CalendarProjection.events(payload: payload, bootstrap: api.bootstrap, week: false, sources: sources)
        #expect(Set(events.map(\.sourceID)).isSubset(of: Set(selection)))
        #expect(events.filter { $0.kind == .visit }.count == (selection.contains("fleet") ? 1 : 0))
        #expect(events.filter { $0.kind == .reservation }.count == (selection.contains("fleet") ? 1 : 0))
        let copies = events.filter { $0.title.hasPrefix("Google-Kopie") }
        #expect(copies.count == (selection.contains("google") && !selection.contains("fleet") ? 2 : 0))
        if selection.isEmpty { #expect(events.isEmpty) }
    }

    @Test func unavailableGoogleAndEmptyCalendarNames() async throws {
        let api = CalendarFixture()
        api.connected = false
        let preferences = CalendarPreferences()
        await preferences.load(using: api)
        let google = try #require(preferences.sources.first { $0.id == "google" })
        #expect(!google.available)
        await preferences.setVisible(google, false, using: api)
        #expect(!api.calls.contains("/api/calendar/display"))
        let response = Record(["displaySources": [["id": "empty", "name": "Leerer Kalender", "available": true, "visible": true]]])
        #expect(CalendarProjection.sources(payload: response, settings: Record()).map(\.name) == ["Leerer Kalender"])
    }

    @Test func failedSaveReloadsSharedSelection() async throws {
        let api = CalendarFixture()
        let preferences = CalendarPreferences()
        await preferences.load(using: api)
        let source = try #require(preferences.sources.first { $0.id == "fleet" })
        api.visible.remove("google") // Another device changes the shared selection.
        api.failNextSave = true
        await preferences.setVisible(source, false, using: api)
        #expect(preferences.sources.first { $0.id == "fleet" }?.visible == true)
        #expect(preferences.sources.first { $0.id == "google" }?.visible == false)
        #expect(!preferences.error.isEmpty)
        #expect(!preferences.saving)
        await preferences.setVisible(source, false, using: api)
        #expect(preferences.sources.first { $0.id == "fleet" }?.visible == false)
        #expect(preferences.error.isEmpty)
    }

    @Test func weekAndWarningsIgnoreDisplaySelection() async throws {
        let api = CalendarFixture()
        api.visible = []
        api.sourceFailure = true
        let month = try await api.calendarRead("/api/calendar?month=2026-12&view=display")
        #expect(CalendarProjection.warnings(payload: month, sources: [], week: false).isEmpty)
        let week = try await api.calendarRead("/api/calendar?week=2026-12-01")
        let events = CalendarProjection.events(payload: week, bootstrap: api.bootstrap, week: true, sources: [])
        #expect(events.contains { $0.kind == .visit })
        #expect(events.contains { $0.kind == .reservation })
        #expect(CalendarProjection.warnings(payload: week, sources: [], week: true).count == 1)
    }

    @Test func allDayMultipleDaysAndDST() throws {
        let payload = Record(["entries": [
            ["id": "day", "title": "Ein Tag", "start": "2026-12-05", "end": "2026-12-06"],
            ["id": "multiple", "title": "Mehrere Tage", "start": "2026-12-05", "end": "2026-12-08"],
            ["id": "dst", "title": "Sommerzeit", "start": "2027-03-28T00:00", "end": "2027-03-29T00:00", "allDay": true]
        ]])
        let source = CalendarSource(Record(["id": "fleet", "available": true, "visible": true]))
        let events = CalendarProjection.events(payload: payload, bootstrap: Record(), week: false, sources: [source])
        let day = try #require(events.first { $0.record.id == "day" })
        #expect(day.occurs(on: try #require(CalendarDates.parse("2026-12-05"))))
        #expect(!day.occurs(on: try #require(CalendarDates.parse("2026-12-06"))))
        let multi = try #require(events.first { $0.record.id == "multiple" })
        #expect(multi.occurs(on: try #require(CalendarDates.parse("2026-12-07"))))
        #expect(!multi.occurs(on: try #require(CalendarDates.parse("2026-12-08"))))
        let dst = try #require(events.first { $0.record.id == "dst" })
        #expect(dst.end.timeIntervalSince(dst.start) == 23 * 3600)
        #expect(CalendarDates.label(start: dst.start, end: dst.end, allDay: true) == "28.03.2027 · Ganztägig")
        #expect(CalendarDates.parse("2026-12-05T23:30:00Z") == CalendarDates.parse("2026-12-06T00:30"))
    }

    @Test func entriesConflictRolesAndPrivateLink() async throws {
        let api = CalendarFixture()
        let original = try #require(api.entries.first)
        _ = try await api.calendarWrite("/api/calendar/entries", original.merging(["title": "Geändert"]) { _, new in new })
        await #expect(throws: (any Error).self) {
            _ = try await api.calendarWrite("/api/calendar/entries", original.merging(["action": "delete"]) { _, new in new })
        }
        let grant = try await api.calendarWrite("/api/calendar/links", ["name": "Test"])
        #expect(!grant.text("url").isEmpty)
        #expect((try await api.calendarRead("/api/calendar/settings")).rows("links").allSatisfy { $0.text("url").isEmpty })
        api.materialRole = true
        await #expect(throws: (any Error).self) {
            _ = try await api.calendarRead("/api/calendar/settings")
        }
        await #expect(throws: (any Error).self) {
            _ = try await api.calendarWrite("/api/calendar/display", ["sourceId": "fleet", "visible": false])
        }
    }

    @Test func optionalArraysDefaultEmpty() {
        #expect(CalendarProjection.events(payload: Record(), bootstrap: Record(), week: true, sources: []).isEmpty)
    }
}

#endif
