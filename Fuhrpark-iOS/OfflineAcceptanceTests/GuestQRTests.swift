#if targetEnvironment(simulator)
import Testing
import Foundation
@testable import Fuhrpark

@Suite
struct GuestQRTests {
    @Test func scannedCardGivesOrganisationVehicleAndKey() throws {
        let card = try #require(GuestQR.card("https://fuhrpark-planer.de/juhw/maengelmeldung?fahrzeug=RTW%201&k=Ab3dEf7hJk9mNp2q"))
        #expect(card.base.absoluteString == "https://fuhrpark-planer.de/juhw")
        #expect(card.vehicleID == "RTW 1")
        #expect(card.key == "Ab3dEf7hJk9mNp2q")
    }

    @Test func oldCardsWithoutKeyOrOrganisationStillScan() throws {
        let card = try #require(GuestQR.card("https://fuhrpark-planer.de/maengelmeldung?fahrzeug=KTW"))
        #expect(card.basePath.isEmpty)
        #expect(card.key.isEmpty)
        #expect(GuestQR.card("https://wuerzburg.fuhrpark-planer.de/maengelmeldung?fahrzeug=KTW")?.base.absoluteString
                == "https://wuerzburg.fuhrpark-planer.de")
    }

    @Test func foreignLinksAreRejected() {
        #expect(GuestQR.card("https://example.com/juhw/maengelmeldung?fahrzeug=RTW") == nil)
        #expect(GuestQR.card("http://fuhrpark-planer.de/juhw/maengelmeldung?fahrzeug=RTW") == nil)
        #expect(GuestQR.card("https://fuhrpark-planer.de/juhw/verwaltung?fahrzeug=RTW") == nil)
        #expect(GuestQR.card("https://fuhrpark-planer.de/juhw/maengelmeldung?fahrzeug=RTW&x=1") == nil)
        #expect(GuestQR.card("https://fuhrpark-planer.de/a/b/maengelmeldung?fahrzeug=RTW") == nil)
        #expect(GuestQR.card("Hallo") == nil)
    }
}

@Suite
struct CheckTemplateTests {
    let json = """
    {"id":"t","title":"Monatscheck","revision":3,"lastCheck":null,"sections":[
      {"title":"Raum","items":[{"heading":"Schrank"},{"qty":"1x","text":"Trage","items":[]},
        {"qty":"1x","text":"Rucksack","color":"rot","items":[{"qty":"2","text":"Kanüle"},{"qty":"1","text":"Pflaster"}]}]},
      {"title":"Leer","items":[]}]}
    """

    @Test func positionsMatchTheServerKeys() throws {
        let template = try JSONDecoder().decode(CheckTemplate.self, from: Data(json.utf8))
        #expect(template.positions.map(\.key) == ["0.1", "0.2.0", "0.2.1"])
        #expect(template.positions.map(\.text) == ["Trage", "Kanüle", "Pflaster"])
    }

    @Test func progressSurvivesRestart() {
        let key = "check:test:\(UUID().uuidString)"
        var progress = CheckProgress()
        progress.marks["0.1"] = .init(ok: false, kind: "fehlt", note: "nur 1")
        progress.save(key)
        #expect(CheckProgress.load(key) == progress)
        #expect(progress.runKey.range(of: "^[a-f0-9]{32}$", options: .regularExpression) != nil)
        CheckProgress.remove(key)
        #expect(CheckProgress.load(key) == nil)
    }
}
#endif
