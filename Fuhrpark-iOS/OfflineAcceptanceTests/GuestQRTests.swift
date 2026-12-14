#if targetEnvironment(simulator)
import Testing
import Foundation
@testable import Fuhrpark

@Suite
struct GuestQRTests {
    let card = "https://fuhrpark-planer.de/juhw/maengelmeldung?fahrzeug=RTW%201&k=Ab3dEf7hJk9mNp2q"

    @Test func scannedCardOpensTheMatchingHelperPage() {
        #expect(GuestQR.target(card, action: .check)?.absoluteString
                == "https://fuhrpark-planer.de/juhw/checkliste?fahrzeug=RTW%201&k=Ab3dEf7hJk9mNp2q")
        #expect(GuestQR.target(card, action: .refill)?.absoluteString
                == "https://fuhrpark-planer.de/juhw/checkliste?fahrzeug=RTW%201&k=Ab3dEf7hJk9mNp2q&auffuellen=1")
        #expect(GuestQR.target(card, action: .report)?.absoluteString
                == "https://fuhrpark-planer.de/juhw/maengelmeldung?fahrzeug=RTW%201&k=Ab3dEf7hJk9mNp2q")
    }

    @Test func oldCardsWithoutKeyOrOrganisationStillOpen() {
        #expect(GuestQR.target("https://fuhrpark-planer.de/maengelmeldung?fahrzeug=KTW", action: .check)?.absoluteString
                == "https://fuhrpark-planer.de/checkliste?fahrzeug=KTW")
    }

    @Test func foreignLinksAreRejected() {
        #expect(GuestQR.target("https://example.com/juhw/maengelmeldung?fahrzeug=RTW", action: .check) == nil)
        #expect(GuestQR.target("http://fuhrpark-planer.de/juhw/maengelmeldung?fahrzeug=RTW", action: .check) == nil)
        #expect(GuestQR.target("https://fuhrpark-planer.de/juhw/verwaltung?fahrzeug=RTW", action: .check) == nil)
        #expect(GuestQR.target("https://fuhrpark-planer.de/juhw/maengelmeldung?fahrzeug=RTW&x=1", action: .check) == nil)
        #expect(GuestQR.target("https://fuhrpark-planer.de/a/b/maengelmeldung?fahrzeug=RTW", action: .check) == nil)
        #expect(GuestQR.target("Hallo", action: .report) == nil)
    }
}
#endif
