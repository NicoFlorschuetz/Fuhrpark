import SwiftUI
import PhotosUI

struct SessionGate: View {
    @Environment(FleetStore.self) private var store
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    Text("Kontozugang prüfen").font(.title.bold())
                    if store.checkingAccess { ProgressView() }
                    Text(store.accessError.isEmpty ? "Die erlaubten Bereiche werden beim Server geprüft." : store.accessError)
                    Button("Erneut prüfen") { Task { await store.validateAccess() } }
                    if store.access != nil {
                        NavigationLink("Lokale Mängelentwürfe") { ReportCenter() }
                    }
                    NavigationLink("Einstellungen") { SettingsPage(mail: false, accountOnly: true) }
                }.padding(24)
            }.background(FleetTheme.canvas)
        }
    }
}

struct ReportCenter: View {
    @Environment(FleetStore.self) private var store
    var initialArea = "fleet"
    var initialVehicle = ""
    @State private var vault: DraftVault?
    @State private var error = ""

    var body: some View {
        Group {
            if let vault, vault.accountID == store.access?.accountID {
                ReportDraftList(vault: vault, initialArea: initialArea, initialVehicle: initialVehicle)
            } else {
                VStack(spacing: 16) {
                    Text(error.isEmpty ? "Geschützte Entwürfe laden …" : error)
                    if !error.isEmpty { Button("Wiederholen") { open() } }
                }.padding()
            }
        }
        .navigationTitle("Mängel & Entwürfe")
        .task(id: store.access?.accountID) { open() }
    }

    private func open() {
        vault = nil
        guard let account = store.access?.accountID, store.signedIn else {
            error = "Bitte zuerst mit einem freigeschalteten Konto anmelden."
            return
        }
        do { vault = try DraftVault(accountID: account); error = "" }
        catch { self.error = error.localizedDescription }
    }
}

private struct ReportDraftList: View {
    @Environment(FleetStore.self) private var store
    let vault: DraftVault
    let initialArea: String
    let initialVehicle: String
    @State private var editing: ReportDraft?
    @State private var error = ""

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if store.access?.isLegacySession == true {
                    Text("Der Server verwendet noch die ältere Kontoprüfung. Diese Entwürfe sind nur innerhalb der aktuellen Anmeldung zugänglich. Nach Abmelden oder einer neuen Anmeldung werden sie nicht übernommen.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                Text("Entwürfe bleiben auf diesem iPhone und ändern keinen gemeinsamen Fahrzeugstatus.")
                    .font(.footnote).foregroundStyle(.secondary)
                Button("Mangel erfassen", systemImage: "plus.circle.fill") {
                    do {
                        var draft = ReportDraft(accountID: vault.accountID)
                        draft.area = initialArea
                        draft.vehicleID = initialVehicle
                        draft.vehicleName = vault.vehicles.first(where: { $0.id == initialVehicle })?.name ?? ""
                        try vault.save(draft)
                        editing = draft
                    } catch { self.error = error.localizedDescription }
                }.buttonStyle(FleetActionStyle(prominent: true))
                if !error.isEmpty { Text(error).foregroundStyle(FleetTheme.red) }
                ForEach(vault.drafts.sorted { $0.updatedAt > $1.updatedAt }) { draft in
                    Button { editing = draft } label: {
                        ContentCard {
                            Text(draft.status.rawValue).font(.caption.bold()).foregroundStyle(FleetTheme.accent)
                            Text(draft.vehicleName.isEmpty ? "Fahrzeug noch auswählen" : draft.vehicleName).font(.headline)
                            Text(draft.description.isEmpty ? "Noch keine Beschreibung" : draft.description).lineLimit(2)
                            Text(draft.updatedAt, format: .dateTime.day().month().hour().minute()).font(.caption)
                        }
                    }.buttonStyle(.plain)
                }
                if initialArea == "material" && store.rolesConfirmed {
                    NavigationLink("Weitere Beobachtung zu bekanntem Materialmangel") {
                        MaterialReportForm(saved: {})
                    }
                }
            }.padding(20)
        }
        .background(FleetTheme.canvas)
        .sheet(item: $editing) { draft in
            NavigationStack { ReportDraftEditor(vault: vault, draft: draft) }
        }
        .task {
            do {
                guard let rows = try await store.result("/api/defect-vehicles") as? [Fields],
                      store.access?.accountID == vault.accountID else { return }
                try vault.saveVehicles(rows.map(Record.init))
            } catch { /* Last verified vehicle list remains available for manual offline entry. */ }
        }
    }
}

struct ReportDraftEditor: View {
    @Environment(FleetStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    let vault: DraftVault
    @State private var draft: ReportDraft
    @State private var selection: PhotosPickerItem?
    @State private var camera = false
    @State private var scanner = false
    @State private var cameraDenied = false
    @State private var busy = false
    @State private var photoLoading = false
    @State private var error = ""
    @State private var savedLocally = true
    /// Aktive Checklisten des gewählten Fahrzeugs (z. B. nach dem QR-Scan).
    @State private var checks: [Record] = []
    @State private var checkKey = ""

    init(vault: DraftVault, draft: ReportDraft) {
        self.vault = vault
        _draft = State(initialValue: draft)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                Label(draft.status.rawValue, systemImage: draft.status == .reported ? "checkmark.circle" : "doc")
                if !draft.message.isEmpty { Text(draft.message).font(.footnote) }
                if !checks.isEmpty && draft.status != .reported {
                    ContentCard(title: "Fahrzeugcheck", symbol: "checklist.checked") {
                        Text("Für dieses Fahrzeug gibt es eine Checkliste. Fehlt etwas, landet es beim Check direkt bei Verwaltung und Materialwart.")
                            .font(.footnote).foregroundStyle(.secondary)
                        ForEach(checks) { template in
                            Button("Check starten: " + template.text("title"), systemImage: "checklist") {
                                if let url = checkURL(template.id) { openURL(url) }
                            }.buttonStyle(FleetActionStyle())
                        }
                    }
                }
                ContentCard(title: "Meldung", symbol: "exclamationmark.bubble") {
                    Button("Fahrzeug-QR scannen", systemImage: "qrcode.viewfinder") {
                        Task { if await ReportCameraPermission.available() { scanner = true } else { cameraDenied = true } }
                    }
                    AssetPicker(value: $draft.vehicleID, options: vault.vehicles.map(\.record))
                    if vault.vehicles.isEmpty {
                        Text("Die Fahrzeugliste muss einmal online geladen werden. Text und Foto kannst du bereits als Entwurf speichern.")
                            .font(.caption).foregroundStyle(.secondary)
                    }
                    Picker("Meldebereich", selection: $draft.area) {
                        Text("Fahrzeugmangel").tag("fleet")
                        Text("Materialmangel").tag("material")
                    }
                    if draft.area == "material" {
                        FleetTextField(title: "Material", text: $draft.item)
                        StringPicker(title: "Mangelart", value: $draft.issue, options: ["Defekt", "Fehlt", "Sonstiges"])
                    }
                    FleetTextField(title: "Beschreibung", text: $draft.description, multiline: true)
                    StringPicker(title: "Weiter einsetzbar?", value: $draft.assessment, options: ["Ja", "Bedingt", "Nein", "Unsicher"])
                    FleetTextField(title: "Kontakt (optional)", text: $draft.contact)
                }.disabled(draft.attempted || busy)
                ContentCard(title: "Foto", symbol: "camera") {
                    Button("Foto aufnehmen", systemImage: "camera") {
                        Task { if await ReportCameraPermission.available() { camera = true } else { cameraDenied = true } }
                    }
                    PhotosPicker("Aus Mediathek wählen", selection: $selection, matching: .images)
                    if photoLoading { ProgressView() }
                    if let data = draft.photo, let image = UIImage(data: data) {
                        Image(uiImage: image).resizable().scaledToFit().accessibilityLabel("Mängelfoto")
                        Button("Foto entfernen", role: .destructive) { draft.photo = nil; persist() }
                    }
                }.disabled(draft.attempted || busy)
                if cameraDenied {
                    Text("Kamera nicht verfügbar oder nicht erlaubt. Fahrzeug manuell wählen und bei Bedarf ein Foto aus der Mediathek verwenden.")
                        .font(.footnote)
                    Button("Kamera-Einstellungen öffnen") {
                        if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
                    }
                }
                if !error.isEmpty { Text(error).foregroundStyle(FleetTheme.red) }
                Text(savedLocally ? "Geschützt auf diesem iPhone gespeichert." : "Lokales Speichern fehlgeschlagen.")
                    .font(.caption).foregroundStyle(.secondary)
                if draft.status != .reported {
                    Button("Entwurf speichern") { persist() }.buttonStyle(FleetActionStyle())
                    ActionButton(title: draft.attempted ? "Versand erneut versuchen" : "Jetzt senden", prominent: true) {
                        await send()
                    }.disabled(!draft.valid || busy || photoLoading || !store.rolesConfirmed)
                    if !store.rolesConfirmed { Text("Versand erst nach bestätigter Anmeldung und Rollenprüfung.").font(.caption) }
                }
                ActionButton(title: "Lokalen Entwurf löschen", role: .destructive, confirm: true, readOnlyAllowed: true) {
                    try vault.delete(draft.id)
                    dismiss()
                }.disabled(busy)
            }.padding(20)
        }
        .background(FleetTheme.canvas)
        .navigationTitle("Mängelmeldung")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Fertig") { persist(); if savedLocally { dismiss() } }.disabled(busy) } }
        .interactiveDismissDisabled(busy || !savedLocally)
        .onChange(of: draft.vehicleID) { _, value in
            draft.vehicleName = vault.vehicles.first(where: { $0.id == value })?.name ?? ""
        }
        .onChange(of: draft) { _, _ in persist() }
        .task(id: draft.vehicleID) { await loadChecks() }
        .task(id: selection) {
            guard let selection else { return }
            photoLoading = true
            defer { photoLoading = false }
            do {
                guard let data = try await selection.loadTransferable(type: Data.self), let image = UIImage(data: data),
                      !Task.isCancelled else { return }
                draft.photo = try ReportCameraPermission.jpeg(image)
                persist()
            } catch { self.error = error.localizedDescription }
        }
        .fullScreenCover(isPresented: $camera) {
            ReportPhotoCamera { image in
                camera = false
                if let image {
                    do { draft.photo = try ReportCameraPermission.jpeg(image); persist() }
                    catch { self.error = error.localizedDescription }
                }
            }.ignoresSafeArea()
        }
        .sheet(isPresented: $scanner) {
            NavigationStack {
                ReportQRScanner(scanned: { text in
                    scanner = false
                    Task { await acceptQR(text) }
                }, failed: { scanner = false; cameraDenied = true })
                .navigationTitle("Fahrzeug-QR scannen")
                .toolbar { Button("Abbrechen") { scanner = false } }
            }
        }
    }

    private func persist() {
        guard store.access?.accountID == vault.accountID, store.signedIn else { return }
        do { try vault.save(draft); savedLocally = true }
        catch { savedLocally = false; self.error = error.localizedDescription }
    }

    private func checkURL(_ templateID: String) -> URL? {
        var parts = URLComponents(string: FleetStore.origin + "/checkliste")
        parts?.queryItems = [URLQueryItem(name: "fahrzeug", value: draft.vehicleID), URLQueryItem(name: "liste", value: templateID)]
            + (checkKey.isEmpty ? [] : [URLQueryItem(name: "k", value: checkKey)])
        return parts?.url
    }

    private func loadChecks() async {
        let vehicle = draft.vehicleID
        checks = []
        checkKey = ""
        guard !vehicle.isEmpty, store.signedIn else { return }
        var query = URLComponents()
        query.queryItems = [URLQueryItem(name: "fahrzeug", value: vehicle)]
        // Ohne Netz bleibt die Karte einfach weg; das Melden funktioniert trotzdem.
        guard let value = try? await store.result("/api/checklist-vehicle?" + (query.percentEncodedQuery ?? "")) as? Fields,
              let rows = value["templates"] as? [Fields], vehicle == draft.vehicleID, !Task.isCancelled else { return }
        checks = rows.map(Record.init)
        checkKey = value["key"] as? String ?? ""
    }

    private func acceptQR(_ text: String) async {
        guard let id = VehicleQR.vehicleID(text) else { error = "Kein gültiger Fahrzeug-Meldecode. Es wurde nichts übernommen."; return }
        busy = true
        defer { busy = false }
        do {
            guard let rows = try await store.result("/api/defect-vehicles") as? [Fields],
                  let vehicle = rows.map(Record.init).first(where: { $0.id == id }) else {
                throw FleetError("Fahrzeug nicht mehr vorhanden. Code wurde nicht übernommen.")
            }
            draft.vehicleID = vehicle.id
            draft.vehicleName = vehicle.text("name")
            try vault.saveVehicles(rows.map(Record.init))
            error = ""
            persist()
        } catch { self.error = "Code konnte nicht bestätigt werden. Bitte online erneut scannen oder manuell wählen. " + error.localizedDescription }
    }

    private func send() async {
        guard draft.valid, !busy, store.rolesConfirmed, store.access?.accountID == draft.accountID else { return }
        busy = true
        defer { busy = false }
        let epoch = store.sessionEpoch
        draft.attempted = true
        draft.status = .waiting
        draft.message = "Wartet auf Serverbestätigung."
        persist()
        guard savedLocally else { return }
        do {
            let response = try await store.action("/api/defect-report", draft.payload)
            guard epoch == store.sessionEpoch, response.flag("received") else {
                throw FleetError("Keine eindeutige Empfangsbestätigung.")
            }
            draft.status = .reported
            draft.reportedAt = Date()
            draft.message = "Vom Server bestätigt."
        } catch {
            guard epoch == store.sessionEpoch else { return }
            draft.status = error is URLError ? .waiting : .failed
            draft.message = "Nicht als gemeldet bestätigt. " + error.localizedDescription
        }
        draft.updatedAt = Date()
        persist()
    }
}
