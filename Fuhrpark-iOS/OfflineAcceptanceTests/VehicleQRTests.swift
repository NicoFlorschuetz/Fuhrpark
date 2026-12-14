#if targetEnvironment(simulator)
import Testing
@testable import Fuhrpark

@Suite
struct VehicleQRTests {
    let origin = "https://fuhrpark-planer.de/juhw"

    @Test func newCardsWithVehicleKeyAreAccepted() {
        #expect(VehicleQR.vehicleID(origin + "/maengelmeldung?fahrzeug=RTW%201&k=Ab3dEf7hJk9mNp2q", origin: origin) == "RTW 1")
    }

    @Test func oldCardsWithoutKeyStillWork() {
        #expect(VehicleQR.vehicleID(origin + "/maengelmeldung?fahrzeug=RTW%201", origin: origin) == "RTW 1")
    }

    @Test func foreignOrDoubledParametersAreRejected() {
        #expect(VehicleQR.vehicleID(origin + "/maengelmeldung?fahrzeug=RTW%201&k=a&k=b", origin: origin) == nil)
        #expect(VehicleQR.vehicleID(origin + "/maengelmeldung?fahrzeug=RTW%201&x=1", origin: origin) == nil)
        #expect(VehicleQR.vehicleID("https://example.com/maengelmeldung?fahrzeug=RTW%201&k=a", origin: origin) == nil)
    }
}
#endif
