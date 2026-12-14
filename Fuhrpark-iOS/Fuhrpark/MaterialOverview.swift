import SwiftUI

struct MaterialLockGroup: Identifiable {
    let id: String
    let reports: [Record]

    static func groups(_ reports: [Record]) -> [MaterialLockGroup] {
        Dictionary(grouping: reports.filter { $0.flag("blocked") && $0.text("status") != "Behoben" },
                   by: { $0.text("vehicleId") })
            .map { MaterialLockGroup(id: $0.key, reports: $0.value) }
            .sorted { ($0.reports.first?.text("callsign") ?? "").localizedStandardCompare($1.reports.first?.text("callsign") ?? "") == .orderedAscending }
    }

    static func activeLock(_ report: Record) -> Record? {
        var start: Record?
        for entry in report.rows("history") where entry.fields["blocked"] != nil {
            if !entry.flag("blocked") { start = nil }
            else if start == nil { start = entry }
        }
        return start
    }
}

struct MaterialLocks: View {
    let reports: [Record]
    let saved: () async -> Void

    var body: some View {
        let groups = MaterialLockGroup.groups(reports)
        VStack(alignment: .leading, spacing: 12) {
            SectionHeading(title: "Fahrzeuge mit Materialsperre", detail: "\(groups.count) Fahrzeuge")
            if groups.isEmpty {
                Label("Keine aktiven Materialsperren", systemImage: "checkmark.shield")
                    .foregroundStyle(FleetTheme.green).font(.subheadline)
            }
            ForEach(groups) { group in
                ContentCard(title: group.reports.first?.text("callsign") ?? "Fahrzeug", symbol: "lock.fill") {
                    if FleetFeatures.handover {
                        NavigationLink("Material-Übergabe ansehen") {
                            VehicleHandover(vehicleID: group.id, role: "material")
                        }
                    }
                    ForEach(group.reports) { report in
                        NavigationLink {
                            MaterialEditor(record: report, saved: saved)
                        } label: {
                            MaterialLockRow(report: report)
                        }.buttonStyle(.plain)
                    }
                }
            }
        }
    }
}

private struct MaterialLockRow: View {
    let report: Record

    var body: some View {
        let lock = MaterialLockGroup.activeLock(report)
        VStack(alignment: .leading, spacing: 6) {
            Label(report.text("item") + " · " + report.text("issue"), systemImage: "exclamationmark.triangle")
                .font(.headline).foregroundStyle(FleetTheme.red)
            Text(lock?.text("note").isEmpty == false ? lock?.text("note") ?? "" : report.text("description"))
                .font(.subheadline).foregroundStyle(.primary)
            if let lock {
                Text("Gesperrt seit " + materialDate(lock.number("at")))
                    .font(.caption).foregroundStyle(.secondary)
            }
        }.frame(maxWidth: .infinity, alignment: .leading).padding(.vertical, 6)
    }
}

struct MaterialPhotoViewer: View {
    @Environment(\.dismiss) private var dismiss
    let photo: UIImage

    var body: some View {
        NavigationStack {
            ScrollView([.horizontal, .vertical]) {
                Image(uiImage: photo)
                    .accessibilityLabel("Foto zum Materialmangel in voller Größe")
            }
            .background(.black)
            .navigationTitle("Mängelfoto")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Fertig") { dismiss() } } }
        }
    }
}
