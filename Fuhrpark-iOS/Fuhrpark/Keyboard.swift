import SwiftUI
import UIKit

/// Einheitliches Tastaturverhalten in der ganzen App:
/// - Tippen außerhalb eines Eingabefelds schließt die Tastatur (auch in Sheets, gleiches Fenster).
/// - Scrollen zieht die Tastatur mit nach unten weg.
/// - Über der Tastatur steht „Fertig“ (siehe keyboardDone()).
extension View {
    func fleetKeyboard() -> some View {
        scrollDismissesKeyboard(.interactively)
            .background(KeyboardDismissInstaller().frame(width: 0, height: 0).accessibilityHidden(true))
    }

    /// „Fertig“ über der Tastatur, nur solange dieses Feld den Cursor hat (sonst doppelte Knöpfe).
    func keyboardDone(_ focused: Bool) -> some View {
        toolbar {
            if focused {
                ToolbarItemGroup(placement: .keyboard) {
                    Spacer()
                    Button("Fertig") { UIApplication.shared.endEditing() }.fontWeight(.semibold)
                }
            }
        }
    }
}

extension UIApplication {
    func endEditing() {
        sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
    }
}

/// Hängt einmal je Fenster eine Tipp-Erkennung an, die Eingaben beendet, ohne andere Tipps zu schlucken.
private struct KeyboardDismissInstaller: UIViewRepresentable {
    func makeUIView(context: Context) -> InstallerView { InstallerView() }
    func updateUIView(_ view: InstallerView, context: Context) {}

    final class InstallerView: UIView, UIGestureRecognizerDelegate {
        override func didMoveToWindow() {
            super.didMoveToWindow()
            guard let window, !(window.gestureRecognizers ?? []).contains(where: { $0.name == "fleet.keyboard.dismiss" }) else { return }
            let tap = UITapGestureRecognizer(target: window, action: #selector(UIView.endEditing(_:)))
            tap.name = "fleet.keyboard.dismiss"
            tap.cancelsTouchesInView = false
            tap.delegate = KeyboardTapDelegate.shared
            window.addGestureRecognizer(tap)
        }
    }
}

private final class KeyboardTapDelegate: NSObject, UIGestureRecognizerDelegate {
    static let shared = KeyboardTapDelegate()
    func gestureRecognizer(_ recognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
        // Tipp in ein anderes Eingabefeld: Cursor wechselt, Tastatur bleibt.
        var view = touch.view
        while let current = view {
            if current is UITextField || current is UITextView { return false }
            view = current.superview
        }
        return true
    }
    func gestureRecognizer(_ recognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }
}
