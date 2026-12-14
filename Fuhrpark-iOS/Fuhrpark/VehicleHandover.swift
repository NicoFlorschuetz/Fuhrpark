import SwiftUI

struct VehicleHandover: View {
    @Environment(FleetStore.self) private var store
    let vehicleID: String
    var role = "fleet"
    @State private var snapshot = ReliableSnapshot()
    @State private var receipt = Record()
    @State private var requestKey = key()
    @State private var working = false
    @State private var error = ""

    private var viewKey: String { vehicleID + "|" + role + "|" + store.sessionEpoch.uuidString }
    private var data: Record { snapshot.matches(viewKey) ? snapshot.value : Record() }
    private var query: String {
        var components = URLComponents()
        components.queryItems = [URLQueryItem(name: "vehicle", value: vehicleID), URLQueryItem(name: "role", value: role)]
        return components.percentEncodedQuery ?? ""
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                RefreshStatus(loading: snapshot.loading, updatedAt: snapshot.updatedAt, error: snapshot.error, retry: load)
                if snapshot.matches(viewKey) {
                    ContentCard(title: data.object("vehicle").text("name"), symbol: "car.side") {
                        Text(role == "fleet" ? "Fuhrpark-Übergabe" : "Material-Übergabe").font(.headline)
                        let blocks = data.fields["blocks"] as? [String] ?? []
                        Text(blocks.isEmpty ? "Keine hinterlegte Sperre im angezeigten Stand." : "Sperrgrund: " + blocks.joined(separator: ", "))
                            .foregroundStyle(blocks.isEmpty ? Color.primary : FleetTheme.red)
                        Text("Die Kenntnisnahme gibt das Fahrzeug nicht frei und ersetzt keine Verfügbarkeitsprüfung.")
                            .font(.caption).foregroundStyle(.secondary)
                    }
                    ContentCard(title: "Offene Mängel", symbol: "exclamationmark.bubble") {
                        let rows = data.rows("defects") + data.rows("material")
                        if rows.isEmpty { Text("Keine offenen Mängel im angezeigten Stand.") }
                        ForEach(rows) { row in
                            VStack(alignment: .leading, spacing: 4) {
                                Text(row.text("area") == "material" ? "Material" : "Fahrzeug").font(.caption).foregroundStyle(.secondary)
                                Text(row.text("title"))
                                if row.flag("blocked") { Label("Sperre aktiv", systemImage: "lock.fill").foregroundStyle(FleetTheme.red) }
                            }
                        }
                    }
                    ContentCard(title: "Nächste bestätigte Buchung", symbol: "calendar") {
                        let next = data.object("nextBooking")
                        if next.id.isEmpty { Text("Keine kommende bestätigte Buchung im angezeigten Stand.") }
                        else {
                            Text(next.text("title")).font(.headline)
                            Text(readable(next.text("start")) + " – " + readable(next.text("end")))
                        }
                    }
                    if receipt.flag("confirmed") {
                        ContentCard(title: "Kenntnisnahme bestätigt", symbol: "checkmark.seal") {
                            Text("Konto: " + receipt.text("accountId"))
                            Text(materialDate(receipt.number("seenAt")))
                            Text(role == "fleet" ? "Fuhrpark" : "Materialwart")
                        }
                    } else {
                        ActionButton(title: "Übergabe als gesehen bestätigen", confirm: true, prominent: true, readOnlyAllowed: true) {
                            await acknowledge()
                        }.disabled(working || snapshot.loading || !snapshot.error.isEmpty || !store.rolesConfirmed
                                   || store.access?.roles.contains(role) != true)
                    }
                }
                if !error.isEmpty { Text(error).foregroundStyle(FleetTheme.red) }
            }.padding(20)
        }
        .background(FleetTheme.canvas)
        .navigationTitle("Fahrzeugübergabe")
        .navigationBarTitleDisplayMode(.inline)
        .task(id: viewKey) { await load() }
        .refreshable { await load() }
    }

    private func load() async {
        let old = data.text("snapshotKey")
        await snapshot.load(key: viewKey) {
            Record(try await store.result("/api/handover?" + query) as? Fields ?? [:])
        }
        if old != data.text("snapshotKey") { receipt = Record(); requestKey = key() }
    }

    private func acknowledge() async {
        guard !working, store.rolesConfirmed, store.access?.roles.contains(role) == true else { return }
        working = true
        defer { working = false }
        do {
            let response = try await store.action("/api/handover?" + query, [
                "vehicleId": vehicleID, "revision": data.number("revision"),
                "snapshotKey": data.text("snapshotKey"), "requestKey": requestKey
            ])
            guard response.flag("confirmed"), response.text("accountId") == store.access?.accountID else {
                throw FleetError("Übergabe wurde nicht eindeutig bestätigt.")
            }
            receipt = response
            error = ""
        } catch {
            self.error = "Keine bestätigte Übergabe. " + error.localizedDescription
            if (error as? FleetError)?.statusCode == 409 { await load() }
        }
    }
}

struct HandoverVehicleList: View {
    @Environment(FleetStore.self) private var store
    let role: String
    @State private var snapshot = ReliableSnapshot()
    private var viewKey: String { role + store.sessionEpoch.uuidString }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                RefreshStatus(loading: snapshot.loading, updatedAt: snapshot.updatedAt, error: snapshot.error, retry: load)
                if snapshot.matches(viewKey) {
                    ForEach(snapshot.value.rows("vehicles")) { vehicle in
                        NavigationLink {
                            VehicleHandover(vehicleID: vehicle.id, role: role)
                        } label: {
                            ContentCard { Label(vehicle.text("name"), systemImage: "car.side") }
                        }.buttonStyle(.plain)
                    }
                }
            }.padding(20)
        }
        .background(FleetTheme.canvas)
        .navigationTitle("Fahrzeugübergaben")
        .task(id: viewKey) { await load() }
        .refreshable { await load() }
    }

    private func load() async {
        await snapshot.load(key: viewKey) {
            let vehicles = try await store.result("/api/defect-vehicles") as? [Fields] ?? []
            return Record(["vehicles": vehicles])
        }
    }
}
