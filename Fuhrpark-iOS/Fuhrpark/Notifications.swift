import SwiftUI
import UserNotifications
import UIKit

@MainActor @Observable
final class FleetNotifications {
    static let shared = FleetNotifications()
    var authorization: UNAuthorizationStatus = .notDetermined
    var deviceToken = ""
    var destination: NotificationDestination?
    var pushMessage = "Push-Verbindung noch nicht geprüft."
    var scheduleMessage = ""
    var error = ""
    var presentationStatus = ""
    var testStatus = ""
    private var testIdentifier: String?
    private var testFireDate: Date?
    private var receivedTestIdentifier: String?
    private var scheduling: Task<Void, Never>?
    private var revision = 0
    private let defaults = UserDefaults.standard
    private let center = UNUserNotificationCenter.current()

    var requests: Bool { defaults.bool(forKey: "notifications.requests") }
    var defects: Bool { defaults.bool(forKey: "notifications.defects") }
    var defectsMessage = ""
    var materialBlocks: Bool { defaults.bool(forKey: "notifications.materialBlocks") }
    var materialBlocksMessage = ""
    var materialReports: Bool { defaults.bool(forKey: "notifications.materialReports") }
    var materialReportsMessage = ""
    var inspections: Bool { defaults.bool(forKey: "notifications.inspections") }
    var sound: Bool { defaults.object(forKey: "notifications.sound") as? Bool ?? true }
    var days: Int { defaults.object(forKey: "notifications.days") as? Int ?? 30 }
    var hour: Int { defaults.object(forKey: "notifications.hour") as? Int ?? 9 }
    var allowed: Bool { authorization == .authorized || authorization == .provisional || authorization == .ephemeral }

    func permission() async throws {
        _ = try await center.requestAuthorization(options: [.alert, .sound])
        await checkPermission()
    }

    func checkPermission() async {
        let settings = await center.notificationSettings()
        authorization = settings.authorizationStatus
        presentationStatus = [
            "Banner: " + (settings.alertSetting == .enabled ? "an" : "aus"),
            "Sperrbildschirm: " + (settings.lockScreenSetting == .enabled ? "an" : "aus"),
            "Mitteilungszentrale: " + (settings.notificationCenterSetting == .enabled ? "an" : "aus"),
            "Ton: " + (settings.soundSetting == .enabled ? "an" : "aus")
        ].joined(separator: " · ")
        if settings.scheduledDeliverySetting == .enabled {
            presentationStatus += "\nGeplante Übersicht ist aktiv; iOS kann Mitteilungen gesammelt anzeigen."
        }
        await refreshTestStatus()
        if allowed { UIApplication.shared.registerForRemoteNotifications() }
    }

    func synchronize(_ store: FleetStore) async {
        let epoch = store.sessionEpoch
        await checkPermission()
        // Alle Rollen dürfen Mitteilungen abonnieren; der Server schaltet nur die zur Rolle passenden ein.
        guard store.sessionEpoch == epoch, store.rolesConfirmed, let access = store.access else { return }
        let kinds = PushKinds(access)
        if access.allowsFleet && store.signedIn && store.data.fields["vehicles"] != nil {
            schedule(store.data)
        }
        guard store.signedIn else { return }
        let wanted = (kinds.requests && requests) || (kinds.defects && defects)
            || (kinds.materialBlocks && materialBlocks) || (kinds.materialReports && materialReports)
        guard !deviceToken.isEmpty else {
            pushMessage = wanted ? "Apple-Push-Registrierung ausstehend." : "Push-Mitteilungen sind ausgeschaltet."
            defectsMessage = defects ? pushMessage : ""
            materialBlocksMessage = materialBlocks ? pushMessage : ""
            materialReportsMessage = materialReports ? pushMessage : ""
            return
        }
        do {
            let response = try await store.action("/api/push/device", [
                "token": deviceToken,
                "environment": Bundle.main.object(forInfoDictionaryKey: "FleetPushEnvironment") as? String ?? "development",
                "enabled": kinds.requests && requests && allowed, "defects": kinds.defects && defects && allowed,
                "materialBlocks": kinds.materialBlocks && materialBlocks && allowed,
                "materialReports": kinds.materialReports && materialReports && allowed, "sound": sound
            ])
            guard store.sessionEpoch == epoch, store.signedIn else { return }
            pushMessage = response.flag("configured")
                ? (wanted && allowed ? "Push-Verbindung hergestellt." : "Push-Mitteilungen sind ausgeschaltet.")
                : "Der Server ist noch nicht für Apple-Push eingerichtet."
            defectsMessage = defects
                ? (!response.flag("defectsSupported") ? "Für Mängelmitteilungen muss der Server noch aktualisiert werden."
                    : !response.flag("configured") ? "Der Server ist noch nicht für Apple-Push eingerichtet."
                    : !allowed ? "Bitte Mitteilungen in iOS erlauben."
                    : response.flag("defects") ? "Push für neue Fahrzeugmängel ist verbunden." : "Mängelmitteilungen wurden vom Server nicht aktiviert.")
                : ""
            materialBlocksMessage = materialBlocks
                ? (!response.flag("materialBlocksSupported") ? "Für Materialsperren muss der Server noch aktualisiert werden."
                    : !response.flag("configured") ? "Der Server ist noch nicht für Apple-Push eingerichtet."
                    : !allowed ? "Bitte Mitteilungen in iOS erlauben."
                    : response.flag("materialBlocks") ? "Push für neue Materialsperren ist verbunden." : "Materialsperren wurden vom Server nicht aktiviert.")
                : ""
            materialReportsMessage = materialReports
                ? (!response.flag("materialReportsSupported") ? "Für Materialmeldungen muss der Server noch aktualisiert werden."
                    : !response.flag("configured") ? "Der Server ist noch nicht für Apple-Push eingerichtet."
                    : !allowed ? "Bitte Mitteilungen in iOS erlauben."
                    : response.flag("materialReports") ? "Push für neue Materialmeldungen ist verbunden." : "Materialmeldungen wurden vom Server nicht aktiviert.")
                : ""
        } catch {
            guard store.sessionEpoch == epoch, store.signedIn else { return }
            pushMessage = "Push-Anmeldung nicht möglich: " + error.localizedDescription
            defectsMessage = defects ? pushMessage : ""
            materialBlocksMessage = materialBlocks ? pushMessage : ""
            materialReportsMessage = materialReports ? pushMessage : ""
        }
    }

    func schedule(_ data: Record) {
        revision += 1
        let current = revision
        let previous = scheduling
        previous?.cancel()
        scheduling = Task {
            await previous?.value
            let pending = await center.pendingNotificationRequests()
            guard current == revision, !Task.isCancelled else { return }
            center.removePendingNotificationRequests(withIdentifiers: pending.filter { $0.identifier.hasPrefix("inspection.") }.map(\.identifier))
            guard inspections && allowed else { scheduleMessage = "Keine TÜV-Erinnerungen geplant."; return }
            let now = Date()
            let plans = InspectionReminder.plans(vehicles: data.rows("vehicles"), now: now, days: days, hour: hour)
            let remaining = max(0, 60 - pending.filter { !$0.identifier.hasPrefix("inspection.") }.count)
            var count = 0
            error = ""
            for plan in plans.prefix(remaining) {
                guard current == revision, !Task.isCancelled else { return }
                let content = UNMutableNotificationContent()
                content.title = plan.title
                content.body = plan.body
                content.threadIdentifier = "inspections"
                content.userInfo = ["kind": "inspection", "vehicleId": plan.vehicleID]
                if sound { content.sound = .default }
                var components = fleetCalendar.dateComponents([.year, .month, .day, .hour, .minute], from: plan.fireDate)
                components.timeZone = berlinZone
                do {
                    try await center.add(UNNotificationRequest(identifier: plan.id, content: content,
                        trigger: UNCalendarNotificationTrigger(dateMatching: components, repeats: false)))
                    count += 1
                } catch { self.error = error.localizedDescription }
            }
            guard current == revision else { return }
            scheduleMessage = "\(count) TÜV-Erinnerungen geplant."
                + (plans.count > remaining ? " Weitere werden beim nächsten Abgleich ergänzt." : "")
        }
    }

    func clear() {
        revision += 1
        let current = revision
        let previous = scheduling
        previous?.cancel()
        Task {
            await previous?.value
            guard current == revision else { return }
            center.removeAllPendingNotificationRequests()
        }
        center.removeAllPendingNotificationRequests()
        center.removeAllDeliveredNotifications()
        scheduleMessage = ""
        defectsMessage = ""
        materialBlocksMessage = ""
        materialReportsMessage = ""
        destination = nil
        pushMessage = "Abgemeldet."
    }

    func test() async throws {
        await checkPermission()
        guard allowed else { throw FleetError("Bitte Mitteilungen zuerst erlauben.") }
        let content = UNMutableNotificationContent()
        content.title = "Fuhrpark · Testmitteilung"
        content.body = "Diese lokale Testmitteilung wurde von iOS ausgeliefert."
        if sound { content.sound = .default }
        let identifier = "notification-test." + UUID().uuidString
        if let testIdentifier {
            center.removePendingNotificationRequests(withIdentifiers: [testIdentifier])
        }
        testIdentifier = identifier
        testFireDate = Date().addingTimeInterval(10)
        receivedTestIdentifier = nil
        do {
            try await center.add(UNNotificationRequest(identifier: identifier, content: content,
                trigger: UNTimeIntervalNotificationTrigger(timeInterval: 10, repeats: false)))
            testStatus = "Von iOS angenommen. Bitte jetzt zum Home-Bildschirm wechseln und 10 Sekunden warten."
        } catch {
            testStatus = "Test konnte nicht geplant werden: " + error.localizedDescription
            throw error
        }
    }

    func receivedTest(_ identifier: String) {
        guard identifier == testIdentifier else { return }
        receivedTestIdentifier = identifier
        testStatus = "Test in der geöffneten App empfangen; die Banneranzeige wurde bei iOS angefordert."
    }

    func refreshTestStatus() async {
        guard let identifier = testIdentifier else { return }
        let delivered = await center.deliveredNotifications()
        let pending = await center.pendingNotificationRequests()
        guard testIdentifier == identifier else { return }
        if delivered.contains(where: { $0.request.identifier == identifier }) {
            testStatus = "Test liegt in der Mitteilungszentrale. Falls kein Banner erschien, bitte Fokus und Banner-Einstellungen prüfen."
        } else if receivedTestIdentifier == identifier {
            testStatus = "Test in der geöffneten App empfangen; die Banneranzeige wurde bei iOS angefordert."
        } else if pending.contains(where: { $0.identifier == identifier }) {
            testStatus = "Test ist bei iOS noch zur Auslieferung vorgemerkt."
        } else if let testFireDate, testFireDate < Date() {
            testStatus = "Test ist nicht mehr vorgemerkt, aber auch nicht in der Mitteilungszentrale nachweisbar. Bitte Fokus, geplante Übersicht und Anzeige-Einstellungen prüfen."
        }
    }
}

/// Welche Mitteilungen zur Rolle passen – gleiche Regeln wie auf dem Server.
struct PushKinds {
    let requests: Bool, defects: Bool, materialBlocks: Bool, materialReports: Bool, inspections: Bool
    init(_ access: SessionAccess) {
        requests = access.allowsFleet
        defects = access.allowsFleet
        inspections = access.allowsFleet
        materialBlocks = access.allowsFleet || access.allowsMaterial
        materialReports = access.canEditFleet || access.allowsMaterial
    }
}

struct NotificationDestination: Identifiable {
    let id = UUID()
    let kind: String
    let vehicleID: String
}

struct InspectionReminder {
    let id: String
    let vehicleID: String
    let fireDate: Date
    let title: String
    let body: String

    static func plans(vehicles: [Record], now: Date, days: Int, hour: Int) -> [InspectionReminder] {
        vehicles.flatMap { car -> [InspectionReminder] in
            guard let due = parseDate(car.text("inspectionDate")) else { return [] }
            let day = fleetCalendar.startOfDay(for: due)
            let candidates = Set([0, max(0, days)])
            return candidates.compactMap { offset in
                guard let target = fleetCalendar.date(byAdding: .day, value: -offset, to: day),
                      let fire = fleetCalendar.date(bySettingHour: hour, minute: 0, second: 0, of: target),
                      fire > now else { return nil }
                return InspectionReminder(
                    id: "inspection." + car.id + "." + car.text("inspectionDate") + "." + String(offset),
                    vehicleID: car.id, fireDate: fire,
                    title: offset == 0 ? "TÜV heute fällig" : "TÜV demnächst fällig",
                    body: car.text("name") + " · Termin: " + dateFormat("dd.MM.yyyy").string(from: due))
            }
        }.sorted { $0.fireDate < $1.fireDate }
    }
}

final class NotificationDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        let value = deviceToken.map { String(format: "%02x", $0) }.joined()
        Task { @MainActor in FleetNotifications.shared.deviceToken = value }
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        let message = error.localizedDescription
        Task { @MainActor in FleetNotifications.shared.pushMessage = "Apple-Push nicht verfügbar: " + message }
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter,
        didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler: @escaping () -> Void) {
        let kind = response.notification.request.content.userInfo["kind"] as? String ?? ""
        let vehicle = response.notification.request.content.userInfo["vehicleId"] as? String ?? ""
        if ["request", "inspection", "defect", "materialBlock", "materialReport"].contains(kind) {
            Task { @MainActor in
                FleetNotifications.shared.destination = NotificationDestination(kind: kind, vehicleID: vehicle)
            }
        }
        completionHandler()
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter,
        willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        let identifier = notification.request.identifier
        if identifier.hasPrefix("notification-test.") {
            Task { @MainActor in FleetNotifications.shared.receivedTest(identifier) }
        }
        completionHandler(notification.request.content.sound == nil ? [.banner, .list] : [.banner, .list, .sound])
    }
}

struct NotificationSettings: View {
    @Environment(FleetStore.self) private var store
    @Environment(\.scenePhase) private var phase
    @Environment(\.openURL) private var openURL
    @AppStorage("notifications.requests") private var requests = false
    @AppStorage("notifications.materialBlocks") private var materialBlocks = false
    @AppStorage("notifications.defects") private var defects = false
    @AppStorage("notifications.materialReports") private var materialReports = false
    @AppStorage("notifications.inspections") private var inspections = false
    @AppStorage("notifications.sound") private var sound = true
    @AppStorage("notifications.days") private var days = 30
    @AppStorage("notifications.hour") private var hour = 9
    private var notifications: FleetNotifications { .shared }
    private var configuration: String { "\(requests)-\(defects)-\(materialBlocks)-\(materialReports)-\(inspections)-\(sound)-\(days)-\(hour)" }
    private var kinds: PushKinds? { store.access.map(PushKinds.init) }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                ContentCard {
                    HStack {
                        FleetIcon(symbol: "bell.badge", color: FleetTheme.accent)
                        RowTitle(title: "Mitteilungen", detail: "Einstellungen für dieses iPhone")
                    }
                    Text(notifications.allowed ? "Mitteilungen sind erlaubt." : "Mitteilungen sind noch nicht erlaubt.")
                        .font(.subheadline).foregroundStyle(.secondary)
                    Text(notifications.presentationStatus)
                        .font(.caption).foregroundStyle(.secondary)
                    if notifications.authorization == .notDetermined {
                        ActionButton(title: "Mitteilungen erlauben", prominent: true) {
                            try await notifications.permission()
                            await notifications.synchronize(store)
                        }
                    } else {
                        Button("iOS-Mitteilungseinstellungen öffnen") {
                            if let url = URL(string: UIApplication.openNotificationSettingsURLString) { openURL(url) }
                        }.buttonStyle(FleetActionStyle())
                    }
                }
                if kinds?.requests == true {
                ContentCard(title: "Anfragen", symbol: "tray") {
                    Toggle("Neue Anfragen", isOn: $requests)
                    Text("Eine Mitteilung pro neuer Anfrage – auch bei mehreren Fahrzeugpositionen.")
                        .font(.subheadline).foregroundStyle(.secondary)
                    Text(notifications.pushMessage).font(.caption).foregroundStyle(.secondary)
                }
                }
                if kinds?.defects == true {
                ContentCard(title: "Mängel", symbol: "exclamationmark.bubble") {
                    Toggle("Neue Fahrzeugmängel", isOn: $defects)
                    Text("Eine Push-Mitteilung, sobald ein neuer Fahrzeugmangel eingeht. Antippen öffnet die Fahrzeugakte.")
                        .font(.subheadline).foregroundStyle(.secondary)
                    if !notifications.defectsMessage.isEmpty {
                        Text(notifications.defectsMessage).font(.caption).foregroundStyle(.secondary)
                    }
                }
                }
                if kinds?.materialReports == true {
                ContentCard(title: "Materialmeldungen", symbol: "shippingbox") {
                    Toggle("Neue Materialmeldungen", isOn: $materialReports)
                    Text("Eine Push-Mitteilung, sobald fehlendes oder defektes Material gemeldet wird.")
                        .font(.subheadline).foregroundStyle(.secondary)
                    if !notifications.materialReportsMessage.isEmpty {
                        Text(notifications.materialReportsMessage).font(.caption).foregroundStyle(.secondary)
                    }
                    if kinds?.requests != true {
                        Text(notifications.pushMessage).font(.caption).foregroundStyle(.secondary)
                    }
                }
                }
                if kinds?.materialBlocks == true {
                ContentCard(title: "Materialsperren", symbol: "lock.shield") {
                    Toggle("Neue Materialsperren", isOn: $materialBlocks)
                    Text("Eine Push-Mitteilung, wenn der Materialwart ein bisher nicht durch Material gesperrtes Fahrzeug sperrt.")
                        .font(.subheadline).foregroundStyle(.secondary)
                    if !notifications.materialBlocksMessage.isEmpty {
                        Text(notifications.materialBlocksMessage).font(.caption).foregroundStyle(.secondary)
                    }
                }
                }
                if kinds?.inspections == true {
                ContentCard(title: "TÜV", symbol: "checkmark.shield") {
                    Toggle("TÜV-Erinnerungen", isOn: $inspections)
                    if inspections {
                        Picker("Vorlauf", selection: $days) {
                            Text("Nur am Termin").tag(0)
                            Text("7 Tage vorher").tag(7)
                            Text("14 Tage vorher").tag(14)
                            Text("30 Tage vorher").tag(30)
                        }
                        Picker("Uhrzeit", selection: $hour) {
                            ForEach(0..<24, id: \.self) { value in
                                Text(String(format: "%02d:00", value)).tag(value)
                            }
                        }
                        Text("Erinnerung zum gewählten Vorlauf und am hinterlegten TÜV-Termin, jeweils in deutscher Ortszeit. Bereits vergangene Zeitpunkte werden nicht nachträglich gemeldet.")
                            .font(.caption).foregroundStyle(.secondary)
                        Text("Die Planung wird beim Laden der Fahrzeugdaten aktualisiert und funktioniert danach auch bei geschlossener App. Änderungen aus dem Web werden erst nach dem nächsten Abgleich berücksichtigt.")
                            .font(.caption).foregroundStyle(.secondary)
                        Text(notifications.scheduleMessage).font(.caption).foregroundStyle(.secondary)
                    }
                }
                }
                ContentCard(title: "Darstellung", symbol: "speaker.wave.2") {
                    Toggle("Mit Ton", isOn: $sound)
                    ActionButton(title: "Testmitteilung senden") { try await notifications.test() }
                        .disabled(!notifications.allowed)
                    if !notifications.testStatus.isEmpty {
                        Text(notifications.testStatus).font(.subheadline)
                        ActionButton(title: "Testergebnis prüfen") {
                            await notifications.checkPermission()
                        }
                    }
                    Text("Ein aktiver Fokus kann die Anzeige unterdrücken. Der lokale Test benötigt keine Serververbindung.")
                        .font(.caption).foregroundStyle(.secondary)
                    if !notifications.error.isEmpty { Text(notifications.error).foregroundStyle(FleetTheme.red) }
                }
            }.padding(20)
        }
        .background(FleetTheme.canvas)
        .navigationTitle("Benachrichtigungen")
        .navigationBarTitleDisplayMode(.inline)
        .task(id: configuration) { await notifications.synchronize(store) }
        .onChange(of: phase) { _, value in
            if value == .active { Task { await notifications.synchronize(store) } }
        }
    }
}
