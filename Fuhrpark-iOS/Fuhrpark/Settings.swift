import SwiftUI
import UniformTypeIdentifiers

struct SettingsPage: View {
  @Environment(FleetStore.self) var store
  let mail: Bool
  var accountOnly = false
  @State private var preferences = Record()
  @State private var importing = false
  @State private var message = ""
  private var service: Record { store.data.object("mail") }
  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 18) {
      if !mail {
        NavigationLink { NotificationSettings() } label: {
          ContentCard {
            MenuRow(title: "Benachrichtigungen", detail: "Push-Mitteilungen auf diesem iPhone", symbol: "bell.badge")
          }
        }
      }
      if !accountOnly {
      ConnectionSummary(
        title: mail ? "E-Mail" : "Google Kalender",
        detail: mail ? "\(service.number("pending")) Nachrichten in der Warteschlange" : store.data.text("calendar"),
        connected: mail ? service.flag("enabled") : store.data.flag("connected"),
        symbol: mail ? "envelope.fill" : "calendar")
      if mail {
        ContentCard(title: "Gmail", symbol: "link") {
          LabeledContent("Verbindung", value: service.flag("enabled") ? "Verbunden" : "Ausstehend")
          LabeledContent("Warteschlange", value: String(service.number("pending")))
          if !service.text("error").isEmpty { Text(service.text("error")) }
          ActionButton(title: "Gmail verbinden") {
            try await store.connectGoogle("/api/mail/connect", [:])
          }
          ActionButton(title: "Testmail senden", confirm: true) {
            try await store.action("/api/mail/test", [:])
            message = "Testmail zum Versand angenommen."
          }
          ActionButton(title: "Versand erneut versuchen") {
            try await store.action("/api/mail/retry", [:])
            message = "Warteschlange geprüft."
          }
        }
        ContentCard(title: "Benachrichtigungen", symbol: "bell") {
          FleetTextField(title: "Empfänger Verwaltung", text: string("adminRecipient"))
            .textInputAutocapitalization(.never).keyboardType(.emailAddress)
          FleetTextField(title: "Antwortadresse", text: string("replyTo")).textInputAutocapitalization(.never)
            .keyboardType(.emailAddress)
          ForEach(["new", "revision", "receipt", "decision", "cancel", "afterGroup"], id: \.self) {
            k in
            Toggle(
              [
                "new": "Neue Anfrage", "revision": "Änderungswünsche",
                "receipt": "Eingangsbestätigung", "decision": "Entscheidung und Fahrzeugwechsel",
                "cancel": "Stornierung", "afterGroup": "Entscheidungen je Anfrage bündeln",
              ][k] ?? k,
              isOn: Binding(get: { preferences.flag(k) }, set: { preferences.fields[k] = $0 }))
          }
          ForEach(["adminCadence", "applicantCadence"], id: \.self) { k in
            FleetSelection(title: k == "adminCadence" ? "Verwaltung" : "Antragstellende",
              selection: string(k), choices: [
                SelectionChoice(id: "immediate", title: "Sofort"),
                SelectionChoice(id: "hourly", title: "Stündlich"),
                SelectionChoice(id: "daily", title: "Täglich")
              ])
          }
          ActionButton(title: "Versandeinstellungen speichern") {
            try await store.action("/api/mail/preferences", preferences.fields)
            message = "Versandeinstellungen gespeichert."
          }
        }
      } else {
        NavigationLink { CalendarSettingsPage() } label: {
          ContentCard { MenuRow(title: "Kalender", detail: "Anzeige, Zielkalender, Quellen und Abos", symbol: "calendar") }
        }
        ContentCard(title: "Google Kalender", symbol: "calendar") {
          LabeledContent("Kalender", value: store.data.text("calendar"))
          LabeledContent(
            "Verbindung", value: store.data.flag("connected") ? "Verbunden" : "Ausstehend")
          LabeledContent(
            "Webclient", value: store.data.flag("configured") ? "Hinterlegt" : "Ausstehend")
          Button("Google-Webclient importieren") { importing = true }.buttonStyle(FleetActionStyle())
          ActionButton(title: "Google Kalender verbinden") {
            try await store.connectGoogle("/api/connect", [:])
          }
          ActionButton(title: "Verbindung prüfen") {
            try await store.action("/api/calendar/check", [:])
            message = store.data.object("calendarCheck").text("message", "Prüfung abgeschlossen.")
          }
          ActionButton(title: "Kalenderänderungen abgleichen") {
            var cursor = ""
            repeat {
              let r = try await store.action("/api/calendar/reconcile", ["cursor": cursor])
              cursor = r.text("next")
            } while !cursor.isEmpty
            try await store.refresh()
            message = "Kalenderabgleich abgeschlossen."
          }
        }
        if let id = store.data.object("migration").fields["id"] as? String {
          ContentCard(title: "Google-Client wechseln", symbol: "arrow.left.arrow.right") {
            ActionButton(title: "Neuen Kalenderzugang freigeben") {
              try await store.connectGoogle("/api/migration/calendar", ["id": id])
            }
            ActionButton(title: "Neuen Gmail-Zugang freigeben") {
              try await store.connectGoogle("/api/migration/mail", ["id": id])
            }
            ActionButton(title: "Wechsel aktivieren", confirm: true) {
              try await store.action("/api/migration/activate", ["id": id])
              message = "Neuer Google-Client aktiv."
            }
          }
        }
      }
      }
      if !mail && store.signedIn {
        ContentCard(title: "Konto", symbol: "person.crop.circle") {
          ActionButton(title: "Auf diesem iPhone abmelden", role: .destructive, confirm: true, readOnlyAllowed: true) {
            try await store.logout()
          }
        }
      }
      if !message.isEmpty { Text(message) }
      }.padding(20).buttonStyle(.plain)
    }.background(FleetTheme.canvas).navigationTitle(mail ? "E-Mail" : "Einstellungen")
      .onAppear { preferences = service.object("preferences") }
      .fileImporter(isPresented: $importing, allowedContentTypes: [.json]) { result in
        Task {
          do {
            let url = try result.get()
            let allowed = url.startAccessingSecurityScopedResource()
            defer { if allowed { url.stopAccessingSecurityScopedResource() } }
            guard
              let body = try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? Fields
            else { throw FleetError("Ungültige JSON-Datei.") }
            try await store.action("/api/config", body)
            message = "Google-Webclient importiert."
          } catch { message = error.localizedDescription }
        }
      }
  }
  private func string(_ k: String) -> Binding<String> {
    Binding(get: { preferences.text(k) }, set: { preferences.fields[k] = $0 })
  }
}
