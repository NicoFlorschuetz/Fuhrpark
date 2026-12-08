import SwiftUI

#Preview("QR-Meldekarte") {
    NavigationStack {
        VehicleCard(car: Record(["id": "preview", "name": "Aggregat"]))
    }
    .tint(FleetTheme.accent)
}
