import SwiftUI

struct Requests: View {
  @Environment(FleetStore.self) var store
  @Environment(\.fleetReadOnly) private var readOnly
  @State private var search = ""
  @State private var status = ""
  @State private var suggestions = SuggestionBatch()
  @State private var pendingDecision: Decision?
  @State private var deciding = false
  @AppStorage("swipeHintSeen") private var swipeHintSeen = false
  @State private var decisionError: String?
  private struct Decision: Identifiable {
    let record: Record
    let status: String
    var id: String { record.id + status }
  }
  var body: some View {
    let all = store.data.rows("requests")
    let pending = all.filter(SuggestionBatch.needsCheck)
    let rows = all.filter {
      (status.isEmpty || $0.text("status") == status)
        && (search.isEmpty
          || [$0.text("purpose"), $0.text("name"), $0.text("vehicle"), $0.text("reference")].joined(
            separator: " "
          ).localizedCaseInsensitiveContains(search))
    }
    let groups = Dictionary(grouping: rows) {
      $0.text("requestGroup").isEmpty ? $0.id : $0.text("requestGroup")
    }
    var seen = Set<String>()
    // Kommende Anfragen zuerst (nächster Termin oben), danach vergangene (jüngste zuerst).
    let today = timestamp(Date(), day: true)
    let starts = groups.mapValues { $0.map { $0.text("start") }.min() ?? "" }
    let ids = rows.map { $0.text("requestGroup").isEmpty ? $0.id : $0.text("requestGroup") }.filter
    { seen.insert($0).inserted }.sorted { a, b in
      let (sa, sb) = (starts[a] ?? "", starts[b] ?? "")
      let (fa, fb) = (sa >= today, sb >= today)
      if fa != fb { return fa }
      return fa ? sa < sb : sa > sb
    }
    ScrollView {
      LazyVStack(alignment: .leading, spacing: 18) {
      if readOnly { ReadOnlyNotice() }
      SectionHeading(title: "Buchungen", detail: "\(all.filter { $0.text("status") == "Offen" }.count) offen")
      FilterChips(options: ["", "Offen", "Freigegeben", "Abgelehnt", "Storniert"], selection: $status)
      if rows.isEmpty {
        if search.isEmpty && (status == "Offen" || all.isEmpty) {
          ContentUnavailableView {
            Label(all.isEmpty ? "Noch keine Anfragen" : "Alles erledigt", systemImage: "checkmark.circle")
              .foregroundStyle(FleetTheme.green)
          } description: {
            Text(all.isEmpty ? "Neue Anfragen erscheinen hier automatisch." : "Keine offenen Anfragen. Neue erscheinen hier automatisch.")
          }
        } else {
          ContentUnavailableView("Keine Anfragen", systemImage: "tray",
            description: Text("Hier erscheinen Anfragen, die zu deiner Auswahl passen."))
        }
      } else if !readOnly && !swipeHintSeen && rows.contains(where: RequestCard.quickDecidable) {
        // Verschwindet nach der ersten Entscheidung per Wischen.
        Label("Offene Anfragen nach rechts wischen zum Freigeben, nach links zum Ablehnen.", systemImage: "hand.draw")
          .font(.caption).foregroundStyle(.secondary)
          .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
      }
      ForEach(ids, id: \.self) { id in
        if let items = groups[id] {
          let summary = RequestSummary(all.filter { ($0.text("requestGroup").isEmpty ? $0.id : $0.text("requestGroup")) == id })
          let single = items.count == 1 ? items.first : nil
          SwipeDecision(enabled: !readOnly && single.map(RequestCard.quickDecidable) == true,
                        approve: { if let single { pendingDecision = Decision(record: single, status: "Freigegeben") } },
                        reject: { if let single { pendingDecision = Decision(record: single, status: "Abgelehnt") } }) {
            ContentCard { RequestCard(groupID: id, items: items, summary: summary, batch: suggestions) }
          }
          .contextMenu {
            if !readOnly, let single, RequestCard.quickDecidable(single) {
              Button { pendingDecision = Decision(record: single, status: "Freigegeben") } label: {
                Label("Freigeben", systemImage: "checkmark.circle")
              }
              Button(role: .destructive) { pendingDecision = Decision(record: single, status: "Abgelehnt") } label: {
                Label("Ablehnen", systemImage: "xmark.circle")
              }
            }
          }
        }
      }
      }.padding(20)
        .fleetListMotion(rows.map(\.id))
    }.disclosureGroupStyle(FleetDisclosureStyle()).background(FleetTheme.canvas).navigationTitle("Anfragen").toolbar { if !readOnly { BookVehicleToolbarItem() } }.searchable(text: $search, prompt: "Anlass, Name oder Fahrzeug").refreshable {
      do { try await store.refresh() } catch { store.report(error) }
    }
    .alert(
      pendingDecision.map { ($0.status == "Freigegeben" ? "Freigeben: " : "Ablehnen: ") + $0.record.text("purpose") } ?? "",
      isPresented: Binding(get: { pendingDecision != nil }, set: { if !$0 { pendingDecision = nil } }),
      presenting: pendingDecision
    ) { decision in
      Button(decision.status == "Freigegeben" ? "Freigeben" : "Ablehnen",
             role: decision.status == "Abgelehnt" ? .destructive : nil) {
        Task {
          deciding = true
          defer { deciding = false }
          do {
            try await decideRequest(decision.record, status: decision.status, store: store)
            swipeHintSeen = true
          } catch is CancellationError {
          } catch {
            // Z. B. Fahrzeug inzwischen belegt: direkt hier zeigen, nicht nur auf der Fahrzeugtafel.
            decisionError = error.localizedDescription
          }
        }
      }
      Button("Abbrechen", role: .cancel) {}
    } message: { decision in
      Text(decision.record.text("vehicle") + " · " + readable(decision.record.text("start"))
        + (decision.status == "Abgelehnt" ? "\nEinen Ablehnungsgrund kannst du in den Details eintragen." : ""))
    }
    .overlay { if deciding { ProgressView().controlSize(.large) } }
    .alert("Nicht gespeichert", isPresented: Binding(get: { decisionError != nil }, set: { if !$0 { decisionError = nil } })) {
      Button("OK", role: .cancel) {}
    } message: {
      Text((decisionError ?? "") + "\nÖffne die Anfrage, um ein anderes Fahrzeug zu wählen.")
    }
    // Reload only when the set of open requests or one of their versions changes.
    .task(id: pending.map { $0.id + ":\($0.number("version"))" }) {
      await suggestions.load(pending, store: store)
    }
  }
}
/// Vehicle suggestions for many open requests, fetched in one server call per 50 requests.
@MainActor @Observable
final class SuggestionBatch {
  private(set) var labels: [String: String] = [:]
  /// False once the server answers 404, i.e. it does not offer the batch endpoint yet.
  private(set) var supported = true

  static func needsCheck(_ record: Record) -> Bool {
    record.text("status") == "Offen" && !record.text("requestedType").isEmpty
  }
  static func period(_ record: Record) -> Record {
    Record(record.fields.merging(record.object("proposal").fields) { _, new in new })
  }
  static func label(_ options: [Fields]) -> String {
    let free = options.map(Record.init).filter { $0.text("reason").isEmpty }
    return free.first.map { "Vorschlag: " + $0.text("name") } ?? "Kein Fahrzeug frei"
  }

  func load(_ records: [Record], store: FleetStore) async {
    let pending = records.filter(Self.needsCheck)
    guard supported, !pending.isEmpty else { return }
    var fresh: [String: String] = [:]
    for start in stride(from: 0, to: pending.count, by: 50) {
      let chunk = pending[start..<min(start + 50, pending.count)]
      let items: [Fields] = chunk.map {
        let draft = Self.period($0)
        return ["requestId": $0.id, "start": draft.text("start"), "end": draft.text("end")]
      }
      do {
        let answer = Record(try await store.result("/api/vehicle-suggestions/batch", ["items": items]) as? Fields ?? [:])
        try Task.checkCancellation()
        let results = answer.object("results")
        for record in chunk {
          let result = results.object(record.id)
          fresh[record.id] = (result.fields["options"] as? [Fields]).map(Self.label) ?? "Verfügbarkeit ungeklärt"
        }
      } catch let error as FleetError where error.statusCode == 404 {
        supported = false
        return
      } catch {
        if Task.isCancelled { return }
        for record in chunk { fresh[record.id] = "Verfügbarkeit ungeklärt" }
      }
    }
    labels = fresh
  }
}

struct RequestLink: View {
  @Environment(FleetStore.self) var store
  let record: Record
  /// When set, the list supplies the suggestion instead of each row asking the server.
  var batch: SuggestionBatch? = nil
  @State private var ownSuggestion = ""
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  private var usesBatch: Bool { batch?.supported == true }
  private var suggestion: String { usesBatch ? batch?.labels[record.id] ?? "" : ownSuggestion }
  var body: some View {
    NavigationLink {
      BookingEditor(record: record)
    } label: {
      // With accessibility text sizes the date tile sits above the text to leave it the full width.
      let layout = dynamicTypeSize.isAccessibilitySize
        ? AnyLayout(VStackLayout(alignment: .leading, spacing: 10))
        : AnyLayout(HStackLayout(alignment: .top, spacing: 14))
      layout {
        DateEmblem(value: record.text("start"))
        VStack(alignment: .leading, spacing: 8) {
          Text(record.text("purpose")).font(.headline).foregroundStyle(.primary)
          StatusBadge(title: record.text("status"))
          Text(readable(record.text("start"))).font(.subheadline).foregroundStyle(.secondary)
          if !record.text("vehicle").isEmpty {
            Label(record.text("vehicle"), systemImage: "car.side")
              .font(.caption).foregroundStyle(.secondary)
          }
          if !suggestion.isEmpty {
            Text(suggestion).font(.caption.weight(.medium)).foregroundStyle(FleetTheme.accent)
          }
        }
        if !dynamicTypeSize.isAccessibilitySize {
          Spacer(minLength: 0)
          Image(systemName: "chevron.right").font(.caption.weight(.semibold))
            .foregroundStyle(.tertiary).padding(.top, 6)
        }
      }
      .padding(.vertical, 4)
      .frame(maxWidth: .infinity, alignment: .leading)
      .contentShape(Rectangle())
    }.buttonStyle(.plain).task(id: "\(record.number("version"))-\(usesBatch)") {
      guard !usesBatch, SuggestionBatch.needsCheck(record) else {
        ownSuggestion = ""
        return
      }
      do {
        let draft = SuggestionBatch.period(record)
        let answer = try await store.result(
          "/api/vehicle-suggestions",
          ["requestId": record.id, "start": draft.text("start"), "end": draft.text("end")])
        try Task.checkCancellation()
        ownSuggestion = SuggestionBatch.label(answer as? [Fields] ?? [])
      } catch { if !Task.isCancelled { ownSuggestion = "Verfügbarkeit ungeklärt" } }
    }
  }
}
struct PeriodFields: View {
  @Binding var allDay: Bool
  @Binding var start: Date
  @Binding var end: Date
  var body: some View {
    Toggle("Ganztägig", isOn: $allDay)
    DatePicker(
      "Von", selection: $start, displayedComponents: allDay ? [.date] : [.date, .hourAndMinute])
    DatePicker(
      allDay ? "Bis einschließlich" : "Bis", selection: $end,
      displayedComponents: allDay ? [.date] : [.date, .hourAndMinute])
      .onChange(of: start) { old, new in
        // Move the end along with the start so the period never becomes negative.
        if allDay {
          if fleetCalendar.startOfDay(for: end) < fleetCalendar.startOfDay(for: new) { end = new }
        } else if end <= new {
          end = new.addingTimeInterval(max(end.timeIntervalSince(old), 3600))
        }
      }
  }
}
struct BookingEditor: View {
  @Environment(FleetStore.self) var store
  @Environment(\.dismiss) var dismiss
  @State private var record: Record
  @State private var type: String
  @State private var vehicle: String
  @State private var tow: String
  @State private var name: String
  @State private var purpose: String
  @State private var location: String
  @State private var notes: String
  @State private var admin: String
  @State private var allDay: Bool
  @State private var start: Date
  @State private var end: Date
  @State private var options = [Record]()
  @State private var issue = ""
  @State private var editLink: URL?
  @State private var receipt = ""
  @State private var verified = ""
  @State private var editKey = key()
  init(record: Record = Record()) {
    _record = State(initialValue: record)
    let r = Record(record.fields.merging(record.object("proposal").fields) { _, new in new })
    _type = State(initialValue: r.text("requestedType", record.id.isEmpty ? "RTW" : ""))
    _vehicle = State(initialValue: r.text("vehicleId"))
    _tow = State(initialValue: r.text("towVehicleId"))
    _name = State(initialValue: r.text("name"))
    _purpose = State(initialValue: r.text("purpose"))
    _location = State(initialValue: r.text("location"))
    _notes = State(initialValue: r.text("notes"))
    _admin = State(initialValue: r.text("admin"))
    let a = r.flag("allDay")
    let s = parseDate(r.text("start")) ?? Date()
    let e = parseDate(r.text("end")) ?? s.addingTimeInterval(3600)
    _allDay = State(initialValue: a)
    _start = State(initialValue: s)
    _end = State(initialValue: a ? shift(e, -1) : e)
  }
  private var period: Fields {
    [
      "start": allDay ? timestamp(start, day: true) + "T00:00" : timestamp(start),
      "end": allDay ? timestamp(shift(end, 1), day: true) + "T00:00" : timestamp(end),
      "allDay": allDay,
    ]
  }
  private var revision: String {
    [type, period["start"] as! String, period["end"] as! String].joined(separator: "/")
  }
  private var free: [Record] { options.filter { $0.text("reason").isEmpty } }
  private var towing: [Record] { free.first { $0.id == vehicle }?.rows("towOptions") ?? [] }
  private var isFree: Bool {
    verified == revision && free.contains { $0.id == vehicle }
      && (towing.isEmpty || towing.contains { $0.id == tow })
  }
  @Environment(\.fleetReadOnly) private var readOnly
  var body: some View {
    if readOnly { RequestDetail(record: record) } else { editor }
  }
  private var editor: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 20) {
      if !receipt.isEmpty {
        ContentCard(title: "Buchung gespeichert", symbol: "checkmark.circle") {
          Text(receipt)
          Button("Schließen") { dismiss() }
        }
      } else {
        if !record.object("proposal").fields.isEmpty {
          ContentCard(title: "Änderungswunsch", symbol: "arrow.triangle.2.circlepath") {
            Text("Die vorgeschlagenen Angaben sind im Entwurf übernommen.")
            ActionButton(title: "Änderung ablehnen", role: .destructive, confirm: true) {
              try await store.action(
                "/api/requests/" + record.id,
                record.identity.merging(["dismissProposal": true]) { $1 })
              dismiss()
            }
          }
        }
        ContentCard(title: "Zeitraum", symbol: "calendar") { PeriodFields(allDay: $allDay, start: $start, end: $end) }
        ContentCard(title: "Verfügbare Fahrzeuge", symbol: "car.side") {
          if record.id.isEmpty {
            StringPicker(title: "Typ", value: $type, options: fleetTypes)
          } else {
            Text(type.isEmpty ? record.text("vehicle") : type)
          }
          AssetPicker(value: $vehicle, options: free)
          if !towing.isEmpty { AssetPicker(title: "Zugfahrzeug", value: $tow, options: towing) }
          if !issue.isEmpty { Text(issue).font(.footnote) }
          ForEach(options.filter { !$0.text("reason").isEmpty }) { v in
            Text(v.text("name") + " · " + v.text("reason")).font(.caption).foregroundStyle(
              .secondary)
          }
        }
        ContentCard(title: "Einsatz", symbol: "person.text.rectangle") {
          FleetTextField(title: "Verantwortlich", text: $name)
          FleetTextField(title: "Anlass", text: $purpose)
          FleetTextField(title: "Einsatzort", text: $location)
          FleetTextField(title: "Hinweise", text: $notes, multiline: true)
          if !record.id.isEmpty {
            FleetTextField(title: "Interner Vermerk / Ablehnungsgrund", text: $admin, multiline: true)
          }
        }
        if record.id.isEmpty {
          ActionButton(title: "Verbindlich buchen") { try await save("Freigegeben") }.disabled(
            !isFree || name.isEmpty || purpose.isEmpty)
        } else {
          ContentCard(title: "Bearbeiten", symbol: "pencil") {
            ActionButton(title: "Änderungen speichern") { try await save(record.text("status")) }
              .disabled(record.text("status") == "Freigegeben" && !isFree)
            if record.text("status") != "Freigegeben" {
              ActionButton(title: "Freigeben") { try await save("Freigegeben") }.disabled(!isFree)
            }
            ActionButton(title: "Ablehnen", role: .destructive, confirm: true) {
              try await save("Abgelehnt")
            }
            ActionButton(title: "Stornieren", role: .destructive, confirm: true) {
              try await save("Storniert")
            }
          }
          ContentCard(title: "Weitere Aktionen", symbol: "ellipsis.circle") {
            ActionButton(title: "Bearbeitungslink erstellen") {
              let r = try await store.action("/api/requests/edit-link", ["id": record.id])
              editLink = URL(string: FleetStore.origin + r.text("path"))
            }
            if let editLink { ShareLink("Bearbeitungslink teilen", item: editLink) }
            if record.text("status") == "Freigegeben" { CalendarExport(record: record) }
            ActionButton(title: "Anfrage löschen", role: .destructive, confirm: true) {
              try await store.action("/api/requests/delete", record.identity)
              dismiss()
            }
          }
        }
      }
      }.padding(20).buttonStyle(.bordered)
    }.background(FleetTheme.canvas).navigationBarTitleDisplayMode(.inline).navigationTitle(record.id.isEmpty ? "Fahrzeug buchen" : "Anfrage bearbeiten")
      .task(id: revision) { await suggest() }
      .onChange(of: vehicle) { _, _ in
        if !towing.contains(where: { $0.id == tow }) { tow = towing.first?.id ?? "" }
      }
      .task(id: vehicle + revision) {
        guard !record.id.isEmpty, !vehicle.isEmpty, receipt.isEmpty else { return }
        while !Task.isCancelled {
          do {
            let p = period.merging(["vehicleId": vehicle, "requestId": record.id, "token": editKey])
            { $1 }
            _ = try await store.action("/api/edit-hold", p)
            try await Task.sleep(for: .seconds(50))
          } catch { return }
        }
      }
      .onDisappear {
        if !record.id.isEmpty {
          let token = editKey
          Task { _ = try? await store.action("/api/edit-hold", ["token": token, "release": true]) }
        }
      }
  }
  private func suggest() async {
    verified = ""
    options = []
    issue = "Verfügbarkeit wird geprüft …"
    let current = revision
    do {
      try await Task.sleep(for: .milliseconds(180))
      let args = period.merging(["type": type, "requestId": record.id, "token": editKey]) { $1 }
      let raw = try await store.result(
        record.id.isEmpty ? "/api/direct-booking/options" : "/api/vehicle-suggestions", args)
      try Task.checkCancellation()
      guard current == revision else { return }
      options = (raw as? [Fields] ?? []).map(Record.init)
      if !free.contains(where: { $0.id == vehicle }) {
        vehicle = record.text("vehicleId").isEmpty ? free.first?.id ?? "" : ""
      }
      if !towing.contains(where: { $0.id == tow }) { tow = towing.first?.id ?? "" }
      verified = current
      issue = free.isEmpty ? "Kein Fahrzeug frei." : "\(free.count) verfügbar."
    } catch { if !Task.isCancelled && current == revision { issue = error.localizedDescription } }
  }
  private func save(_ status: String) async throws {
    var input = period
    input.merge([
      "name": name, "purpose": purpose, "notes": notes, "admin": admin, "location": location,
      "type": type, "vehicleId": vehicle, "towVehicleId": tow, "requestKey": editKey,
      "editToken": editKey, "version": record.number("version"), "status": status,
    ]) { $1 }
    if record.id.isEmpty {
      let r = try await store.action("/api/direct-booking", input)
      receipt =
        r.text("vehicle") + " · "
        + (r.text("syncState") == "pending"
          ? "Gespeichert. Google-Abgleich ausstehend."
          : r.text("calendarTarget") == "both" ? "In beiden Kalendern gespeichert."
          : r.text("syncState") == "local" || r.text("calendarTarget") == "fleet"
            ? "Im Fuhrparkkalender gespeichert." : "Im Google-Kalender eingetragen.")
      try await store.refresh()
    } else {
      if vehicle.isEmpty { input["vehicleId"] = record.text("vehicleId") }
      let response = try await store.action("/api/requests/" + record.id, input)
      if response.rows("requests").first(where: { $0.id == record.id })?.text("syncState")
        == "pending"
      {
        receipt = "Gespeichert. Der Kalenderabgleich steht noch aus."
      } else {
        dismiss()
      }
    }
  }
}

// A request can contain several vehicles for the same appointment.
struct RequestSummary {
    let appointmentCount: Int
    let positionCount: Int

    init(_ records: [Record]) {
        positionCount = records.count
        appointmentCount = Set(records.map { record in
            let proposal = record.object("proposal")
            let period = record.text("status") == "Offen" && !proposal.fields.isEmpty ? proposal : record
            return [period.text("start"), period.text("end")]
        }).count
    }

    var title: String { appointmentCount > 1 ? "Sammelanfrage" : "Anfrage" }
    var detail: String {
        let dates = appointmentCount == 1 ? "1 Termin" : "\(appointmentCount) Termine"
        let positions = positionCount == 1 ? "1 Fahrzeugposition" : "\(positionCount) Fahrzeugpositionen"
        return "\(title) · \(dates) · \(positions)"
    }
}
