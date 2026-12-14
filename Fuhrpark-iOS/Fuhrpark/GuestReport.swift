import SwiftUI
import PhotosUI

/// Mangel melden ohne Anmeldung, nativ: gleiche Felder und Regeln wie die Webseite /maengelmeldung.
/// Bekannte Mängel lassen sich um eine Beobachtung ergänzen, statt sie doppelt zu melden.
struct GuestReportView: View {
    let api: HelperAPI
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @State private var vehicleName = ""
    @State private var loaded = false
    @State private var area = "vehicle"
    @State private var known: [KnownDefect] = []
    @State private var otherKnown = 0
    @State private var knownLoading = false
    @State private var target: KnownDefect?
    @State private var item = ""
    @State private var issue = "Defekt"
    @State private var description = ""
    @State private var assessment = ""
    @State private var contact = ""
    @State private var photo: Data?
    @State private var selection: PhotosPickerItem?
    @State private var camera = false
    @State private var cameraDenied = false
    @State private var sending = false
    @State private var error = ""
    @State private var receipt = ""
    /// Bleibt bei Wiederholungen gleich, damit der Server doppeltes Senden erkennt.
    @State private var requestKey = HelperAPI.newRunKey()

    struct KnownDefect: Identifiable, Equatable {
        let id: String
        let title: String
    }

    private var material: Bool { area == "material" }
    private var missing: String? {
        if target != nil {
            return description.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "Beschreibe, was dir zusätzlich aufgefallen ist." : nil
        }
        if material && item.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return "Gib an, welches Material betroffen ist." }
        if description.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return "Beschreibe den Mangel." }
        if assessment.isEmpty { return "Wähle, ob das Fahrzeug weiter eingesetzt werden kann." }
        return nil
    }

    var body: some View {
        Group {
            if !receipt.isEmpty {
                VStack(alignment: .leading, spacing: 16) {
                    Image(systemName: "checkmark.seal.fill").font(.system(size: 48)).foregroundStyle(FleetTheme.green)
                        .accessibilityHidden(true)
                    Text(target == nil ? "Meldung eingegangen" : "Beobachtung ergänzt").font(.title.bold())
                    Text(receipt)
                    Button("Fertig") { dismiss() }.buttonStyle(FleetActionStyle(prominent: true))
                    Spacer()
                }.padding(24)
            } else if !loaded {
                ProgressView("Fahrzeug wird geladen …").frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if vehicleName.isEmpty {
                HelperMessage(symbol: "car", text: error.isEmpty ? "Dieses Fahrzeug ist nicht mehr angelegt." : error) {
                    Task { await loadVehicle() }
                }
            } else {
                form
            }
        }
        .background(FleetTheme.canvas.ignoresSafeArea())
        .navigationTitle(vehicleName.isEmpty ? "Mangel melden" : vehicleName)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Schließen") { dismiss() }.disabled(sending) } }
        .interactiveDismissDisabled(sending)
        .task { if !loaded { await loadVehicle() } }
        .task(id: area) { if loaded && !vehicleName.isEmpty { await loadKnown() } }
        .task(id: selection) {
            guard let selection else { return }
            do {
                guard let data = try await selection.loadTransferable(type: Data.self), let image = UIImage(data: data) else { return }
                photo = try ReportCameraPermission.jpeg(image)
            } catch { self.error = error.localizedDescription }
        }
        .fullScreenCover(isPresented: $camera) {
            ReportPhotoCamera { image in
                camera = false
                if let image {
                    do { photo = try ReportCameraPermission.jpeg(image) } catch { self.error = error.localizedDescription }
                }
            }.ignoresSafeArea()
        }
    }

    private var form: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text("Mangel melden").font(.title2.bold())
                Text("Was ist dir am Fahrzeug oder an der Beladung aufgefallen?").font(.subheadline).foregroundStyle(.secondary)
                ContentCard {
                    Picker("Was möchtest du melden?", selection: $area) {
                        Text("Fahrzeug").tag("vehicle")
                        Text("Material / Beladung").tag("material")
                    }
                    .pickerStyle(.segmented)
                    .disabled(sending)
                    Text(material ? "Geht an den Materialwart." : "Geht an die Fuhrparkverwaltung.")
                        .font(.caption).foregroundStyle(.secondary)
                }
                knownCard
                if let target {
                    ContentCard(title: "Weitere Beobachtung", symbol: "text.bubble") {
                        Text(target.title).font(.headline)
                        FleetTextField(title: "Was ist dir zusätzlich aufgefallen?", text: $description, multiline: true)
                        Button("Doch eigenen Mangel melden") { withAnimation { self.target = nil } }
                            .font(.footnote.weight(.semibold))
                    }
                } else {
                    ContentCard(title: "Neuer Mangel", symbol: "exclamationmark.bubble") {
                        if material {
                            FleetTextField(title: "Welches Material ist betroffen?", text: $item, placeholder: "z. B. Absaugpumpe im Geräteschrank")
                            StringPicker(title: "Was ist aufgefallen?", value: $issue, options: ["Defekt", "Fehlt", "Sonstiges"])
                        }
                        FleetTextField(title: "Beschreibung", text: $description, multiline: true, placeholder: "Was ist defekt oder fehlt?")
                        VStack(alignment: .leading, spacing: 8) {
                            Text("Kann das Fahrzeug aus deiner Sicht weiter eingesetzt werden?")
                                .font(.caption.weight(.semibold)).foregroundStyle(.secondary)
                            Picker("Weiter einsetzbar?", selection: $assessment) {
                                ForEach(["Ja", "Bedingt", "Nein", "Unsicher"], id: \.self) { Text($0).tag($0) }
                            }
                            .pickerStyle(.segmented)
                        }
                    }
                    ContentCard(title: "Foto (optional)", symbol: "camera") {
                        if let photo, let image = UIImage(data: photo) {
                            Image(uiImage: image).resizable().scaledToFit().clipShape(RoundedRectangle(cornerRadius: 12))
                                .accessibilityLabel("Foto zur Meldung")
                            Button("Foto entfernen", role: .destructive) { self.photo = nil; selection = nil }
                        } else {
                            HStack(spacing: 12) {
                                Button("Aufnehmen", systemImage: "camera") {
                                    Task { if await ReportCameraPermission.available() { camera = true } else { cameraDenied = true } }
                                }.buttonStyle(FleetActionStyle(compact: true))
                                PhotosPicker(selection: $selection, matching: .images) {
                                    Label("Mediathek", systemImage: "photo")
                                }.buttonStyle(FleetActionStyle(compact: true))
                            }
                        }
                        if cameraDenied {
                            Button("Kamera nicht erlaubt – Einstellungen öffnen") {
                                if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
                            }.font(.footnote)
                        }
                        Text("Bitte keine Personen oder Patientendaten aufnehmen.").font(.caption).foregroundStyle(.secondary)
                    }
                }
                ContentCard(title: "Für Rückfragen (optional)", symbol: "phone") {
                    FleetTextField(title: "Name oder Rückrufnummer", text: $contact).textContentType(.name)
                }
                if !error.isEmpty { Text(error).font(.footnote).foregroundStyle(FleetTheme.red) }
                Button { Task { await send() } } label: {
                    if sending { ProgressView() } else { Text(target == nil ? "Meldung senden" : "Beobachtung senden") }
                }
                .buttonStyle(FleetActionStyle(prominent: true))
                .disabled(missing != nil || sending)
                if let missing { Text(missing).font(.caption).foregroundStyle(.secondary) }
            }
            .padding(20)
            .disabled(sending)
        }
    }

    @ViewBuilder private var knownCard: some View {
        if target == nil && (knownLoading || !known.isEmpty || otherKnown > 0) {
            ContentCard(title: "Schon gemeldet?", symbol: "list.bullet.clipboard") {
                if knownLoading {
                    ProgressView()
                } else {
                    if !known.isEmpty {
                        Text("Passt einer dieser Mängel zu deiner Beobachtung?").font(.subheadline)
                    }
                    ForEach(known) { defect in
                        HStack {
                            Text(defect.title).font(.subheadline.weight(.semibold))
                            Spacer(minLength: 8)
                            Button("Ergänzen") { withAnimation { target = defect } }
                                .buttonStyle(FleetActionStyle(compact: true))
                        }
                    }
                    if otherKnown > 0 {
                        Text(known.isEmpty
                             ? "Für dieses Fahrzeug " + (otherKnown == 1 ? "ist bereits ein Mangel" : "sind bereits \(otherKnown) Mängel") + " gemeldet. Melde einfach, was dir auffällt – die Verwaltung führt doppelte Meldungen zusammen."
                             : "Außerdem " + (otherKnown == 1 ? "ist ein weiterer Mangel" : "sind \(otherKnown) weitere Mängel") + " gemeldet.")
                            .font(.caption).foregroundStyle(.secondary)
                    }
                }
            }
        }
    }

    private func loadVehicle() async {
        error = ""
        do {
            let result = try await api.vehicleChecks()
            vehicleName = result.vehicle?.name ?? ""
        } catch {
            self.error = "Das Fahrzeug konnte nicht geladen werden. " + error.localizedDescription
        }
        loaded = true
    }

    private func loadKnown() async {
        knownLoading = true
        target = nil
        defer { knownLoading = false }
        var items = [URLQueryItem(name: "vehicle", value: api.vehicleID)]
        if material { items.append(URLQueryItem(name: "bereich", value: "material")) }
        var parts = URLComponents()
        parts.queryItems = items
        guard let rows = try? await api.get("/api/known-defects?" + (parts.percentEncodedQuery ?? "")) as? [Fields] else {
            known = []; otherKnown = 0; return
        }
        let named = rows.filter { ($0["named"] as? Bool) != false }
        known = named.compactMap { row in
            guard let id = row["id"] as? String, let title = row["title"] as? String else { return nil }
            return KnownDefect(id: id, title: title)
        }
        otherKnown = rows.count - named.count
    }

    private func send() async {
        guard missing == nil, !sending else { return }
        sending = true
        error = ""
        defer { sending = false }
        var payload: Fields = ["area": area, "requestKey": requestKey, "vehicleId": api.vehicleID,
                               "contact": contact, "key": api.key, "description": description]
        let path: String
        if let target {
            payload["reportId"] = target.id
            path = "/api/defect-observation"
        } else {
            payload["assessment"] = assessment
            if material { payload["item"] = item; payload["issue"] = issue }
            payload["photo"] = photo?.base64EncodedString() ?? ""
            path = "/api/defect-report"
        }
        do {
            _ = try await api.post(path, payload)
            let recipient = material ? "beim Materialwart" : "bei der Fuhrparkverwaltung"
            receipt = (target == nil ? "Deine Meldung" : "Deine Beobachtung") + " zu " + vehicleName + " ist " + recipient + " eingegangen."
        } catch {
            if target != nil, (error as? FleetError)?.statusCode == 409 {
                target = nil
                await loadKnown()
            }
            self.error = error.localizedDescription
        }
    }
}
