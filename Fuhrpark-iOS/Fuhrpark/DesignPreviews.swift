import SwiftUI

// Local fixtures keep visual previews independent of the production service.
struct AppDesignPreview: View {
    let page: Int
    @State private var store: FleetStore = {
        let store = FleetStore()
        store.data = Record([
            "vehicles": [
                ["id": "car-1", "name": "Fahrzeug 01", "type": "RTW", "licensePlate": "WÜ · FP 101"],
                ["id": "car-2", "name": "Fahrzeug 02", "type": "KTW", "licensePlate": "WÜ · FP 102", "workshop": true],
                ["id": "car-3", "name": "Fahrzeug 03", "type": "MTW", "licensePlate": "WÜ · FP 103"]
            ],
            "requests": [
                ["id": "request-1", "purpose": "Sanitätswachdienst", "status": "Freigegeben",
                 "vehicleId": "car-1", "vehicle": "Fahrzeug 01", "start": "2027-01-12T18:00", "end": "2027-01-12T22:00"],
                ["id": "request-2", "purpose": "Ausbildungsabend", "status": "Freigegeben",
                 "vehicleId": "car-3", "vehicle": "Fahrzeug 03", "start": "2027-01-14T17:00", "end": "2027-01-14T21:00"]
            ],
            "defects": [
                ["id": "defect-1", "vehicleId": "car-2", "callsign": "Fahrzeug 02",
                 "description": "Sitzverstellung prüfen", "status": "Neu", "assessment": "Ja"],
                ["id": "defect-2", "vehicleId": "car-3", "callsign": "Fahrzeug 03",
                 "description": "Trittbrett befestigen", "status": "Bekannt", "assessment": "Ja"]
            ],
            "visits": [], "connected": true, "calendar": "Fuhrpark",
            "mail": ["enabled": true, "pending": 0]
        ])
        return store
    }()

    var body: some View {
        NavigationStack {
            switch page {
            case 0: Vehicles(board: true)
            case 1: Requests()
            case 2: Maintenance()
            case 3: More()
            default: VehicleDetail(carID: "car-1")
            }
        }
        .environment(store)
        .environment(\.locale, Locale(identifier: "de_DE"))
        .environment(\.timeZone, berlinZone)
        .tint(FleetTheme.accent)
    }
}

#Preview("Fuhrpark · Dunkel") { AppDesignPreview(page: 0).preferredColorScheme(.dark) }
#Preview("Anfragen · Hell") { AppDesignPreview(page: 1).preferredColorScheme(.light) }
#Preview("Instandhaltung · Dunkel") { AppDesignPreview(page: 2).preferredColorScheme(.dark) }
#Preview("Verwaltung · Hell") { AppDesignPreview(page: 3).preferredColorScheme(.light) }
#Preview("Fahrzeugakte") { AppDesignPreview(page: 4).preferredColorScheme(.dark) }
