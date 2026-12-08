# Johanniter Fuhrpark für iPhone

Öffne in Codex den übergeordneten Ordner `Johanniter Fuhrpark`. Er enthält sowohl das Xcode-Projekt `Fuhrpark-iOS/Fuhrpark.xcodeproj` als auch die Webverwaltung in `Fuhrpark-Verlauf`. Für einen neuen Chat reicht zum Beispiel „Lies Fuhrpark-iOS/PROJEKT.md und ergänze in der nativen Fahrzeugakte …“.

## Architektur

Die native Oberfläche verwendet SwiftUI. `FleetService.swift` lädt Verwaltungsdaten mit URLSession vom produktiven Fuhrpark-Worker. App und Website teilen Fahrzeuge, Buchungen, Sperren, Mängel, Werkstatttermine und die vorhandene Kalender- und Mailanbindung. Die App benötigt eine Netzwerkverbindung.

| Aufgabe | iOS-Quellcode | Web- und Serverreferenz in Fuhrpark-Verlauf |
| --- | --- | --- |
| Anmeldung und API | FleetService.swift | ios-session.mjs, worker.mjs |
| Fahrzeugtafel und Stammdaten | FuhrparkApp.swift | fleet.mjs, admin/operations.js |
| Anfragen, Freigaben und Direktbuchung | Bookings.swift | worker.mjs, direct-booking.html |
| Mängel, Verlauf und Werkstatt | Maintenance.swift | defects.mjs, workshop.mjs |
| Aufgaben, Kalender und Ersatzfahrzeuge | Operations.swift | admin/operations.js, fleet.mjs, replacement-alerts.mjs |
| E-Mail und Google-Verbindung | Settings.swift | mail.mjs, worker.mjs |

Die Anmeldung und etwaige Google-Freigaben verwenden den Systemdialog von iOS. Das Backend prüft das freigeschaltete Verwaltungskonto. Eine bestätigte Gerätesitzung gilt 30 Tage. Der Schlüsselbund speichert die Geräteberechtigung. Abmelden widerruft sie auf dem Server. Die App umfasst die Fuhrparkverwaltung. Materialbedingte Sperren werden angezeigt, die Materialwartrolle und die öffentlichen Formulare bleiben auf der Website.

## Fachliche Vereinbarungen

- Bei der Direktbuchung schlägt der Server verfügbare Fahrzeuge vor und prüft beim Speichern den Zeitraum erneut. Für einen Anhänger gehört ein verfügbares Zugfahrzeug zur Auswahl.
- Öffentliche Typanfragen bleiben bis zur Freigabe offen. Sammelanfragen haben einzeln bearbeitbare Positionen.
- Zeiten gelten in Europe/Berlin. Ganztägige Buchungen verwenden ein exklusives Enddatum auf dem Server und ein einschließliches Enddatum im Editor.
- Anfragen, Mängel und Werkstatttermine übermitteln beim Bearbeiten die geladene Version. Das Backend prüft zwischenzeitliche Änderungen.
- Beim Beheben eines Mangels wird die Reparatur aus einem geplanten Werkstatttermin entfernt. Bleiben weitere Mängel am Termin, bleibt er bestehen.

## Weiterentwickeln und prüfen

In Xcode das Schema **Fuhrpark** ausführen. Für lokale Server-Regressionstests im Ordner `Fuhrpark-Verlauf` einmalig `npm install`, dann `npm run build`, dann `node --test tests/*.test.mjs` und `python3 tests/vehicle-change-mail.test.py` ausführen. Die Tests verwenden temporäre Testdaten. Schreibaktionen mit einem angemeldeten Konto in der regulären iPhone-App ändern dagegen den echten Fuhrpark.

Eine neue iOS-Oberfläche wird im Xcode-Projekt gebaut. Änderungen am gemeinsamen API-Vertrag müssen auch im Worker umgesetzt, getestet und für das bestehende Sites-Projekt veröffentlicht werden.
