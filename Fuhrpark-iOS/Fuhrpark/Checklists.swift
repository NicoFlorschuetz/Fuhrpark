import SwiftUI

/// Auswertung von /api/checklist-overview: offene Abweichungen, Fälligkeit, letzte Checks.
struct ChecklistSummary {
    let open: [Record]
    let due: [Record]
    let recent: [Record]
    let kinds: [String: String]
    init(_ record: Record) {
        open = record.rows("open")
        recent = record.rows("recent")
        kinds = record.fields["problemKinds"] as? [String: String] ?? [:]
        let order = ["faellig", "nie", "bald", "ok"]
        due = record.rows("due").filter { $0.text("state") != "ohne" }.sorted {
            let a = order.firstIndex(of: $0.text("state")) ?? 9, b = order.firstIndex(of: $1.text("state")) ?? 9
            return a != b ? a < b : $0.text("vehicleName").localizedStandardCompare($1.text("vehicleName")) == .orderedAscending
        }
    }
    var overdue: Int { due.filter { $0.text("state") == "faellig" }.count }
    /// Was jemand erledigen muss: aufzufüllende Checks und überfällige Checks.
    var attention: Int { open.count + overdue }
}

/// Bereich „Checklisten“ für Verwaltung, Disposition, Einsicht (nur lesen) und Materialwart.
struct ChecklistOverview: View {
    @Environment(FleetStore.self) private var store
    @Environment(\.openURL) private var openURL
    @State private var snapshot = ReliableSnapshot()
    @State private var resolving: String?
    @State private var failure: String?
    private var viewKey: String { store.sessionEpoch.uuidString }
    private var summary: ChecklistSummary { ChecklistSummary(snapshot.value) }
    /// Erledigen-Recht kommt vom Server (Web: Einstellungen → Rechte der Rollen); ältere Server: nach Rolle.
    private var canResolve: Bool {
        if let may = snapshot.value.fields["may"] as? Fields, let resolve = may["resolve"] as? Bool { return resolve }
        return store.access?.canEditFleet == true || store.access?.allowsMaterial == true
    }

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 18) {
                ContentCard {
                    HStack {
                        FleetIcon(symbol: "checklist.checked", color: FleetTheme.green)
                        RowTitle(title: "Fahrzeugchecks", detail: "Helfer prüfen über den QR-Code am Fahrzeug")
                    }
                    HStack {
                        Label("\(summary.open.count) zum Auffüllen", systemImage: "shippingbox")
                        Spacer()
                        Label("\(summary.overdue) überfällig", systemImage: "clock.badge.exclamationmark")
                    }.font(.subheadline)
                }
                RefreshStatus(loading: snapshot.loading, updatedAt: snapshot.updatedAt, error: snapshot.error, retry: load)
                if let failure {
                    Label(failure, systemImage: "exclamationmark.triangle").font(.subheadline).foregroundStyle(FleetTheme.red)
                }
                if snapshot.loading && !snapshot.matches(viewKey) {
                    ProgressView("Checks laden …").frame(maxWidth: .infinity).padding()
                } else if snapshot.matches(viewKey) {
                    SectionHeading(title: "Zum Auffüllen", detail: summary.open.isEmpty ? "" : "\(summary.open.count) offen")
                    if summary.open.isEmpty {
                        ContentCard {
                            Label("Keine offenen Abweichungen", systemImage: "checkmark.circle").foregroundStyle(FleetTheme.green)
                        }
                    }
                    ForEach(summary.open) { run in openRun(run) }
                    SectionHeading(title: "Fälligkeit")
                    if summary.due.isEmpty {
                        ContentCard {
                            Text("Noch keine aktive Checkliste. Vorlagen werden im Web unter Verwaltung → Checklisten gepflegt und dort auf „Aktiv“ gesetzt.")
                                .font(.subheadline).foregroundStyle(.secondary)
                        }
                    } else {
                        VStack(spacing: 0) {
                            ForEach(Array(summary.due.enumerated()), id: \.offset) { index, row in
                                if index > 0 { Divider() }
                                dueRow(row)
                            }
                        }
                        .padding(.horizontal, 16).padding(.vertical, 4)
                        .background(FleetTheme.surface, in: RoundedRectangle(cornerRadius: 20))
                    }
                    if !summary.recent.isEmpty {
                        DisclosureGroup("Letzte Checks (\(summary.recent.count))") {
                            VStack(alignment: .leading, spacing: 10) {
                                ForEach(summary.recent) { run in
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(run.text("vehicleName") + " · " + run.text("templateTitle")).font(.subheadline.weight(.semibold))
                                        Text(moment(run.number("submittedAt")) + " · " + run.text("checker") + " · "
                                             + (run.number("problemCount") == 0 ? "alles in Ordnung"
                                                : "\(run.number("problemCount")) Abweichung\(run.number("problemCount") == 1 ? "" : "en")"
                                                  + (run.number("resolvedAt") > 0 ? ", erledigt" : "")))
                                            .font(.caption).foregroundStyle(.secondary)
                                        // Wann was von wem aufgefüllt wurde.
                                        ForEach(Array(run.rows("problems").enumerated()), id: \.offset) { _, problem in
                                            Label {
                                                Text([problem.text("qty"), problem.text("text")].filter { !$0.isEmpty }.joined(separator: " ")
                                                     + (problem.flag("fixed")
                                                        ? " – aufgefüllt" + (problem.text("fixedBy").isEmpty ? "" : " von " + problem.text("fixedBy"))
                                                          + (problem.number("fixedAt") > 0 ? ", " + moment(problem.number("fixedAt")) : "")
                                                        : run.number("resolvedAt") > 0 ? " – erledigt" : " – offen"))
                                            } icon: {
                                                Image(systemName: problem.flag("fixed") || run.number("resolvedAt") > 0 ? "checkmark.circle.fill" : "exclamationmark.circle")
                                                    .foregroundStyle(problem.flag("fixed") || run.number("resolvedAt") > 0 ? FleetTheme.green : FleetTheme.amber)
                                            }
                                            .font(.caption)
                                        }
                                    }
                                }
                            }.padding(.top, 8)
                        }
                        .padding(16)
                        .background(FleetTheme.surface, in: RoundedRectangle(cornerRadius: 20))
                    }
                }
            }.padding(20)
        }
        .background(FleetTheme.canvas)
        .navigationTitle("Checklisten")
        .refreshable { await load() }
        .task(id: viewKey) { await load() }
    }

    private func openRun(_ run: Record) -> some View {
        ContentCard {
            VStack(alignment: .leading, spacing: 4) {
                Text(run.text("vehicleName")).font(.headline)
                Text(run.text("templateTitle")).font(.subheadline)
                Text(moment(run.number("submittedAt")) + " · geprüft von " + run.text("checker"))
                    .font(.caption).foregroundStyle(.secondary)
            }
            VStack(alignment: .leading, spacing: 8) {
                // Vom Helfer schon aufgefüllte Abweichungen unten, abgehakt.
                ForEach(Array(run.rows("problems").sorted { !$0.flag("fixed") && $1.flag("fixed") }.enumerated()), id: \.offset) { _, problem in
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Image(systemName: problem.flag("fixed") ? "checkmark.circle.fill" : "exclamationmark.circle.fill")
                            .foregroundStyle(problem.flag("fixed") ? FleetTheme.green : FleetTheme.amber)
                        VStack(alignment: .leading, spacing: 2) {
                            Text([problem.text("qty"), problem.text("text")].filter { !$0.isEmpty }.joined(separator: " "))
                                .font(.subheadline.weight(.semibold))
                                .strikethrough(problem.flag("fixed"))
                            if problem.flag("fixed") {
                                Text(problem.text("fixedBy").isEmpty ? "Aufgefüllt" : "Aufgefüllt von " + problem.text("fixedBy")).font(.caption.weight(.semibold)).foregroundStyle(FleetTheme.green)
                            }
                            Text(([summary.kinds[problem.text("kind")] ?? problem.text("kind"), problem.text("note")]
                                  .filter { !$0.isEmpty }).joined(separator: ": "))
                                .font(.subheadline)
                            Text([problem.text("section"), problem.text("bag")].filter { !$0.isEmpty }.joined(separator: " · "))
                                .font(.caption).foregroundStyle(.secondary)
                        }
                    }
                }
            }
            if !run.text("remark").isEmpty {
                Text("Bemerkung: " + run.text("remark")).font(.subheadline).foregroundStyle(.secondary)
            }
            if canResolve {
                Button {
                    Task { await resolve(run) }
                } label: {
                    if resolving == run.id { ProgressView() } else { Label("Aufgefüllt / erledigt", systemImage: "checkmark.circle") }
                }
                .buttonStyle(FleetActionStyle())
                .disabled(resolving != nil)
            }
        }
    }

    private func dueRow(_ row: Record) -> some View {
        let state = row.text("state")
        let (label, color): (String, Color) = switch state {
        case "faellig": ("überfällig seit " + day(row.number("dueAt")), FleetTheme.red)
        case "nie": ("noch nie geprüft", FleetTheme.amber)
        case "bald": ("fällig am " + day(row.number("dueAt")), FleetTheme.amber)
        default: ("nächster Check " + day(row.number("dueAt")), FleetTheme.green)
        }
        return HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 3) {
                Text(row.text("vehicleName")).font(.subheadline.weight(.semibold))
                Text(row.text("templateTitle")).font(.caption).foregroundStyle(.secondary)
                Text(label).font(.caption.weight(.semibold)).foregroundStyle(color)
            }
            Spacer(minLength: 8)
            Button {
                if let url = checkURL(row) { openURL(url) }
            } label: {
                Label("Check starten", systemImage: "play.circle")
            }
            .buttonStyle(FleetActionStyle(compact: true))
            .accessibilityLabel("Check starten für " + row.text("vehicleName"))
        }
        .padding(.vertical, 10)
    }

    /// Das Helferformular im Browser: dasselbe, das der QR-Code am Fahrzeug öffnet.
    private func checkURL(_ row: Record) -> URL? {
        var parts = URLComponents(string: FleetStore.origin + "/checkliste")
        parts?.queryItems = [URLQueryItem(name: "fahrzeug", value: row.text("vehicleId")),
                             URLQueryItem(name: "liste", value: row.text("templateId"))]
            // Schlüssel des Fahrzeugs: Safari ist nicht angemeldet und braucht ihn für den Check.
            + (row.text("key").isEmpty ? [] : [URLQueryItem(name: "k", value: row.text("key"))])
        return parts?.url
    }

    private func load() async {
        let epoch = store.sessionEpoch
        await snapshot.load(key: viewKey) {
            guard let result = try await store.result("/api/checklist-overview") as? Fields else {
                throw FleetError("Checklisten fehlen in der Antwort.")
            }
            guard epoch == store.sessionEpoch, store.signedIn else { throw CancellationError() }
            return Record(result)
        }
        if snapshot.matches(viewKey) { store.checklistAttention = summary.attention }
    }

    private func resolve(_ run: Record) async {
        resolving = run.id
        failure = nil
        defer { resolving = nil }
        do {
            let result = try await store.result("/api/checklist-runs/resolve", ["id": run.id])
            guard result is Fields else { throw FleetError("Unerwartete Antwort.") }
            await load()
        } catch {
            if error is CancellationError { return }
            failure = error.localizedDescription
        }
    }

    private func moment(_ ms: Int) -> String {
        Date(timeIntervalSince1970: Double(ms) / 1000).formatted(date: .abbreviated, time: .shortened)
    }
    private func day(_ ms: Int) -> String {
        ms > 0 ? Date(timeIntervalSince1970: Double(ms) / 1000).formatted(date: .numeric, time: .omitted) : "–"
    }
}
