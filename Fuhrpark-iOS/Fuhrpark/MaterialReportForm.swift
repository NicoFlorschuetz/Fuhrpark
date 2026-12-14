import SwiftUI
import PhotosUI

struct MaterialReportForm: View {
    @Environment(FleetStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let saved: () async -> Void
    @State private var vehicles: [Record] = []
    @State private var known: [Record] = []
    @State private var vehicle = ""
    @State private var existing = ""
    @State private var item = ""
    @State private var issue = "Defekt"
    @State private var description = ""
    @State private var assessment = "Unsicher"
    @State private var contact = ""
    @State private var photo: UIImage?
    @State private var photoData = ""
    @State private var selection: PhotosPickerItem?
    @State private var photoLoading = false
    @State private var photoError = ""
    @State private var loading = true
    @State private var knownLoading = false
    @State private var loadError = ""
    @State private var knownError = ""
    @State private var working = false
    @State private var submitted: Fields?
    @State private var nonce = key()

    private var valid: Bool {
        !vehicle.isEmpty && !description.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && (!existing.isEmpty || !item.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            && description.count <= 2000 && item.count <= 120 && contact.count <= 150
            && !photoLoading && photoError.isEmpty && !knownLoading && knownError.isEmpty
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                if loading { ProgressView("Fahrzeuge laden …") }
                if !loadError.isEmpty {
                    Text(loadError).foregroundStyle(FleetTheme.red)
                    Button("Erneut laden") { Task { await loadVehicles() } }
                }
                ContentCard(title: "Fahrzeug und Meldung", symbol: "shippingbox") {
                    AssetPicker(value: $vehicle, options: vehicles)
                    if knownLoading { ProgressView("Bekannte Materialmängel laden …") }
                    if !knownError.isEmpty {
                        Text(knownError).foregroundStyle(FleetTheme.red)
                        Button("Bekannte Mängel erneut laden") { Task { await loadKnown() } }
                    }
                    if !known.isEmpty {
                        FleetSelection(title: "Meldung", selection: $existing,
                            choices: [SelectionChoice(id: "", title: "Neuen Materialmangel melden")]
                                + known.map { SelectionChoice(id: $0.id, title: $0.text("title")) })
                        Text("Ist der Mangel bereits bekannt, kannst du eine weitere Beobachtung ergänzen.")
                            .font(.caption).foregroundStyle(.secondary)
                    }
                    if existing.isEmpty {
                        FleetTextField(title: "Material", text: $item)
                        StringPicker(title: "Mangelart", value: $issue, options: ["Defekt", "Fehlt", "Sonstiges"])
                        StringPicker(title: "Weiter einsetzbar?", value: $assessment, options: ["Ja", "Bedingt", "Nein", "Unsicher"])
                    }
                    FleetTextField(title: existing.isEmpty ? "Beschreibung" : "Weitere Beobachtung", text: $description, multiline: true)
                    FleetTextField(title: "Kontakt für Rückfragen (optional)", text: $contact)
                }.disabled(submitted != nil || working)
                if existing.isEmpty {
                    ContentCard(title: "Foto (optional)", symbol: "camera") {
                        PhotosPicker("Foto auswählen", selection: $selection, matching: .images)
                        if photoLoading { ProgressView() }
                        if let photo { Image(uiImage: photo).resizable().scaledToFit().accessibilityLabel("Ausgewähltes Mängelfoto") }
                        if !photoError.isEmpty { Text(photoError).foregroundStyle(FleetTheme.red) }
                        if photo != nil || !photoError.isEmpty {
                            Button("Foto entfernen", role: .destructive) {
                                selection = nil
                                photo = nil
                                photoData = ""
                                photoError = ""
                            }
                        }
                    }.disabled(submitted != nil || working)
                }
                if submitted != nil {
                    Text("Die letzte Antwort ist unklar. Erneut senden verwendet dieselbe Meldung und vermeidet ein Duplikat.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                ActionButton(title: submitted == nil ? "Meldung senden" : "Erneut senden", prominent: true) {
                    try await send()
                }.disabled(working || (submitted == nil && !valid))
            }.padding(20)
        }
        .background(FleetTheme.canvas)
        .navigationTitle("Materialmangel melden")
        .navigationBarTitleDisplayMode(.inline)
        .navigationBarBackButtonHidden(working)
        .interactiveDismissDisabled(working)
        .task { await loadVehicles() }
        .task(id: vehicle) { await loadKnown() }
        .task(id: selection) { await loadPhoto() }
    }

    private func loadVehicles() async {
        loading = true
        defer { loading = false }
        do {
            guard let rows = try await store.result("/api/defect-vehicles") as? [Fields] else { throw FleetError("Fahrzeugliste fehlt.") }
            vehicles = rows.map(Record.init)
            loadError = ""
        } catch { loadError = error.localizedDescription }
    }

    private func loadKnown() async {
        let selected = vehicle
        existing = ""
        known = []
        knownError = ""
        knownLoading = false
        guard !selected.isEmpty else { return }
        knownLoading = true
        defer { if selected == vehicle { knownLoading = false } }
        do {
            var query = URLComponents()
            query.queryItems = [URLQueryItem(name: "vehicle", value: selected), URLQueryItem(name: "bereich", value: "material")]
            guard let rows = try await store.result("/api/known-defects?" + (query.percentEncodedQuery ?? "")) as? [Fields] else {
                throw FleetError("Bekannte Materialmängel konnten nicht geladen werden.")
            }
            guard selected == vehicle, !Task.isCancelled else { return }
            known = rows.map(Record.init)
        } catch {
            if selected == vehicle, !Task.isCancelled { knownError = error.localizedDescription }
        }
    }

    private func loadPhoto() async {
        photoData = ""
        photo = nil
        photoError = ""
        guard let selection else { photoLoading = false; return }
        photoLoading = true
        defer { if self.selection == selection { photoLoading = false } }
        do {
            guard let data = try await selection.loadTransferable(type: Data.self), let image = UIImage(data: data) else {
                throw FleetError("Foto konnte nicht gelesen werden.")
            }
            let scale = min(1, 1400 / max(image.size.width, image.size.height))
            let size = CGSize(width: image.size.width * scale, height: image.size.height * scale)
            let format = UIGraphicsImageRendererFormat()
            format.scale = 1
            let resized = UIGraphicsImageRenderer(size: size, format: format).image { _ in
                image.draw(in: CGRect(origin: .zero, size: size))
            }
            guard let jpeg = resized.jpegData(compressionQuality: 0.65), jpeg.count <= 1_000_000 else {
                throw FleetError("Das Foto ist zu groß. Bitte ein anderes wählen.")
            }
            guard self.selection == selection, !Task.isCancelled else { return }
            photo = resized
            photoData = jpeg.base64EncodedString()
        } catch {
            if self.selection == selection, !Task.isCancelled { photoError = error.localizedDescription }
        }
    }

    private func send() async throws {
        guard !working else { return }
        working = true
        defer { working = false }
        let input: Fields = submitted ?? (existing.isEmpty
            ? ["area": "material", "vehicleId": vehicle, "item": item, "issue": issue,
               "description": description, "assessment": assessment, "contact": contact, "photo": photoData, "requestKey": nonce]
            : ["area": "material", "vehicleId": vehicle, "reportId": existing,
               "description": description, "contact": contact, "requestKey": nonce])
        submitted = input
        do {
            try await store.action(input["reportId"] == nil ? "/api/defect-report" : "/api/defect-observation", input)
            await saved()
            dismiss()
        } catch let error as FleetError {
            if let code = error.statusCode, (400..<500).contains(code) { submitted = nil }
            throw error
        }
    }
}
