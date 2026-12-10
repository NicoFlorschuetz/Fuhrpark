import SwiftUI

struct Agenda: View {
    @Environment(FleetStore.self) private var store
    @Environment(\.scenePhase) private var phase
    @State private var date: Date
    @State private var week: Bool
    @State private var snapshot = ReliableSnapshot()
    private var viewKey: String { query + "|" + asset + "|" + store.sessionEpoch.uuidString }
    private var hasSnapshot: Bool { snapshot.matches(viewKey) }
    private var payload: Record { hasSnapshot ? snapshot.value.object("payload") : Record() }
    private var settings: Record { hasSnapshot ? snapshot.value.object("settings") : Record() }
    private var bootstrap: Record { hasSnapshot ? snapshot.value.object("bootstrap") : Record() }
    @State private var asset = ""
    @State private var showSettings = false
    @State private var editing: Record?
    @State private var selectedDay: CalendarDaySelection?
    @State private var creationDraft = CalendarEntryDraft(day: Date())

    init(initialDate: Date = Date(), initialWeek: Bool = true) {
        _date = State(initialValue: initialDate)
        _week = State(initialValue: initialWeek)
    }

    private var start: Date {
        if week {
            return shift(fleetCalendar.startOfDay(for: date), -((fleetCalendar.component(.weekday, from: date) + 5) % 7))
        }
        return fleetCalendar.date(from: fleetCalendar.dateComponents([.year, .month], from: date)) ?? date
    }
    private var query: String {
        week ? "week=" + timestamp(start, day: true)
            : "month=" + dateFormat("yyyy-MM").string(from: start) + "&view=display"
    }
    private var sources: [CalendarSource] { CalendarProjection.sources(payload: payload, settings: settings) }
    private var visibleSources: [CalendarSource] { sources.filter { $0.visible && $0.available } }
    private var targetOptions: CalendarTargetOptions? {
        let record = payload.fields["targetOptions"] != nil ? payload : settings
        return record.fields["targetOptions"] == nil ? nil : CalendarTargetOptions(record.object("targetOptions"))
    }
    private var managedEntries: [Record] {
        payload.fields["managedEntries"] != nil ? payload.rows("managedEntries") : payload.rows("entries")
    }

    var body: some View {
        let events = CalendarProjection.events(payload: payload, bootstrap: bootstrap, week: week, asset: asset, sources: sources)
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                CalendarNavigation(date: $date, week: $week, asset: $asset, vehicles: store.data.rows("vehicles"))
                if !week {
                    ContentCard(title: "Angezeigt", symbol: "eye") {
                        Text(!hasSnapshot ? "Kalenderstand noch nicht verfügbar" : visibleSources.isEmpty ? "Kein Kalender eingeblendet" : visibleSources.map(\.name).joined(separator: ", "))
                            .font(.subheadline)
                        Button("Kalenderauswahl ändern") { showSettings = true }
                            .accessibilityIdentifier("calendar-display-settings")
                    }
                    CalendarMonthGrid(date: $date, events: events, selectDay: openDay)
                    if !hasSnapshot {
                        Text("Belegung noch nicht geladen. Leere Tage bedeuten keine bestätigte Verfügbarkeit.")
                            .font(.caption).foregroundStyle(.secondary)
                    }
                }
                RefreshStatus(loading: snapshot.loading, updatedAt: hasSnapshot ? snapshot.updatedAt : nil,
                              error: snapshot.selection == viewKey ? snapshot.error : "", retry: load)
                Text("Kalenderanzeige ist keine verbindliche Verfügbarkeitszusage. Buchungen und Freigaben werden online geprüft.")
                    .font(.caption).foregroundStyle(.secondary)
                ForEach(CalendarProjection.warnings(payload: payload, sources: sources, week: week), id: \.self) { warning in
                    Label(warning, systemImage: "exclamationmark.triangle")
                        .font(.subheadline).foregroundStyle(FleetTheme.amber)
                }
                if hasSnapshot {
                    if week {
                        ForEach((0..<7).map { shift(start, $0) }, id: \.self) { day in
                            CalendarDayCard(day: day, events: events.filter { $0.occurs(on: day) }, edit: { editing = managedRecord($0) })
                        }
                        ContentCard(title: "Offene Anfragen", symbol: "tray") {
                            ForEach(bootstrap.rows("requests").filter {
                                $0.text("status") == "Offen" && $0.text("start") < timestamp(shift(start, 7), day: true)
                                    && $0.text("end") > timestamp(start, day: true) + "T00:00"
                            }) { RequestLink(record: $0) }
                        }
                    } else {
                        CalendarDayCard(day: date, events: events.filter { $0.occurs(on: date) }, edit: { editing = managedRecord($0) })
                    }
                }
                if store.canManageCalendar {
                    Button("Termin anlegen", systemImage: "plus") { openDay(date) }
                        .buttonStyle(FleetActionStyle(prominent: true))
                    CalendarManagedEntries(records: managedEntries, edit: { editing = $0 })
                }
            }.padding(20)
        }
        .background(FleetTheme.canvas)
        .navigationTitle(week ? "Wochenplan" : "Monatskalender")
        .toolbar { if store.canManageCalendar { BookVehicleToolbarItem() } }
        .environment(\.calendar, fleetCalendar)
        .environment(\.timeZone, berlinZone)
        .task(id: viewKey) { await load() }
        .refreshable { await load() }
        .onChange(of: phase) { _, value in
            if value == .active { Task { await load() } }
        }
        .sheet(isPresented: $showSettings, onDismiss: { Task { await load() } }) {
            NavigationStack {
                CalendarSettingsPage()
                    .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Fertig") { showSettings = false } } }
            }
        }
        .sheet(item: $editing, onDismiss: { Task { await load() } }) { entry in
            NavigationStack { CalendarEntryEditor(record: entry, query: query) }
        }
        .sheet(item: $selectedDay, onDismiss: { Task { await load() } }) { selection in
            NavigationStack {
                CalendarDaySheet(day: selection.day, draft: creationDraft, changed: { await load() })
            }
        }
    }

    private func managedRecord(_ record: Record) -> Record {
        managedEntries.first(where: { $0.id == record.id }) ?? record
    }

    private func openDay(_ day: Date) {
        date = day
        // Retain an unresolved creation across sheet dismissal so retry keeps its requestKey.
        if !creationDraft.uncertain {
            creationDraft = CalendarEntryDraft(day: day, options: targetOptions)
        }
        selectedDay = CalendarDaySelection(day: day)
    }

    private func load() async {
        let requestedQuery = query
        let requestedWeek = week
        let epoch = store.sessionEpoch
        await snapshot.load(key: viewKey) {
            let response = try await store.calendarAPI.calendarRead("/api/calendar?" + requestedQuery)
            let config: Record
            if response.fields["targetOptions"] == nil || (!requestedWeek && response.fields["displaySources"] == nil) {
                config = try await store.calendarAPI.calendarRead("/api/calendar/settings")
            } else { config = Record() }
            guard epoch == store.sessionEpoch else { throw CancellationError() }
            return Record(["payload": response.fields, "settings": config.fields, "bootstrap": store.data.fields])
        }
    }

}

private struct CalendarNavigation: View {
    @Binding var date: Date
    @Binding var week: Bool
    @Binding var asset: String
    let vehicles: [Record]

    var body: some View {
        ContentCard {
            Picker("Ansicht", selection: $week) {
                Text("Woche").tag(true)
                Text("Monat").tag(false)
            }.pickerStyle(.segmented)
            DatePicker("Datum", selection: $date, displayedComponents: .date)
            HStack {
                Button { step(-1) } label: { Label("Zurück", systemImage: "chevron.left") }
                Spacer()
                Button("Heute") { date = Date() }
                Spacer()
                Button { step(1) } label: { Label("Weiter", systemImage: "chevron.right") }
            }.font(.subheadline.weight(.semibold))
            if week { AssetPicker(title: "Fahrzeugfilter", value: $asset, options: vehicles) }
        }
    }

    private func step(_ direction: Int) {
        date = fleetCalendar.date(byAdding: week ? .day : .month, value: week ? direction * 7 : direction, to: date) ?? date
    }
}

private struct CalendarMonthGrid: View {
    @Binding var date: Date
    let events: [FleetCalendarEvent]
    let selectDay: (Date) -> Void

    var body: some View {
        let first = fleetCalendar.date(from: fleetCalendar.dateComponents([.year, .month], from: date)) ?? date
        let offset = (fleetCalendar.component(.weekday, from: first) + 5) % 7
        let count = fleetCalendar.range(of: .day, in: .month, for: first)?.count ?? 30
        ContentCard {
            Text(CalendarDates.display(date, format: "MMMM yyyy")).font(.headline)
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 2), count: 7), spacing: 6) {
                ForEach(["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"], id: \.self) {
                    Text($0).font(.caption).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.5)
                }
                ForEach((0..<offset).map { "padding-\($0)" }, id: \.self) { _ in Color.clear.frame(height: 44).accessibilityHidden(true) }
                ForEach(0..<count, id: \.self) { index in
                    let day = shift(first, index)
                    let selected = fleetCalendar.isDate(day, inSameDayAs: date)
                    let total = events.filter { $0.occurs(on: day) }.count
                    Button { selectDay(day) } label: {
                        VStack(spacing: 3) {
                            // Seven columns leave little room; shrink day numbers instead of truncating them.
                            Text(String(index + 1)).font(.subheadline.weight(selected ? .bold : .regular))
                                .lineLimit(1).minimumScaleFactor(0.5)
                            Circle().fill(total > 0 ? (selected ? .white : FleetTheme.accent) : .clear)
                                .frame(width: 4, height: 4)
                        }
                        .frame(maxWidth: .infinity, minHeight: 44)
                        .background(selected ? FleetTheme.accent : .clear, in: RoundedRectangle(cornerRadius: 12))
                        .foregroundStyle(selected ? .white : .primary)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(CalendarDates.display(day, format: "EEEE, dd. MMMM") + ", \(total) Termine")
                    .accessibilityAddTraits(selected ? .isSelected : [])
                }
            }
        }
    }
}

struct CalendarDayCard: View {
    @Environment(FleetStore.self) private var store
    let day: Date
    let events: [FleetCalendarEvent]
    let edit: (Record) -> Void

    var body: some View {
        ContentCard(title: CalendarDates.display(day, format: "EEEE, dd.MM."), symbol: "calendar") {
            if events.isEmpty { Text("Keine Termine").foregroundStyle(.secondary) }
            ForEach(events) { event in
                VStack(alignment: .leading, spacing: 8) {
                    switch event.kind {
                    case .entry:
                        if store.canManageCalendar {
                            Button { edit(event.record) } label: { CalendarAppointmentRow(event: event) }
                        } else { CalendarAppointmentRow(event: event) }
                    case .reservation:
                        if let record = store.data.rows("requests").first(where: { $0.id == event.record.id }) {
                            NavigationLink { BookingEditor(record: record) } label: { CalendarAppointmentRow(event: event) }
                        } else { CalendarAppointmentRow(event: event) }
                    case .visit:
                        if let record = store.data.rows("visits").first(where: { $0.id == event.record.id }) {
                            NavigationLink { VisitEditor(record: record) } label: { CalendarAppointmentRow(event: event) }
                        } else { CalendarAppointmentRow(event: event) }
                    case .google, .external:
                        CalendarAppointmentRow(event: event)
                    }
                }.buttonStyle(.plain)
            }
        }
    }
}

private struct CalendarAppointmentRow: View {
    let event: FleetCalendarEvent
    var body: some View {
        VStack(alignment: .leading, spacing: 7) {
            Label(event.source + " · " + event.kindLabel, systemImage: "calendar")
                .font(.caption.weight(.semibold)).foregroundStyle(event.color)
            Text(event.title).font(.headline).foregroundStyle(.primary)
            Text(CalendarDates.label(start: event.start, end: event.end, allDay: event.allDay))
                .font(.subheadline).foregroundStyle(.secondary)
            if !event.record.text("location").isEmpty {
                Label(event.record.text("location"), systemImage: "mappin").font(.caption)
            }
            if event.record.text("syncState") == "local" {
                Text("Im Fuhrparkkalender gespeichert").font(.caption).foregroundStyle(.secondary)
            }
            if event.record.flag("blocks") {
                Label("Blockiert das zugeordnete Fahrzeug", systemImage: "lock").font(.caption)
            }
        }.frame(maxWidth: .infinity, alignment: .leading).padding(.vertical, 8)
    }
}

struct CalendarEntryEditor: View {
    @Environment(\.dismiss) private var dismiss
    @State private var draft: CalendarEntryDraft

    init(record: Record, query: String) {
        _draft = State(initialValue: CalendarEntryDraft(
            day: CalendarDates.parse(record.text("start")) ?? Date(), record: record))
    }

    var body: some View {
        ScrollView {
            CalendarEntryForm(draft: draft) {
                if draft.completed { dismiss() }
            }.padding(20)
        }
        .background(FleetTheme.canvas)
        .navigationTitle("Termin bearbeiten")
        .toolbar {
            ToolbarItem(placement: .cancellationAction) {
                Button("Schließen") { dismiss() }.disabled(draft.working)
            }
        }
    }
}
