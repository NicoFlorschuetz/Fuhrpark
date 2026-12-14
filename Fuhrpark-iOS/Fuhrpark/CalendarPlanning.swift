import SwiftUI

extension FleetStore {
    var canManageCalendar: Bool {
        #if targetEnvironment(simulator)
        if let fixture = CalendarFixture.active { return !fixture.materialRole }
        #endif
        // Only the administrator-protected bootstrap endpoint supplies fleet data.
        return signedIn && data.fields["vehicles"] != nil
    }
}

struct CalendarTargetPicker: View {
    let title: String
    @Binding var selection: CalendarTarget
    let googleWritable: Bool
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title).font(.subheadline.weight(.semibold)).foregroundStyle(.secondary)
            Picker(title, selection: $selection) {
                ForEach(CalendarTarget.allCases) { target in
                    Text(target.title).tag(target).disabled(target != .fleet && !googleWritable)
                }
            }
            .pickerStyle(.menu)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(10)
            .background(FleetTheme.canvas, in: RoundedRectangle(cornerRadius: 12))
            .accessibilityLabel(title)
        }
    }
}

struct CalendarEntryForm: View {
    @Environment(FleetStore.self) private var store
    @Bindable var draft: CalendarEntryDraft
    let saved: () async -> Void

    var body: some View {
        ContentCard(title: draft.isNew ? "Neuer Termin" : "Planungstermin bearbeiten", symbol: "calendar.badge.plus") {
            Text("Ein Planungstermin reserviert kein Fahrzeug.")
                .font(.subheadline).foregroundStyle(.secondary)
            VStack(spacing: 16) {
                FleetTextField(title: "Titel", text: $draft.title)
                Toggle("Ganztägig", isOn: $draft.allDay)
                DatePicker("Beginn", selection: $draft.start, displayedComponents: draft.allDay ? [.date] : [.date, .hourAndMinute])
                DatePicker(draft.allDay ? "Letzter Tag" : "Ende", selection: $draft.finish,
                           displayedComponents: draft.allDay ? [.date] : [.date, .hourAndMinute])
                if draft.isNew {
                    CalendarTargetPicker(title: "Speichern in", selection: Binding(get: { draft.target }, set: { draft.selectTarget($0) }),
                                         googleWritable: draft.options?.googleWritable == true)
                } else {
                    LabeledContent("Speichern in", value: draft.target.title)
                    Text("Das ursprüngliche Ziel bleibt beim Bearbeiten erhalten.")
                        .font(.caption).foregroundStyle(.secondary)
                }
            }.disabled(draft.fieldsLocked || !store.canManageCalendar)
            if draft.isNew && draft.options?.googleWritable != true {
                Text("Google-Schreibziele benötigen eine erfolgreiche Verbindungsprüfung unter Einstellungen → Google Kalender.")
                    .font(.caption).foregroundStyle(.secondary)
            }
            if !draft.message.isEmpty { Text(draft.message).font(.subheadline) }
            if draft.pending {
                CalendarSyncNotice(record: draft.record)
                Button("Google-Abgleich wiederholen", systemImage: "arrow.clockwise") {
                    Task { await run(.retry) }
                }.buttonStyle(FleetActionStyle())
                    .disabled(draft.working || !store.canManageCalendar)
            }
            if !draft.deletePending && !draft.completed {
                Button(draft.uncertain ? "Anlage erneut senden" : "Termin speichern") {
                    Task { await run(.save) }
                }.buttonStyle(FleetActionStyle(prominent: true))
                    .disabled(!draft.canSave || !store.canManageCalendar)
                if !draft.isNew {
                    ActionButton(title: "Termin löschen", role: .destructive, confirm: true) {
                        await run(.delete)
                    }.disabled(draft.working || draft.missing || !store.canManageCalendar)
                }
            }
            if draft.working { ProgressView("Termin abgleichen …") }
            if !draft.error.isEmpty { Text(draft.error).foregroundStyle(FleetTheme.red).font(.subheadline) }
            if draft.options == nil && draft.isNew {
                Button("Zielkalender erneut laden") { Task { await draft.loadOptions(using: store.calendarAPI) } }
            }
        }
        .environment(\.calendar, fleetCalendar)
        .environment(\.timeZone, berlinZone)
        .task {
            if store.canManageCalendar { await draft.loadOptions(using: store.calendarAPI) }
        }
        .interactiveDismissDisabled(draft.working)
    }

    private func run(_ operation: CalendarEntryDraft.Operation) async {
        await draft.perform(operation, using: store.calendarAPI, authorized: store.canManageCalendar)
        await saved()
    }
}

struct CalendarSyncNotice: View {
    let record: Record
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Label(record.flag("deletePending") ? "Löschung bei Google ausstehend" : "Google-Abgleich ausstehend",
                  systemImage: "arrow.triangle.2.circlepath")
                .font(.subheadline.weight(.semibold)).foregroundStyle(FleetTheme.amber)
            if !record.text("syncError").isEmpty {
                Text(record.text("syncError")).font(.caption).foregroundStyle(.secondary)
            }
        }
    }
}
