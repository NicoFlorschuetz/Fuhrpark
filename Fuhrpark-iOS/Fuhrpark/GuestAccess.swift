import SwiftUI
import SafariServices

/// Ohne Anmeldung: Helfer scannen die QR-Meldekarte am Fahrzeug und öffnen Check, Auffüllen oder
/// Mängelmeldung. Die App zeigt dafür die öffentlichen Helferseiten; der Schlüssel aus dem QR-Code
/// (k=…) wird mitgegeben, denn ohne ihn nimmt der Server weder Check noch Auffüllen an.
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

enum GuestQR {
    /// Hosts, deren Meldekarten die App ohne Anmeldung öffnet.
    nonisolated static let hosts: Set<String> = ["fuhrpark-planer.de", "wuerzburg.fuhrpark-planer.de", "fuhrpark-wuerzburg.nifl01.chatgpt.site"]

    /// Adresse der passenden Helferseite zur gescannten Meldekarte, sonst nil.
    nonisolated static func target(_ text: String, action: GuestAction) -> URL? {
        guard var link = URLComponents(string: text.trimmingCharacters(in: .whitespacesAndNewlines)),
              link.scheme == "https", let host = link.host, hosts.contains(host), link.port == nil,
              link.user == nil, link.password == nil, link.fragment == nil else { return nil }
        let path = link.path.hasSuffix("/") ? String(link.path.dropLast()) : link.path
        guard path.hasSuffix("/maengelmeldung") else { return nil }
        let base = String(path.dropLast("/maengelmeldung".count))
        // Kürzel der Organisation (z. B. /juhw) oder leer bei alten Karten.
        guard base.isEmpty || base.range(of: #"^/[a-z][a-z0-9]{1,11}$"#, options: .regularExpression) != nil else { return nil }
        let items = link.queryItems ?? []
        guard items.allSatisfy({ ["fahrzeug", "bereich", "k"].contains($0.name) }),
              items.filter({ $0.name == "fahrzeug" }).count == 1, items.filter({ $0.name == "k" }).count <= 1,
              let vehicle = items.first(where: { $0.name == "fahrzeug" })?.value, !vehicle.isEmpty, vehicle.count <= 200 else { return nil }
        let key = items.first(where: { $0.name == "k" })?.value ?? ""
        var query = [URLQueryItem(name: "fahrzeug", value: vehicle)]
        if !key.isEmpty { query.append(URLQueryItem(name: "k", value: key)) }
        switch action {
        case .check: link.path = base + "/checkliste"
        case .refill: link.path = base + "/checkliste"; query.append(URLQueryItem(name: "auffuellen", value: "1"))
        case .report: link.path = base + "/maengelmeldung"
        }
        link.queryItems = query
        return link.url
    }
}

/// Bereich unter der Anmeldung: drei Aufgaben, jeweils über den QR-Code des Fahrzeugs.
struct GuestArea: View {
    @State private var action: GuestAction?
    @State private var scanning = false
    @State private var page: GuestPage?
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
                    .accessibilityHint("Öffnet den QR-Scanner")
                }
            }
            if !error.isEmpty {
                Text(error).font(.footnote).foregroundStyle(FleetTheme.red)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if cameraDenied {
                Text("Die Kamera ist nicht erlaubt. Du kannst die Meldekarte auch mit der Kamera-App scannen.")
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
                    accept(text)
                }, failed: { scanning = false; cameraDenied = true })
                .ignoresSafeArea(edges: .bottom)
                .navigationTitle("QR-Meldekarte scannen")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Abbrechen") { scanning = false } } }
            }
        }
        .fullScreenCover(item: $page) { page in
            SafariPage(url: page.url).ignoresSafeArea()
        }
    }

    private func start(_ item: GuestAction) async {
        action = item
        error = ""
        #if targetEnvironment(simulator)
        // Simulator ohne Kamera: Meldekarte per Startparameter vorgeben.
        if let preset = ProcessInfo.processInfo.environment["FUHRPARK_GUEST_QR"] { accept(preset); return }
        #endif
        if await ReportCameraPermission.available() { cameraDenied = false; scanning = true } else { cameraDenied = true }
    }

    private func accept(_ text: String) {
        guard let action, let url = GuestQR.target(text, action: action) else {
            error = "Das ist keine Fuhrpark-Meldekarte. Bitte den QR-Code im Fahrzeug scannen."
            return
        }
        page = GuestPage(url: url)
    }
}

struct GuestPage: Identifiable {
    let url: URL
    var id: String { url.absoluteString }
}

/// Helferseite in der App; eigener Browser-Speicher, also ohne Anmeldung.
struct SafariPage: UIViewControllerRepresentable {
    let url: URL
    func makeUIViewController(context: Context) -> SFSafariViewController {
        let controller = SFSafariViewController(url: url)
        controller.dismissButtonStyle = .done
        controller.preferredControlTintColor = UIColor(FleetTheme.accent)
        return controller
    }
    func updateUIViewController(_ controller: SFSafariViewController, context: Context) {}
}
