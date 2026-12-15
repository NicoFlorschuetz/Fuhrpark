import PhotosUI
import SwiftUI

struct Maintenance: View {
    @Environment(FleetStore.self) private var store
    @Environment(\.fleetReadOnly) private var readOnly
    @State private var page = 0
    @State private var closed = false
    @State private var filter = ""

    var body: some View {
        let defects = store.data.rows("defects").filter {
            (filter.isEmpty || $0.text("vehicleId") == filter) && (closed || openDefect($0))
        }
        let visits = store.data.rows("visits").filter {
            (filter.isEmpty || $0.text("vehicle_id") == filter) && (closed || activeVisit($0))
        }
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 16) {
                ContentCard {
                    Picker("Bereich", selection: $page) {
                        Text("Mängel").tag(0)
                        Text("Werkstatt").tag(1)
                    }.pickerStyle(.segmented)
                    FleetSelection(title: "Fahrzeug", selection: $filter,
                        choices: [SelectionChoice(id: "", title: "Alle Fahrzeuge")]
                            + store.data.rows("vehicles").map {
                                SelectionChoice(id: $0.id, title: $0.text("name"))
                            })
                    Toggle("Abgeschlossene anzeigen", isOn: $closed)
                        .font(.subheadline)
                }
                if readOnly { ReadOnlyNotice() }
                if page == 0 {
                    if !readOnly {
                        NavigationLink {
                            DefectEditor(record: Record(), vehicle: filter)
                        } label: {
                            MaintenanceAction(title: "Mangel anlegen", symbol: "plus")
                        }
                    }
                    Text("\(defects.count) Mängel").font(.headline).padding(.top, 6)
                    if defects.isEmpty {
                        ContentCard {
                            EmptyRow(title: "Keine passenden Mängel", symbol: "checkmark.shield")
                        }
                    }
                    ForEach(defects) { defect in
                        ContentCard {
                            DefectLink(record: defect)
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                    }
                } else {
                    if !readOnly {
                        NavigationLink {
                            VisitEditor(record: Record(), vehicle: filter)
                        } label: {
                            MaintenanceAction(title: "Werkstatttermin planen", symbol: "calendar.badge.plus")
                        }
                        NavigationLink { DirectoryPage() } label: {
                            Label("Werkstätten und Terminarten", systemImage: "building.2")
                                .font(.subheadline.weight(.medium)).foregroundStyle(FleetTheme.accent)
                        }
                    }
                    Text("\(visits.count) Termine").font(.headline).padding(.top, 6)
                    if visits.isEmpty {
                        ContentCard {
                            EmptyRow(title: "Keine passenden Termine", symbol: "calendar")
                        }
                    }
                    ForEach(visits) { visit in
                        ContentCard {
                            VisitLink(record: visit)
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                    }
                }
            }
            .padding(20)
            .fleetListMotion([String(page)] + defects.map(\.id) + visits.map(\.id))
            .buttonStyle(.plain)
        }
        .background(FleetTheme.canvas)
        .navigationTitle("Instandhaltung")
        // Wer die Instandhaltung offen hat, hat neue Meldungen gesehen; auch solche, die währenddessen eintreffen.
        .onAppear { store.markDefectsSeen() }
        .onChange(of: store.unseenDefectCount) { _, count in if count > 0 { store.markDefectsSeen() } }
        .navigationBarTitleDisplayMode(.inline)
    }
}

private struct MaintenanceAction: View {
    let title: String
    let symbol: String
    var body: some View {
        Label(title, systemImage: symbol)
            .font(.headline)
            .frame(maxWidth: .infinity, minHeight: 24)
            .padding(16)
            .foregroundStyle(.white)
            .background(FleetTheme.navy, in: RoundedRectangle(cornerRadius: 16))
    }
}
func openDefect(_ d: Record) -> Bool { !["Behoben", "Wird gelöscht"].contains(d.text("status")) }
func activeVisit(_ v: Record) -> Bool {
  ["Geplant", "In der Werkstatt"].contains(v.text("status"))
}
struct DefectLink: View {
  let record: Record
  var body: some View {
    NavigationLink {
      DefectEditor(record: record)
    } label: {
      HStack(alignment: .top, spacing: 14) {
        FleetIcon(symbol: "exclamationmark.bubble", color: FleetTheme.amber)
        VStack(alignment: .leading, spacing: 9) {
          RowTitle(title: record.text("description"), detail: record.text("callsign"))
          StatusBadge(title: record.text("status"))
        }
        Spacer(minLength: 0)
        Image(systemName: "chevron.right").font(.caption).foregroundStyle(.tertiary)
      }.frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle())
    }
  }
}
/// Falsch angelegter Fahrzeugmangel: wird zur Materialmeldung für den Materialwart.
struct MaterialHandover: View {
  @Environment(FleetStore.self) private var store
  @Environment(\.dismiss) private var dismiss
  let record: Record
  let done: () -> Void
  @State private var item: String
  @State private var issue = "Fehlt"
  @State private var note = ""
  init(record: Record, done: @escaping () -> Void) {
    self.record = record
    self.done = done
    let source = record.text("publicTitle").isEmpty ? record.text("description") : record.text("publicTitle")
    _item = State(initialValue: String((source.split(separator: "\n").first ?? "").prefix(120)))
  }
  private var trimmed: String { item.trimmingCharacters(in: .whitespacesAndNewlines) }
  var body: some View {
    ScrollView {
      VStack(spacing: 20) {
        ContentCard(title: record.text("callsign"), symbol: "shippingbox") {
          Text("Der Mangel wird zur Materialmeldung. Foto, Verlauf und eine eventuelle Sperre bleiben erhalten, der Materialwart wird benachrichtigt.")
            .font(.subheadline).foregroundStyle(.secondary)
          FleetTextField(title: "Material", text: $item, placeholder: "z. B. Verbandkasten")
          FleetSelection(title: "Art", selection: $issue,
            choices: ["Fehlt", "Defekt", "Sonstiges"].map { SelectionChoice(id: $0, title: $0) })
          FleetTextField(title: "Vermerk (optional)", text: $note, multiline: true)
          ActionButton(title: "Übergeben", prominent: true) {
            try await store.action("/api/defect-to-material",
              record.identity.merging(["item": trimmed, "issue": issue, "note": note]) { $1 })
            dismiss()
            done()
          }
          .disabled(trimmed.isEmpty || trimmed.count > 120 || note.count > 1500)
        }
      }.padding(20)
    }.background(FleetTheme.canvas).navigationTitle("An Materialwart übergeben")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Abbrechen") { dismiss() } } }
  }
}
struct History: View {
  let record: Record
  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 18) {
      ContentCard(title: "Meldung", symbol: "exclamationmark.bubble") {
        Text(record.text("description")).font(.headline)
        if !record.text("contact").isEmpty { LabeledContent("Kontakt", value: record.text("contact")) }
        LabeledContent("Gemeldete Einsatzfähigkeit", value: record.text("assessment", "–"))
      }
      ForEach(Array(record.rows("history").reversed().enumerated()), id: \.offset) { _, entry in
        VStack(alignment: .leading, spacing: 4) {
          Text(
            Date(timeIntervalSince1970: Double(entry.number("at")) / 1000).formatted(
              date: .abbreviated, time: .shortened)
          ).font(.caption)
          Text(
            [
              entry.text("status"), entry.text("reviewedAssessment"), entry.text("note"),
              entry.text("description"),
            ].filter { !$0.isEmpty }.joined(separator: " · "))
        }
      }
      }.padding(20).buttonStyle(.plain)
    }.background(FleetTheme.canvas).navigationTitle("Mängelverlauf")
  }
}
struct DefectEditor: View {
  @Environment(FleetStore.self) var store
  @Environment(\.dismiss) var dismiss
  @Environment(\.fleetReadOnly) private var readOnly
  @State private var record: Record
  @State private var vehicle: String
  @State private var description: String
  @State private var contact: String
  @State private var assessment: String
  @State private var reviewed: String
  @State private var status: String
  @State private var blocked: Bool
  @State private var decision: String
  @State private var title: String
  @State private var note = ""
  @State private var nonce = key()
  @State private var photo = ""
  @State private var photoError = ""
  @State private var occupancyError = ""
  @State private var image: UIImage?
  @State private var selection: PhotosPickerItem?
  @State private var entries = [Record]()
  @State private var handingOver = false
  let assessments = ["Ja", "Bedingt", "Nein", "Unsicher"]
  init(record: Record, vehicle: String = "") {
    _record = State(initialValue: record)
    _vehicle = State(initialValue: record.text("vehicleId", vehicle))
    _description = State(initialValue: record.text("description"))
    _contact = State(initialValue: record.text("contact"))
    _assessment = State(initialValue: record.text("assessment", "Unsicher"))
    _reviewed = State(initialValue: record.text("reviewedAssessment"))
    _status = State(initialValue: record.text("status", "Neu"))
    _blocked = State(initialValue: record.flag("blocked"))
    _decision = State(initialValue: record.text("workshopDecision", "undecided"))
    _title = State(initialValue: record.text("publicTitle"))
  }
  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 20) {
      ContentCard(title: "Meldung", symbol: "exclamationmark.bubble") {
        if record.id.isEmpty {
          AssetPicker(value: $vehicle, options: store.data.rows("vehicles"))
          FleetTextField(title: "Beschreibung", text: $description, multiline: true)
          FleetTextField(title: "Kontakt", text: $contact)
          StringPicker(title: "Einschätzung", value: $assessment, options: assessments)
          PhotosPicker("Foto auswählen", selection: $selection, matching: .images)
        } else {
          Label(record.text("callsign"), systemImage: "car.side")
            .font(.subheadline).foregroundStyle(.secondary)
          Text(description).font(.title3.bold())
          if !contact.isEmpty { Text(contact) }
          LabeledContent("Gemeldete Einsatzfähigkeit", value: assessment)
          NavigationLink("Verlauf ansehen") { History(record: record) }
        }
        if let image {
          Image(uiImage: image).resizable().scaledToFit().accessibilityLabel("Mängelfoto")
        }
        if !photoError.isEmpty { Text(photoError) }
      }
      if readOnly {
        ContentCard(title: "Bearbeitungsstand", symbol: "slider.horizontal.3") {
          LabeledContent("Status", value: status)
          if !reviewed.isEmpty { LabeledContent("Geprüfte Einsatzfähigkeit", value: reviewed) }
          LabeledContent("Für Zuteilungen gesperrt", value: blocked ? "Ja" : "Nein")
          LabeledContent("Werkstattbedarf", value: ["required": "Erforderlich", "waived": "Kein Termin nötig"][decision] ?? "Ungeklärt")
        }
        ReadOnlyNotice()
      } else {
      ContentCard(title: "Bearbeitung", symbol: "slider.horizontal.3") {
        StringPicker(
          title: "Status", value: $status,
          options: record.id.isEmpty
            ? ["Neu", "Bekannt", "In Prüfung"] : ["Neu", "Bekannt", "In Prüfung", "Behoben"])
        if !record.id.isEmpty {
          StringPicker(title: "Einsatzfähigkeit", value: $reviewed, options: [""] + assessments)
          FleetTextField(title: "Öffentliche Kurzbezeichnung", text: $title)
          FleetTextField(
            title: status == "Behoben" ? "Wie wurde der Mangel behoben?" : "Bearbeitungsvermerk",
            text: $note, multiline: true)
        }
        Toggle("Für Zuteilungen sperren", isOn: $blocked)
        FleetSelection(title: "Werkstattbedarf", selection: $decision, choices: [
          SelectionChoice(id: "undecided", title: "Ungeklärt"),
          SelectionChoice(id: "required", title: "Erforderlich"),
          SelectionChoice(id: "waived", title: "Kein Termin nötig")
        ])
        ActionButton(title: status == "Behoben" ? "Als behoben speichern" : "Speichern", prominent: true) {
          try await save()
        }.disabled(record.id.isEmpty
          && (vehicle.isEmpty || description.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty))
      }
      }
      if !record.id.isEmpty {
        if let linked = store.data.rows("visits").first(where: {
          activeVisit($0) && $0.rows("defects").contains(where: { $0.id == record.id })
        }) {
          ContentCard(title: "Werkstatttermin", symbol: "wrench.and.screwdriver") {
            VisitLink(record: linked)
          }
        } else if openDefect(record) && !readOnly {
          NavigationLink("Werkstatttermin planen") {
            VisitEditor(record: Record(), vehicle: vehicle, defect: record.id)
          }
        }
        ContentCard(title: "Belegung in den nächsten 14 Tagen", symbol: "calendar") {
          let now = timestamp(Date())
          let until = timestamp(shift(Date(), 14))
          ForEach(
            store.data.rows("requests").filter {
              ($0.text("vehicleId") == vehicle || $0.text("towVehicleId") == vehicle
                || $0.text("vehicle") == record.text("callsign"))
                && ($0.text("status") == "Freigegeben" || $0.text("syncState") == "pending")
                && $0.text("end") > now && $0.text("start") < until
            }
          ) { RequestLink(record: $0) }
          ForEach(Array(entries.enumerated()), id: \.offset) { _, e in
            Text(e.text("title") + " · " + readable(e.text("start")))
          }
          if !occupancyError.isEmpty { Text(occupancyError).foregroundStyle(.secondary) }
        }
        if !readOnly && openDefect(record)
          && !store.data.rows("visits").contains(where: {
            activeVisit($0) && $0.rows("defects").contains(where: { $0.id == record.id })
          })
        {
          Button("An Materialwart übergeben", systemImage: "shippingbox") { handingOver = true }
            .frame(maxWidth: .infinity)
        }
        if !readOnly {
          ActionButton(title: "Mangel löschen", role: .destructive, confirm: true) {
            try await store.action("/api/defect-delete", record.identity)
            dismiss()
          }
        }
      }
      }.padding(20).buttonStyle(.bordered)
    }.background(FleetTheme.canvas).navigationBarTitleDisplayMode(.inline).navigationTitle(record.id.isEmpty ? "Mangel anlegen" : readOnly ? "Mangel" : "Mangel bearbeiten")
      .sheet(isPresented: $handingOver) {
        NavigationStack { MaterialHandover(record: record) { dismiss() } }
      }
      .task {
        if record.flag("hasPhoto") {
          do {
            image = UIImage(data: try await store.bytes("/api/defect-photo/" + record.id))
          } catch { photoError = error.localizedDescription }
        }
        if !record.id.isEmpty {
          do {
            let r = Record(try await store.result("/api/defect-occupancy") as? Fields ?? [:])
            entries = r.rows("entries").filter { $0.text("vehicleId") == vehicle }
            occupancyError = r.text("error")
          } catch { occupancyError = error.localizedDescription }
        }
      }
      .task(id: selection) {
        guard let selection else { return }
        do {
          guard let data = try await selection.loadTransferable(type: Data.self),
            let source = UIImage(data: data)
          else { throw FleetError("Foto konnte nicht gelesen werden.") }
          let ratio = min(1, 1200 / max(source.size.width, source.size.height))
          let size = CGSize(width: source.size.width * ratio, height: source.size.height * ratio)
          let format = UIGraphicsImageRendererFormat()
          format.scale = 1
          let scaled = UIGraphicsImageRenderer(size: size, format: format).image { _ in
            source.draw(in: CGRect(origin: .zero, size: size))
          }
          guard let jpg = scaled.jpegData(compressionQuality: 0.65), jpg.count <= 1_000_000 else {
            throw FleetError("Foto ist zu groß.")
          }
          try Task.checkCancellation()
          photo = jpg.base64EncodedString()
          image = scaled
          photoError = ""
        } catch {
          if !Task.isCancelled {
            photo = ""
            image = nil
            photoError = error.localizedDescription
          }
        }
      }
  }
  private func save() async throws {
    if record.id.isEmpty {
      try await store.action(
        "/api/defect-create",
        [
          "vehicleId": vehicle, "description": description, "contact": contact,
          "assessment": assessment, "status": status, "blocked": blocked,
          "workshopDecision": decision, "photo": photo, "requestKey": nonce,
        ])
    } else {
      var p = record.identity
      p.merge([
        "reviewedAssessment": reviewed.isEmpty ? NSNull() as Any : reviewed, "publicTitle": title,
        "status": status, "blocked": blocked, "workshopDecision": decision, "note": note,
      ]) { $1 }
      try await store.action("/api/defect-review", p)
    }
    dismiss()
  }
}
struct DirectoryPage: View {
  @Environment(FleetStore.self) var store
  @State private var name = ""
  @State private var kind = ""
  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 18) {
      ContentCard(title: "Neuer Eintrag", symbol: "plus.circle") {
        FleetTextField(title: "Werkstatt", text: $name)
        FleetTextField(title: "Terminart", text: $kind)
        ActionButton(title: "Eintrag speichern") {
          try await store.action("/api/workshop/register", ["name": name, "kind": kind])
          name = ""
          kind = ""
        }.disabled(name.isEmpty || kind.isEmpty)
      }
      ContentCard(title: "Verzeichnis", symbol: "building.2") {
        ForEach(Array(store.data.rows("directory").enumerated()), id: \.offset) { _, entry in
          RowTitle(title: entry.text("name"), detail: entry.text("kind"))
        }
      }
      }.padding(20).buttonStyle(.plain)
    }.background(FleetTheme.canvas).navigationTitle("Werkstätten")
  }
}
struct VisitLink: View {
    let record: Record

    var body: some View {
        NavigationLink {
            VisitEditor(record: record)
        } label: {
            HStack(spacing: 14) {
                VStack(alignment: .leading, spacing: 10) {
                    StatusBadge(title: record.text("status"))
                    RowTitle(title: record.text("callsign"), detail: record.text("shop"))
                    Label(readable(record.text("start")), systemImage: "calendar")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
                Spacer(minLength: 0)
                Image(systemName: "chevron.right")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.tertiary)
            }
            .foregroundStyle(.primary)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.vertical, 4)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}
struct VisitEditor: View {
  @Environment(FleetStore.self) var store
  @Environment(\.dismiss) var dismiss
  @Environment(\.fleetReadOnly) private var readOnly
  @State private var record: Record
  @State private var id: String
  @State private var vehicle: String
  @State private var shopKey: String
  @State private var note: String
  @State private var start: Date
  @State private var end: Date
  @State private var allDay: Bool
  @State private var openEnd: Bool
  @State private var drop: Date
  @State private var returned: Date
  @State private var defects: Set<String>
  @State private var review = Record()
  @State private var confirmed = false
  @State private var fixed = [String: Bool]()
  @State private var notes = [String: String]()
  init(record: Record, vehicle: String = "", defect: String = "") {
    _record = State(initialValue: record)
    _id = State(initialValue: record.id.isEmpty ? key() : record.id)
    _vehicle = State(initialValue: record.text("vehicle_id", vehicle))
    _shopKey = State(
      initialValue: record.id.isEmpty ? "" : record.text("shop") + "\n" + record.text("kind"))
    _note = State(initialValue: record.text("note"))
    let a = record.id.isEmpty || record.flag("all_day")
    _allDay = State(initialValue: a)
    _start = State(initialValue: parseDate(record.text("start")) ?? Date())
    let e = parseDate(record.text("finish"))
    _end = State(initialValue: e.map { a ? shift($0, -1) : $0 } ?? Date().addingTimeInterval(3600))
    _openEnd = State(initialValue: !record.id.isEmpty && e == nil)
    _drop = State(initialValue: parseDate(record.text("dropped")) ?? Date())
    _returned = State(initialValue: parseDate(record.text("returned")) ?? Date())
    _defects = State(
      initialValue: Set(record.rows("defects").map(\.id) + (defect.isEmpty ? [] : [defect])))
  }
  private var input: Fields {
    let shop = shopKey.components(separatedBy: "\n")
    var data: Fields = [
      "id": id, "version": record.number("version"), "vehicleId": vehicle, "shop": shop.first ?? "",
      "kind": shop.dropFirst().first ?? "", "note": note, "allDay": allDay,
      "start": timestamp(start, day: allDay), "finish": openEnd ? "" : timestamp(end, day: allDay),
      "defectIds": Array(defects),
    ]
    if !record.text("dropped").isEmpty { data["dropped"] = timestamp(drop) }
    if !record.text("returned").isEmpty { data["returned"] = timestamp(returned) }
    if confirmed { data["confirmed"] = review.text("signature") }
    return data
  }
  var body: some View {
    if readOnly { visitDetail } else { editor }
  }
  /// Nur-Lese-Ansicht für die Rolle Einsicht.
  private var visitDetail: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 20) {
        WorkshopSummary(
          vehicle: store.data.rows("vehicles").first(where: { $0.id == vehicle })?.text("name") ?? record.text("callsign"),
          shop: shopKey.components(separatedBy: "\n").first ?? "",
          status: record.text("status"), start: start, openEnd: openEnd)
        ContentCard(title: "Termin", symbol: "calendar") {
          LabeledContent("Werkstatt", value: shopKey.components(separatedBy: "\n").first ?? "–")
          LabeledContent("Terminart", value: shopKey.components(separatedBy: "\n").dropFirst().first ?? "–")
          LabeledContent("Beginn", value: dateFormat(allDay ? "dd.MM.yyyy" : "dd.MM.yyyy, HH:mm").string(from: start))
          LabeledContent("Bis", value: openEnd ? "Offen" : dateFormat(allDay ? "dd.MM.yyyy" : "dd.MM.yyyy, HH:mm").string(from: end))
          if !note.isEmpty { Text(note).font(.subheadline) }
        }
        if !record.rows("defects").isEmpty {
          ContentCard(title: "Zugeordnete Mängel", symbol: "exclamationmark.bubble") {
            ForEach(Array(record.rows("defects").enumerated()), id: \.offset) { _, d in
              Text(d.text("description").isEmpty ? d.text("title") : d.text("description")).font(.subheadline)
            }
          }
        }
        ReadOnlyNotice()
      }.padding(20)
    }.background(FleetTheme.canvas).navigationBarTitleDisplayMode(.inline).navigationTitle("Werkstatttermin")
  }
  private var editor: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 20) {
      WorkshopSummary(
        vehicle: store.data.rows("vehicles").first(where: { $0.id == vehicle })?.text("name") ?? record.text("callsign"),
        shop: shopKey.components(separatedBy: "\n").first ?? "",
        status: record.text("status"), start: start, openEnd: openEnd)
      ContentCard(title: "Fahrzeug & Werkstatt", symbol: "car.side") {
        AssetPicker(value: $vehicle, options: store.data.rows("vehicles")).disabled(
          !record.id.isEmpty)
        Text("Werkstatt / Terminart").font(.caption.weight(.semibold)).foregroundStyle(.secondary)
        Picker("Werkstatt / Terminart", selection: $shopKey) {
          Text("Bitte wählen").tag("")
          ForEach(Array(store.data.rows("directory").enumerated()), id: \.offset) { _, entry in
            Text(entry.text("name") + " · " + entry.text("kind")).tag(
              entry.text("name") + "\n" + entry.text("kind"))
          }
        }.pickerStyle(.menu).buttonStyle(.borderless)
        NavigationLink("Werkstatt anlegen") { DirectoryPage() }.buttonStyle(.borderless)
      }
      ContentCard(title: "Zeitraum", symbol: "calendar") {
        Toggle("Ganztägig", isOn: $allDay)
        DatePicker(
          "Beginn", selection: $start,
          displayedComponents: allDay ? [.date] : [.date, .hourAndMinute])
        Toggle("Rückgabe offen", isOn: $openEnd)
        if !openEnd {
          DatePicker(
            "Bis", selection: $end, displayedComponents: allDay ? [.date] : [.date, .hourAndMinute])
        }
        if !record.text("dropped").isEmpty { DatePicker("Tatsächliche Abgabe", selection: $drop) }
        if !record.text("returned").isEmpty {
          DatePicker("Tatsächliche Rückgabe", selection: $returned)
        }
      }
      ContentCard(title: "Notizen", symbol: "text.alignleft") {
        FleetTextField(title: "Hinweise zum Termin", text: $note, multiline: true)
      }
      if record.id.isEmpty || record.text("status") == "Geplant" {
        ContentCard(title: "Zugeordnete Mängel", symbol: "exclamationmark.bubble") {
          ForEach(
            store.data.rows("defects").filter { openDefect($0) && $0.text("vehicleId") == vehicle }
          ) { d in Toggle(d.text("description"), isOn: membership($defects, d.id)) }
        }
      }
      VStack(alignment: .leading, spacing: 14) {
        if !review.fields.isEmpty {
          Text(review.text("warning"))
          ForEach(Array(review.rows("hits").enumerated()), id: \.offset) { _, r in
            Text(r.text("source") + " · " + r.text("title") + " · " + readable(r.text("start")))
          }
          Toggle("Hinweise geprüft", isOn: $confirmed)
        }
        ActionButton(title: "Termin speichern", prominent: true) {
          let r = try await store.action("/api/workshop/save", input)
          if !r.object("review").fields.isEmpty {
            review = r.object("review")
            confirmed = false
          } else {
            dismiss()
          }
        }.disabled(vehicle.isEmpty || shopKey.isEmpty)
      }
      if !record.id.isEmpty {
        if record.text("status") == "Geplant" {
          visitAction("Fahrzeug abgegeben", "drop")

        }
        if record.text("status") == "In der Werkstatt" {
          ContentCard(title: "Rücknahme", symbol: "arrow.uturn.backward") {
            ForEach(returnDefects) { d in
              Text(d.text("description"))
              Toggle(
                "Behoben", isOn: Binding(get: { fixed[d.id] ?? false }, set: { fixed[d.id] = $0 }))
              TextField(
                "Rücknahmevermerk",
                text: Binding(get: { notes[d.id] ?? "" }, set: { notes[d.id] = $0 }))
            }
            ActionButton(title: "Rücknahme bestätigen", confirm: true) {
              let outcomes: [Fields] = returnDefects.map { d in
                d.identity.merging(["fixed": fixed[d.id] ?? false, "note": notes[d.id] ?? ""]) {
                  $1
                }
              }
              try await store.action(
                "/api/workshop/action",
                record.identity.merging(["action": "return", "outcomes": outcomes]) { $1 })
              dismiss()
            }
          }
        }
        if !record.text("sync_error").isEmpty {
          Text(record.text("sync_error"))
          visitAction("Kalenderabgleich wiederholen", "sync")
        }
        ContentCard(title: "Termin verwalten", symbol: "slider.horizontal.3") {
          if record.text("status") == "Geplant" {
            visitAction("Termin absagen", "cancel")
          }
          visitAction("Werkstatttermin löschen", "delete")
        }
      }
      }
      .padding(20)
      .buttonStyle(.bordered)
    }.background(FleetTheme.canvas).navigationBarTitleDisplayMode(.inline).navigationTitle(record.id.isEmpty ? "Werkstatt planen" : "Werkstatttermin")
      .onChange(of: vehicle) { _, _ in defects = [] }
      .onChange(of: start) { old, new in
        // Keep the planned return after the drop-off when the start moves.
        if allDay {
          if fleetCalendar.startOfDay(for: end) < fleetCalendar.startOfDay(for: new) { end = new }
        } else if end <= new {
          end = new.addingTimeInterval(max(end.timeIntervalSince(old), 3600))
        }
      }
  }
  private var returnDefects: [Record] {
    store.data.rows("defects").filter { defects.contains($0.id) && openDefect($0) }
  }
  private func visitAction(_ label: String, _ command: String) -> some View {
    ActionButton(
      title: label, role: ["delete", "cancel"].contains(command) ? .destructive : nil, confirm: true
    ) {
      try await store.action(
        "/api/workshop/action", record.identity.merging(["action": command]) { $1 })
      dismiss()
    }
  }
}
