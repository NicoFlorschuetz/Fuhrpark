import Foundation
import CryptoKit
import Security
import Observation

enum DraftStatus: String, Codable {
    case draft = "Entwurf"
    case waiting = "Wartet auf Versand"
    case failed = "Fehlgeschlagen"
    case reported = "Gemeldet"
}

struct ReportDraft: Codable, Identifiable, Equatable {
    var id = UUID().uuidString.lowercased().replacingOccurrences(of: "-", with: "")
    let accountID: String
    var area = "fleet"
    var vehicleID = ""
    var vehicleName = ""
    var item = ""
    var issue = "Defekt"
    var description = ""
    var assessment = "Unsicher"
    var contact = ""
    var photo: Data?
    var status = DraftStatus.draft
    var attempted = false
    var message = ""
    var updatedAt = Date()
    var reportedAt: Date?

    var valid: Bool {
        !vehicleID.isEmpty && !description.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && description.count <= 2000 && contact.count <= 150 && item.count <= 120
            && (area != "material" || !item.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
    }
    var payload: Fields {
        var fields: Fields = ["requestKey": id, "vehicleId": vehicleID, "description": description,
                              "assessment": assessment, "contact": contact, "photo": photo?.base64EncodedString() ?? ""]
        if area == "material" { fields.merge(["area": "material", "item": item, "issue": issue]) { $1 } }
        return fields
    }
}

struct DraftVehicle: Codable, Identifiable {
    let id: String
    let name: String
    var record: Record { Record(["id": id, "name": name]) }
}

@MainActor @Observable
final class DraftVault {
    let accountID: String
    private(set) var drafts: [ReportDraft] = []
    private(set) var vehicles: [DraftVehicle] = []
    private(set) var error = ""
    private let directory: URL
    private let key: SymmetricKey
    private struct Archive: Codable {
        let drafts: [ReportDraft]
        let vehicles: [DraftVehicle]
    }

    init(accountID: String, root: URL? = nil, testKey: Data? = nil) throws {
        self.accountID = accountID
        let hash = SessionAccess.fingerprint(accountID)
        directory = (root ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0])
            .appendingPathComponent("ProtectedReports/" + hash, isDirectory: true)
        key = try Self.encryptionKey(account: hash, testKey: testKey)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true,
                                               attributes: [.protectionKey: FileProtectionType.complete])
        var protectedDirectory = directory
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try protectedDirectory.setResourceValues(values)
        let file = directory.appendingPathComponent("reports.sealed")
        if FileManager.default.fileExists(atPath: file.path) {
            let sealed = try AES.GCM.SealedBox(combined: Data(contentsOf: file))
            let data = try AES.GCM.open(sealed, using: key, authenticating: Data(accountID.utf8))
            let archive = try JSONDecoder().decode(Archive.self, from: data)
            guard archive.drafts.allSatisfy({ $0.accountID == accountID }) else { throw FleetError("Entwurf gehört zu einem anderen Konto.") }
            drafts = archive.drafts
            vehicles = archive.vehicles
        }
    }

    func save(_ draft: ReportDraft) throws {
        guard draft.accountID == accountID else { throw FleetError("Falsches Entwurfskonto.") }
        try reload()
        var copy = drafts
        if let index = copy.firstIndex(where: { $0.id == draft.id }) { copy[index] = draft }
        else { copy.append(draft) }
        try persist(drafts: copy, vehicles: vehicles)
        drafts = copy
    }

    func saveVehicles(_ rows: [Record]) throws {
        try reload()
        let copy = rows.map { DraftVehicle(id: $0.id, name: $0.text("name")) }
        try persist(drafts: drafts, vehicles: copy)
        vehicles = copy
    }

    func delete(_ id: String) throws {
        try reload()
        let copy = drafts.filter { $0.id != id }
        try persist(drafts: copy, vehicles: vehicles)
        drafts = copy
    }

    // Multiple navigation stacks can open the same account archive. Merge each mutation
    // against disk so a second screen cannot overwrite drafts created elsewhere.
    private func reload() throws {
        let file = directory.appendingPathComponent("reports.sealed")
        guard FileManager.default.fileExists(atPath: file.path) else { return }
        let sealed = try AES.GCM.SealedBox(combined: Data(contentsOf: file))
        let data = try AES.GCM.open(sealed, using: key, authenticating: Data(accountID.utf8))
        let archive = try JSONDecoder().decode(Archive.self, from: data)
        guard archive.drafts.allSatisfy({ $0.accountID == accountID }) else {
            throw FleetError("Entwurf gehört zu einem anderen Konto.")
        }
        drafts = archive.drafts
        vehicles = archive.vehicles
    }

    private func persist(drafts: [ReportDraft], vehicles: [DraftVehicle]) throws {
        let data = try JSONEncoder().encode(Archive(drafts: drafts, vehicles: vehicles))
        guard let sealed = try AES.GCM.seal(data, using: key, authenticating: Data(accountID.utf8)).combined else {
            throw FleetError("Entwurf konnte nicht verschlüsselt werden.")
        }
        try sealed.write(to: directory.appendingPathComponent("reports.sealed"), options: [.atomic, .completeFileProtection])
    }

    private static func encryptionKey(account: String, testKey: Data?) throws -> SymmetricKey {
        #if DEBUG
        if let testKey { return SymmetricKey(data: testKey) }
        #endif
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "de.nicofl.fuhrpark.drafts", kSecAttrAccount as String: account]
        var lookup = query
        lookup[kSecReturnData as String] = true
        var result: CFTypeRef?
        let status = SecItemCopyMatching(lookup as CFDictionary, &result)
        if status == errSecSuccess, let data = result as? Data { return SymmetricKey(data: data) }
        guard status == errSecItemNotFound else { throw FleetError("Geschützte Entwürfe sind aktuell gesperrt. Bitte das iPhone entsperren.") }
        let key = SymmetricKey(size: .bits256)
        var insert = query
        insert[kSecValueData as String] = key.withUnsafeBytes { Data($0) }
        insert[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        guard SecItemAdd(insert as CFDictionary, nil) == errSecSuccess else { throw FleetError("Entwurfsschlüssel konnte nicht gespeichert werden.") }
        return key
    }
}
