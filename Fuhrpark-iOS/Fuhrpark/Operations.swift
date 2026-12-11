import CoreImage.CIFilterBuiltins
import SwiftUI
import UniformTypeIdentifiers

struct ReplacementList: View {
  @Environment(FleetStore.self) var store
  @State private var rows = [Record]()
  @State private var message = ""
  @State private var loading = true
  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 18) {
      if loading {
        ProgressView("Buchungen werden geprüft …")
          .frame(maxWidth: .infinity).padding(.vertical, 60)
      } else if !message.isEmpty {
        ContentCard {
          ContentUnavailableView("Prüfung nicht möglich", systemImage: "wifi.exclamationmark",
            description: Text(message))
          Button("Erneut versuchen") { Task { await load() } }
            .buttonStyle(FleetActionStyle())
        }
      } else if rows.isEmpty {
        ContentCard {
          VStack(spacing: 18) {
            Image(systemName: "checkmark.shield.fill")
              .font(.system(size: 44)).foregroundStyle(FleetTheme.green)
            Text("Kein Ersatz nötig").font(.title2.bold())
            Text("Aktuell sind keine Buchungen von einem Fahrzeugausfall betroffen.")
              .font(.subheadline).foregroundStyle(.secondary).multilineTextAlignment(.center)
            Label("Zum Aktualisieren nach unten ziehen", systemImage: "arrow.down")
              .font(.caption).foregroundStyle(.secondary)
          }.frame(maxWidth: .infinity).padding(.vertical, 30)
        }
      }
      ForEach(Array(rows.enumerated()), id: \.offset) { _, r in
        ContentCard(title: r.text("vehicle"), symbol: "car.side") {
          RowTitle(
            title: r.text("title"), detail: readable(r.text("start")) + " · " + r.text("reason"))
          let names = r.fields["alternatives"] as? [String] ?? []
          Text(names.isEmpty ? "Kein Ersatzvorschlag verfügbar." : names.joined(separator: ", "))
          if let request = store.data.rows("requests").first(where: { $0.id == r.text("requestId") }
          ) {
            RequestLink(record: request)
          }
        }
      }
      }.padding(20).buttonStyle(.plain)
    }.frame(maxWidth: .infinity, maxHeight: .infinity).background(FleetTheme.canvas.ignoresSafeArea()).navigationTitle("Ersatzfahrzeuge").task { await load() }.refreshable { await load() }
  }
  func load() async {
    loading = true
    defer { loading = false }
    do {
      let r = Record(try await store.result("/api/replacement-alerts") as? Fields ?? [:])
      rows = r.rows("alerts")
      message = r.text("error")
    } catch { message = error.localizedDescription }
  }
}
private struct FleetTask: Identifiable {
  let source: Record, action: String, label: String, reference: String, revision: String, group: Int
  var id: String { [reference, action, label].joined(separator: "/") }
}
struct TaskList: View {
  @Environment(FleetStore.self) var store
  private var tasks: [FleetTask] {
    let data = store.data
    let now = timestamp(Date())
    var result = [FleetTask]()
    let pending = data.rows("requests").filter {
      $0.text("status") == "Offen" || !$0.object("proposal").fields.isEmpty
    }
    for (id, rows) in Dictionary(
      grouping: pending, by: { $0.text("requestGroup").isEmpty ? $0.id : $0.text("requestGroup") })
    {
      let r = rows[0]
      let summary = RequestSummary(data.rows("requests").filter {
        ($0.text("requestGroup").isEmpty ? $0.id : $0.text("requestGroup")) == id
      })
      let change = rows.contains { !$0.object("proposal").fields.isEmpty }
      let label =
        change
        ? "Änderung prüfen"
        : summary.appointmentCount > 1
          ? "Sammelanfrage prüfen" : r.text("requestedType", r.text("vehicle")) + "-Anfrage prüfen"
      result.append(
        FleetTask(
          source: r, action: "group", label: label, reference: id,
          revision: "\(rows.count)-\(rows.reduce(0){$0+$1.number("version")})", group: 0))
    }
    let visits = data.rows("visits").filter(activeVisit)
    for d in data.rows("defects").filter(openDefect) {
      func add(_ a: String, _ l: String, _ g: Int) {
        result.append(
          FleetTask(
            source: d, action: a, label: l, reference: d.id, revision: String(d.number("version")),
            group: g))
      }
      if d.text("reviewedAssessment").isEmpty && d.text("assessment") != "Ja" {
        add("defect", "Einsatzfähigkeit beurteilen", 0)
      }
      if d.text("workshopDecision") != "waived"
        && !visits.contains(where: { $0.rows("defects").contains(where: { $0.id == d.id }) })
      {
        if d.flag("workshopRequired") {
          add("plan", "Werkstatttermin vereinbaren", 1)
        } else {
          add("defect", "Werkstattbedarf klären", 0)
        }
      }
    }
    for w in visits {
      let inside = w.text("status") == "In der Werkstatt"
      let due =
        inside ? !w.text("finish").isEmpty && w.text("finish") <= now : w.text("start") <= now
      let label =
        inside
        ? (due ? "Rücknahme bestätigen" : "Rückmeldung der Werkstatt")
        : (due ? "Fahrzeugabgabe prüfen" : "Werkstatttermin vereinbart")
      result.append(
        FleetTask(
          source: w, action: inside ? "return" : "visit", label: label, reference: w.id,
          revision: String(w.number("version")), group: due ? 0 : 2))
    }
    return result.sorted { $0.source.text("start") < $1.source.text("start") }
  }
  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 18) {
      let list = tasks
      let groups = [
        "Entscheidung nötig", "Termin vereinbaren", "Rückmeldung ausstehend", "Abgehakt",
      ]
      ForEach(groups.indices, id: \.self) { g in
        let rows = list.filter { (checked($0) ? 3 : $0.group) == g }
        if !rows.isEmpty {
          ContentCard(title: groups[g], symbol: "checklist") {
            ForEach(rows) { item in
              HStack(spacing: 6) {
                let done = checked(item)
                TaskCheckButton(done: done) {
                  try await store.action(
                    "/api/task-check",
                    ["key": item.id, "revision": item.revision, "checked": !done])
                  try await store.refresh()
                }
                NavigationLink {
                  destination(item)
                } label: {
                  RowTitle(
                    title: item.label,
                    detail: item.source.text("callsign", item.source.text("purpose")))
                }
              }
            }
          }
        }
      }
      if list.isEmpty {
        ContentUnavailableView("Alles erledigt", systemImage: "checkmark.circle",
          description: Text("Aktuell sind keine Aufgaben offen."))
      }
      }.padding(20).buttonStyle(.plain)
    }.background(FleetTheme.canvas).navigationTitle("Aufgaben")
  }
  private func checked(_ t: FleetTask) -> Bool {
    store.data.rows("checkmarks").contains {
      $0.text("task_key") == t.id && $0.text("revision") == t.revision
    }
  }
  @ViewBuilder private func destination(_ t: FleetTask) -> some View {
    switch t.action {
    case "group":
      if t.source.text("requestGroup").isEmpty {
        BookingEditor(record: t.source)
      } else {
        List {
          ForEach(store.data.rows("requests").filter { $0.text("requestGroup") == t.reference }) {
            RequestLink(record: $0)
          }
        }.fleetScreen().navigationTitle(RequestSummary(store.data.rows("requests").filter { $0.text("requestGroup") == t.reference }).title)
      }
    case "defect": DefectEditor(record: t.source)
    case "plan":
      VisitEditor(record: Record(), vehicle: t.source.text("vehicleId"), defect: t.source.id)
    default: VisitEditor(record: t.source)
    }
  }
}
private struct TaskCheckButton: View {
  let done: Bool
  let toggle: () async throws -> Void
  @State private var working = false
  @State private var error: String?
  var body: some View {
    Button {
      guard !working else { return }
      working = true
      Task {
        defer { working = false }
        do { try await toggle() } catch is CancellationError {} catch {
          self.error = error.localizedDescription
        }
      }
    } label: {
      Group {
        if working {
          ProgressView()
        } else {
          Image(systemName: done ? "checkmark.circle.fill" : "circle")
            .font(.title2)
            .foregroundStyle(done ? FleetTheme.green : Color.secondary)
            .contentTransition(.symbolEffect(.replace))
        }
      }
      .frame(width: 44, height: 44)
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .disabled(working)
    .accessibilityLabel(done ? "Wieder öffnen" : "Abhaken")
    .alert(
      "Vorgang fehlgeschlagen",
      isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })
    ) {
      Button("OK") {}
    } message: {
      Text(error ?? "")
    }
  }
}
struct VehicleCard: View {
  let car: Record
  private var code: UIImage? {
    let url = URL(string: FleetStore.origin + "/maengelmeldung")!.appending(queryItems: [
      URLQueryItem(name: "fahrzeug", value: car.id)
    ])
    let qr = CIFilter.qrCodeGenerator()
    qr.message = Data(url.absoluteString.utf8)
    qr.correctionLevel = "M"
    guard let output = qr.outputImage?.transformed(by: CGAffineTransform(scaleX: 8, y: 8)),
      let cg = CIContext().createCGImage(output, from: output.extent)
    else { return nil }
    return UIImage(cgImage: cg)
  }
    var body: some View {
        ScrollView {
            VStack(spacing: 20) {
                ContentCard {
                    HStack(spacing: 12) {
                        FleetIcon(symbol: "qrcode", color: FleetTheme.accent)
                        VStack(alignment: .leading, spacing: 4) {
                            Text(FleetStore.organisationLabel)
                                .font(.caption).foregroundStyle(.secondary)
                            Text(car.text("name")).font(.title2.bold())
                        }
                        Spacer(minLength: 0)
                    }
                    if let code {
                        Image(uiImage: code)
                            .interpolation(.none)
                            .resizable()
                            .scaledToFit()
                            .frame(maxWidth: 250)
                            .padding(24)
                            .background(.white, in: RoundedRectangle(cornerRadius: 16))
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 8)
                            .accessibilityLabel("QR-Code zur Mängelmeldung")
                    } else {
                        ContentUnavailableView("QR-Code nicht verfügbar", systemImage: "qrcode")
                    }
                    VStack(spacing: 8) {
                        Text("Scannen. Mangel melden.").font(.headline)
                        Text("Die Kamera auf den QR-Code richten, um die Mängelmeldung für dieses Fahrzeug zu öffnen.")
                            .font(.subheadline).foregroundStyle(.secondary)
                    }
                    .multilineTextAlignment(.center)
                    .frame(maxWidth: .infinity)
                }
                if let code {
                    Button { printCard(code) } label: {
                        Label("Meldekarte drucken", systemImage: "printer")
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(FleetActionStyle(prominent: true))
                    Text("Zum Ausdrucken und Anbringen im Fahrzeug.")
                        .font(.caption).foregroundStyle(.secondary)
                }
            }
            .padding(20)
            .frame(maxWidth: 560)
            .frame(maxWidth: .infinity)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(FleetTheme.canvas.ignoresSafeArea())
        .navigationTitle("QR-Meldekarte")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func printCard(_ code: UIImage) {
        let printer = UIPrintInteractionController.shared
        let card = VStack {
            Text(car.text("name")).font(.title)
            Image(uiImage: code).interpolation(.none).resizable().frame(width: 250, height: 250)
                .padding(25)
            Text(FleetStore.organisationLabel + " · Mangel melden")
        }.padding(30).background(.white).foregroundStyle(.black)
        let renderer = ImageRenderer(content: card)
        renderer.scale = 3
        printer.printingItem = renderer.uiImage
        printer.present(animated: true)
    }
}

private struct CalendarFile: Transferable {
  let text: String
  static var transferRepresentation: some TransferRepresentation {
    DataRepresentation(exportedContentType: .calendarEvent) { value in Data(value.text.utf8) }
      .suggestedFileName("Fuhrpark.ics")
  }
}
struct CalendarExport: View {
  let record: Record
  private func escaped(_ s: String) -> String {
    s.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\r\n", with: "\n")
      .replacingOccurrences(of: "\n", with: "\\n").replacingOccurrences(of: ",", with: "\\,")
      .replacingOccurrences(of: ";", with: "\\;")
  }
  private func stamp(_ s: String) -> String {
    guard let date = parseDate(s) else { return "" }
    if record.flag("allDay") { return dateFormat("yyyyMMdd").string(from: date) }
    let f = dateFormat("yyyyMMdd'T'HHmmss'Z'")
    f.timeZone = TimeZone(secondsFromGMT: 0)
    return f.string(from: date)
  }
  var body: some View {
    let spec = record.flag("allDay") ? ";VALUE=DATE:" : ":"
    let now = dateFormat("yyyyMMdd'T'HHmmss'Z'")
    let _ = now.timeZone = TimeZone(secondsFromGMT: 0)
    let summary = record.text("vehicle") + " · " + record.text("purpose")
    let lines = [
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Fuhrpark Wuerzburg//DE", "BEGIN:VEVENT",
      "UID:" + record.id + "@fuhrpark", "DTSTAMP:" + now.string(from: Date()),
      "DTSTART" + spec + stamp(record.text("start")), "DTEND" + spec + stamp(record.text("end")),
      "SUMMARY:" + escaped(summary), "LOCATION:" + escaped(record.text("location")),
      "DESCRIPTION:" + escaped(record.text("notes")), "END:VEVENT", "END:VCALENDAR",
    ]
    ShareLink(
      item: CalendarFile(text: lines.joined(separator: "\r\n") + "\r\n"),
      preview: SharePreview(summary)
    ) { Label("Kalenderdatei teilen", systemImage: "square.and.arrow.up") }
    if let url = URL(string: record.text("googleUrl")), url.scheme == "https" {
      Link("In Google Kalender öffnen", destination: url)
    }
  }
}
