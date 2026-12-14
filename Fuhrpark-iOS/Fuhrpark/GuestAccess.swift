import SwiftUI

/// Ohne Anmeldung: Helfer scannen die QR-Meldekarte am Fahrzeug und machen den Check, füllen Material
/// auf oder melden einen Mangel – alles nativ in der App. Der Schlüssel aus dem QR-Code (k=…) geht mit,
/// denn ohne ihn nimmt der Server weder Check noch Auffüllen an.
enum GuestAction: String, Identifiable, CaseIterable {
    case check, refill, report
    var id: String { rawValue }
    var title: String {
        switch self {
        case .check: "Fahrzeugcheck"
        case .refill: "Material auffüllen"
        case .report: "Mangel melden"
        }
    }
    var detail: String {
        switch self {
        case .check: "Beladung nach Checkliste prüfen"
        case .refill: "Was beim Check gefehlt hat, abhaken"
        case .report: "Schaden oder fehlendes Material melden"
        }
    }
    var symbol: String {
        switch self {
        case .check: "checklist.checked"
        case .refill: "shippingbox.and.arrow.backward"
        case .report: "exclamationmark.bubble"
        }
    }
}

/// Gescannte Meldekarte: Organisation, Fahrzeug und Schlüssel.
struct GuestCard: Equatable {
    let link: URL
    let host: String
    /// Kürzel-Pfad der Organisation, z. B. "/juhw"; leer bei alten Karten.
    let basePath: String
    let vehicleID: String
    let key: String
    var base: URL { URL(string: "https://" + host + basePath)! }
}

enum GuestQR {
    nonisolated static let platformHost = "fuhrpark-planer.de"
    /// Hosts, deren Meldekarten die App ohne Anmeldung annimmt.
    nonisolated static let hosts: Set<String> = [platformHost, "wuerzburg.fuhrpark-planer.de", "fuhrpark-wuerzburg.nifl01.chatgpt.site"]

    nonisolated static func card(_ text: String) -> GuestCard? {
        guard let link = URLComponents(string: text.trimmingCharacters(in: .whitespacesAndNewlines)),
              link.scheme == "https", let host = link.host, hosts.contains(host), link.port == nil,
              link.user == nil, link.password == nil, link.fragment == nil, let url = link.url else { return nil }
        let path = link.path.hasSuffix("/") ? String(link.path.dropLast()) : link.path
        guard path.hasSuffix("/maengelmeldung") else { return nil }
        let base = String(path.dropLast("/maengelmeldung".count))
        guard base.isEmpty || base.range(of: #"^/[a-z][a-z0-9]{1,11}$"#, options: .regularExpression) != nil else { return nil }
        let items = link.queryItems ?? []
        guard items.allSatisfy({ ["fahrzeug", "bereich", "k"].contains($0.name) }),
              items.filter({ $0.name == "fahrzeug" }).count == 1, items.filter({ $0.name == "k" }).count <= 1,
              let vehicle = items.first(where: { $0.name == "fahrzeug" })?.value, !vehicle.isEmpty, vehicle.count <= 200 else { return nil }
        let key = items.first(where: { $0.name == "k" })?.value ?? ""
        guard key.count <= 64 else { return nil }
        return GuestCard(link: url, host: host, basePath: base, vehicleID: vehicle, key: key)
    }
}

/// Bereich unter der Anmeldung: drei Aufgaben, jeweils über den QR-Code des Fahrzeugs.
struct GuestArea: View {
    @State private var action: GuestAction?
    @State private var scanning = false
    @State private var resolving = false
    @State private var session: GuestSession?
    @State private var cameraDenied = false
    @State private var error = ""
    @Environment(\.openURL) private var openURL

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Ohne Anmeldung").font(.headline)
                Text("Für Helferinnen und Helfer: QR-Meldekarte im Fahrzeug scannen und loslegen.")
                    .font(.subheadline).foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            MenuList {
                ForEach(Array(GuestAction.allCases.enumerated()), id: \.element) { index, item in
                    if index > 0 { MenuDivider() }
                    Button { Task { await start(item) } } label: {
                        MenuListRow(title: item.title, detail: item.detail, symbol: item.symbol)
                    }
                    .buttonStyle(.plain)
                    .disabled(resolving)
                    .accessibilityHint("Öffnet den QR-Scanner")
                }
            }
            if resolving { ProgressView("Meldekarte wird geprüft …").font(.footnote) }
            if !error.isEmpty {
                Text(error).font(.footnote).foregroundStyle(FleetTheme.red)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if cameraDenied {
                Text("Die Kamera ist nicht erlaubt. Ohne Kamera lässt sich die Meldekarte nicht scannen.")
                    .font(.footnote).foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
                Button("Kamera-Einstellungen öffnen") {
                    if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
                }.font(.footnote)
            }
        }
        .sheet(isPresented: $scanning) {
            NavigationStack {
                ReportQRScanner(scanned: { text in
                    scanning = false
                    Task { await accept(text) }
                }, failed: { scanning = false; cameraDenied = true })
                .ignoresSafeArea(edges: .bottom)
                .navigationTitle("QR-Meldekarte scannen")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Abbrechen") { scanning = false } } }
            }
        }
        .fullScreenCover(item: $session) { session in
            HelperScreen(action: session.action, api: session.api)
        }
    }

    private func start(_ item: GuestAction) async {
        action = item
        error = ""
        #if targetEnvironment(simulator)
        // Simulator ohne Kamera: Meldekarte per Startparameter vorgeben.
        if let preset = ProcessInfo.processInfo.environment["FUHRPARK_GUEST_QR"] { await accept(preset); return }
        #endif
        if await ReportCameraPermission.available() { cameraDenied = false; scanning = true } else { cameraDenied = true }
    }

    private func accept(_ text: String) async {
        guard let action, let card = GuestQR.card(text) else {
            error = "Das ist keine Fuhrpark-Meldekarte. Bitte den QR-Code im Fahrzeug scannen."
            return
        }
        resolving = true
        defer { resolving = false }
        do {
            let base = try await PublicClient.base(for: card)
            session = GuestSession(action: action, api: .guest(base: base, vehicleID: card.vehicleID, key: card.key))
        } catch {
            self.error = "Die Meldekarte konnte nicht geprüft werden. " + error.localizedDescription
        }
    }
}

/// Angemeldet: Check eines Fahrzeugs nativ öffnen (statt der Webseite).
struct StaffCheck: Identifiable {
    let api: HelperAPI
    let templateID: String
    let id = UUID()
}

struct GuestSession: Identifiable {
    let action: GuestAction
    let api: HelperAPI
    let id = UUID()
}

/// Check, Auffüllen oder Mangel melden als eigene Ansicht (Vollbild oder Blatt).
struct HelperScreen: View {
    let action: GuestAction
    let api: HelperAPI
    var templateID: String?
    var body: some View {
        NavigationStack {
            switch action {
            case .check: VehicleCheckFlow(api: api, templateID: templateID)
            case .refill: RefillView(api: api)
            case .report: GuestReportView(api: api)
            }
        }
        .fleetKeyboard()
    }
}
