import Foundation
import CryptoKit

struct SessionAccess: Codable, Equatable {
    let accountID: String
    let roles: [String]
    /// Stufe im Fuhrparkbereich: "admin" (Verwaltung), "dispatch" (Disposition) oder "viewer" (Einsicht).
    /// Ältere Server senden keine Stufe; dann gilt wie bisher die volle Verwaltung.
    let fleetRole: String?
    var allowsFleet: Bool { roles.contains("fleet") }
    var allowsMaterial: Bool { roles.contains("material") }
    var canEditFleet: Bool { allowsFleet && fleetRole != "viewer" }
    var canManageSettings: Bool { allowsFleet && (fleetRole == nil || fleetRole == "admin") }
    var fleetRoleTitle: String {
        switch fleetRole {
        case "dispatch": "Disposition"
        case "viewer": "Einsicht"
        default: "Verwaltung"
        }
    }

    init(_ record: Record) throws {
        let id = record.text("accountId")
        guard !id.isEmpty, let roles = record.fields["roles"] as? [String] else {
            throw FleetError("Der Server unterstützt die Kontoprüfung noch nicht. Bitte das vorbereitete Backend aktualisieren.")
        }
        accountID = id
        self.roles = roles.filter { ["fleet", "material"].contains($0) }
        let level = record.fields["fleetRole"] as? String
        fleetRole = ["admin", "dispatch", "viewer"].contains(level ?? "") ? level : nil
    }

    var isLegacySession: Bool { accountID.hasPrefix("legacy-session-") }

    @MainActor static func legacy(token: String, read: (String) async throws -> Any) async throws -> SessionAccess {
        var roles: [String] = []
        for (role, path) in [("fleet", "/api/bootstrap"), ("material", "/api/material/list")] {
            do {
                let response = try await read(path)
                let valid = role == "fleet"
                    ? (response as? Fields)?["vehicles"] is [Fields]
                    : response is [Fields]
                guard valid else { throw FleetError("Kontozugang konnte nicht eindeutig geprüft werden.") }
                roles.append(role)
            } catch let failure as FleetError where failure.statusCode == 403 || failure.statusCode == 404 {
                continue
            }
        }
        guard !roles.isEmpty else { throw FleetError("Für dieses Konto ist kein Bereich freigeschaltet.", statusCode: 403) }
        // No stable account identifier is exposed by old servers. Never share archives
        // across logins based merely on a role or an administrator email.
        return try SessionAccess(Record(["accountId": "legacy-session-" + fingerprint(token), "roles": roles]))
    }

    var lastArea: AppArea? {
        guard let raw = UserDefaults.standard.string(forKey: "lastArea." + accountID),
              let area = AppArea(rawValue: raw) else { return nil }
        return allows(area) ? area : nil
    }
    func allows(_ area: AppArea) -> Bool { area == .fleet ? allowsFleet : allowsMaterial }
    func remember(_ area: AppArea) {
        guard allows(area) else { return }
        UserDefaults.standard.set(area.rawValue, forKey: "lastArea." + accountID)
    }

    static func restore(token: String?) -> SessionAccess? {
        guard let token, UserDefaults.standard.string(forKey: "sessionProfileToken") == fingerprint(token),
              let data = UserDefaults.standard.data(forKey: "sessionProfile") else { return nil }
        return try? JSONDecoder().decode(Self.self, from: data)
    }
    func cache(token: String) {
        UserDefaults.standard.set(try? JSONEncoder().encode(self), forKey: "sessionProfile")
        UserDefaults.standard.set(Self.fingerprint(token), forKey: "sessionProfileToken")
    }
    static func fingerprint(_ text: String) -> String {
        SHA256.hash(data: Data(text.utf8)).map { String(format: "%02x", $0) }.joined()
    }
}
