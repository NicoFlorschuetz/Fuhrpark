import SwiftUI

/// Fahrzeugcheck nativ: lädt die freigegebenen Checklisten des Fahrzeugs, lässt eine wählen und
/// führt durch alle Positionen. Gleiche Regeln wie die Webseite /checkliste.
struct VehicleCheckFlow: View {
    let api: HelperAPI
    var templateID: String?
    @Environment(\.dismiss) private var dismiss
    @State private var data: VehicleChecks?
    @State private var chosen: CheckTemplate?
    @State private var error = ""

    var body: some View {
        Group {
            if let chosen, let data {
                ChecklistRunView(api: api, data: data, template: chosen)
            } else if let data {
                picker(data)
            } else if !error.isEmpty {
                HelperMessage(symbol: "exclamationmark.triangle", text: error) { Task { await load() } }
            } else {
                ProgressView("Checkliste wird geladen …").frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .background(FleetTheme.canvas.ignoresSafeArea())
        .navigationTitle(data?.vehicle?.name ?? "Fahrzeugcheck")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Schließen") { dismiss() } } }
        .task { if data == nil { await load() } }
    }

    @ViewBuilder private func picker(_ data: VehicleChecks) -> some View {
        if data.vehicle == nil {
            HelperMessage(symbol: "car", text: "Dieses Fahrzeug ist nicht mehr angelegt.")
        } else if let message = data.accessMessage, !message.isEmpty {
            HelperMessage(symbol: "qrcode.viewfinder", text: message)
        } else if data.templates.isEmpty {
            HelperMessage(symbol: "checklist", text: "Für dieses Fahrzeug ist zurzeit keine Checkliste freigegeben.")
        } else {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    Text("Welche Checkliste?").font(.title2.bold())
                    MenuList {
                        ForEach(Array(data.templates.enumerated()), id: \.element.id) { index, template in
                            if index > 0 { MenuDivider() }
                            Button { chosen = template } label: {
                                MenuListRow(title: template.title, detail: lastCheckText(template), symbol: "checklist")
                            }.buttonStyle(.plain)
                        }
                    }
                }.padding(20)
            }
        }
    }

    private func lastCheckText(_ template: CheckTemplate) -> String {
        [template.interval ?? "", template.lastCheck.map { "zuletzt am " + HelperFormat.day($0) } ?? "noch nie digital geprüft"]
            .filter { !$0.isEmpty }.joined(separator: " · ")
    }

    private func load() async {
        error = ""
        do {
            let result = try await api.vehicleChecks()
            data = result
            if result.accessMessage?.isEmpty != false {
                if let wanted = templateID, let match = result.templates.first(where: { $0.id == wanted }) { chosen = match }
                else if result.templates.count == 1 { chosen = result.templates[0] }
            }
        } catch {
            self.error = "Die Checkliste konnte nicht geladen werden. " + error.localizedDescription
        }
    }
}

/// Der eigentliche Check: Abschnitte aufklappen, je Position ✓ oder !, am Ende absenden.
struct ChecklistRunView: View {
    let api: HelperAPI
    let data: VehicleChecks
    let template: CheckTemplate
    @Environment(\.dismiss) private var dismiss
    @State private var progress: CheckProgress
    @State private var restored: Int
    @State private var sending = false
    @State private var error = ""
    @State private var done: [CheckPosition]?
    @State private var confirmRestart = false
    private let positions: [CheckPosition]
    private let storageKey: String

    init(api: HelperAPI, data: VehicleChecks, template: CheckTemplate) {
        self.api = api
        self.data = data
        self.template = template
        positions = template.positions
        storageKey = CheckProgress.storageKey(scope: api.scope, vehicle: api.vehicleID, template: template)
        var saved = CheckProgress.load(storageKey) ?? CheckProgress()
        if saved.marks.isEmpty && saved.checker.isEmpty { saved.checker = HelperName.saved }
        _progress = State(initialValue: saved)
        _restored = State(initialValue: saved.marks.count)
    }

    private var marked: Int { positions.filter { progress.marks[$0.key] != nil }.count }
    private var issues: Int { positions.filter { progress.marks[$0.key]?.ok == false }.count }

    var body: some View {
        if let done {
            CheckReceipt(problems: done, progress: progress, kinds: data.kinds) { dismiss() }
        } else {
            ScrollViewReader { reader in
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 14) {
                        header
                        if restored > 0 { resumeNotice }
                        ContentCard(title: "Dein Name", symbol: "person") {
                            FleetTextField(title: "Name", text: $progress.checker, placeholder: "Vor- und Nachname")
                                .textContentType(.name)
                            Text("Damit die Verwaltung bei Rückfragen weiß, wer geprüft hat.")
                                .font(.caption).foregroundStyle(.secondary)
                        }
                        ForEach(Array(template.sections.enumerated()), id: \.offset) { index, section in
                            CheckSectionCard(index: index, section: section, positions: positions.filter { $0.section == index },
                                             progress: $progress, kinds: data.kinds) { finishSection(index, reader: reader) }
                                .id("section-\(index)")
                        }
                        ContentCard(title: "Bemerkung (optional)", symbol: "text.bubble") {
                            FleetTextField(title: "Bemerkung", text: $progress.remark, multiline: true, placeholder: "Was die Verwaltung sonst wissen sollte")
                        }
                    }
                    .padding(20)
                }
                .safeAreaInset(edge: .bottom) { footer(reader) }
            }
            .onChange(of: progress) { _, value in value.save(storageKey) }
            .confirmationDialog("Alle Häkchen dieses Checks verwerfen und neu beginnen?", isPresented: $confirmRestart, titleVisibility: .visible) {
                Button("Neu beginnen", role: .destructive) {
                    CheckProgress.remove(storageKey)
                    var fresh = CheckProgress()
                    fresh.checker = progress.checker
                    progress = fresh
                    restored = 0
                }
            }
        }
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(template.title).font(.title2.bold())
            Text(template.lastCheck.map { "Zuletzt digital geprüft am " + HelperFormat.day($0) + "." } ?? "Noch nie digital geprüft.")
                .font(.subheadline).foregroundStyle(.secondary)
            if let intro = template.intro, !intro.isEmpty { Text(intro).font(.subheadline) }
            ProgressView(value: Double(marked), total: Double(max(positions.count, 1)))
                .tint(issues > 0 ? FleetTheme.amber : FleetTheme.green)
                .accessibilityLabel("Fortschritt")
            Text("\(marked) von \(positions.count) geprüft" + (issues > 0 ? " · \(issues) Abweichung" + (issues == 1 ? "" : "en") : ""))
                .font(.footnote.weight(.semibold))
            Text("✓ = vorhanden und in Ordnung, ! = fehlt, zu wenig, abgelaufen oder defekt. Dein Stand bleibt auf diesem iPhone gespeichert.")
                .font(.caption).foregroundStyle(.secondary)
        }
    }

    private var resumeNotice: some View {
        HStack(alignment: .firstTextBaseline) {
            Label("Dein angefangener Check wurde wiederhergestellt (\(restored) von \(positions.count)).", systemImage: "clock.arrow.circlepath")
                .font(.footnote)
            Spacer(minLength: 8)
            Button("Neu beginnen") { confirmRestart = true }.font(.footnote.weight(.semibold))
        }
        .padding(12)
        .background(FleetTheme.accent.opacity(0.08), in: RoundedRectangle(cornerRadius: 12))
    }

    private func footer(_ reader: ScrollViewProxy) -> some View {
        VStack(spacing: 6) {
            if !error.isEmpty {
                Text(error).font(.footnote).foregroundStyle(FleetTheme.red).frame(maxWidth: .infinity, alignment: .leading)
            }
            HStack(spacing: 12) {
                Text(positions.count - marked == 0 ? "Alles geprüft" : "Noch \(positions.count - marked) offen")
                    .font(.subheadline).foregroundStyle(.secondary)
                Spacer()
                Button { Task { await send(reader) } } label: {
                    if sending { ProgressView() } else { Text("Check abschließen") }
                }
                .buttonStyle(FleetActionStyle(prominent: true, compact: true))
                .disabled(sending)
            }
        }
        .padding(.horizontal, 20).padding(.vertical, 10)
        .background(.bar)
    }

    private func finishSection(_ index: Int, reader: ScrollViewProxy) {
        for position in positions where position.section == index && progress.marks[position.key] == nil {
            progress.marks[position.key] = .init(ok: true)
        }
        progress.open.removeAll { $0 == index }
        if let next = positions.first(where: { $0.section > index && progress.marks[$0.key] == nil })?.section {
            if !progress.open.contains(next) { progress.open.append(next) }
            withAnimation { reader.scrollTo("section-\(next)", anchor: .top) }
        }
    }

    private func send(_ reader: ScrollViewProxy) async {
        error = ""
        if let first = positions.first(where: { progress.marks[$0.key] == nil }) {
            if !progress.open.contains(first.section) { progress.open.append(first.section) }
            withAnimation { reader.scrollTo("section-\(first.section)", anchor: .top) }
            error = "Bitte zuerst alle Positionen prüfen. Noch offen: " + template.sections[first.section].title + "."
            return
        }
        let checker = progress.checker.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !checker.isEmpty else { error = "Bitte deinen Namen eintragen."; return }
        HelperName.saved = checker
        let problems = positions.compactMap { position -> Fields? in
            guard let mark = progress.marks[position.key], !mark.ok else { return nil }
            return ["key": position.key, "kind": mark.kind, "note": mark.note]
        }
        sending = true
        defer { sending = false }
        do {
            let result = try await api.post("/api/checklist-run", [
                "key": api.key, "runKey": progress.runKey, "vehicleId": api.vehicleID, "templateId": template.id,
                "revision": template.revision, "checker": checker, "remark": progress.remark,
                "confirmed": positions.count - problems.count, "problems": problems])
            guard result["received"] as? Bool == true else { throw FleetError("Keine Empfangsbestätigung vom Server.") }
            CheckProgress.remove(storageKey)
            done = positions.filter { progress.marks[$0.key]?.ok == false }
        } catch {
            self.error = error.localizedDescription
        }
    }
}

/// Ein Abschnitt der Checkliste zum Auf- und Zuklappen.
private struct CheckSectionCard: View {
    let index: Int
    let section: CheckSection
    let positions: [CheckPosition]
    @Binding var progress: CheckProgress
    let kinds: [(id: String, label: String)]
    let finish: () -> Void

    private var isOpen: Bool { progress.open.contains(index) }
    private var done: Int { positions.filter { progress.marks[$0.key] != nil }.count }
    private var bad: Int { positions.filter { progress.marks[$0.key]?.ok == false }.count }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button {
                withAnimation(.snappy) {
                    if isOpen { progress.open.removeAll { $0 == index } } else { progress.open.append(index) }
                }
            } label: {
                HStack(spacing: 10) {
                    Image(systemName: done == positions.count && !positions.isEmpty
                          ? (bad > 0 ? "exclamationmark.circle.fill" : "checkmark.circle.fill") : "circle.dashed")
                        .foregroundStyle(done == positions.count ? (bad > 0 ? FleetTheme.amber : FleetTheme.green) : .secondary)
                        .accessibilityHidden(true)
                    Text(section.title).font(.headline).multilineTextAlignment(.leading)
                    Spacer(minLength: 8)
                    Text(positions.isEmpty ? "–" : "\(done)/\(positions.count)" + (bad > 0 ? " · \(bad) !" : ""))
                        .font(.subheadline.monospacedDigit()).foregroundStyle(bad > 0 ? FleetTheme.amber : .secondary)
                    Image(systemName: "chevron.down").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary)
                        .rotationEffect(.degrees(isOpen ? 0 : -90))
                        .accessibilityHidden(true)
                }
                .padding(16)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityHint(isOpen ? "Zuklappen" : "Aufklappen")

            if isOpen {
                VStack(alignment: .leading, spacing: 0) {
                    if let note = section.note, !note.isEmpty {
                        Text(note).font(.caption).foregroundStyle(.secondary).padding(.bottom, 8)
                    }
                    ForEach(Array(section.items.enumerated()), id: \.offset) { i, item in
                        itemView(i, item)
                    }
                    let rest = positions.filter { progress.marks[$0.key] == nil }.count
                    if rest > 0 {
                        Button("Rest geprüft und in Ordnung (\(rest))", systemImage: "checkmark.circle") { finish() }
                            .buttonStyle(FleetActionStyle())
                            .padding(.top, 12)
                    }
                }
                .padding(.horizontal, 16).padding(.bottom, 16)
            }
        }
        .background(FleetTheme.surface, in: RoundedRectangle(cornerRadius: 18))
        .overlay {
            RoundedRectangle(cornerRadius: 18)
                .strokeBorder(bad > 0 ? FleetTheme.amber.opacity(0.5) : Color.primary.opacity(0.06), lineWidth: 1)
        }
    }

    @ViewBuilder private func itemView(_ i: Int, _ item: CheckItem) -> some View {
        if let heading = item.heading {
            Text(heading).font(.subheadline.weight(.semibold)).foregroundStyle(.secondary)
                .padding(.top, 14).padding(.bottom, 4)
        } else if let children = item.items, !children.isEmpty {
            VStack(alignment: .leading, spacing: 0) {
                Text([item.qty ?? "", item.text ?? "", item.note.map { $0.isEmpty ? "" : "· " + $0 } ?? ""]
                        .filter { !$0.isEmpty }.joined(separator: " "))
                    .font(.subheadline.weight(.semibold))
                    .padding(.vertical, 8)
                ForEach(Array(children.enumerated()), id: \.offset) { c, child in
                    PositionRow(key: "\(index).\(i).\(c)", qty: child.qty ?? "", text: child.text ?? "", note: child.note ?? "",
                                progress: $progress, kinds: kinds)
                }
            }
            .padding(.leading, 12)
            .overlay(alignment: .leading) {
                RoundedRectangle(cornerRadius: 2).fill(HelperFormat.bagColor(item.color)).frame(width: 4)
            }
            .padding(.vertical, 6)
        } else {
            PositionRow(key: "\(index).\(i)", qty: item.qty ?? "", text: item.text ?? "", note: item.note ?? "",
                        progress: $progress, kinds: kinds)
        }
    }
}

/// Eine Position: ✓ in Ordnung, ! Abweichung mit Art und Hinweis.
private struct PositionRow: View {
    let key: String
    let qty: String
    let text: String
    let note: String
    @Binding var progress: CheckProgress
    let kinds: [(id: String, label: String)]

    private var mark: CheckProgress.Mark? { progress.marks[key] }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .center, spacing: 10) {
                if !qty.isEmpty {
                    Text(qty).font(.caption.monospacedDigit()).foregroundStyle(.secondary).frame(minWidth: 34, alignment: .leading)
                }
                VStack(alignment: .leading, spacing: 2) {
                    Text(text).font(.body)
                    if !note.isEmpty { Text(note).font(.caption).foregroundStyle(.secondary) }
                }
                Spacer(minLength: 6)
                markButton(ok: true)
                markButton(ok: false)
            }
            if let mark, !mark.ok {
                VStack(alignment: .leading, spacing: 8) {
                    Picker("Art der Abweichung", selection: binding(\.kind)) {
                        ForEach(kinds, id: \.id) { Text($0.label).tag($0.id) }
                    }
                    .pickerStyle(.menu)
                    .tint(FleetTheme.red)
                    FleetTextField(title: "Was genau?", text: binding(\.note), placeholder: "z. B. nur 1 statt 2, Verfall 03/2027")
                }
                .padding(.leading, qty.isEmpty ? 0 : 44)
            }
        }
        .padding(.vertical, 8)
        .overlay(alignment: .top) { Divider().opacity(0.5) }
    }

    private func markButton(ok: Bool) -> some View {
        let active = mark?.ok == ok
        return Button {
            withAnimation(.snappy) {
                if active { progress.marks[key] = nil }
                else { progress.marks[key] = ok ? .init(ok: true) : .init(ok: false, kind: kinds.first?.id ?? "fehlt") }
            }
        } label: {
            Image(systemName: ok ? "checkmark" : "exclamationmark")
                .font(.body.weight(.bold))
                .frame(width: 44, height: 44)
                .foregroundStyle(active ? .white : (ok ? FleetTheme.green : FleetTheme.red))
                .background(active ? (ok ? FleetTheme.green : FleetTheme.red) : Color.primary.opacity(0.05), in: Circle())
                .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel((ok ? "In Ordnung: " : "Abweichung: ") + text)
        .accessibilityAddTraits(active ? .isSelected : [])
        .sensoryFeedback(.selection, trigger: active)
    }

    private func binding(_ path: WritableKeyPath<CheckProgress.Mark, String>) -> Binding<String> {
        Binding(get: { progress.marks[key]?[keyPath: path] ?? "" },
                set: { value in if progress.marks[key] != nil { progress.marks[key]?[keyPath: path] = value } })
    }
}

/// Quittung nach dem Check.
private struct CheckReceipt: View {
    let problems: [CheckPosition]
    let progress: CheckProgress
    let kinds: [(id: String, label: String)]
    let close: () -> Void

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Image(systemName: "checkmark.seal.fill").font(.system(size: 48)).foregroundStyle(FleetTheme.green)
                    .accessibilityHidden(true)
                Text("Check gespeichert").font(.title.bold())
                if problems.isEmpty {
                    Text("Danke! Alles vollständig und in Ordnung.")
                } else {
                    Text("Danke! \(problems.count) Abweichung" + (problems.count == 1 ? " ging" : "en gingen") + " an die Fuhrparkverwaltung:")
                    ContentCard {
                        ForEach(problems) { position in
                            let mark = progress.marks[position.key]
                            let kind = kinds.first { $0.id == mark?.kind }?.label ?? mark?.kind ?? ""
                            Text([position.qty, position.text].filter { !$0.isEmpty }.joined(separator: " ") + " – " + kind
                                 + ((mark?.note ?? "").isEmpty ? "" : " (" + (mark?.note ?? "") + ")"))
                                .font(.subheadline)
                        }
                    }
                    Text("Wer das Material später auffüllt, hakt es über „Material auffüllen“ ab.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                Button("Fertig", action: close).buttonStyle(FleetActionStyle(prominent: true))
            }
            .padding(24)
        }
    }
}

/// Material auffüllen: nur was bei den Checks gefehlt hat.
struct RefillView: View {
    let api: HelperAPI
    @Environment(\.dismiss) private var dismiss
    @State private var data: VehicleChecks?
    @State private var done: Set<String> = []
    @State private var name = HelperName.saved
    @State private var busy: String?
    @State private var error = ""
    @State private var notice = ""

    var body: some View {
        Group {
            if let data { content(data) }
            else if !error.isEmpty { HelperMessage(symbol: "exclamationmark.triangle", text: error) { Task { await load() } } }
            else { ProgressView("Wird geladen …").frame(maxWidth: .infinity, maxHeight: .infinity) }
        }
        .background(FleetTheme.canvas.ignoresSafeArea())
        .navigationTitle(data?.vehicle?.name ?? "Material auffüllen")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Schließen") { dismiss() } } }
        .task { if data == nil { await load() } }
    }

    @ViewBuilder private func content(_ data: VehicleChecks) -> some View {
        let runs = (data.refill ?? []).filter { run in run.problems.contains { !done.contains(run.id + "/" + $0.key) } }
        if data.vehicle == nil {
            HelperMessage(symbol: "car", text: "Dieses Fahrzeug ist nicht mehr angelegt.")
        } else if let message = data.accessMessage, !message.isEmpty {
            HelperMessage(symbol: "qrcode.viewfinder", text: message)
        } else if runs.isEmpty {
            HelperMessage(symbol: "checkmark.seal", text: done.isEmpty ? "Für dieses Fahrzeug ist nichts aufzufüllen."
                          : "Danke! Alles aufgefüllt – das Fahrzeug ist wieder vollständig.")
        } else {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    Text("Material auffüllen").font(.title2.bold())
                    Text("Das hat bei den letzten Checks gefehlt oder war nicht in Ordnung. Hast du es aufgefüllt oder ersetzt, tipp auf „Aufgefüllt“.")
                        .font(.subheadline).foregroundStyle(.secondary)
                    ContentCard(title: "Dein Name", symbol: "person") {
                        FleetTextField(title: "Name", text: $name, placeholder: "Vor- und Nachname").textContentType(.name)
                    }
                    ForEach(runs) { run in runCard(run, kinds: data.kinds) }
                    if !notice.isEmpty { Label(notice, systemImage: "checkmark.circle").foregroundStyle(FleetTheme.green).font(.footnote) }
                    if !error.isEmpty { Text(error).foregroundStyle(FleetTheme.red).font(.footnote) }
                }
                .padding(20)
            }
        }
    }

    private func runCard(_ run: RefillRun, kinds: [(id: String, label: String)]) -> some View {
        let open = run.problems.filter { !done.contains(run.id + "/" + $0.key) }
        return ContentCard(title: run.templateTitle + " · Check vom " + HelperFormat.day(run.submittedAt), symbol: "checklist") {
            ForEach(run.problems) { problem in
                let finished = done.contains(run.id + "/" + problem.key)
                HStack(alignment: .center, spacing: 12) {
                    VStack(alignment: .leading, spacing: 3) {
                        Text([problem.qty ?? "", problem.text].filter { !$0.isEmpty }.joined(separator: " "))
                            .font(.body.weight(.semibold)).strikethrough(finished)
                        Text((kinds.first { $0.id == problem.kind }?.label ?? problem.kind)
                             + ((problem.note ?? "").isEmpty ? "" : " (" + (problem.note ?? "") + ")"))
                            .font(.subheadline)
                        let place = [problem.section ?? "", problem.bag ?? ""].filter { !$0.isEmpty }.joined(separator: " · ")
                        if !place.isEmpty { Text(place).font(.caption).foregroundStyle(.secondary) }
                    }
                    Spacer(minLength: 8)
                    if finished {
                        Label("Erledigt", systemImage: "checkmark").font(.footnote.weight(.semibold)).foregroundStyle(FleetTheme.green)
                    } else {
                        Button { Task { await refill(run, [problem]) } } label: {
                            if busy == run.id + "/" + problem.key { ProgressView() } else { Text("Aufgefüllt") }
                        }
                        .buttonStyle(FleetActionStyle(compact: true))
                        .disabled(busy != nil)
                    }
                }
            }
            if open.count > 1 {
                Button { Task { await refill(run, open) } } label: {
                    if busy == run.id { ProgressView() } else { Text("Alle \(open.count) aufgefüllt") }
                }
                .buttonStyle(FleetActionStyle(prominent: true))
                .disabled(busy != nil)
            }
        }
    }

    private func load() async {
        error = ""
        do { data = try await api.vehicleChecks() }
        catch { self.error = "Konnte nicht geladen werden. " + error.localizedDescription }
    }

    private func refill(_ run: RefillRun, _ problems: [RefillProblem]) async {
        let who = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !who.isEmpty else { error = "Bitte deinen Namen eintragen, bevor du etwas als aufgefüllt meldest."; return }
        HelperName.saved = who
        error = ""
        busy = problems.count == 1 ? run.id + "/" + problems[0].key : run.id
        defer { busy = nil }
        do {
            _ = try await api.post("/api/checklist-refill", ["id": run.id, "name": who, "key": api.key, "keys": problems.map(\.key)])
            withAnimation { for problem in problems { done.insert(run.id + "/" + problem.key) } }
            notice = "Danke! Als aufgefüllt gespeichert."
        } catch {
            self.error = error.localizedDescription
        }
    }
}

/// Hinweis mit Symbol, optional mit „Erneut versuchen“.
struct HelperMessage: View {
    let symbol: String
    let text: String
    var retry: (() -> Void)?
    var body: some View {
        VStack(spacing: 14) {
            Image(systemName: symbol).font(.system(size: 40)).foregroundStyle(.secondary).accessibilityHidden(true)
            Text(text).multilineTextAlignment(.center)
            if let retry { Button("Erneut versuchen", action: retry).buttonStyle(FleetActionStyle()) }
        }
        .padding(32)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

enum HelperFormat {
    static func day(_ ms: Double) -> String {
        Date(timeIntervalSince1970: ms / 1000).formatted(date: .numeric, time: .omitted)
    }
    /// Farben der Modultaschen wie auf der Webseite.
    static func bagColor(_ name: String?) -> Color {
        switch name ?? "" {
        case "rot": Color(red: 0.85, green: 0.23, blue: 0.17)
        case "grün": Color(red: 0.31, green: 0.66, blue: 0.36)
        case "lila": Color(red: 0.42, green: 0.23, blue: 0.6)
        case "blau": Color(red: 0.23, green: 0.35, blue: 0.6)
        case "schwarz": Color(red: 0.11, green: 0.11, blue: 0.11)
        case "gelb": Color(red: 0.95, green: 0.87, blue: 0.23)
        case "orange": Color(red: 0.91, green: 0.45, blue: 0.18)
        case "magenta": Color(red: 0.72, green: 0.16, blue: 0.56)
        case "grau": Color(red: 0.73, green: 0.73, blue: 0.73)
        case "dunkelgrün": Color(red: 0.25, green: 0.36, blue: 0.17)
        default: Color.secondary.opacity(0.4)
        }
    }
}
