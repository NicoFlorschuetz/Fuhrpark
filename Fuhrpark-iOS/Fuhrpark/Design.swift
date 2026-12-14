import SwiftUI

enum FleetTheme {
    static let accent = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(red: 0.40, green: 0.65, blue: 1, alpha: 1)
            : UIColor(red: 0.12, green: 0.32, blue: 0.82, alpha: 1)
    })
    static let canvas = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(red: 0.045, green: 0.06, blue: 0.085, alpha: 1)
            : UIColor(red: 0.95, green: 0.96, blue: 0.98, alpha: 1)
    })
    static let surface = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(red: 0.085, green: 0.105, blue: 0.14, alpha: 1)
            : .white
    })
    static let navy = Color(red: 0.09, green: 0.15, blue: 0.21)
    /// Prominent buttons: navy in light mode, a blue that stands out from the dark canvas in dark mode.
    static let action = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(red: 0.16, green: 0.38, blue: 0.86, alpha: 1)
            : UIColor(red: 0.09, green: 0.15, blue: 0.21, alpha: 1)
    })
    static let green = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(red: 0.40, green: 0.85, blue: 0.67, alpha: 1)
            : UIColor(red: 0.07, green: 0.42, blue: 0.30, alpha: 1)
    })
    static let amber = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(red: 1, green: 0.76, blue: 0.36, alpha: 1)
            : UIColor(red: 0.57, green: 0.33, blue: 0.02, alpha: 1)
    })
    /// Gesperrt, abgelehnt, gefährlich.
    static let red = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(red: 1, green: 0.45, blue: 0.42, alpha: 1)
            : UIColor(red: 0.72, green: 0.11, blue: 0.11, alpha: 1)
    })
    /// Werkstatt: weder bereit noch gesperrt.
    static let slate = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(red: 0.66, green: 0.71, blue: 0.78, alpha: 1)
            : UIColor(red: 0.33, green: 0.39, blue: 0.47, alpha: 1)
    })
}

private struct FleetScreenStyle: ViewModifier {
    func body(content: Content) -> some View {
        content
            .listStyle(.insetGrouped)
            .scrollContentBackground(.hidden)
            .background(FleetTheme.canvas)
            .environment(\.defaultMinListRowHeight, 52)
            .listSectionSpacing(22)
    }
}

extension View {
    func fleetScreen() -> some View { modifier(FleetScreenStyle()) }

    func fleetStandaloneRow() -> some View {
        listRowInsets(EdgeInsets(top: 0, leading: 0, bottom: 0, trailing: 0))
            .listRowBackground(Color.clear)
            .listRowSeparator(.hidden)
    }
}

struct FleetIcon: View {
    let symbol: String
    var color: Color = FleetTheme.accent
    var body: some View {
        FleetIconTile(symbol: symbol, color: color)
            .accessibilityHidden(true)
            // Decorative only: stop growing at AX1 so the text next to it keeps its width.
            .dynamicTypeSize(...DynamicTypeSize.accessibility1)
    }
}

private struct FleetIconTile: View {
    let symbol: String
    let color: Color
    // Grow the tile together with the symbol so large text sizes don't overflow it.
    @ScaledMetric(relativeTo: .title3) private var side: CGFloat = 44
    var body: some View {
        Image(systemName: symbol)
            .font(.title3.weight(.semibold))
            .foregroundStyle(color)
            .frame(width: side, height: side)
            .background(color.opacity(0.10), in: RoundedRectangle(cornerRadius: 13))
    }
}

/// Eine Farbsprache für alle Status in der App:
/// grün = bereit/erledigt, orange = offen/prüfen/bedingt, rot = gesperrt/abgelehnt,
/// grau = in der Werkstatt, blau = geplant, ausgegraut = storniert.
enum StatusTone {
    case ready, attention, blocked, workshop, planned, inactive

    init(_ title: String) {
        switch title {
        case "Einsatzbereit", "Freigegeben", "Behoben", "Verbunden", "Erledigt", "Abgeschlossen":
            self = .ready
        case "Mängelsperre", "Nicht einsatzklar · Material", "Abgelehnt", "Gesperrt":
            self = .blocked
        case "Werkstatt", "In der Werkstatt":
            self = .workshop
        case "Geplant":
            self = .planned
        case "Storniert", "Abgesagt", "Zurückgezogen":
            self = .inactive
        default:
            self = .attention
        }
    }
    var color: Color {
        switch self {
        case .ready: FleetTheme.green
        case .attention: FleetTheme.amber
        case .blocked: FleetTheme.red
        case .workshop: FleetTheme.slate
        case .planned: FleetTheme.accent
        case .inactive: .secondary
        }
    }
    var symbol: String {
        switch self {
        case .ready: "checkmark.circle.fill"
        case .attention: "clock.fill"
        case .blocked: "exclamationmark.octagon.fill"
        case .workshop: "wrench.and.screwdriver.fill"
        case .planned: "calendar"
        case .inactive: "minus.circle.fill"
        }
    }
}

struct StatusBadge: View {
    let title: String
    var body: some View {
        let tone = StatusTone(title)
        Label(title, systemImage: tone.symbol)
            .font(.caption.weight(.semibold))
            .foregroundStyle(tone.color)
            .padding(.horizontal, 10)
            .padding(.vertical, 7)
            .background(tone.color.opacity(0.12), in: RoundedRectangle(cornerRadius: 9))
            .fixedSize(horizontal: false, vertical: true)
    }
}

struct PageIntro: View {
    let eyebrow: String
    let title: String
    let detail: String
    let symbol: String
    var body: some View {
        HStack(alignment: .top, spacing: 16) {
            VStack(alignment: .leading, spacing: 7) {
                Text(eyebrow).font(.caption.weight(.bold)).tracking(1.4)
                    .foregroundStyle(FleetTheme.accent)
                Text(title).font(.title2.bold())
                Text(detail).font(.subheadline).foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 0)
            FleetIcon(symbol: symbol)
        }
        .padding(.vertical, 8)
        .accessibilityElement(children: .combine)
    }
}

struct MenuRow: View {
    let title: String
    let detail: String
    let symbol: String
    var color: Color = FleetTheme.accent
    var body: some View {
        HStack(spacing: 14) {
            FleetIcon(symbol: symbol, color: color)
            RowTitle(title: title, detail: detail)
        }
        .padding(.vertical, 5)
    }
}

struct BookingShortcut: View {
    var body: some View {
        HStack(spacing: 14) {
            Image(systemName: "calendar.badge.plus")
                .font(.title2)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 3) {
                Text("Fahrzeug buchen").font(.headline)
                Text("Zeitraum wählen und Verfügbarkeit prüfen")
                    .font(.caption)
            }
            Spacer(minLength: 0)
        }
        .foregroundStyle(.white)
        .padding(18)
        .background(FleetTheme.navy, in: RoundedRectangle(cornerRadius: 18))
    }
}

/// Toolbar entry to the direct booking, like "Fahrzeug buchen" in the web administration header.
struct BookVehicleToolbarItem: ToolbarContent {
    var body: some ToolbarContent {
        ToolbarItem(placement: .topBarTrailing) {
            NavigationLink { BookingEditor() } label: {
                Label("Fahrzeug buchen", systemImage: "calendar.badge.plus")
                    .labelStyle(.titleOnly)
            }
        }
    }
}

struct FleetOverview: View {
    let vehicles: [Record]
    let data: Record
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    var body: some View {
        VStack(alignment: .leading, spacing: 20) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 6) {
                    Text("DEIN FUHRPARK")
                        .font(.caption2.weight(.bold)).tracking(1.5)
                        .foregroundStyle(.white.opacity(0.75))
                    Text("Alles im Überblick.")
                        .font(.title2.bold())
                }
                Spacer(minLength: 0)
                Image(systemName: "car.2.fill")
                    .font(.title).foregroundStyle(.white.opacity(0.7))
                    .accessibilityHidden(true)
            }
            let metricsLayout = dynamicTypeSize.isAccessibilitySize
                ? AnyLayout(VStackLayout(alignment: .leading, spacing: 18))
                : AnyLayout(HStackLayout(alignment: .top, spacing: 12))
            metricsLayout {
                OverviewMetric(value: vehicles.count, label: "Fahrzeuge")
                OverviewMetric(
                    value: vehicles.filter { readiness($0, data) == "Einsatzbereit" }.count,
                    label: "Einsatzbereit")
                OverviewMetric(
                    value: data.rows("requests").filter { $0.text("status") == "Offen" }.count,
                    label: "Offene Anfragen")
            }
        }
        .foregroundStyle(.white)
        .padding(22)
        .background(
            LinearGradient(colors: [FleetTheme.navy, Color(red: 0.16, green: 0.25, blue: 0.32)],
                           startPoint: .topLeading, endPoint: .bottomTrailing),
            in: RoundedRectangle(cornerRadius: 24))
    }
}

private struct OverviewMetric: View {
    let value: Int
    let label: String
    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(value, format: .number).font(.title.bold()).monospacedDigit()
            Text(label).font(.caption).foregroundStyle(.white.opacity(0.8))
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}

struct VehicleSummary: View {
    let car: Record
    let data: Record
    var showSchedule = false
    var body: some View {
        let status = readiness(car, data)
        let tone = StatusTone(status)
        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .top, spacing: 13) {
                // Symbol nach Fahrzeugart, Farbe nach Einsatzstatus: so ist der Zustand auf einen Blick klar.
                FleetIcon(symbol: vehicleSymbol(car.text("type")), color: tone.color)
                VStack(alignment: .leading, spacing: 8) {
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(car.text("name")).font(.headline)
                            // „KTW“ unter „KTW 2“ wäre doppelt; nur zeigen, wenn der Name die Art nicht schon nennt.
                            if !car.text("type").isEmpty && !car.text("name").localizedCaseInsensitiveContains(car.text("type")) {
                                Text(car.text("type")).font(.subheadline).foregroundStyle(.secondary)
                            }
                        }
                        Spacer(minLength: 4)
                        if !car.text("licensePlate").isEmpty { LicensePlate(text: car.text("licensePlate")) }
                    }
                    StatusBadge(title: status)
                }
            }
            if showSchedule {
                let next = bookings(car, data).first(where: { $0.text("end") > timestamp(Date()) })
                let visit = data.rows("visits").first(where: {
                    $0.text("vehicle_id") == car.id && ["Geplant", "In der Werkstatt"].contains($0.text("status"))
                })
                if next != nil || visit != nil {
                    VStack(alignment: .leading, spacing: 10) {
                        if let next {
                            ScheduleLine(symbol: "calendar", color: FleetTheme.accent,
                                         when: relativeMoment(next.text("start")), what: next.text("purpose"))
                        }
                        if let visit {
                            ScheduleLine(symbol: "wrench.and.screwdriver", color: FleetTheme.slate,
                                         when: relativeMoment(visit.text("start")), what: visit.text("shop"))
                        }
                    }
                    .padding(12)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(FleetTheme.canvas, in: RoundedRectangle(cornerRadius: 12))
                }
            }
        }
        .padding(.vertical, 6)
    }
}

/// Fahrzeugart als Symbol; unbekannte Arten bekommen das allgemeine Auto.
func vehicleSymbol(_ type: String) -> String {
    switch type {
    case "KTW", "RTW": "cross.case.fill"
    case "MTW": "bus.fill"
    case "ELW", "Kommandowagen": "antenna.radiowaves.left.and.right"
    case "GW": "shippingbox.fill"
    case "Anhänger": "truck.box.fill"
    default: "car.side.fill"
    }
}

/// „Heute, 08:00“, „Morgen, 14:00“ oder „Do, 24.12., 14:00“.
func relativeMoment(_ text: String) -> String {
    guard let date = parseDate(text) else { return readable(text) }
    let time = text.count == 10 ? "" : ", " + dateFormat("HH:mm").string(from: date)
    if fleetCalendar.isDateInToday(date) { return "Heute" + time }
    if fleetCalendar.isDateInTomorrow(date) { return "Morgen" + time }
    let days = fleetCalendar.dateComponents([.day], from: Date(), to: date).day ?? 99
    let format = dateFormat(days < 300 ? "EE, dd.MM." : "EE, dd.MM.yyyy")
    format.locale = Locale(identifier: "de_DE")
    return format.string(from: date).replacingOccurrences(of: ".,", with: ",") + time
}

private struct ScheduleLine: View {
    let symbol: String, color: Color, when: String, what: String
    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            Image(systemName: symbol).font(.subheadline).foregroundStyle(color).frame(width: 20)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(when).font(.caption.weight(.semibold)).foregroundStyle(.secondary)
                Text(what).font(.subheadline).lineLimit(2)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

/// Kennzeichen im Stil eines Nummernschilds.
struct LicensePlate: View {
    let text: String
    var body: some View {
        HStack(spacing: 0) {
            Rectangle().fill(Color(red: 0.0, green: 0.2, blue: 0.6)).frame(width: 6)
            Text(text)
                .font(.caption.weight(.semibold).monospaced())
                .foregroundStyle(Color.black)
                .lineLimit(1)
                .padding(.horizontal, 7).padding(.vertical, 4)
        }
        .background(Color.white)
        .clipShape(RoundedRectangle(cornerRadius: 5))
        .overlay(RoundedRectangle(cornerRadius: 5).strokeBorder(Color.black.opacity(0.55), lineWidth: 1))
        .fixedSize()
        .accessibilityLabel("Kennzeichen " + text)
    }
}

struct SignInScreen: View {
    @Environment(FleetStore.self) private var store
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                // Kompakter Kopf: Die Eingabefelder bleiben auch mit Tastatur sichtbar.
                HStack(spacing: 14) {
                    Image(systemName: "car.2.fill")
                        .font(.title2.weight(.semibold))
                        .foregroundStyle(.white)
                        .frame(width: 56, height: 56)
                        .background(
                            LinearGradient(colors: [FleetTheme.navy, Color(red: 0.16, green: 0.25, blue: 0.32)],
                                           startPoint: .topLeading, endPoint: .bottomTrailing),
                            in: RoundedRectangle(cornerRadius: 16))
                        .accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Fuhrpark & Material").font(.title2.bold())
                        Text("Fahrzeuge, Buchungen, Mängel und Material")
                            .font(.subheadline).foregroundStyle(.secondary)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .padding(.top, 32)

                VStack(alignment: .leading, spacing: 12) {
                    if !store.logoutMessage.isEmpty {
                        Label(store.logoutMessage, systemImage: "checkmark.circle")
                            .font(.footnote).foregroundStyle(.secondary)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    CodeSignIn()
                }
            }
            .padding(24)
            .frame(maxWidth: 560)
            .frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(FleetTheme.canvas.ignoresSafeArea())
    }
}

/// Anmeldung ohne Browser: Adresse eingeben, Code aus der E-Mail eintippen.
private struct CodeSignIn: View {
    @Environment(FleetStore.self) private var store
    @AppStorage("signInEmail") private var email = ""
    @State private var organisation = FleetStore.organisation.uppercased()
    @State private var code = ""
    @State private var codeSent = false
    @FocusState private var focus: Field?
    @Environment(\.launchScreenVisible) private var launchScreenVisible
    private enum Field { case organisation, email, code }
    private var slug: String { organisation.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() }

    private var trimmedEmail: String { email.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() }
    private var validEmail: Bool {
        trimmedEmail.range(of: #"^[^\s@]+@[^\s@]+\.[^\s@]{2,}$"#, options: .regularExpression) != nil
    }
    private var digits: String { code.filter(\.isNumber) }
    /// Was zum Senden noch fehlt; steht unter dem ausgegrauten Knopf.
    private var missing: String? {
        if slug.isEmpty { return "Gib zuerst das Kürzel deiner Organisation ein. Du bekommst es von deiner Fuhrparkverwaltung." }
        if !FleetStore.validOrganisation(slug) { return "Das Kürzel besteht aus 2 bis 12 Buchstaben oder Ziffern und beginnt mit einem Buchstaben." }
        if trimmedEmail.isEmpty { return "Gib jetzt deine E-Mail-Adresse ein." }
        if !validEmail { return "Die E-Mail-Adresse ist noch nicht vollständig." }
        return nil
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            if !codeSent {
                TextField("Kürzel der Organisation, z. B. JUHW", text: $organisation)
                    .textContentType(.organizationName)
                    .textInputAutocapitalization(.characters)
                    .autocorrectionDisabled()
                    .submitLabel(.next)
                    .focused($focus, equals: .organisation)
                    .padding(14)
                    .background(.background, in: RoundedRectangle(cornerRadius: 14))
                    .overlay(RoundedRectangle(cornerRadius: 14).stroke(.quaternary))
                    .onChange(of: organisation) { _, value in
                        let cleaned = String(value.uppercased().filter { $0.isLetter || $0.isNumber }.prefix(12))
                        if cleaned != value { organisation = cleaned }
                    }
                TextField("E-Mail-Adresse", text: $email)
                    .textContentType(.username)
                    .keyboardType(.emailAddress)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .submitLabel(.send)
                    .focused($focus, equals: .email)
                    .padding(14)
                    .background(.background, in: RoundedRectangle(cornerRadius: 14))
                    .overlay(RoundedRectangle(cornerRadius: 14).stroke(.quaternary))
                ActionButton(title: "Code senden", prominent: true) { try await send() }
                    .disabled(missing != nil)
                Text(missing ?? "Danach kommt ein sechsstelliger Code an deine freigeschaltete Adresse.")
                    .font(.caption).foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
                    .animation(.default, value: missing)
            } else {
                Text("Code für **\(slug.uppercased())** an **\(trimmedEmail)** gesendet. Er gilt 10 Minuten.")
                    .font(.subheadline)
                    .fixedSize(horizontal: false, vertical: true)
                TextField("6-stelliger Code", text: $code)
                    .textContentType(.oneTimeCode)
                    .keyboardType(.numberPad)
                    .font(.title2.monospacedDigit())
                    .focused($focus, equals: .code)
                    .padding(14)
                    .background(.background, in: RoundedRectangle(cornerRadius: 14))
                    .overlay(RoundedRectangle(cornerRadius: 14).stroke(.quaternary))
                    .onChange(of: code) { _, value in
                        let cleaned = String(value.filter(\.isNumber).prefix(6))
                        if cleaned != value { code = cleaned }
                    }
                ActionButton(title: "Anmelden", prominent: true) {
                    try await store.login(email: trimmedEmail, code: digits)
                }
                .disabled(digits.count != 6)
                HStack {
                    Button("Andere Adresse") { codeSent = false; code = ""; focus = .email }
                    Spacer()
                    ActionButton(title: "Neuen Code senden", compact: true) { try await send() }
                }
                .font(.footnote)
                Text("Keine E-Mail erhalten? Schau im Spam-Ordner nach. Codes kommen nur an Adressen, die in der Verwaltung freigeschaltet sind.")
                    .font(.caption).foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .onAppear { if !launchScreenVisible { focusFirstField() } }
        .onChange(of: launchScreenVisible) { _, visible in
            guard !visible else { return }
            // Erst wenn der Startbildschirm weg ist, kurz warten, dann kommt die Tastatur.
            Task { try? await Task.sleep(for: .milliseconds(350)); focusFirstField() }
        }
        .onSubmit {
            if focus == .organisation { focus = .email }
            else if focus == .email && validEmail && FleetStore.validOrganisation(slug) { Task { try? await send() } }
        }
    }

    /// Ein gemerktes Kürzel ist vorausgefüllt; dann geht es direkt mit der Adresse weiter.
    private func focusFirstField() {
        if !codeSent && focus == nil { focus = slug.isEmpty ? .organisation : .email }
    }

    private func send() async throws {
        guard FleetStore.validOrganisation(slug) else { throw FleetError("Bitte das Kürzel deiner Organisation eingeben.") }
        // Ab hier gehen alle Abrufe an fuhrpark-planer.de/<kürzel>.
        FleetStore.setOrganisation(slug)
        try await store.requestCode(email: trimmedEmail)
        email = trimmedEmail
        code = ""
        codeSent = true
        focus = .code
    }
}

#Preview("Anmeldung") {
    SignInScreen()
        .environment(FleetStore())
}

#Preview("Fahrzeugkarte") {
    NavigationStack {
        List {
            FleetOverview(vehicles: [Record(["id": "preview", "name": "AK Wü 41/71/70"])], data: Record())
                .fleetStandaloneRow()
            Section("Fahrzeuge") {
                VehicleSummary(
                    car: Record(["id": "preview", "name": "AK Wü 41/71/70", "type": "RTW", "licensePlate": "WÜ · JU 1170"]),
                    data: Record(), showSchedule: true)
            }
            NavigationLink {} label: { BookingShortcut() }.fleetStandaloneRow()
        }
        .fleetScreen()
        .navigationTitle("Fahrzeugtafel")
    }
    .tint(FleetTheme.accent)
}

struct FleetTextField: View {
    let title: LocalizedStringKey
    @Binding var text: String
    var multiline = false
    var placeholder: LocalizedStringKey = "Hier eingeben"

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title).font(.caption.weight(.semibold)).foregroundStyle(.secondary)
            TextField(placeholder, text: $text, axis: multiline ? .vertical : .horizontal)
                .labelsHidden()
                .accessibilityLabel(Text(title))
                .lineLimit(multiline ? 2...6 : 1...1)
                .padding(12)
                .frame(maxWidth: .infinity, minHeight: 46, alignment: .leading)
                .background(Color.primary.opacity(0.045), in: RoundedRectangle(cornerRadius: 12))
                .overlay {
                    RoundedRectangle(cornerRadius: 12)
                        .strokeBorder(Color.primary.opacity(0.16), lineWidth: 1)
                }
        }
        .padding(.vertical, 5)
    }
}

struct EmptyRow: View {
    let title: LocalizedStringKey
    let symbol: String

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: symbol)
                .font(.body.weight(.semibold))
                .foregroundStyle(FleetTheme.green)
                .frame(width: 34, height: 34)
                .background(FleetTheme.green.opacity(0.12), in: Circle())
                .accessibilityHidden(true)
            Text(title).font(.subheadline).foregroundStyle(.secondary)
        }
        .padding(.vertical, 8)
    }
}

struct LoadingScreen: View {
    @Environment(FleetStore.self) private var store

    var body: some View {
        ScrollView {
            VStack(spacing: 24) {
                FleetIcon(symbol: store.notice == nil ? "car.2.fill" : "wifi.exclamationmark")
                VStack(spacing: 10) {
                    Text(store.notice == nil ? "Dein Fuhrpark wird geladen" : "Laden nicht möglich")
                        .font(.title2.bold())
                    Text(store.notice ?? "Fahrzeuge, Termine und Anfragen werden abgerufen.")
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                }
                if store.notice == nil {
                    ProgressView().controlSize(.large)
                } else {
                    ActionButton(title: "Erneut laden", prominent: true, readOnlyAllowed: true) { try await store.refresh() }
                }
            }
            .padding(28)
            .frame(maxWidth: 480)
            .background(FleetTheme.surface, in: RoundedRectangle(cornerRadius: 24))
            .padding(24)
            .frame(maxWidth: .infinity)
        }
        .contentMargins(.top, 60)
        .background(FleetTheme.canvas)
    }
}

#Preview("Große Schrift") {
    NavigationStack {
        List {
            FleetOverview(vehicles: [], data: Record()).fleetStandaloneRow()
            Section("Fahrzeug") {
                VehicleSummary(car: Record(["id": "preview", "name": "Fahrzeug 01", "type": "RTW",
                                            "materialBlocked": true]), data: Record())
            }
        }
        .fleetScreen()
        .navigationTitle("Fahrzeugtafel")
    }
    .environment(\.dynamicTypeSize, .accessibility3)
    .tint(FleetTheme.accent)
}

struct ContentCard<Content: View>: View {
    var title: String = ""
    var symbol: String = ""
    @ViewBuilder let content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            if !title.isEmpty {
                Label(title, systemImage: symbol)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(.secondary)
            }
            content
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(18)
        .background(FleetTheme.surface, in: RoundedRectangle(cornerRadius: 20))
        .overlay {
            RoundedRectangle(cornerRadius: 20)
                .strokeBorder(Color.primary.opacity(0.06), lineWidth: 1)
        }
    }
}

struct WorkshopSummary: View {
    let vehicle: String
    let shop: String
    let status: String
    let start: Date
    let openEnd: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            HStack(alignment: .top) {
                Image(systemName: "wrench.and.screwdriver.fill")
                    .font(.title2).accessibilityHidden(true)
                Spacer()
                Text(status.isEmpty ? "Neuer Termin" : status)
                    .font(.caption.bold()).padding(8)
                    .background(.white.opacity(0.12), in: Capsule())
            }
            Text(vehicle.isEmpty ? "Werkstatt planen" : vehicle).font(.title2.bold())
            if !shop.isEmpty { Text(shop).font(.subheadline) }
            Divider().overlay(.white.opacity(0.2))
            Label(start.formatted(date: .abbreviated, time: .omitted), systemImage: "calendar")
                .font(.headline)
            if openEnd {
                Label("Rückgabe noch offen", systemImage: "clock")
                    .font(.subheadline).foregroundStyle(.white.opacity(0.8))
            }
        }
        .padding(24)
        .frame(maxWidth: .infinity, alignment: .leading)
        .foregroundStyle(.white)
        .background(FleetTheme.navy.gradient, in: RoundedRectangle(cornerRadius: 24))
    }
}

private struct WorkshopDesignPreview: View {
    @State private var store = FleetStore()
    var body: some View {
        NavigationStack {
            VisitEditor(record: Record([
                "id": "preview-visit", "vehicle_id": "preview-car",
                "callsign": "Fahrzeug 01", "shop": "Mercedes Nutzfahrzeuge",
                "kind": "Inspektion", "status": "In der Werkstatt",
                "start": "2026-12-02", "all_day": true,
                "dropped": "2026-12-01T10:40"
            ]))
        }
        .environment(store)
        .tint(FleetTheme.accent)
        .onAppear {
            store.data = Record([
                "vehicles": [["id": "preview-car", "name": "Fahrzeug 01"]],
                "directory": [["name": "Mercedes Nutzfahrzeuge", "kind": "Inspektion"]]
            ])
        }
    }
}

#Preview("Werkstatt neu") {
    WorkshopDesignPreview().preferredColorScheme(.dark)
}

struct SelectionChoice: Identifiable {
    let id: String
    let title: String
}

struct FleetSelection: View {
    let title: String
    @Binding var selection: String
    let choices: [SelectionChoice]
    @Environment(\.isEnabled) private var isEnabled

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title).font(.caption.weight(.semibold)).foregroundStyle(.secondary)
            Menu {
                Picker(title, selection: $selection) {
                    ForEach(choices) { choice in
                        Text(choice.title).tag(choice.id)
                    }
                }
            } label: {
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    Text(choices.first(where: { $0.id == selection })?.title ?? selection)
                        .foregroundStyle(isEnabled ? Color.primary : Color.secondary)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 0)
                    Image(systemName: "chevron.down").font(.caption.bold())
                        .foregroundStyle(FleetTheme.accent)
                }
                .padding(12)
                .frame(maxWidth: .infinity, minHeight: 46, alignment: .leading)
                .background(Color.primary.opacity(0.045), in: RoundedRectangle(cornerRadius: 12))
                .overlay {
                    RoundedRectangle(cornerRadius: 12)
                        .strokeBorder(Color.primary.opacity(0.12), lineWidth: 1)
                }
            }
            .buttonStyle(.plain)
            .accessibilityLabel(title)
        }
    }
}

struct FleetDisclosureStyle: DisclosureGroupStyle {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    func makeBody(configuration: Configuration) -> some View {
        VStack(alignment: .leading, spacing: 16) {
            Button {
                withAnimation(reduceMotion ? nil : .smooth(duration: 0.28)) {
                    configuration.isExpanded.toggle()
                }
            } label: {
                HStack(spacing: 12) {
                    configuration.label.foregroundStyle(.primary)
                    Spacer(minLength: 0)
                    Image(systemName: "chevron.down")
                        .rotationEffect(.degrees(configuration.isExpanded ? 180 : 0))
                        .font(.subheadline.weight(.semibold)).foregroundStyle(FleetTheme.accent)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityValue(configuration.isExpanded ? "Ausgeklappt" : "Eingeklappt")
            if configuration.isExpanded {
                VStack(alignment: .leading, spacing: 16) {
                    configuration.content
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
    }
}

struct CalendarEventRow: View {
    let record: Record
    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            RoundedRectangle(cornerRadius: 3)
                .fill(FleetTheme.accent).frame(width: 4)
            VStack(alignment: .leading, spacing: 7) {
                Text(record.text("title")).font(.headline).foregroundStyle(.primary)
                Text(displayDate(record.text("start")) + " – " + displayDate(record.text("end")))
                    .font(.subheadline).foregroundStyle(.secondary)
                if !record.text("location").isEmpty {
                    Label(record.text("location"), systemImage: "mappin")
                        .font(.caption).foregroundStyle(.secondary)
                }
            }
            Spacer(minLength: 0)
        }
        .fixedSize(horizontal: false, vertical: true)
        .padding(.vertical, 6)
    }

    private func displayDate(_ value: String) -> String {
        let iso = ISO8601DateFormatter()
        let date = iso.date(from: value) ?? {
            iso.formatOptions.insert(.withFractionalSeconds)
            return iso.date(from: value)
        }() ?? parseDate(value)
        guard let date else { return value }
        return dateFormat(value.count == 10 ? "dd.MM.yyyy" : "dd.MM., HH:mm").string(from: date)
    }
}

private struct EditingDesignPreview: View {
    @State private var status = "Bekannt"
    @State private var assessment = "Ja"
    @State private var title = ""
    @State private var note = ""
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 18) {
                    ContentCard(title: "Bearbeitung", symbol: "slider.horizontal.3") {
                        StringPicker(title: "Status", value: $status, options: ["Neu", "Bekannt", "Behoben"])
                        StringPicker(title: "Einsatzfähigkeit", value: $assessment, options: ["Ja", "Bedingt", "Nein"])
                        FleetTextField(title: "Öffentliche Kurzbezeichnung", text: $title)
                        FleetTextField(title: "Bearbeitungsvermerk", text: $note, multiline: true)
                    }
                    ContentCard(title: "Kalender", symbol: "calendar") {
                        CalendarEventRow(record: Record(["title": "Fahrzeug 01 · Übung",
                          "start": "2026-11-30T18:00:00+01:00", "end": "2026-11-30T22:00:00+01:00"]))
                    }
                    ContentCard {
                        DisclosureGroup {
                            Text("Fahrzeug 01 · 29.12., 18:30")
                            Divider()
                            Text("Fahrzeug 02 · 29.12., 17:45")
                        } label: { RowTitle(title: "Sanitätswachdienst", detail: "Sammelanfrage · 2 Termine") }

                    }.disclosureGroupStyle(FleetDisclosureStyle())
                }.padding(20)
            }
            .background(FleetTheme.canvas)
            .navigationTitle("Bearbeiten").navigationBarTitleDisplayMode(.inline)
        }.tint(FleetTheme.accent).preferredColorScheme(.dark)
    }
}
#Preview("Eingaben und Kalender") {
    EditingDesignPreview()
}


struct SectionHeading: View {
    let title: String
    var detail = ""
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    var body: some View {
        // Large text sizes put the detail below the title instead of squeezing both into one line.
        let layout = dynamicTypeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
            : AnyLayout(HStackLayout(alignment: .firstTextBaseline))
        layout {
            Text(title).font(.title3.bold()).foregroundStyle(.primary)
            if !dynamicTypeSize.isAccessibilitySize { Spacer() }
            if !detail.isEmpty {
                Text(detail).font(.caption.weight(.medium)).foregroundStyle(.secondary)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.top, 8)
    }
}

struct FilterChips: View {
    let options: [String]
    @Binding var selection: String
    var allTitle = "Alle"
    var body: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 8) {
                ForEach(options, id: \.self) { option in
                    Button { selection = option } label: {
                        Text(option.isEmpty ? allTitle : option)
                            .font(.subheadline.weight(.semibold))
                            .padding(.horizontal, 15).padding(.vertical, 11)
                            .foregroundStyle(selection == option ? Color.white : Color.primary)
                            .background(selection == option ? FleetTheme.navy : FleetTheme.surface,
                                        in: Capsule())
                            .overlay { Capsule().strokeBorder(FleetTheme.accent.opacity(selection == option ? 0.7 : 0.12)) }
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(selection == option ? [.isSelected] : [])
                }
            }
        }.scrollIndicators(.hidden)
    }
}

struct NavigationTile: View {
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    let title: String
    let detail: String
    let symbol: String
    var color = FleetTheme.accent
    /// Neue Einträge: dieselbe Zahl wie am Tab, damit klar ist, woher der Zähler kommt.
    var badge = 0
    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack {
                FleetIcon(symbol: symbol, color: color)
                Spacer()
                if badge > 0 {
                    Text("\(badge)")
                        .font(.subheadline.weight(.bold)).monospacedDigit()
                        .foregroundStyle(.white)
                        .padding(.horizontal, 9).frame(minWidth: 28, minHeight: 28)
                        .background(FleetTheme.red, in: Capsule())
                        .accessibilityLabel("\(badge) neu")
                } else {
                    Image(systemName: "arrow.up.right").font(.caption.weight(.bold)).foregroundStyle(.tertiary)
                }
            }
            VStack(alignment: .leading, spacing: 5) {
                Text(title).font(.headline).foregroundStyle(.primary)
                // Reserve two lines so neighbouring tiles keep their titles aligned.
                Text(detail).font(.caption.weight(badge > 0 ? .semibold : .regular))
                    .foregroundStyle(badge > 0 ? FleetTheme.red : .secondary)
                    .lineLimit(dynamicTypeSize.isAccessibilitySize ? 6 : 2,
                               reservesSpace: !dynamicTypeSize.isAccessibilitySize)
            }
        }
        .padding(18)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .background(FleetTheme.surface, in: RoundedRectangle(cornerRadius: 20))
        .contentShape(RoundedRectangle(cornerRadius: 20))
    }
}

struct FleetActionStyle: ButtonStyle {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.isEnabled) private var isEnabled
    var prominent = false
    var compact = false
    func makeBody(configuration: Configuration) -> some View {
        let color = configuration.role == .destructive ? FleetTheme.red : FleetTheme.accent
        configuration.label
            .font(.subheadline.weight(.semibold))
            .frame(maxWidth: compact ? nil : .infinity, minHeight: 24)
            .padding(.horizontal, compact ? 10 : 16).padding(.vertical, 12)
            .foregroundStyle(prominent ? Color.white : color)
            .background(prominent ? FleetTheme.action : color.opacity(0.10),
                        in: RoundedRectangle(cornerRadius: 13))
            .opacity(isEnabled ? (configuration.isPressed ? 0.7 : 1) : 0.4)
            .scaleEffect(configuration.isPressed && !reduceMotion ? 0.98 : 1)
            .animation(reduceMotion ? nil : .smooth(duration: 0.18), value: configuration.isPressed)
    }
}

struct DateEmblem: View {
    let value: String
    var body: some View {
        let date = parseDate(value)
        VStack(spacing: 3) {
            Text(date.map { dateFormat("dd").string(from: $0) } ?? "–")
                .font(.title2.bold()).monospacedDigit()
            Text(date.map { CalendarDates.display($0, format: "MMM") } ?? "Termin")
                .font(.caption.weight(.semibold))
        }
        .foregroundStyle(FleetTheme.accent)
        .lineLimit(1)
        .padding(.horizontal, 8)
        .frame(minWidth: 56, minHeight: 66)
        .fixedSize()
        .background(FleetTheme.accent.opacity(0.10), in: RoundedRectangle(cornerRadius: 14))
        .accessibilityHidden(true)
    }
}

struct ConnectionSummary: View {
    let title: String
    let detail: String
    let connected: Bool
    let symbol: String
    var body: some View {
        ContentCard {
            HStack(spacing: 16) {
                FleetIcon(symbol: symbol, color: connected ? FleetTheme.green : FleetTheme.amber)
                VStack(alignment: .leading, spacing: 5) {
                    Text(title).font(.title3.bold())
                    Text(detail).font(.subheadline).foregroundStyle(.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 0)
            }
            StatusBadge(title: connected ? "Verbunden" : "Ausstehend")
        }
    }
}

// Animate collection identity changes, not typing or every background refresh.
private struct FleetListMotion: ViewModifier {
    let ids: [String]
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        content.animation(reduceMotion ? nil : .smooth(duration: 0.3), value: ids)
    }
}

extension View {
    func fleetListMotion(_ ids: [String]) -> some View {
        modifier(FleetListMotion(ids: ids))
    }
}

#Preview("Startbildschirm") {
    LaunchScreen()
}
