import SwiftUI

/// Rollen wie in users.mjs auf dem Server.
enum UserRole: String, CaseIterable, Identifiable {
    case admin, dispatch, material, viewer
    var id: String { rawValue }
    var title: String {
        switch self {
        case .admin: "Verwaltung"
        case .dispatch: "Disposition"
        case .material: "Materialwart"
        case .viewer: "Einsicht"
        }
    }
    var detail: String {
        switch self {
        case .admin: "Alles, auch Einstellungen und Benutzer"
        case .dispatch: "Anfragen, Buchungen, Fahrzeuge, Mängel, Werkstatt"
        case .material: "Materialmeldungen, Ersatz und Sperren"
        case .viewer: "Fahrzeuge, Anfragen und Kalender nur ansehen"
        }
    }
}

/// Benutzerverwaltung für Personen mit der Rolle Verwaltung (gleiche Endpunkte wie im Web).
struct UserList: View {
    @Environment(FleetStore.self) private var store
    private var users: [Record] { store.data.rows("users") }
    private var me: String { store.data.object("me").text("email") }
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                NavigationLink { UserEditor(user: nil) } label: {
                    ContentCard { MenuRow(title: "Person hinzufügen", detail: "Anmeldung per E-Mail-Code", symbol: "person.badge.plus") }
                }
                SectionHeading(title: "Personen", detail: "\(users.count)")
                if users.isEmpty {
                    ContentCard { Text("Noch niemand eingetragen.").foregroundStyle(.secondary) }
                }
                ForEach(users, id: \.emailKey) { user in
                    NavigationLink { UserEditor(user: user) } label: {
                        ContentCard {
                            MenuRow(
                                title: user.text("name").isEmpty ? user.text("email") : user.text("name"),
                                detail: summary(user),
                                symbol: user.text("email") == me ? "person.crop.circle.fill" : "person.crop.circle")
                        }
                    }
                }
            }.padding(20).buttonStyle(.plain)
        }
        .background(FleetTheme.canvas)
        .navigationTitle("Benutzer")
        .refreshable { try? await store.refresh() }
    }
    private func summary(_ user: Record) -> String {
        let roles = (user.fields["roles"] as? [String] ?? []).compactMap { UserRole(rawValue: $0)?.title }
        let mail = user.text("name").isEmpty ? "" : user.text("email") + " · "
        return mail + (roles.isEmpty ? "Keine Rolle" : roles.joined(separator: ", "))
    }
}

struct UserEditor: View {
    @Environment(FleetStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let user: Record?
    @State private var email = ""
    @State private var name = ""
    @State private var roles: Set<UserRole> = []
    @State private var loaded = false
    private var isNew: Bool { user == nil }
    private var isMe: Bool { !isNew && user?.text("email") == store.data.object("me").text("email") }
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                ContentCard(title: "Person", symbol: "person") {
                    if isNew {
                        FleetTextField(title: "E-Mail-Adresse", text: $email, placeholder: "name@beispiel.de")
                            .textInputAutocapitalization(.never).keyboardType(.emailAddress).autocorrectionDisabled()
                    } else {
                        LabeledContent("E-Mail-Adresse", value: email)
                    }
                    FleetTextField(title: "Name (optional)", text: $name, placeholder: "Vor- und Nachname")
                }
                ContentCard(title: "Rollen", symbol: "person.2.badge.key") {
                    ForEach(UserRole.allCases) { role in
                        Toggle(isOn: Binding(
                            get: { roles.contains(role) },
                            set: { if $0 { roles.insert(role) } else { roles.remove(role) } })) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(role.title).font(.headline)
                                Text(role.detail).font(.footnote).foregroundStyle(.secondary)
                            }
                        }
                    }
                    if isMe && !roles.contains(.admin) {
                        Text("Ohne Verwaltung kannst du danach keine Benutzer mehr ändern.")
                            .font(.footnote).foregroundStyle(FleetTheme.amber)
                    }
                }
                ActionButton(title: isNew ? "Hinzufügen" : "Speichern", prominent: true) {
                    try await store.action("/api/users/save", [
                        "email": email.trimmingCharacters(in: .whitespaces).lowercased(),
                        "name": name.trimmingCharacters(in: .whitespaces),
                        "roles": UserRole.allCases.filter(roles.contains).map(\.rawValue),
                    ])
                    dismiss()
                }
                if !isNew && !isMe {
                    ActionButton(title: "Person entfernen", role: .destructive, confirm: true) {
                        try await store.action("/api/users/delete", ["email": email])
                        dismiss()
                    }
                    Text("Laufende Anmeldungen der Person werden sofort beendet.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
            }.padding(20)
        }
        .background(FleetTheme.canvas)
        .navigationTitle(isNew ? "Neue Person" : "Person")
        .onAppear {
            guard !loaded, let user else { loaded = true; return }
            email = user.text("email")
            name = user.text("name")
            roles = Set((user.fields["roles"] as? [String] ?? []).compactMap(UserRole.init(rawValue:)))
            loaded = true
        }
    }
}

private extension Record {
    var emailKey: String { text("email") }
}
