import SwiftUI

#Preview("Verwaltung") {
    NavigationStack {
        More()
    }
    .environment(FleetStore())
    .environment(\.locale, Locale(identifier: "de_DE"))
    .tint(FleetTheme.accent)
    .preferredColorScheme(.light)
}
