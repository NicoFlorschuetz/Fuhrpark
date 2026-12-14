import AuthenticationServices
import CryptoKit
import Foundation
import Security
import SwiftUI

typealias Fields = [String: Any]
struct Record: Identifiable {
  var fields: Fields
  init(_ fields: Fields = [:]) { self.fields = fields }
  var id: String { text("id", text("name")) }
  func text(_ key: String, _ fallback: String = "") -> String { fields[key] as? String ?? fallback }
  func flag(_ key: String) -> Bool { (fields[key] as? NSNumber)?.boolValue ?? false }
  func number(_ key: String) -> Int { (fields[key] as? NSNumber)?.intValue ?? 0 }
  func object(_ key: String) -> Record { Record(fields[key] as? Fields ?? [:]) }
  func rows(_ key: String) -> [Record] { (fields[key] as? [Fields] ?? []).map(Record.init) }
  var identity: Fields { ["id": id, "version": number("version")] }
}
struct FleetError: LocalizedError {
  let message: String
  let statusCode: Int?
  init(_ message: String, statusCode: Int? = nil) {
    self.message = message
    self.statusCode = statusCode
  }
  var errorDescription: String? { message }
}

private enum Credential {
  static let query: Fields = [
    kSecClass as String: kSecClassGenericPassword,
    kSecAttrService as String: "de.nicofl.fuhrpark.verwaltung",
    kSecAttrAccount as String: "device-session",
  ]
  static func read() -> String? {
    guard !UserDefaults.standard.bool(forKey: "sessionLocallyRevoked") else { return nil }
    var item: CFTypeRef?
    var q = query
    q[kSecReturnData as String] = true
    guard SecItemCopyMatching(q as CFDictionary, &item) == errSecSuccess, let data = item as? Data
    else { return nil }
    return String(data: data, encoding: .utf8)
  }
  static func save(_ value: String) throws {
    let data = Data(value.utf8)
    var q = query
    q[kSecValueData as String] = data
    q[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
    let status = SecItemAdd(q as CFDictionary, nil)
    if status == errSecDuplicateItem {
      guard
        SecItemUpdate(query as CFDictionary, [kSecValueData as String: data] as CFDictionary)
          == errSecSuccess
      else { throw FleetError("Schlüsselbund konnte nicht aktualisiert werden.") }
    } else if status != errSecSuccess {
      throw FleetError("Schlüsselbund konnte nicht gespeichert werden.")
    }
  }
  static func clear() {
    // The tombstone also prevents reusing credentials if Keychain is temporarily locked.
    UserDefaults.standard.set(true, forKey: "sessionLocallyRevoked")
    SecItemDelete(query as CFDictionary)
  }
}

private final class NoRedirect: NSObject, URLSessionTaskDelegate {
  func urlSession(
    _ session: URLSession, task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
    completionHandler: @escaping (URLRequest?) -> Void
  ) { completionHandler(nil) }
}

@MainActor
final class Identity: NSObject, ASWebAuthenticationPresentationContextProviding {
  private var session: ASWebAuthenticationSession?
  func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
    UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first
      ?? ASPresentationAnchor()
  }
  func confirm(_ url: URL) async throws -> URL {
    guard session == nil else { throw FleetError("Eine Anmeldung läuft bereits.") }
    defer { session = nil }
    return try await withCheckedThrowingContinuation { continuation in
      let flow = ASWebAuthenticationSession(url: url, callbackURLScheme: "juhfuhrpark") {
        callback, error in
        if let callback {
          continuation.resume(returning: callback)
        } else if (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin {
          // Closing the system sheet is a deliberate choice, not a failure.
          continuation.resume(throwing: CancellationError())
        } else {
          continuation.resume(throwing: error ?? FleetError("Anmeldung abgebrochen."))
        }
      }
      flow.presentationContextProvider = self
      session = flow
      if !flow.start() {
        continuation.resume(throwing: FleetError("Anmeldung konnte nicht gestartet werden."))
      }
    }
  }
}
@MainActor @Observable
final class FleetStore {
  /// Plattform mit mehreren Organisationen; jede liegt unter fuhrpark-planer.de/<kürzel>.
  nonisolated static let platformOrigin = "https://fuhrpark-planer.de"
  /// Alte Würzburger Adresse. Sitzungen ohne gespeichertes Kürzel (bis Build 4) laufen weiter darüber.
  nonisolated static let wuerzburgOrigin = "https://wuerzburg.fuhrpark-planer.de"
  /// Kürzel der Organisation, klein geschrieben; leer bei Sitzungen aus der Zeit vor den Organisationen.
  nonisolated static var organisation: String {
    let stored = UserDefaults.standard.string(forKey: "organisation") ?? ""
    return renamedOrganisations[stored] ?? stored
  }
  nonisolated static func setOrganisation(_ slug: String) {
    let slug = slug.lowercased()
    UserDefaults.standard.set(renamedOrganisations[slug] ?? slug, forKey: "organisation")
  }
  /// Würzburg (Johanniter-Unfall-Hilfe Würzburg).
  nonisolated static let homeOrganisation = "juhw"
  /// Frühere Kürzel; der Server leitet sie ebenfalls weiter.
  nonisolated static let renamedOrganisations = ["wue": homeOrganisation]
  nonisolated static func validOrganisation(_ slug: String) -> Bool {
    slug.lowercased().range(of: #"^[a-z][a-z0-9]{1,11}$"#, options: .regularExpression) != nil
  }
  /// Basisadresse aller Abrufe der angemeldeten Organisation.
  nonisolated static var origin: String {
    organisation.isEmpty ? wuerzburgOrigin : platformOrigin + "/" + organisation
  }
  /// Wert für den Origin-Header: nur Schema und Host, ohne Kürzel.
  nonisolated static var requestOrigin: String { organisation.isEmpty ? wuerzburgOrigin : platformOrigin }
  /// Bezeichnung auf gedruckten Meldekarten.
  nonisolated static var organisationLabel: String {
    organisation.isEmpty || organisation == homeOrganisation ? "Fuhrpark Würzburg" : "Fuhrpark · " + organisation.uppercased()
  }
  /// Gedruckte Meldekarten von vor der Umstellung gehören zu Würzburg.
  nonisolated static var servesWuerzburg: Bool { organisation.isEmpty || organisation == homeOrganisation }
  /// Frühere Adressen, die noch auf gedruckten Meldekarten stehen: alte Domain, früheres Kürzel /wue
  /// und Karten aus der Webverwaltung, denen bis Dezember 2026 das Kürzel fehlte.
  nonisolated static let legacyOrigins = ["https://fuhrpark-wuerzburg.nifl01.chatgpt.site",
                                          platformOrigin + "/wue", platformOrigin]
  /// Anmeldeschritte vor der Gerätesitzung; Fehler dort beenden keine bestehende Sitzung.
  nonisolated static let signInPaths: Set<String> = ["/ios/exchange", "/ios/code", "/ios/verify"]
  private let network = URLSession(
    configuration: .ephemeral, delegate: NoRedirect(), delegateQueue: nil)
  private let identity = Identity()
  private var token: String?
  private(set) var access: SessionAccess?
  private(set) var rolesConfirmed = false
  private(set) var sessionEpoch = UUID()
  var accessError = ""
  var checkingAccess = false
  var logoutMessage = UserDefaults.standard.string(forKey: "logoutMessage") ?? ""
  #if targetEnvironment(simulator)
  private var fixture: MobileFixture?
  init(fixture: MobileFixture) {
    self.fixture = fixture
    token = "fixture-token"
    access = try? SessionAccess(fixture.profile)
  }
  #endif
  init() {
    token = Credential.read()
    #if targetEnvironment(simulator)
    // Nur im Simulator: Screenshots für den App Store mit einer Sitzung des Demo-Zugangs.
    if let demo = ProcessInfo.processInfo.environment["FUHRPARK_SCREENSHOT_TOKEN"], demo.count == 64 { token = demo }
    #endif
    access = SessionAccess.restore(token: token)
  }
  var signedIn: Bool { token != nil }
  var data = Record()
  /// Neue Mängel, die auf diesem Gerät schon in der Instandhaltung angezeigt wurden (je Organisation).
  private var seenDefects: Set<String> = Set(UserDefaults.standard.stringArray(forKey: FleetStore.seenDefectsKey) ?? [])
  private nonisolated static var seenDefectsKey: String { "seenDefects." + organisation }
  private var newDefectIDs: [String] {
    data.rows("defects").filter { $0.text("status") == "Neu" }.map(\.id)
  }
  /// Zähler für Tab und Kachel: neue Mängel, die noch niemand auf diesem Gerät angesehen hat.
  var unseenDefectCount: Int {
    guard access?.canEditFleet != false else { return 0 }
    return newDefectIDs.filter { !seenDefects.contains($0) }.count
  }
  /// Beim Öffnen der Instandhaltung: alle aktuell neuen Mängel gelten als gesehen.
  func markDefectsSeen() {
    let current = Set(newDefectIDs)
    guard !current.isSubset(of: seenDefects) || seenDefects.count > current.count else { return }
    // Nur aktuelle IDs behalten, damit die Liste nicht wächst.
    seenDefects = current
    UserDefaults.standard.set(Array(current), forKey: Self.seenDefectsKey)
  }
  /// Checklisten: offene Abweichungen zum Auffüllen plus überfällige Checks; Zähler an Kachel und Tab.
  var checklistAttention = 0
  func refreshChecklistAttention() async {
    guard signedIn, let result = try? await result("/api/checklist-overview") as? Fields else { return }
    checklistAttention = ChecklistSummary(Record(result)).attention
  }
  var notice: String?
  var loading = false
  private var generation = 0

  func bytes(_ path: String, _ body: Fields? = nil) async throws -> Data {
    try await requestBytes(path, body)
  }

  private func requestBytes(_ path: String, _ body: Fields? = nil, roleProbe: Bool = false) async throws -> Data {
    guard path.hasPrefix("/api/") || Self.signInPaths.contains(path),
      let url = URL(string: Self.origin + path), url.host == URL(string: Self.origin)?.host
    else { throw FleetError("Ungültiges Ziel.") }
    let epoch = sessionEpoch
    #if targetEnvironment(simulator)
    if let fixture {
      do {
        let response = try await fixture.respond(path, body)
        guard epoch == sessionEpoch else { throw CancellationError() }
        return response
      } catch {
        guard epoch == sessionEpoch else { throw CancellationError() }
        if (error as? FleetError)?.statusCode == 401 { clear() }
        if (error as? FleetError)?.statusCode == 403 && !roleProbe {
          sessionEpoch = UUID(); rolesConfirmed = false; data = Record(); checkingAccess = false
        }
        throw error
      }
    }
    #endif
    var req = URLRequest(url: url)
    req.timeoutInterval = 90
    if let token, path.hasPrefix("/api/") {
      req.setValue(token, forHTTPHeaderField: "X-Fuhrpark-Session")
    }
    if let body {
      req.httpMethod = "POST"
      req.setValue("application/json", forHTTPHeaderField: "Content-Type")
      req.setValue(Self.requestOrigin, forHTTPHeaderField: "Origin")
      req.setValue("same-origin", forHTTPHeaderField: "X-CSRF-Token")
      req.httpBody = try JSONSerialization.data(withJSONObject: body)
    }
    let (bytes, response) = try await network.data(for: req)
    guard epoch == sessionEpoch else { throw CancellationError() }
    guard let http = response as? HTTPURLResponse else { throw FleetError("Keine Serverantwort.") }
    if http.statusCode == 401, path.hasPrefix("/api/"),
      req.value(forHTTPHeaderField: "X-Fuhrpark-Session") == token
    {
      clear()
    }
    // Ein Rechtefehler („Nur Ansicht“, „Nur die Verwaltung“) ist kein entzogener Zugang.
    let permissionOnly = ((try? JSONSerialization.jsonObject(with: bytes)) as? Fields)?["permission"] as? Bool == true
    if http.statusCode == 403 && !roleProbe && !permissionOnly && path.hasPrefix("/api/") {
      sessionEpoch = UUID()
      rolesConfirmed = false
      checkingAccess = false
      data = Record()
      accessError = "Zugang nicht bestätigt. Bitte Rollen erneut prüfen."
    }
    guard (200..<300).contains(http.statusCode) else {
      let error = (try? JSONSerialization.jsonObject(with: bytes)) as? Fields
      throw FleetError(
        error?["error"] as? String ?? "Der Server antwortet mit HTTP \(http.statusCode).", statusCode: http.statusCode)
    }
    return bytes
  }
  func result(_ path: String, _ body: Fields? = nil) async throws -> Any {
    try await JSONSerialization.jsonObject(with: bytes(path, body))
  }
  @discardableResult func action(_ path: String, _ body: Fields) async throws -> Record {
    let epoch = sessionEpoch
    let response = Record(try await result(path, body) as? Fields ?? [:])
    guard epoch == sessionEpoch else { throw CancellationError() }
    if response.fields["vehicles"] != nil {
      generation += 1
      data = response
      FleetNotifications.shared.schedule(response)
    }
    return response
  }
  func refresh() async throws {
    generation += 1
    let revision = generation
    let fresh = Record(try await result("/api/bootstrap") as? Fields ?? [:])
    guard fresh.fields["vehicles"] != nil else {
      throw FleetError("Verwaltungsdaten fehlen in der Antwort.")
    }
    if generation == revision && signedIn {
      data = fresh
      notice = nil
      #if targetEnvironment(simulator)
      if fixture == nil { await FleetNotifications.shared.synchronize(self) }
      #else
      await FleetNotifications.shared.synchronize(self)
      #endif
    }
  }
  /// Shows a load failure, but ignores cancellations from session changes or closed screens.
  func report(_ error: Error) {
    if error is CancellationError || (error as? URLError)?.code == .cancelled { return }
    notice = error.localizedDescription
  }
  func login() async throws {
    #if targetEnvironment(simulator)
    if fixture != nil {
      clear()
      token = "fixture-token"
      logoutMessage = ""
      await validateAccess()
      return
    }
    #endif
    let verifier = key() + key()
    let state = key() + key()
    let challenge = SHA256.hash(data: Data(verifier.utf8)).map { String(format: "%02x", $0) }
      .joined()
    let callback = try await identity.confirm(
      URL(string: Self.origin + "/ios/login?challenge=" + challenge + "&state=" + state)!)
    let items = URLComponents(url: callback, resolvingAgainstBaseURL: false)?.queryItems ?? []
    guard callback.host == "login", items.first(where: { $0.name == "state" })?.value == state,
      let code = items.first(where: { $0.name == "code" })?.value
    else { throw FleetError("Ungültige Anmeldebestätigung.") }
    let grant = try await action("/ios/exchange", ["verifier": verifier, "code": code])
    try await adopt(grant.text("token"))
  }
  /// Fordert einen Anmeldecode an. Der Server antwortet für jede Adresse gleich,
  /// verschickt den Code aber nur an freigeschaltete Adressen.
  func requestCode(email: String) async throws {
    #if targetEnvironment(simulator)
    if fixture != nil { return }
    #endif
    try await action("/ios/code", ["email": email])
  }
  /// Anmeldung direkt in der App: E-Mail-Code gegen eine Gerätesitzung tauschen.
  func login(email: String, code: String) async throws {
    #if targetEnvironment(simulator)
    if fixture != nil { try await login(); return }
    #endif
    let grant = try await action("/ios/verify", ["email": email, "code": code])
    try await adopt(grant.text("token"))
  }
  private func adopt(_ newToken: String) async throws {
    guard newToken.count == 64 else { throw FleetError("Keine Sitzung erhalten.") }
    try Credential.save(newToken)
    UserDefaults.standard.set(false, forKey: "sessionLocallyRevoked")
    sessionEpoch = UUID()
    token = newToken
    access = nil
    logoutMessage = ""
    UserDefaults.standard.removeObject(forKey: "logoutMessage")
    await validateAccess()
  }
  func connectGoogle(_ path: String, _ body: Fields) async throws {
    let response = try await action(path, body)
    guard let url = URL(string: response.text("url")), url.scheme == "https",
      url.host == "accounts.google.com"
    else { throw FleetError("Ungültiges Google-Anmeldeziel.") }
    let callback = try await identity.confirm(url)
    guard callback.host == "google" else { throw FleetError("Google-Verbindung nicht bestätigt.") }
    try await refresh()
  }
  private func clear() {
    sessionEpoch = UUID()
    checklistAttention = 0
    generation += 1
    access = nil
    rolesConfirmed = false
    checkingAccess = false
    notice = nil
    loading = false
    UserDefaults.standard.removeObject(forKey: "sessionProfile")
    UserDefaults.standard.removeObject(forKey: "sessionProfileToken")
    FleetNotifications.shared.clear()
    #if targetEnvironment(simulator)
    if fixture == nil { Credential.clear() }
    #else
    Credential.clear()
    #endif
    token = nil
    data = Record()
  }
  func logout() async throws {
    let retiringToken = token
    clear()
    let epoch = sessionEpoch
    setLogoutMessage("Du bist abgemeldet.")
    #if targetEnvironment(simulator)
    if let fixture {
      do {
        _ = try await fixture.respond("/api/device-logout", [:])
        guard sessionEpoch == epoch else { return }
        setLogoutMessage("Du bist abgemeldet.")
      } catch {
        guard sessionEpoch == epoch else { return }
        setLogoutMessage(Self.offlineLogout)
      }
      return
    }
    #endif
    guard let retiringToken, let url = URL(string: Self.origin + "/api/device-logout") else { return }
    // Only this bounded in-flight request holds the old token; it is never saved for retry.
    var request = URLRequest(url: url)
    request.httpMethod = "POST"
    request.timeoutInterval = 8
    request.setValue(retiringToken, forHTTPHeaderField: "X-Fuhrpark-Session")
    request.setValue(Self.requestOrigin, forHTTPHeaderField: "Origin")
    request.setValue("same-origin", forHTTPHeaderField: "X-CSRF-Token")
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = Data("{}".utf8)
    do {
      let (_, response) = try await network.data(for: request)
      guard sessionEpoch == epoch else { return }
      let code = (response as? HTTPURLResponse)?.statusCode ?? 0
      setLogoutMessage((200..<300).contains(code) || code == 401
        ? "Du bist abgemeldet."
        : Self.offlineLogout)
    } catch {
      guard sessionEpoch == epoch else { return }
      setLogoutMessage(Self.offlineLogout)
    }
  }
  /// Auf dem Gerät ist die Sitzung gelöscht; auf dem Server läuft sie von selbst ab.
  static let offlineLogout = "Du bist abgemeldet. Der Server war gerade nicht erreichbar; die Sitzung dort läuft automatisch ab."
  private func setLogoutMessage(_ message: String) {
    logoutMessage = message
    UserDefaults.standard.set(message, forKey: "logoutMessage")
  }
  func validateAccess() async {
    guard signedIn, !checkingAccess else { return }
    let epoch = sessionEpoch
    let wasConfirmed = rolesConfirmed
    checkingAccess = true
    accessError = ""
    defer { if epoch == sessionEpoch { checkingAccess = false } }
    do {
      guard let sessionToken = token else { return }
      let verified: SessionAccess
      do {
        let response = try await requestBytes("/api/session", roleProbe: true)
        let record = Record(try JSONSerialization.jsonObject(with: response) as? Fields ?? [:])
        verified = try SessionAccess(record)
      } catch let failure as FleetError where failure.statusCode == 404 || failure.statusCode == 403 {
        // Older servers have no session endpoint; material-only accounts may receive
        // 403 before route lookup. Probe only existing role-protected read endpoints.
        verified = try await SessionAccess.legacy(token: sessionToken) { path in
          try JSONSerialization.jsonObject(with: await self.requestBytes(path, roleProbe: true))
        }
      }
      guard epoch == sessionEpoch, let token else { return }
      if access?.accountID != verified.accountID || access?.roles != verified.roles {
        data = Record()
        sessionEpoch = UUID()
        checkingAccess = false
      }
      access = verified
      #if targetEnvironment(simulator)
      if fixture == nil { verified.cache(token: token) }
      #else
      verified.cache(token: token)
      #endif
      rolesConfirmed = true
    } catch {
      guard epoch == sessionEpoch else { return }
      rolesConfirmed = wasConfirmed && (error as? FleetError)?.statusCode == nil
      accessError = error.localizedDescription
    }
  }
}
func key() -> String { UUID().uuidString.lowercased().replacingOccurrences(of: "-", with: "") }
let fleetTypes = ["KTW", "RTW", "MTW", "ELW", "GW", "Kommandowagen", "Anhänger"]
let berlinZone = TimeZone(identifier: "Europe/Berlin")!
var fleetCalendar: Calendar {
  var cal = Calendar(identifier: .gregorian)
  cal.timeZone = berlinZone
  cal.firstWeekday = 2
  return cal
}
func dateFormat(_ format: String) -> DateFormatter {
  let f = DateFormatter()
  f.locale = Locale(identifier: "en_US_POSIX")
  f.timeZone = berlinZone
  f.dateFormat = format
  return f
}
func timestamp(_ date: Date, day: Bool = false) -> String {
  dateFormat(day ? "yyyy-MM-dd" : "yyyy-MM-dd'T'HH:mm").string(from: date)
}
func parseDate(_ text: String) -> Date? {
  dateFormat(text.count == 10 ? "yyyy-MM-dd" : "yyyy-MM-dd'T'HH:mm").date(from: text)
}
func shift(_ date: Date, _ days: Int) -> Date {
  fleetCalendar.date(byAdding: .day, value: days, to: date)!
}
func readable(_ text: String) -> String {
  if let date = parseDate(text) {
    return dateFormat(text.count == 10 ? "dd.MM.yyyy" : "dd.MM.yyyy, HH:mm").string(from: date)
  }
  return text
}
