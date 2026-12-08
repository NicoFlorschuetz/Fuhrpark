# Auftrag für Codex im Projekt Fuhrpark-iOS

Implementiere den Fuhrparkkalender nativ in der bestehenden SwiftUI-App. Arbeite im Ordner `/Users/nicofl/Desktop/Johanniter Fuhrpark/Fuhrpark-iOS`. Das zugehörige Backend findest du im Nachbarordner `../Fuhrpark-Verlauf`. Nutze die bestehende API-Basisadresse und iOS-Sitzung. Der Fuhrparkkalender funktioniert auch ohne Google-Konto. Web und iOS greifen auf dieselben Termine und Buchungen zu.

## Einstieg

Lies in der App zuerst `Fuhrpark/Operations.swift` (Agenda und Kalenderexport), `Fuhrpark/Settings.swift`, `Fuhrpark/FleetService.swift` und die vorhandenen Buchungsmodelle. Prüfe im Backend `calendar-service.mjs`, `calendar-admin.js`, `fleet.mjs`, `worker.mjs` und `tests/fleet-calendar.test.mjs`. Nutze die vorhandenen SwiftUI-Ansichten, Navigation und API-Fehlerbehandlung. Implementiere die Änderungen im iOS-Projekt. Der Server stellt die benötigten Endpunkte bereits bereit.

## Kalender in der App

- Zeige Monats- und Wochenansicht mit Tagesdetails. Stelle freigegebene Buchungen, Werkstatttermine, eigene Planungstermine und externe Termine unterscheidbar dar. Zeige bei externen Einträgen Namen und Farbe der Quelle. Mehrtägige und ganztägige Termine müssen an den richtigen Tagen erscheinen.
- Die Verwaltung kann eigene Termine anlegen, bearbeiten und löschen. Solche Einträge dienen der Planung. Wer ein Fahrzeug reserviert, verwendet den Buchungsablauf mit serverseitiger Verfügbarkeitsprüfung. Externe Termine sind schreibgeschützt. Berücksichtige vorhandene Berechtigungen. Der Materialwart hat keine Fuhrpark-Administrationsrechte.
- Behalte bestehende Buchungs- und Werkstattdetails und vermeide doppelte Anzeigen der zugehörigen Google-Kopien. Stelle den Buchungsstatus bei syncState = local als „Im Fuhrparkkalender gespeichert“ dar. Zeige Quellenfehler an der jeweiligen Quelle. Übernimm Sperren und unklare Verfügbarkeit aus dem Backend.
- Nutze für Werkstatttermine die bestehende Terminliste und calendarRange aus dem Bootstrap. Beachte bei Abruf und Darstellung Europe/Berlin, Sommerzeit und das exklusive Ende. Ein ganztägiger 5. Dezember wird als 5. Dezember angezeigt und endet technisch am 6. Dezember um 00:00 Uhr.

## Schnittstelle und Einstellungen

Alle Verwaltungsaufrufe laufen über den bestehenden authentifizierten API-Client mit seinen Schreibschutz-Headern. Verwende die API-Modelle des aktuellen Backends als Referenz.

| Aufruf | Verhalten |
| --- | --- |
| GET /api/calendar?month=YYYY-MM oder ?week=YYYY-MM-DD | Bisherige Felder reservations, events und googleError sowie entries, externalEvents und sourceWarnings. Optionale neue Arrays beim Decodieren älterer Antworten mit leerem Standardwert behandeln. |
| POST /api/calendar/entries | Anlegen mit title, start, end und allDay. Start und Ende sind lokale Strings im Format YYYY-MM-DDTHH:mm. Ändern zusätzlich mit id und ganzzahliger version. |
| GET /api/calendar/settings | Liefert sources und links mit id, version, name und vehicleId. Quellen enthalten zusätzlich color. Ein leeres vehicleId steht bei Quellen für reine Anzeige und bei Abos für den gesamten Fuhrpark. |
| POST /api/calendar/sources | Anlegen mit name, url, color (#RRGGBB) und vehicleId. Beim Bearbeiten zusätzlich id und version mitsenden. Ein leeres URL-Feld behält den bisherigen Link. Biete die Auswahl „Nur anzeigen“ oder ein bestimmtes Fahrzeug an. Belegte Zeiten einer zugeordneten Quelle sperren dieses Fahrzeug. |
| POST /api/calendar/links | Neues Abo mit name und vehicleId anlegen. Die Antwort enthält id, version und einmalig url. Biete sofort Kopieren und das native Teilen-Menü an. Die Einstellungsübersicht enthält keine geheimen URLs. |
| Löschen bzw. Widerrufen | POST an denselben Endpunkt mit action = delete, id und version. Bei einer Versionskollision die aktuelle Liste neu laden und die Änderung dem Nutzer erneut anbieten. |

Eigene Termine enthalten id, version, title, start, end und allDay. Externe Termine enthalten id, sourceId, source, color, title, start, end, location, assetIds und blocks. Ganztägige externe Werte haben das Format YYYY-MM-DD, Termine mit Uhrzeit enthalten eine ISO-Zeitangabe. Quellenwarnungen liefern source, sourceId, vehicleId und message. Die Serverantwort bleibt maßgeblich für Fahrzeugvorschläge und Freigabe.

Ordne die Konfiguration unter „Einstellungen → Kalender“ ein. Erlaube lesbare ICS-Abonnementlinks von Google, Outlook und iCloud gemäß Servervalidierung. Der Export als einzelne Datei und das fortlaufende Kalender-Abo sind unterschiedliche Aktionen. Kennzeichne den privaten Abo-Link als Lesezugang und erkläre den Widerruf. Verwende die URL unverändert aus der Erstellungsantwort. Vermeide URLs und Token in Logs, Telemetrie und Fehlermeldungen.

## Abnahme

Baue die App für einen verfügbaren iOS-Simulator und führe die relevanten Tests aus. Prüfe mit lokalen Fixtures insbesondere ganztägige und mehrtägige Termine, einen Sommerzeitwechsel, paralleles Bearbeiten, einen nicht erreichbaren Fahrzeugkalender, Buchung ohne Google, die Rollentrennung und die einmalige Anzeige des Abo-Links. Prüfe im Simulator mindestens das Anlegen, Ändern und Löschen eines eigenen Termins und die Einstellungen. Verwende Testdaten für Schreibvorgänge. Berichte, was du umgesetzt und getestet hast und welche Prüfungen noch offen sind.
