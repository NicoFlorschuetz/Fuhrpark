import SwiftUI

struct CalendarDaySelection: Identifiable {
    let day: Date
    var id: String { timestamp(day, day: true) }
}

struct CalendarDaySheet: View {
    @Environment(FleetStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var phase
    let day: Date
    let draft: CalendarEntryDraft
    let changed: () async -> Void
    @State private var events: [FleetCalendarEvent] = []
    @State private var managed: [Record] = []
    @State private var warnings: [String] = []
    @State private var editing: Record?
    @State private var loading = false
    @State private var error = ""
    @State private var revision = 0
    @State private var updatedAt: Date?

    private var query: String { "month=" + dateFormat("yyyy-MM").string(from: day) + "&view=display" }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                RefreshStatus(loading: loading, updatedAt: updatedAt, error: error, retry: load)
                if updatedAt != nil {
                    CalendarDayCard(day: day, events: events) { entry in
                        editing = managed.first(where: { $0.id == entry.id }) ?? entry
                    }
                }
                if store.canManageCalendar {
                    CalendarEntryForm(draft: draft) {
                        await load()
                        await changed()
                    }
                }
                ForEach(warnings, id: \.self) { warning in
                    Label(warning, systemImage: "exclamationmark.triangle")
                        .font(.subheadline).foregroundStyle(FleetTheme.amber)
                }
                if store.canManageCalendar {
                    CalendarManagedEntries(records: managed, edit: { editing = $0 })
                }
            }.padding(20)
        }
        .background(FleetTheme.canvas)
        .navigationTitle(CalendarDates.display(day, format: "EEEE, dd. MMMM"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                Button("Fertig") { dismiss() }.disabled(draft.working)
            }
        }
        .task { await load() }
        .refreshable { await load() }
        .onChange(of: phase) { _, value in
            if value == .active { Task { await load() } }
        }
        .sheet(item: $editing, onDismiss: { Task { await load(); await changed() } }) { entry in
            NavigationStack { CalendarEntryEditor(record: entry, query: query) }
        }
    }

    private func load() async {
        revision += 1
        let current = revision
        let epoch = store.sessionEpoch
        loading = true
        defer { if current == revision { loading = false } }
        do {
            let payload = try await store.calendarAPI.calendarRead("/api/calendar?" + query)
            guard current == revision, epoch == store.sessionEpoch, !Task.isCancelled else { return }
            let sources = CalendarProjection.sources(payload: payload, settings: Record())
            events = CalendarProjection.events(payload: payload, bootstrap: store.data, week: false, sources: sources)
                .filter { $0.occurs(on: day) }
            let rows = payload.fields["managedEntries"] != nil ? payload.rows("managedEntries") : payload.rows("entries")
            let begin = fleetCalendar.startOfDay(for: day)
            let end = shift(begin, 1)
            managed = rows.filter {
                guard let start = CalendarDates.parse($0.text("start")),
                      let finish = CalendarDates.parse($0.text("end")) else { return false }
                return start < end && finish > begin
            }
            warnings = CalendarProjection.warnings(payload: payload, sources: sources, week: false)
            if payload.fields["targetOptions"] != nil {
                draft.configure(CalendarTargetOptions(payload.object("targetOptions")))
            }
            updatedAt = Date()
            error = ""
        } catch {
            guard current == revision, epoch == store.sessionEpoch, !Task.isCancelled else { return }
            self.error = "Tagestermine konnten nicht geladen werden."
        }
    }
}

struct CalendarManagedEntries: View {
    let records: [Record]
    let edit: (Record) -> Void

    var body: some View {
        VStack {
            if !records.isEmpty {
                ContentCard(title: "Planung verwalten", symbol: "slider.horizontal.3") {
                    Text("Eigene Planungstermine bearbeiten und ausstehende Aktionen abschließen. Die Anzeige im Kalender richtet sich nach der Quellenauswahl.")
                        .font(.caption).foregroundStyle(.secondary)
                    ForEach(records) { record in
                        Button { edit(record) } label: {
                            VStack(alignment: .leading, spacing: 6) {
                                Text(record.text("title")).font(.headline).foregroundStyle(.primary)
                                Text((CalendarTarget(rawValue: record.text("calendarTarget")) ?? .fleet).title)
                                    .font(.caption).foregroundStyle(.secondary)
                                if record.text("syncState") == "pending" || record.flag("deletePending") {
                                    CalendarSyncNotice(record: record)
                                }
                                Label(record.flag("deletePending") ? "Löschung abgleichen" : "Termin verwalten", systemImage: "chevron.right")
                                    .font(.caption.weight(.semibold))
                            }.frame(maxWidth: .infinity, alignment: .leading)
                        }.buttonStyle(.plain)
                    }
                }
            }
        }
    }
}
