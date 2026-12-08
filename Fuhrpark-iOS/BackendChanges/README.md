# Push für Mängel und Materialsperren

Dieser Patch ergänzt das Backend `Fuhrpark-Verlauf` passend zur iOS-App.

- Separater Opt-in für neue Fahrzeugmängel und neue Materialsperren.
- Alte Clients behalten ihre bisherigen Anfrage-Einstellungen; neue Kategorien sind zunächst aus.
- Keine Meldung bei bloßen Änderungen oder zusätzlichen Materialsperren eines bereits materialgesperrten Fahrzeugs.
- Bestehende Anfragen und TÜV-Erinnerungen bleiben unverändert.

## Veröffentlichung

1. Patch im Backend anwenden, sofern noch nicht übernommen: `git apply --check /Pfad/defect-material-push.patch`, dann `git apply /Pfad/defect-material-push.patch`.
2. Datenbankmigration `drizzle/0023_defect_material_push.sql` mit dem bestehenden Migrationsverfahren zuerst ausführen.
3. Backend bauen und veröffentlichen. Die vorhandenen APNs-Schlüssel bleiben gültig.
4. Neue iOS-Version installieren und unter Mehr → Benachrichtigungen die gewünschten Kategorien einschalten. Das registriert die Einstellungen beim Server.
5. Eine neue Mängelmeldung und eine echte Materialsperre auf einem Testfahrzeug prüfen, einschließlich Antippen der Mitteilung.

Lokal geprüft: Xcode-Build sowie fünf Backend-Push-Tests mit SQLite und simuliertem APNs-Versand. Keine Live-Veröffentlichung oder Simulatorprüfung durchgeführt.
