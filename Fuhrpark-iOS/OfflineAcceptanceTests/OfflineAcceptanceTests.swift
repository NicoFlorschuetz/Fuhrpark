import Testing
import Foundation
@testable import Fuhrpark

@Suite(.serialized) @MainActor
struct OfflineAcceptanceTests {
    @Test func refreshKeepsSameSelectionAndRejectsLateResponses() async throws {
        let model = ReliableSnapshot()
        await model.load(key: "week-a") { Record(["title": "A"]) }
        let stamp = model.updatedAt
        let delayed = Task { await model.load(key: "week-a") {
            try? await Task.sleep(for: .milliseconds(150))
            return Record(["title": "late A"])
        } }
        try await Task.sleep(for: .milliseconds(20))
        #expect(model.loading)
        #expect(model.value.text("title") == "A")
        await model.load(key: "week-b") { Record(["title": "B"]) }
        await delayed.value
        #expect(model.matches("week-b"))
        #expect(!model.matches("week-a"))
        #expect(model.value.text("title") == "B")
        await model.load(key: "week-b") { throw URLError(.notConnectedToInternet) }
        #expect(model.value.text("title") == "B")
        #expect(!model.error.isEmpty)
        #expect(stamp != nil)
        await model.load(key: "month-c") { throw URLError(.notConnectedToInternet) }
        #expect(!model.matches("month-c"))
        #expect(model.value.fields.isEmpty)
    }

    @Test func offlineLogoutInvalidatesInFlightResponses() async throws {
        let fixture = MobileFixture()
        let store = FleetStore(fixture: fixture)
        await store.validateAccess()
        fixture.slow = true
        let pending = Task { try await store.refresh() }
        try await Task.sleep(for: .milliseconds(30))
        fixture.offline = true
        fixture.slow = false
        try await store.logout()
        #expect(!store.signedIn)
        #expect(store.access == nil)
        #expect(store.data.fields.isEmpty)
        #expect(store.logoutMessage.contains("nicht erreichbar"))
        _ = try? await pending.value
        #expect(store.data.fields.isEmpty)
    }

    @Test func rememberedAreaNeverBypassesRoleRevocation() async throws {
        let fixture = MobileFixture()
        let store = FleetStore(fixture: fixture)
        await store.validateAccess()
        store.access?.remember(.fleet)
        #expect(store.access?.lastArea == .fleet)
        fixture.roles = ["material"]
        await store.validateAccess()
        #expect(store.rolesConfirmed)
        #expect(store.access?.lastArea == nil)
        #expect(store.access?.allowsFleet == false)
        #expect(store.access?.allowsMaterial == true)
        fixture.roles = []
        await store.validateAccess()
        #expect(!store.signedIn)
        #expect(!store.rolesConfirmed)
    }

    @Test func printedQRStrictlyValidatesExistingFormat() {
        let origin = "https://fleet.invalid"
        #expect(VehicleQR.vehicleID(origin + "/maengelmeldung?fahrzeug=AK%20W%C3%BC%2041%2F71%2F70", origin: origin) == "AK Wü 41/71/70")
        for value in ["https://evil.invalid/maengelmeldung?fahrzeug=a", origin + "/api/vehicles?fahrzeug=a",
                      origin + "/maengelmeldung?fahrzeug=a&fahrzeug=b", "javascript:alert(1)",
                      "https://user@fleet.invalid/maengelmeldung?fahrzeug=a", origin + "/maengelmeldung?fahrzeug=a#evil"] {
            #expect(VehicleQR.vehicleID(value, origin: origin) == nil)
        }
    }

    @Test func printedQRFromFormerAddressStillWorks() {
        // Alte Karten ohne Kürzel gehören zu Würzburg; das Ergebnis hängt also vom gespeicherten Kürzel ab.
        let saved = UserDefaults.standard.string(forKey: "organisation")
        defer { UserDefaults.standard.set(saved, forKey: "organisation") }
        // Früheres Kürzel WUE gilt als JUHW; Karten mit /wue und ohne Kürzel bleiben gültig.
        UserDefaults.standard.set("wue", forKey: "organisation")
        #expect(FleetStore.organisation == "juhw")
        #expect(FleetStore.origin == "https://fuhrpark-planer.de/juhw")
        let path = "/maengelmeldung?fahrzeug=AK%20W%C3%BC%2041%2F71%2F70"
        #expect(VehicleQR.vehicleID(FleetStore.origin + path) == "AK Wü 41/71/70")
        for legacy in FleetStore.legacyOrigins {
            #expect(VehicleQR.vehicleID(legacy + path) == "AK Wü 41/71/70")
        }
        #expect(VehicleQR.vehicleID("https://evil.invalid" + path) == nil)
    }

    @Test func encryptedDraftSurvivesRestartAndIsAccountSeparated() throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let encryptionKey = Data(repeating: 9, count: 32)
        let vault = try DraftVault(accountID: "account-a", root: root, testKey: encryptionKey)
        var draft = ReportDraft(accountID: "account-a")
        draft.vehicleID = "test-vehicle"
        draft.description = "PRIVATE TEST TEXT"
        draft.photo = Data([1, 2, 3, 4])
        try vault.save(draft)
        let restarted = try DraftVault(accountID: "account-a", root: root, testKey: encryptionKey)
        #expect(restarted.drafts.first?.id == draft.id)
        #expect(restarted.drafts.first?.photo == draft.photo)
        #expect(restarted.drafts.first?.status == .draft)
        let other = try DraftVault(accountID: "account-b", root: root, testKey: encryptionKey)
        #expect(other.drafts.isEmpty)
        #expect(throws: (any Error).self) { try other.save(draft) }
        let files = FileManager.default.enumerator(at: root, includingPropertiesForKeys: nil)
        while let file = files?.nextObject() as? URL {
            guard file.pathExtension == "sealed" else { continue }
            let data = try Data(contentsOf: file)
            #expect(!String(decoding: data, as: UTF8.self).contains("PRIVATE TEST TEXT"))
        }
    }

    @Test func lostReportResponseRetriesPersistedKeyWithoutDuplicate() async throws {
        let fixture = MobileFixture()
        let store = FleetStore(fixture: fixture)
        await store.validateAccess()
        var draft = ReportDraft(accountID: fixture.accountID)
        draft.vehicleID = fixture.vehicleID
        draft.description = "TEST ONLY"
        fixture.loseNextReportResponse = true
        do {
            _ = try await store.action("/api/defect-report", draft.payload)
            Issue.record("Expected lost response")
        } catch { }
        #expect(draft.status != .reported)
        let response = try await store.action("/api/defect-report", draft.payload)
        #expect(response.flag("received"))
        #expect(fixture.savedReports.count == 1)
    }
}
