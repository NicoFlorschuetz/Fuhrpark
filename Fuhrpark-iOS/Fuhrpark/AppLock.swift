import LocalAuthentication
import SwiftUI

/// Sperrt die angemeldete App mit Face ID, Touch ID oder dem Gerätecode.
/// Die Gerätesitzung bleibt 30 Tage gültig; die Sperre verhindert, dass jemand mit einem
/// entsperrten iPhone ohne erneute Bestätigung in die Verwaltung kommt.
@MainActor @Observable
final class AppLock {
    static let shared = AppLock()
    private(set) var locked = AppLock.startsLocked
    private static var startsLocked: Bool {
        #if targetEnvironment(simulator)
        // App-Store-Screenshots im Simulator starten ohne Sperre.
        return ProcessInfo.processInfo.environment["FUHRPARK_SCREENSHOT_TOKEN"] == nil
        #else
        return true
        #endif
    }
    private(set) var failed = false
    private var backgroundSince: Date?
    private var evaluating = false
    /// Kurze Wechsel, etwa in die Mail-App, sperren nicht sofort.
    private let grace: TimeInterval = 60

    /// Ohne eingerichteten Gerätecode gibt es nichts zu prüfen; dann bleibt die App offen.
    var available: Bool { LAContext().canEvaluatePolicy(.deviceOwnerAuthentication, error: nil) }

    func moved(to phase: ScenePhase) {
        switch phase {
        case .background:
            if backgroundSince == nil { backgroundSince = Date() }
        case .active:
            if let since = backgroundSince, Date().timeIntervalSince(since) > grace { locked = true }
            backgroundSince = nil
        default:
            break
        }
    }
    /// Nach einer frischen Anmeldung per Code ist die Person gerade bestätigt worden.
    func confirmedBySignIn() {
        locked = false
        failed = false
        backgroundSince = nil
    }
    func unlock() async {
        guard locked, !evaluating else { return }
        guard available else { locked = false; return }
        evaluating = true
        defer { evaluating = false }
        let context = LAContext()
        context.localizedCancelTitle = "Abbrechen"
        do {
            if try await context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "Fuhrpark entsperren") {
                locked = false
                failed = false
            }
        } catch {
            failed = true
        }
    }
}

struct LockScreen: View {
    let lock: AppLock
    var body: some View {
        VStack(spacing: 22) {
            Image(systemName: "lock.fill")
                .font(.system(size: 44, weight: .medium))
                .foregroundStyle(FleetTheme.accent)
                .accessibilityHidden(true)
            Text("Fuhrpark ist gesperrt").font(.title2.bold())
            Text("Bestätige mit Face ID, Touch ID oder deinem Gerätecode.")
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
            Button {
                Task { await lock.unlock() }
            } label: {
                Label("Entsperren", systemImage: "faceid").fontWeight(.semibold).frame(maxWidth: 280)
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.large)
            if lock.failed {
                Text("Nicht bestätigt. Tippe auf „Entsperren“, um es erneut zu versuchen.")
                    .font(.footnote).foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
            }
        }
        .padding(32)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(FleetTheme.canvas.ignoresSafeArea())
        .task { await lock.unlock() }
    }
}
