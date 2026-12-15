import SwiftUI

struct AppEntry: View {
    @Environment(FleetStore.self) private var store
    @Environment(\.scenePhase) private var phase
    @State private var area: AppArea?
    @State private var showingLaunch = true
    /// Startbildschirm blendet gerade aus; er bleibt dabei im Baum, damit die Animation sicher läuft.
    @State private var launchFading = false
    @State private var lock = AppLock.shared
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        ZStack {
            FleetTheme.canvas.ignoresSafeArea()
            Group {
                if !store.signedIn {
                    // Roles are only known after sign-in, so the area is chosen afterwards.
                    SignInScreen()
                        .transition(.opacity)
                } else if !store.rolesConfirmed {
                    SessionGate()
                } else {
                switch area {
                case .fleet:
                    Root(changeArea: { area = nil })
                        .transition(.opacity)
                case .material:
                    MaterialHome(changeArea: { area = nil })
                        .transition(.opacity)
                case nil:
                    AreaSelection { selected in
                        area = selected
                        store.access?.remember(selected)
                    }
                        .transition(.opacity)
                }
            }
            }
            .id(store.sessionEpoch)
            // Nacheinander statt übereinander: erst geht der Startbildschirm, dann kommt der Inhalt.
            .opacity(showingLaunch && !launchFading ? 0 : 1)
            .offset(y: showingLaunch && !launchFading && !reduceMotion ? 14 : 0)
            .animation(reduceMotion ? .easeOut(duration: 0.2) : .easeOut(duration: 0.6).delay(0.35), value: launchFading)
            .allowsHitTesting(!showingLaunch && !(store.signedIn && lock.locked))
            .accessibilityHidden(showingLaunch || (store.signedIn && lock.locked))
            if store.signedIn && lock.locked && !showingLaunch {
                LockScreen(lock: lock)
                    .transition(.opacity)
                    .zIndex(0.5)
            }
            if showingLaunch {
                // Ruhiger Abgang: leicht vergrößern und langsam ausblenden, danach entfernen.
                LaunchScreen()
                    .opacity(launchFading ? 0 : 1)
                    .scaleEffect(launchFading && !reduceMotion ? 1.04 : 1)
                    .allowsHitTesting(false)
                    .zIndex(1)
            }
        }
        .environment(\.launchScreenVisible, showingLaunch)
        .animation(reduceMotion ? nil : .easeInOut(duration: 0.3), value: area)
        .tint(FleetTheme.accent)
        .task {
            guard showingLaunch else { return }
            do { try await Task.sleep(for: .milliseconds(900)) }
            catch { return }
            withAnimation(reduceMotion ? .easeOut(duration: 0.2) : .easeInOut(duration: 0.6)) {
                launchFading = true
            }
            try? await Task.sleep(for: .milliseconds(reduceMotion ? 250 : 1000))
            showingLaunch = false
        }
        .task(id: store.signedIn) { if store.signedIn { await store.validateAccess() } }
        .onChange(of: store.rolesConfirmed) { _, confirmed in
            if confirmed {
                if let last = store.access?.lastArea { area = last }
                else if let selected = area, store.access?.allows(selected) != true { area = nil }
            }
        }
        .onChange(of: store.access) { _, access in
            if let selected = area, access?.allows(selected) != true { area = nil }
        }
        .onChange(of: store.signedIn) { _, signedIn in
            if signedIn { lock.confirmedBySignIn() } else { area = nil }
        }
        .onChange(of: phase) { _, phase in
            lock.moved(to: phase)
            if phase == .active && store.signedIn { Task { await store.validateAccess() } }
        }
        .onChange(of: FleetNotifications.shared.destination?.id, initial: true) { _, value in
            guard let destination = FleetNotifications.shared.destination, value != nil, store.rolesConfirmed,
                  let access = store.access else { return }
            // Materialmeldungen öffnen den Materialbereich, alles andere den Fuhrpark – soweit freigeschaltet.
            let material = destination.kind == "materialReport" || !access.allowsFleet
            if material && access.allowsMaterial {
                showingLaunch = false
                area = .material
                FleetNotifications.shared.destination = nil
            } else if access.allowsFleet {
                showingLaunch = false
                area = .fleet
            }
        }
    }
}

/// Solange der Startbildschirm liegt, holt sich kein Feld den Fokus (sonst fährt die Tastatur darunter hoch).
private struct LaunchScreenVisibleKey: EnvironmentKey { static let defaultValue = false }
extension EnvironmentValues {
    var launchScreenVisible: Bool {
        get { self[LaunchScreenVisibleKey.self] }
        set { self[LaunchScreenVisibleKey.self] = newValue }
    }
}

struct LaunchScreen: View {
    var body: some View {
        ZStack {
            FleetTheme.canvas.ignoresSafeArea()
            RadialGradient(colors: [FleetTheme.accent.opacity(0.13), .clear],
                           center: .center, startRadius: 20, endRadius: 340)
                .ignoresSafeArea()
            VStack(spacing: 24) {
                HStack(spacing: 18) {
                    Image(systemName: "car.2.fill")
                    Image(systemName: "shippingbox.fill")
                }
                .font(.largeTitle.weight(.medium))
                .foregroundStyle(FleetTheme.accent)
                .padding(28)
                .background(FleetTheme.surface, in: RoundedRectangle(cornerRadius: 32))
                .accessibilityHidden(true)
                VStack(spacing: 8) {
                    Text("Fuhrpark & Material").font(.title.bold())
                    Text("Alles bereit für deinen Einsatz.")
                        .font(.subheadline).foregroundStyle(.secondary)
                }
                .multilineTextAlignment(.center)
            }
            .padding(28)
        }
    }
}

enum AppArea: String, Codable {
    case material
    case fleet
}

struct AreaSelection: View {
    @Environment(FleetStore.self) private var store
    let select: (AppArea) -> Void

    /// Rolle Einsicht im Fuhrpark: nur ansehen, deshalb eigener Text ohne Buchen und Bearbeiten.
    private var fleetViewer: Bool { store.access?.allowsFleet == true && store.access?.canEditFleet == false }
    private var subtitle: String {
        if fleetViewer && store.access?.allowsMaterial != true { return "Du kannst den Fuhrpark ansehen." }
        return "Wähle deinen Arbeitsbereich."
    }

    var body: some View {
        NavigationStack {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                VStack(alignment: .leading, spacing: 10) {
                    Text("Willkommen").font(.largeTitle.bold())
                    Text(subtitle)
                        .font(.title3).foregroundStyle(.secondary)
                }
                .padding(.top, 36)
                if !store.signedIn || store.access?.allowsMaterial == true {
                areaButton(
                    "Materialwart", detail: "Materialmeldungen, Ersatz und Sperren",
                    symbol: "shippingbox.fill", color: FleetTheme.green, area: .material)
                }
                if fleetViewer {
                    areaButton(
                        "Fuhrpark ansehen", detail: "Fahrzeugtafel, Kalender, Anfragen, Mängel und Werkstatt",
                        symbol: "eye.fill", color: FleetTheme.accent, area: .fleet,
                        note: "Nur lesen – ändern können Disposition und Verwaltung.")
                } else if !store.signedIn || store.access?.allowsFleet == true {
                areaButton(
                    "Fuhrpark", detail: "Fahrzeuge, Buchungen und Werkstatt",
                    symbol: "car.2.fill", color: FleetTheme.accent, area: .fleet)
                }
                if store.signedIn {
                    NavigationLink { SettingsPage(mail: false, accountOnly: true) } label: {
                        ContentCard {
                            MenuRow(title: "Einstellungen", detail: "Konto und Abmeldung", symbol: "gearshape")
                        }
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(24)
            .frame(maxWidth: 600)
            .frame(maxWidth: .infinity)
        }
        .background(FleetTheme.canvas.ignoresSafeArea())
        .toolbar(.hidden, for: .navigationBar)
        }
    }

    private func areaButton(
        _ title: String, detail: String, symbol: String, color: Color, area: AppArea, note: String? = nil
    ) -> some View {
        Button { select(area) } label: {
            ContentCard {
                FleetIcon(symbol: symbol, color: color)
                Text(title).font(.title2.bold())
                HStack(alignment: .top, spacing: 16) {
                    Text(detail).font(.subheadline).foregroundStyle(.secondary)
                    Spacer(minLength: 0)
                    Image(systemName: "arrow.right")
                        .font(.headline).foregroundStyle(color)
                }
                if let note {
                    Label(note, systemImage: "lock.fill")
                        .font(.footnote).foregroundStyle(.secondary)
                }
            }
            .foregroundStyle(.primary)
            .contentShape(RoundedRectangle(cornerRadius: 20))
        }
        .buttonStyle(.plain)
    }
}

#Preview("Arbeitsbereich auswählen") {
    AreaSelection { _ in }
        .environment(FleetStore())
}
