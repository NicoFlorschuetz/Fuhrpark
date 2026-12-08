# Offline, QR und Übergabe – Stand 06.12.2026

Keine Veröffentlichung, keine Live-Migration, keine echten Mängelmeldungen. Auf die letzte Anweisung hin keine Simulatorausführung. Das aktive Xcode-Schema ist wieder Fuhrpark.

## Umsetzung

1. Kalender und Material: selektionsgebundene Snapshots, bestehende Daten während Refresh, Zeitstempel, Fehlerhinweis und Wiederholen; Generationsprüfung verwirft späte Antworten. Zeitraum-/Filterwechsel im Kalender zeigen keine vorherige Belegung. Kalenderstand ist ausdrücklich keine verbindliche Verfügbarkeit; Änderungen bleiben servergeprüft.
2. Sitzung: lokale Abmeldung vor dem Netzwerkaufruf, Keychain-Löschung mit zusätzlicher Sperrmarkierung, Leeren des Sitzungszustands, Ungültigmachen laufender Antworten, begrenzter Widerrufsversuch ohne gespeichertes Retry-Token. Letzter Bereich pro serverseitigem Konto, aktuelle Rollenprüfung vor Einstieg. Bei Serverausfall nach Neustart sind nur kontogebundene lokale Entwürfe zugänglich.
3. QR: bekannte HTTPS-Meldeadresse und Fahrzeugparameter, anschließende Prüfung gegen die aktuelle Fahrzeugliste. Fremde/mehrdeutige/unbekannte Codes werden abgewiesen. Fahrzeug-/Materialmeldung, Kamera, Mediathek und manuelle Fahrzeugwahl. Offline kann ein QR nicht neu bestätigt werden; manuelle Auswahl nutzt die zuletzt bestätigte Liste.
4. Entwürfe: AES-GCM, eigener Keychain-Schlüssel pro Konto, Dateischutz, Ausschluss von Backups. Text und Foto persistieren gemeinsam. Stabiler requestKey; nach erstem Versandversuch unveränderliche Nutzlast für sichere Wiederholung. Status Gemeldet erst nach received:true. Versand wird ausdrücklich ausgelöst bzw. wiederholt, kein automatischer Hintergrundversand. Lokale Entwürfe ändern keinen Fahrzeugstatus.
5. Übergabe: pro Fahrzeug offene Fahrzeug-/Materialmängel, Sperren und nächste bestätigte Buchung. Rollengetrennte Detailinhalte und serverseitige Kenntnisnahme mit Konto, Rolle, Zeitpunkt, Revision und Snapshot. Keine Freigabe durch Kenntnisnahme. Zugriff über Fahrzeugdetails sowie Materialwart → Fahrzeugübergaben.

## Ausgeführt

- Xcode BuildProject: App erfolgreich gebaut, zuletzt 06.12.2026 12:59.
- Build-for-testing: OfflineAcceptanceTests erfolgreich kompiliert; nicht ausgeführt.
- `python3 Tests/run_offline_checks.py`: 4 Swift-Testing-Tests auf macOS bestanden. Gleiche Ansicht bleibt bei Refresh sichtbar; spätes Ergebnis nach Wechsel verworfen; Fehler behält Stand; neuer Zeitraum übernimmt keine Altdaten. Strenge QR-Linkprüfung. Verschlüsseltes Archiv erneut geöffnet, Foto und Schlüssel erhalten, Kontotrennung. Entzogene Rolle verhindert Wiederherstellung des alten Bereichs.
- `python3 Tests/run_calendar_checks.py`: 10 Tests bestanden.
- `python3 Tests/run_material_checks.py`: 2 Tests bestanden.
- Backend isolierte Kopie: `node build.mjs`, danach `node --test tests/mobile.test.mjs tests/push.test.mjs`: 8 Tests bestanden. Aktuelle Rollen und Widerruf nach Rollenentzug; Übergabe-Rechte, serverseitige Identität/Zeit, veralteter Stand, idempotente Bestätigung; wiederholte Fahrzeug-/Materialmeldung ohne doppelte Zeile; bestehende Push-Regressionen. Übertragene Backend-Dateien anschließend bytegleich mit geprüftem Stand verglichen.

## Noch auf einem iPhone zu prüfen

- Sichtbarer Kalender-/Materialrefresh bei langsamem Netz und Wechsel während einer laufenden Anfrage.
- Offline-Abmeldung inklusive echter Keychain sowie Einstieg nach serverseitigem Rollenentzug.
- Physischer Scan eines vorhandenen Ausdrucks, reale Kamera-Berechtigungsablehnung und Aufnahme/Mediathek.
- Entwurf nach echtem App-Neustart und gesperrtem/entsperrtem Gerät; Versand mit absichtlich verlorener Antwort.
- Vollständige Übergabebedienung und Netzabbruch während Bestätigung.

Die Logiktests ersetzen diese Geräteabnahme nicht. Für die neuen APIs muss der vorbereitete Backend-Stand später separat veröffentlicht und Migration 0024 ausgeführt werden. Bis dahin kann die neue App den Kontozugang nicht serverseitig bestätigen.
