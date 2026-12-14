import SwiftUI

@main
struct FuhrparkApp: App {
  @UIApplicationDelegateAdaptor(NotificationDelegate.self) private var notificationDelegate
  @State private var store = FleetStore()
  var body: some Scene {
    WindowGroup {
      #if targetEnvironment(simulator)
      if ProcessInfo.processInfo.environment["XCTestConfigurationFilePath"] != nil || ProcessInfo.processInfo.environment["FUHRPARK_TEST_HOST"] == "1" {
        Color.clear
      } else if MobileFixture.active != nil {
        MobileAcceptanceRoot()
      } else if let fixture = CalendarFixture.active {
        CalendarFixtureRoot(fixture: fixture)
      } else {
        applicationContent
      }
      #else
      applicationContent
      #endif
    }
  }

  private var applicationContent: some View {
      AppEntry().environment(store)
        .fleetKeyboard()
        .task(id: FleetNotifications.shared.deviceToken) {
          await FleetNotifications.shared.synchronize(store)
        }
        .environment(\.locale, Locale(identifier: "de_DE"))
        .environment(\.timeZone, berlinZone)
  }
}

/// Funktionen, die vorerst ausgeblendet sind. Der Code bleibt erhalten.
enum FleetFeatures {
  /// Fahrzeugübergabe (Kenntnisnahme am Fahrzeug) – vorerst aus.
  static let handover = false
}

/// Mit der Rolle Einsicht sind ändernde Aktionen gesperrt.
extension EnvironmentValues {
  @Entry var fleetReadOnly = false
}
struct ActionButton: View {
  let title: String
  var role: ButtonRole? = nil
  var confirm = false
  var prominent = false
  var compact = false
  /// Auch mit der Rolle Einsicht nutzbar, etwa Abmelden oder Neuladen.
  var readOnlyAllowed = false
  @Environment(\.fleetReadOnly) private var fleetReadOnly
  private var isCompact: Bool { compact }
  let perform: () async throws -> Void
  @State private var working = false
  @State private var confirmation = false
  @State private var error: String?
  var body: some View {
    Button(role: role) {
      if confirm { confirmation = true } else { run() }
    } label: {
      HStack {
        Text(title).fontWeight(.semibold)
        if working { ProgressView() }
      }
      .frame(minHeight: 28)
      .frame(maxWidth: isCompact ? nil : .infinity)
    }
    .buttonStyle(FleetActionStyle(prominent: prominent, compact: isCompact))
    .disabled(working || (fleetReadOnly && !readOnlyAllowed))
    .confirmationDialog(title + "?", isPresented: $confirmation, titleVisibility: .visible) {
      Button(title, role: role) { run() }
      Button("Abbrechen", role: .cancel) {}
    }
    .alert(
      "Vorgang fehlgeschlagen",
      isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })
    ) {
      Button("OK") {}
    } message: {
      Text(error ?? "")
    }
  }
  private func run() {
    guard !working else { return }
    working = true
    Task {
      defer { working = false }
      do { try await perform() } catch is CancellationError {} catch {
        self.error = error.localizedDescription
      }
    }
  }
}
struct Root: View {
  @State private var selectedTab = 0
  @State private var notificationVehicle: Record?
  var changeArea: (() -> Void)? = nil
  @Environment(FleetStore.self) private var store
  @Environment(\.scenePhase) private var phase
  var body: some View {
    Group {
      // AppEntry shows the sign-in screen, so Root only appears with an active session.
      if store.data.fields.isEmpty {
        NavigationStack {
        LoadingScreen()
          .safeAreaInset(edge: .top) {
            if let changeArea {
              Button("Arbeitsbereich wechseln", systemImage: "arrow.left", action: changeArea)
                .font(.subheadline).padding(12)
            }
          }
          .safeAreaInset(edge: .bottom) {
            if store.notice != nil {
              NavigationLink("Einstellungen") { SettingsPage(mail: false, accountOnly: true) }
                .padding(20)
            }
          }
        }
      } else {
        TabView(selection: $selectedTab) {
          NavigationStack {
            Vehicles(board: true)
          }.tabItem {
            Label("Fahrzeugtafel", systemImage: "car.2")
          }.tag(0)
          NavigationStack { Requests() }.tabItem { Label("Anfragen", systemImage: "tray.full") }.tag(1)
            .badge(openRequestCount)
          NavigationStack { Agenda() }.tabItem { Label("Plan", systemImage: "calendar") }.tag(2)
          NavigationStack { More(changeArea: changeArea) }.tabItem { Label("Mehr", systemImage: "ellipsis.circle") }.tag(3)
            .badge(store.unseenDefectCount + checklistBadge)
        }
        .task(id: FleetNotifications.shared.destination?.id) {
          guard let destination = FleetNotifications.shared.destination else { return }
          await load()
          guard store.signedIn, !Task.isCancelled else { return }
          if destination.kind == "request" {
            selectedTab = 1
          } else {
            selectedTab = 0
            notificationVehicle = store.data.rows("vehicles").first { $0.id == destination.vehicleID }
          }
          FleetNotifications.shared.destination = nil
        }
        .sheet(item: $notificationVehicle) { vehicle in
          NavigationStack {
            VehicleDetail(carID: vehicle.id)
              .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                  Button("Fertig") { notificationVehicle = nil }
                }
              }
          }
        }
      }
    }
    .task(id: store.signedIn) { if store.signedIn { await load() } }
    .onChange(of: phase) { _, value in
      if value == .active && store.signedIn && !store.data.fields.isEmpty { Task { await load() } }
    }
    .environment(\.fleetReadOnly, store.access?.canEditFleet == false)
    .tint(FleetTheme.accent)
  }
  private func load() async {
    do { try await store.refresh() } catch { store.report(error) }
    await store.refreshChecklistAttention()
  }
  /// Checklisten zählen nur für Rollen, die auffüllen oder erledigen können.
  private var checklistBadge: Int { store.access?.canEditFleet == false ? 0 : store.checklistAttention }
  /// Zähler an den Tabs: nur für Rollen, die etwas entscheiden können.
  private var openRequestCount: Int {
    guard store.access?.canEditFleet != false else { return 0 }
    // Gleiche Zählung wie „Offene Anfragen“ auf der Fahrzeugtafel.
    return store.data.rows("requests").filter { $0.text("status") == "Offen" }.count
  }
}

struct More: View {
    var changeArea: (() -> Void)? = nil
    @Environment(FleetStore.self) private var store
    private var settingsAllowed: Bool { store.access?.canManageSettings ?? false }
    /// Gleiche Zahl wie der Zähler am Tab „Mehr“: hier liegt sie.
    private var newDefects: Int { store.unseenDefectCount }
    private var checklistBadge: Int { store.access?.canEditFleet == false ? 0 : store.checklistAttention }
    private var checklistDetail: String { checklistBadge > 0 ? "\(checklistBadge) offen" : "Auffüllen und Fälligkeit" }
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if let changeArea {
                    Button(action: changeArea) {
                        Label("Arbeitsbereich wechseln", systemImage: "arrow.left.arrow.right")
                    }
                    .buttonStyle(FleetActionStyle())
                }
                NavigationLink { ReportCenter() } label: {
                    ContentCard { MenuRow(title: "Mangel melden / QR scannen", detail: "Geschützte Entwürfe und Versand", symbol: "qrcode.viewfinder") }
                }
                SectionHeading(title: "Betrieb", detail: "Deine Arbeitsbereiche")
                LazyVGrid(columns: [GridItem(.adaptive(minimum: dynamicTypeSize.isAccessibilitySize ? 300 : 150))], spacing: 14) {
                    if store.access?.canEditFleet != false {
                        NavigationLink { TaskList() } label: {
                            NavigationTile(title: "Aufgaben", detail: "Prüfen und erledigen", symbol: "checklist")
                        }
                    }
                    NavigationLink { Maintenance() } label: {
                        NavigationTile(title: "Instandhaltung", detail: newDefects > 0 ? "\(newDefects) neue Meldung\(newDefects == 1 ? "" : "en")" : "Mängel und Werkstatt", symbol: "wrench.and.screwdriver", color: FleetTheme.amber, badge: newDefects)
                    }
                    NavigationLink { Vehicles(board: false) } label: {
                        NavigationTile(title: "Fahrzeuge", detail: "Stammdaten und Akten", symbol: "car.2.fill")
                    }
                    NavigationLink { ChecklistOverview() } label: {
                        NavigationTile(title: "Checklisten", detail: checklistDetail, symbol: "checklist.checked", color: FleetTheme.green, badge: checklistBadge)
                    }
                }
                if settingsAllowed {
                    // Selten genutzte Verwaltungsseiten als ruhige Liste statt großer Kacheln.
                    SectionHeading(title: "Verwaltung")
                    MenuList {
                        NavigationLink { UserList() } label: {
                            MenuListRow(title: "Benutzer", detail: "Personen und Rollen", symbol: "person.2")
                        }
                        MenuDivider()
                        NavigationLink { SettingsPage(mail: true) } label: {
                            MenuListRow(title: "E-Mail", detail: "Versand und Mitteilungen", symbol: "envelope", color: FleetTheme.green)
                        }
                        MenuDivider()
                        NavigationLink { AuditLog() } label: {
                            MenuListRow(title: "Protokoll", detail: "Wer hat was geändert", symbol: "clock.arrow.circlepath")
                        }
                        MenuDivider()
                        NavigationLink { SettingsPage(mail: false) } label: {
                            MenuListRow(title: "Einstellungen", detail: "Kalender und Verbindungen", symbol: "slider.horizontal.3")
                        }
                    }
                }
                SectionHeading(title: "Für dich")
                MenuList {
                    NavigationLink { NotificationSettings() } label: {
                        MenuListRow(title: "Benachrichtigungen",
                                    detail: store.access?.canEditFleet == false ? "Anfragen, Mängel, Sperren und TÜV" : "Anfragen, Mängel, Material und TÜV",
                                    symbol: "bell.badge")
                    }
                    MenuDivider()
                    NavigationLink { SettingsPage(mail: false, accountOnly: true) } label: {
                        MenuListRow(title: "Konto", detail: "Rolle: " + (store.access?.fleetRoleTitle ?? "") + " · Abmelden",
                                    symbol: "person.crop.circle")
                    }
                }
            }.padding(20).buttonStyle(.plain)
        }.background(FleetTheme.canvas).navigationTitle("Mehr")
    }
}
/// Feine Trennlinie zwischen zwei Zeilen einer MenuList.
struct MenuDivider: View {
    var body: some View { Divider().padding(.leading, 46) }
}
/// Mehrere Menüzeilen in einer Karte, getrennt durch MenuDivider.
struct MenuList<Content: View>: View {
    @ViewBuilder let content: Content
    var body: some View {
        VStack(spacing: 0) { content }
        .padding(.horizontal, 16).padding(.vertical, 4)
        .background(FleetTheme.surface, in: RoundedRectangle(cornerRadius: 20))
        .overlay { RoundedRectangle(cornerRadius: 20).strokeBorder(Color.primary.opacity(0.06), lineWidth: 1) }
    }
}
struct MenuListRow: View {
    let title: String
    let detail: String
    let symbol: String
    var color: Color = FleetTheme.accent
    var body: some View {
        HStack(spacing: 14) {
            MenuRow(title: title, detail: detail, symbol: symbol, color: color)
            Spacer(minLength: 0)
            Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary)
                .accessibilityHidden(true)
        }
        .padding(.vertical, 6)
        .contentShape(Rectangle())
    }
}
struct RowTitle: View {
  let title: String
  let detail: String
  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      Text(title).font(.headline)
      if !detail.isEmpty { Text(detail).font(.subheadline).foregroundStyle(.secondary) }
    }.padding(.vertical, 7)
  }
}
struct StringPicker: View {
    let title: String
    @Binding var value: String
    let options: [String]
    var body: some View {
        FleetSelection(title: title, selection: $value,
                       choices: options.map { SelectionChoice(id: $0, title: $0.isEmpty ? "Alle / keine Auswahl" : $0) })
    }
}
struct AssetPicker: View {
    var title = "Fahrzeug"
    @Binding var value: String
    let options: [Record]
    var body: some View {
        FleetSelection(title: title, selection: $value,
                       choices: [SelectionChoice(id: "", title: "Bitte wählen")]
                         + options.map { SelectionChoice(id: $0.id, title: $0.text("name")) })
    }
}
struct Vehicles: View {
    @Environment(FleetStore.self) private var store
    let board: Bool
    @Environment(\.fleetReadOnly) private var readOnly
    @State private var query = ""
    @State private var type = ""
    @State private var replacementCount = 0
    /// Ändert sich, sobald Buchungen, Werkstatttermine oder Mängel sich ändern; dann neu prüfen.
    private var replacementInputs: String {
        ["requests", "visits", "defects", "vehicles"].map { table in
            store.data.rows(table).map { $0.id + $0.text("status") + $0.text("version") }.joined()
        }.joined(separator: "|")
    }
    private func loadReplacements() async {
        guard board, let result = try? await store.result("/api/replacement-alerts") as? Fields else { return }
        replacementCount = Record(result).rows("alerts").count
    }
    var body: some View {
        let vehicles = store.data.rows("vehicles")
        let visible = vehicles.filter {
            (type.isEmpty || $0.text("type") == type)
                && (query.isEmpty || ($0.text("name") + " " + $0.text("licensePlate")).localizedCaseInsensitiveContains(query))
        }
        let due = vehicles.filter { car in
            guard let deadline = parseDate(car.text("inspectionDate")),
                  let reminder = fleetCalendar.date(byAdding: .month, value: -1, to: deadline) else { return false }
            return reminder <= Date()
        }
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 16) {
                if board {
                    if readOnly { ReadOnlyNotice() }
                    FleetOverview(vehicles: vehicles, data: store.data)
                    if !readOnly { NavigationLink { BookingEditor() } label: { BookingShortcut() } }
                    // Nur sichtbar, wenn eine Buchung wegen eines Ausfalls wirklich Ersatz braucht.
                    if replacementCount > 0 {
                        NavigationLink { ReplacementList() } label: {
                            HStack(spacing: 12) {
                                FleetIcon(symbol: "arrow.triangle.2.circlepath", color: FleetTheme.amber)
                                VStack(alignment: .leading, spacing: 3) {
                                    Text("Ersatzfahrzeug nötig").font(.headline)
                                    Text(replacementCount == 1 ? "1 Buchung ist von einem Ausfall betroffen"
                                                               : "\(replacementCount) Buchungen sind von einem Ausfall betroffen")
                                        .font(.subheadline).foregroundStyle(.secondary)
                                        .fixedSize(horizontal: false, vertical: true)
                                }
                                Spacer(minLength: 0)
                                Image(systemName: "chevron.right").font(.caption.weight(.bold)).foregroundStyle(.tertiary)
                            }
                            .padding(16)
                            .background(FleetTheme.amber.opacity(0.12), in: RoundedRectangle(cornerRadius: 18))
                            .overlay(RoundedRectangle(cornerRadius: 18).strokeBorder(FleetTheme.amber.opacity(0.35)))
                        }
                    }
                    if !due.isEmpty {
                        ContentCard(title: "TÜV im Blick", symbol: "exclamationmark.shield") {
                            ForEach(due) { car in
                                NavigationLink { VehicleDetail(carID: car.id) } label: {
                                    RowTitle(title: car.text("name"), detail: "Fällig am " + readable(car.text("inspectionDate")))
                                }
                            }
                        }
                    }
                }
                SectionHeading(title: "Fahrzeuge", detail: "\(visible.count) angezeigt")
                FilterChips(options: [""] + fleetTypes, selection: $type)
                if visible.isEmpty {
                    ContentUnavailableView("Keine Fahrzeuge", systemImage: "car.side",
                        description: Text(vehicles.isEmpty
                            ? "Im Fuhrpark ist noch kein Fahrzeug angelegt."
                            : "Passe die Suche oder den Fahrzeugtyp an."))
                }
                ForEach(visible) { car in
                    NavigationLink { VehicleDetail(carID: car.id) } label: {
                        ContentCard { VehicleSummary(car: car, data: store.data, showSchedule: board) }
                    }
                }
            }.padding(20).buttonStyle(.plain)
                .fleetListMotion(visible.map(\.id))
        }
        .background(FleetTheme.canvas)
        .navigationTitle(board ? "Fuhrpark" : "Fahrzeuge")
        .task(id: replacementInputs) { await loadReplacements() }
        .searchable(text: $query, prompt: "Funkrufname oder Kennzeichen")
        .toolbar {
            // The board already shows the large booking card, so only the list gets a toolbar action.
            if !board && !readOnly {
                ToolbarItem(placement: .topBarTrailing) {
                    NavigationLink { VehicleEditor(car: Record()) } label: {
                        Label("Fahrzeug anlegen", systemImage: "plus")
                    }
                }
            }
        }
        .refreshable {
            do { try await store.refresh() } catch { store.report(error) }
        }
        .safeAreaInset(edge: .bottom) {
            if let notice = store.notice {
                Label(notice, systemImage: "exclamationmark.circle")
                    .font(.footnote).padding(12).frame(maxWidth: .infinity).background(.regularMaterial)
            }
        }
    }
}
func bookings(_ car: Record, _ data: Record) -> [Record] {
  data.rows("requests").filter {
    $0.text("status") == "Freigegeben"
      && ($0.text("vehicleId") == car.id || $0.text("towVehicleId") == car.id
        || ($0.text("vehicleId").isEmpty && $0.text("vehicle") == car.text("name")))
  }.sorted { $0.text("start") < $1.text("start") }
}
func readiness(_ car: Record, _ data: Record) -> String {
  if car.flag("materialBlocked") { return "Nicht einsatzklar · Material" }
  if car.flag("defectBlocked") { return "Mängelsperre" }
  let now = timestamp(Date())
  if car.flag("workshop")
    || data.rows("visits").contains(where: { v in
      v.text("vehicle_id") == car.id
        && (v.text("status") == "In der Werkstatt"
          || (v.text("status") == "Geplant" && v.text("start") <= now
            && (v.text("finish").isEmpty || v.text("finish") > now)))
    })
  {
    return "Werkstatt"
  }
  let open = data.rows("defects").filter { $0.text("vehicleId") == car.id && openDefect($0) }
  if open.contains(where: {
    ["Unsicher", "Nein"].contains($0.text("reviewedAssessment", $0.text("assessment")))
  }) {
    return "Einsatzfähigkeit prüfen"
  }
  if open.contains(where: { $0.text("reviewedAssessment", $0.text("assessment")) == "Bedingt" }) {
    return "Bedingt einsetzbar"
  }
  return "Einsatzbereit"
}
struct VehicleDetail: View {
  @Environment(FleetStore.self) var store
  @Environment(\.dismiss) private var dismiss
  let carID: String
  @Environment(\.fleetReadOnly) private var readOnly
  private var exists: Bool { store.data.rows("vehicles").contains { $0.id == carID } }
  var body: some View {
    content
      // Leave the record (and any editor above it) once the vehicle is gone, e.g. after deleting it.
      .onChange(of: exists) { _, exists in if !exists { dismiss() } }
  }
  @ViewBuilder private var content: some View {
    if let car = store.data.rows("vehicles").first(where: { $0.id == carID }) {
      ScrollView {
      VStack(alignment: .leading, spacing: 18) {
        ContentCard {
          VehicleSummary(car: car, data: store.data)
        }
        ContentCard(title: "Fahrzeugakte", symbol: "doc.text") {
          LabeledContent("Status", value: readiness(car, store.data))
          LabeledContent("Kennzeichen", value: car.text("licensePlate", "–"))
          LabeledContent("TÜV", value: readable(car.text("inspectionDate", "–")))
          Divider()
          if !readOnly {
            NavigationLink { VehicleEditor(car: car) } label: {
              DetailLinkRow(title: "Stammdaten bearbeiten", symbol: "pencil")
            }
          }
          NavigationLink { VehicleCard(car: car) } label: {
            DetailLinkRow(title: "QR-Meldekarte", symbol: "qrcode")
          }
          NavigationLink { ReportCenter(initialVehicle: car.id) } label: {
            DetailLinkRow(title: "Mangel erfassen", symbol: "exclamationmark.bubble")
          }
          if FleetFeatures.handover {
            NavigationLink { VehicleHandover(vehicleID: car.id) } label: {
              DetailLinkRow(title: "Fahrzeugübergabe", symbol: "checklist")
            }
          }
        }
        ContentCard(title: "Mängelverlauf", symbol: "exclamationmark.bubble") {
          if !store.data.rows("defects").contains(where: { $0.text("vehicleId") == carID }) {
            EmptyRow(title: "Keine Mängel hinterlegt", symbol: "checkmark.shield")
          }
          ForEach(store.data.rows("defects").filter { $0.text("vehicleId") == carID }) {
            DefectLink(record: $0)
          }
        }
        ContentCard(title: "Werkstatt", symbol: "wrench.and.screwdriver") {
          if !store.data.rows("visits").contains(where: { $0.text("vehicle_id") == carID }) {
            EmptyRow(title: "Keine Werkstatttermine", symbol: "wrench.and.screwdriver")
          }
          ForEach(store.data.rows("visits").filter { $0.text("vehicle_id") == carID }) {
            VisitLink(record: $0)
          }
        }
        ContentCard(title: "Buchungen", symbol: "calendar") {
          if bookings(car, store.data).isEmpty {
            EmptyRow(title: "Keine Buchungen hinterlegt", symbol: "calendar")
          }
          ForEach(bookings(car, store.data)) { RequestLink(record: $0) }
        }
        }.padding(20).buttonStyle(.plain)
    }.background(FleetTheme.canvas).navigationTitle(car.text("name"))
    } else {
      ContentUnavailableView("Fahrzeug entfernt", systemImage: "car")
    }
  }
}
/// A tappable row inside a card: accent icon, title and chevron, so it reads as navigation.
private struct DetailLinkRow: View {
  let title: String
  let symbol: String
  var body: some View {
    HStack(spacing: 12) {
      Image(systemName: symbol).foregroundStyle(FleetTheme.accent).frame(width: 24)
        .accessibilityHidden(true)
      Text(title).foregroundStyle(.primary)
      Spacer(minLength: 0)
      Image(systemName: "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(.tertiary)
        .accessibilityHidden(true)
    }
    .font(.body.weight(.medium))
    .padding(.vertical, 4)
    .contentShape(Rectangle())
  }
}
struct VehicleEditor: View {
  @Environment(FleetStore.self) var store
  @Environment(\.dismiss) var dismiss
  let car: Record
  @State var name: String
  @State var plate: String
  @State var type: String
  @State var inspection: Date
  @State var hasInspection: Bool
  @State var workshop: Bool
  @State var tow: Set<String>
  init(car: Record) {
    self.car = car
    _name = State(initialValue: car.text("name"))
    _plate = State(initialValue: car.text("licensePlate"))
    _type = State(initialValue: car.text("type", "KTW"))
    _inspection = State(initialValue: parseDate(car.text("inspectionDate")) ?? Date())
    _hasInspection = State(initialValue: !car.text("inspectionDate").isEmpty)
    _workshop = State(initialValue: car.flag("workshop"))
    _tow = State(initialValue: Set(car.fields["towIds"] as? [String] ?? []))
  }
  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 18) {
      ContentCard(title: "Fahrzeug", symbol: "car.side") {
        FleetTextField(title: "Funkrufname", text: $name).autocorrectionDisabled()
        FleetTextField(title: "Kennzeichen", text: $plate)
          .textInputAutocapitalization(.characters).autocorrectionDisabled()
        StringPicker(title: "Fahrzeugtyp", value: $type, options: fleetTypes)
      }
      ContentCard(title: "Betriebsstatus", symbol: "lock") {
        Toggle("Werkstattsperre", isOn: $workshop)
      }
      ContentCard(title: "Hauptuntersuchung", symbol: "checkmark.shield") {
        Toggle("TÜV hinterlegen", isOn: $hasInspection)
        if hasInspection {
          DatePicker("Nächster TÜV", selection: $inspection, displayedComponents: .date)
        }
      }
      if type == "Anhänger" {
        ContentCard(title: "Zugfahrzeuge", symbol: "link") {
          ForEach(
            store.data.rows("vehicles").filter { $0.text("type") != "Anhänger" && $0.id != car.id }
          ) { v in Toggle(v.text("name"), isOn: membership($tow, v.id)) }
        }
      }
      ActionButton(title: "Speichern") {
        var input: Fields = [
          "name": name, "licensePlate": plate, "type": type,
          "inspectionDate": hasInspection ? timestamp(inspection, day: true) : "",
          "workshop": workshop ? "1" : "0", "towIds": Array(tow),
        ]
        if !car.id.isEmpty { input["id"] = car.id }
        try await store.action("/api/vehicles", input)
        dismiss()
      }.disabled(name.isEmpty)
      if !car.id.isEmpty {
        ActionButton(title: "Fahrzeug löschen", role: .destructive, confirm: true) {
          // VehicleDetail below closes itself once the vehicle is gone; this editor closes on its own.
          try await store.action("/api/vehicles/delete", ["id": car.id])
          dismiss()
        }
      }
      }.padding(20).buttonStyle(.plain)
    }.background(FleetTheme.canvas).navigationTitle(car.id.isEmpty ? "Fahrzeug anlegen" : "Stammdaten")
  }
}
func membership(_ binding: Binding<Set<String>>, _ key: String) -> Binding<Bool> {
  Binding(
    get: { binding.wrappedValue.contains(key) },
    set: { if $0 { binding.wrappedValue.insert(key) } else { binding.wrappedValue.remove(key) } })
}
