import Foundation

/// Zugang zu den Helferfunktionen eines Fahrzeugs: Check, Auffüllen, Mangel melden.
/// Ohne Anmeldung über die öffentlichen Schnittstellen der Organisation (mit dem Schlüssel aus dem
/// QR-Code), angemeldet über die bestehende Sitzung. Beide sprechen dieselben Endpunkte an wie die Webseiten.
@MainActor
struct HelperAPI {
    let vehicleID: String
    /// Geheimer Fahrzeugschlüssel aus der Meldekarte (k=…); ohne ihn nimmt der Server Check und Auffüllen nicht an.
    let key: String
    /// Kurzer Ortsname für Speicher-Schlüssel, damit Fortschritte verschiedener Organisationen getrennt bleiben.
    let scope: String
    let get: @MainActor (String) async throws -> Any
    let post: @MainActor (String, Fields) async throws -> Fields

    /// Angemeldet: über die Sitzung der App.
    static func signedIn(_ store: FleetStore, vehicleID: String, key: String) -> HelperAPI {
        HelperAPI(vehicleID: vehicleID, key: key, scope: FleetStore.origin,
                  get: { path in try await store.result(path) },
                  post: { path, body in try await store.result(path, body) as? Fields ?? [:] })
    }

    /// Ohne Anmeldung: öffentliche Schnittstellen unter `base` (z. B. https://fuhrpark-planer.de/juhw).
    static func guest(base: URL, vehicleID: String, key: String) -> HelperAPI {
        let client = PublicClient(base: base)
        return HelperAPI(vehicleID: vehicleID, key: key, scope: base.absoluteString,
                         get: { path in try await client.request(path, nil) },
                         post: { path, body in try await client.request(path, body) as? Fields ?? [:] })
    }

    /// Abfrage-Teil mit Fahrzeug und Schlüssel, z. B. "?fahrzeug=…&k=…".
    func query(_ items: [URLQueryItem] = []) -> String {
        var parts = URLComponents()
        parts.queryItems = items + (key.isEmpty ? [] : [URLQueryItem(name: "k", value: key)])
        return "?" + (parts.percentEncodedQuery ?? "")
    }

    func vehicleChecks() async throws -> VehicleChecks {
        let value = try await get("/api/checklist-vehicle" + query([URLQueryItem(name: "fahrzeug", value: vehicleID)]))
        let data = try JSONSerialization.data(withJSONObject: value)
        return try JSONDecoder().decode(VehicleChecks.self, from: data)
    }

    /// 32 Hex-Zeichen wie crypto.randomUUID() ohne Bindestriche: schützt vor doppeltem Absenden.
    nonisolated static func newRunKey() -> String { UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased() }
}

/// Öffentliche Anfragen ohne Sitzung, ohne Cookies, mit denselben Kopfzeilen wie die Webseite.
struct PublicClient: Sendable {
    let base: URL

    var origin: String {
        var parts = URLComponents()
        parts.scheme = base.scheme
        parts.host = base.host
        parts.port = base.port
        return parts.string ?? ""
    }

    func request(_ path: String, _ body: Fields?) async throws -> Any {
        guard let url = URL(string: base.absoluteString + path) else { throw FleetError("Ungültige Adresse.") }
        var request = URLRequest(url: url, timeoutInterval: 30)
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let body {
            request.httpMethod = "POST"
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.setValue(origin, forHTTPHeaderField: "Origin")
            request.setValue("same-origin", forHTTPHeaderField: "X-CSRF-Token")
        }
        let (data, response) = try await PublicClient.session.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        let value = try? JSONSerialization.jsonObject(with: data)
        guard (200..<300).contains(status) else {
            throw FleetError((value as? Fields)?["error"] as? String ?? "Der Server antwortet mit HTTP \(status).", statusCode: status)
        }
        guard let value else { throw FleetError("Unerwartete Antwort vom Server.") }
        return value
    }

    /// Ohne gespeicherte Cookies: Gäste sollen nie eine fremde Sitzung mitschicken.
    static let session: URLSession = {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        return URLSession(configuration: configuration)
    }()

    /// Basisadresse der Organisation zu einer gescannten Meldekarte. Alte Karten ohne Kürzel leitet
    /// der Server zur richtigen Organisation weiter; die Weiterleitung verrät das Kürzel.
    static func base(for card: GuestCard) async throws -> URL {
        if !card.basePath.isEmpty || card.host != GuestQR.platformHost { return card.base }
        var request = URLRequest(url: card.link, timeoutInterval: 30)
        request.httpMethod = "GET"
        let (_, response) = try await session.data(for: request)
        guard let final = response.url, final.host == GuestQR.platformHost,
              let path = URLComponents(url: final, resolvingAgainstBaseURL: false)?.path,
              path.hasSuffix("/maengelmeldung") else {
            throw FleetError("Diese Meldekarte gehört zu keiner Organisation mehr.")
        }
        let prefix = String(path.dropLast("/maengelmeldung".count))
        guard prefix.range(of: #"^/[a-z][a-z0-9]{1,11}$"#, options: .regularExpression) != nil,
              let url = URL(string: "https://" + GuestQR.platformHost + prefix) else {
            throw FleetError("Diese Meldekarte gehört zu keiner Organisation mehr.")
        }
        return url
    }
}

// MARK: - Daten der Checkliste (wie /api/checklist-vehicle)

struct VehicleChecks: Decodable {
    struct Vehicle: Decodable { let id: String; let name: String; let type: String? }
    let vehicle: Vehicle?
    let problemKinds: [String: String]?
    let refill: [RefillRun]?
    let templates: [CheckTemplate]
    let access: String?
    let accessMessage: String?
    let key: String?

    /// Arten von Abweichungen in fester Reihenfolge.
    var kinds: [(id: String, label: String)] {
        let labels = problemKinds ?? [:]
        let order = ["fehlt", "zuwenig", "abgelaufen", "defekt"]
        return (order.filter { labels[$0] != nil } + labels.keys.filter { !order.contains($0) }.sorted())
            .map { ($0, labels[$0] ?? $0) }
    }
    var openRefills: Int { (refill ?? []).reduce(0) { $0 + $1.problems.count } }
}

struct CheckTemplate: Decodable, Identifiable {
    let id: String
    let title: String
    let interval: String?
    let intro: String?
    let revision: Int
    let sections: [CheckSection]
    let lastCheck: Double?

    /// Abhakbare Positionen wie auf dem Server (checklist-runs.mjs): Unterpunkte einzeln, Tasche selbst nicht.
    var positions: [CheckPosition] {
        var list: [CheckPosition] = []
        for (s, section) in sections.enumerated() {
            for (i, item) in section.items.enumerated() where item.heading == nil {
                if let children = item.items, !children.isEmpty {
                    for (c, child) in children.enumerated() {
                        list.append(CheckPosition(key: "\(s).\(i).\(c)", section: s, qty: child.qty ?? "", text: child.text ?? "", note: child.note ?? ""))
                    }
                } else {
                    list.append(CheckPosition(key: "\(s).\(i)", section: s, qty: item.qty ?? "", text: item.text ?? "", note: item.note ?? ""))
                }
            }
        }
        return list
    }
}

struct CheckSection: Decodable {
    let title: String
    let note: String?
    let items: [CheckItem]
}

struct CheckItem: Decodable {
    let qty: String?
    let text: String?
    let note: String?
    let color: String?
    let heading: String?
    let items: [CheckItem]?
}

struct CheckPosition: Identifiable, Hashable {
    let key: String
    let section: Int
    let qty: String
    let text: String
    let note: String
    var id: String { key }
}

struct RefillRun: Decodable, Identifiable {
    let id: String
    let templateTitle: String
    let submittedAt: Double
    let problems: [RefillProblem]
}

struct RefillProblem: Decodable, Identifiable {
    let key: String
    let section: String?
    let bag: String?
    let qty: String?
    let text: String
    let kind: String
    let note: String?
    var id: String { key }
}

/// Angefangener Check auf diesem Gerät; bleibt erhalten, wenn die App geschlossen wird.
struct CheckProgress: Codable, Equatable {
    struct Mark: Codable, Equatable {
        var ok: Bool
        var kind: String = "fehlt"
        var note: String = ""
    }
    var runKey = UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased()
    var marks: [String: Mark] = [:]
    var open: [Int] = [0]
    var checker = ""
    var remark = ""

    static func storageKey(scope: String, vehicle: String, template: CheckTemplate) -> String {
        "check:\(scope):\(vehicle):\(template.id):\(template.revision)"
    }
    static func load(_ key: String) -> CheckProgress? {
        guard let data = UserDefaults.standard.data(forKey: key) else { return nil }
        return try? JSONDecoder().decode(CheckProgress.self, from: data)
    }
    func save(_ key: String) {
        if let data = try? JSONEncoder().encode(self) { UserDefaults.standard.set(data, forKey: key) }
    }
    static func remove(_ key: String) { UserDefaults.standard.removeObject(forKey: key) }
}

enum HelperName {
    /// Name der Helferin / des Helfers, auf diesem Gerät gemerkt (wie localStorage „checkName“ im Web).
    static var saved: String {
        get { UserDefaults.standard.string(forKey: "checkName") ?? "" }
        set { UserDefaults.standard.set(newValue.trimmingCharacters(in: .whitespacesAndNewlines), forKey: "checkName") }
    }
}
