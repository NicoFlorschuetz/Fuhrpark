# Lokale Backend-Erweiterung für Offline/Übergabe

`mobile-offline-handover.patch` ist bereits im benachbarten Projekt `Fuhrpark-Verlauf` eingetragen. Nicht erneut anwenden. Kein Deployment und keine Live-Migration durchgeführt.

Enthalten:
- `GET /api/session`: aktuelle vorhandene Rollen und stabile kontogebundene Kennung, nur für gültige native Sitzung.
- Lokaler Logout bleibt unabhängig von der Erreichbarkeit; `/api/device-logout` kann eine noch gültige Sitzung auch nach Rollenentzug widerrufen.
- `GET/POST /api/handover?role=fleet|material&vehicle=…`: Rollenprüfung, Snapshot, idempotente Kenntnisnahme. Client übermittelt weder verbindliche Identität noch Zeitpunkt.
- `drizzle/0024_mobile_handover.sql`: neue Tabellen und Revisions-Trigger. Ausschließlich in temporären Testdatenbanken ausgeführt.
- `tests/mobile.test.mjs`: Rollen, Widerruf, Übergaben und erneute Mängelübermittlung.
- Die vorhandene `/api/defect-report`-Idempotenz wird unverändert genutzt; die App speichert requestKey und friert nach dem ersten Versuch die Nutzlast ein.

Vor späterer Freigabe: Migration 0024 mit dem bestehenden Verfahren ausführen, Backend veröffentlichen, anschließend App/Geräteabnahme. Dies wurde hier ausdrücklich nicht vorgenommen. Ohne neue Session-API bleibt die App bei der Kontoprüfung, statt Rollen zu erraten.

Abnahme und Grenzen: `Tests/OFFLINE-ABNAHME.md` im iOS-Projekt.
