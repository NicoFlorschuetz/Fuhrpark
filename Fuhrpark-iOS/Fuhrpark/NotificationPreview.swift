import SwiftUI

#Preview("Benachrichtigungen") {
    NavigationStack {
        NotificationSettings()
    }
    .environment(FleetStore())
    .tint(FleetTheme.accent)
}
