import SwiftUI

#Preview("Materialmeldung") {
    NavigationStack {
        MaterialEditor(record: Record([
            "id": "preview", "version": 1, "item": "Notfallrucksack",
            "callsign": "Fahrzeug 01", "issue": "Unvollständig",
            "description": "Verbrauchsmaterial nach dem Einsatz ergänzen.",
            "assessment": "Bedingt", "status": "Neu", "blocked": true,
            "createdAt": 1796468400000
        ]), saved: {})
    }
    .environment(FleetStore())
    .tint(FleetTheme.accent)
}
