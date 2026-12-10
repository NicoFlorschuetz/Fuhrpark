#if targetEnvironment(simulator)
import Testing
import Foundation
@testable import Fuhrpark

@Suite @MainActor
struct SuggestionBatchTests {
    @Test func onlyOpenTypedRequestsNeedACheck() {
        #expect(SuggestionBatch.needsCheck(Record(["status": "Offen", "requestedType": "RTW"])))
        #expect(!SuggestionBatch.needsCheck(Record(["status": "Offen", "vehicleId": "rtw-1"])))
        #expect(!SuggestionBatch.needsCheck(Record(["status": "Freigegeben", "requestedType": "RTW"])))
    }

    @Test func proposalPeriodWinsOverOriginalPeriod() {
        let record = Record(["start": "2026-12-01T08:00", "end": "2026-12-01T10:00",
                             "proposal": ["start": "2026-12-02T08:00"] as Fields])
        let period = SuggestionBatch.period(record)
        #expect(period.text("start") == "2026-12-02T08:00")
        #expect(period.text("end") == "2026-12-01T10:00")
    }

    @Test func labelNamesTheFirstFreeVehicle() {
        #expect(SuggestionBatch.label([["name": "RTW 1", "reason": "Werkstatt"], ["name": "RTW 2", "reason": ""]])
                == "Vorschlag: RTW 2")
        #expect(SuggestionBatch.label([["name": "RTW 1", "reason": "Werkstatt"]]) == "Kein Fahrzeug frei")
    }

    // The test server has no batch endpoint, just like a server that was not yet updated.
    @Test func serverWithoutBatchEndpointFallsBackToSingleRequests() async {
        let store = FleetStore(fixture: MobileFixture.shared)
        let batch = SuggestionBatch()
        await batch.load([Record(["id": "a", "status": "Offen", "requestedType": "RTW",
                                  "start": "2026-12-01T08:00", "end": "2026-12-01T10:00"])], store: store)
        #expect(!batch.supported)
        #expect(batch.labels.isEmpty)
    }
}
#endif
