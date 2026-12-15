#if targetEnvironment(simulator)
import SwiftUI

@MainActor @Observable
final class MobileFixture {
    static let shared = MobileFixture()
    static var active: MobileFixture? {
        ProcessInfo.processInfo.arguments.contains("--offline-acceptance") ? shared : nil
    }
    var offline = false
    var slow = false
    var loseNextReportResponse = false
    var roles = ["fleet", "material"]
    var accountID = "test-account-a"
    var savedReports: [String: Fields] = [:]
    var handoverCount = 0
    var revision = 1
    let calendar = CalendarFixture()
    var profile: Record { Record(["accountId": accountID, "roles": roles]) }
    let vehicleID = "test-vehicle"
    var vehicleDeleted = false
    var tasks: [Fields] = []
    private var state: Fields {
        ["vehicles": vehicles, "requests": [], "defects": [], "visits": [], "tasks": tasks,
         "me": ["roles": ["admin"], "rights": ["aufgaben"]]] as Fields
    }
    var vehicles: [Fields] {
        vehicleDeleted ? [] : [["id": vehicleID, "name": "TEST 41/71/70", "type": "RTW", "inspectionDate": "2027-01-15"]]
    }
    var material: [Fields] { [["id": "test-material", "vehicleId": vehicleID, "callsign": "TEST 41/71/70",
        "item": "Testtasche", "issue": "Fehlt", "description": "Nur Testdaten", "assessment": "Unsicher",
        "status": "Neu", "blocked": true, "version": 1, "createdAt": 1796500000000,
        "history": [["at": 1796500000000, "blocked": true, "note": "Testsperre"]]]] }

    func respond(_ path: String, _ body: Fields?) async throws -> Data {
        // Capture at request time so tests can deliberately release old responses after a selection change.
        let fail = offline
        let delay = slow
        if delay { try? await Task.sleep(for: .seconds(2)) }
        if fail { throw URLError(.notConnectedToInternet) }
        let value: Any
        if path == "/api/session" {
            if roles.isEmpty { throw FleetError("Testrolle entzogen.", statusCode: 401) }
            value = profile.fields
        } else if path == "/api/device-logout" { value = ["signedOut": true] }
        else if path == "/api/defect-vehicles" { value = vehicles }
        else if path == "/api/bootstrap" {
            guard roles.contains("fleet") else { throw FleetError("Kein Fuhrparkzugang.", statusCode: 403) }
            value = state
        } else if path == "/api/vehicles/delete" {
            vehicleDeleted = true
            value = state
        } else if path == "/api/tasks/create", let body {
            let id = body["id"] as? String ?? ""
            if !tasks.contains(where: { $0["id"] as? String == id }) {
                tasks.append(["id": id, "title": body["title"] ?? "", "note": body["note"] ?? "",
                    "due": body["due"] ?? "", "created_by": "test@example.org", "created_at": 1797340000000])
            }
            value = state
        } else if path == "/api/tasks/delete", let body {
            tasks.removeAll { $0["id"] as? String == body["id"] as? String }
            value = state
        } else if path == "/api/material/list" {
            guard roles.contains("material") else { throw FleetError("Kein Materialzugang.", statusCode: 403) }
            value = material
        } else if path.hasPrefix("/api/calendar") {
            if let body { value = try await calendar.calendarWrite(path, body).fields }
            else { value = try await calendar.calendarRead(path).fields }
        } else if path == "/api/checklist-overview" || path == "/api/checklist-runs/resolve" {
            value = ["due": [], "open": [], "recent": [], "problemKinds": [:]] as Fields
        } else if path.hasPrefix("/api/checklist-vehicle") {
            value = ["templates": [["id": "fixture-check", "title": "Fahrzeugcheck"]]] as Fields
        } else if path.hasPrefix("/api/known-defects") { value = [] as [Fields] }
        else if path == "/api/defect-report", let body {
            let id = body["requestKey"] as? String ?? ""
            savedReports[accountID + ":" + id] = body
            if loseNextReportResponse {
                loseNextReportResponse = false
                throw URLError(.networkConnectionLost)
            }
            value = ["received": true]
        } else if path.hasPrefix("/api/handover") {
            let url = URLComponents(string: "https://test.invalid" + path)
            let role = url?.queryItems?.first(where: { $0.name == "role" })?.value ?? ""
            guard roles.contains(role) else { throw FleetError("Keine Berechtigung.", statusCode: 403) }
            if let body {
                guard body["revision"] as? Int == revision else { throw FleetError("Stand geändert.", statusCode: 409) }
                handoverCount += 1
                value = ["confirmed": true, "accountId": accountID, "role": role, "seenAt": Int(Date().timeIntervalSince1970 * 1000)]
            } else {
                value = ["vehicle": ["id": vehicleID, "name": "TEST 41/71/70"], "revision": revision,
                         "snapshotKey": "test-\(revision)", "blocks": ["Materialsperre"],
                         "defects": [], "material": [["id": "test-material", "area": "material", "title": "Testtasche fehlt", "blocked": true]],
                         "nextBooking": ["id": "test-booking", "title": "Testfahrt", "start": "2027-01-20T10:00", "end": "2027-01-20T12:00"]] as Fields
            }
        } else if path == "/api/push/device" { value = ["configured": false] }
        else { throw FleetError("Nicht implementierte Test-API: " + path, statusCode: 404) }
        return try JSONSerialization.data(withJSONObject: value)
    }
}

struct MobileAcceptanceRoot: View {
    @State private var store = FleetStore(fixture: .shared)
    @State private var controls = false
    var body: some View {
        AppEntry().environment(store)
            .overlay(alignment: .topTrailing) {
                Button("Testnetz") { controls = true }.font(.caption).padding(8).background(.regularMaterial).padding(.trailing, 12)
            }
            .sheet(isPresented: $controls) {
                NavigationStack {
                    Form {
                        Toggle("Offline", isOn: Binding(get: { MobileFixture.shared.offline }, set: { MobileFixture.shared.offline = $0 }))
                        Toggle("Langsame Antworten", isOn: Binding(get: { MobileFixture.shared.slow }, set: { MobileFixture.shared.slow = $0 }))
                        Toggle("Nächste Versandantwort verlieren", isOn: Binding(get: { MobileFixture.shared.loseNextReportResponse }, set: { MobileFixture.shared.loseNextReportResponse = $0 }))
                        Button("Fuhrpark-Rolle entziehen") {
                            MobileFixture.shared.roles = ["material"]
                            Task { await store.validateAccess(); controls = false }
                        }
                        Button("Testkonto A anmelden") {
                            MobileFixture.shared.accountID = "test-account-a"
                            MobileFixture.shared.roles = ["fleet", "material"]
                            Task { try? await store.login(); controls = false }
                        }
                        Button("Testkonto B anmelden") {
                            MobileFixture.shared.accountID = "test-account-b"
                            MobileFixture.shared.roles = ["material"]
                            Task { try? await store.login(); controls = false }
                        }
                        Text("\(MobileFixture.shared.savedReports.count) eindeutige Testmeldungen")
                    }
                    .navigationTitle("Nur lokale Testdaten")
                    .toolbar { Button("Fertig") { controls = false } }
                }
            }
    }
}
#endif
