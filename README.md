# Johanniter Fuhrpark

Fahrzeugplanung und Fuhrparkverwaltung: Website mit Verwaltung und öffentlichen Formularen, native iOS-App und ein früher lokaler Prototyp.

## Aufbau

| Ordner | Inhalt |
| --- | --- |
| `Fuhrpark-Verlauf/` | Produktive Webverwaltung (Worker mit D1-Datenbank, ausgeliefert über ChatGPT Sites) |
| `Fuhrpark-Verlauf/admin/` | Verwaltungsoberfläche: `index.js` (Einstieg), `dom.js`, `main.js` und Fachmodule, `admin.css` |
| `Fuhrpark-Verlauf/*.mjs` | Server-Module; Einstieg `worker.mjs`, dazu `security-headers.mjs` (CSP) und `rate-limit.mjs` |
| `Fuhrpark-Verlauf/drizzle/` | Datenbank-Migrationen; neue Migrationen auch in `meta/_journal.json` eintragen |
| `Fuhrpark-Verlauf/tests/` | Regressionstests gegen das gebaute Bundle mit SQLite |
| `Fuhrpark-iOS/` | Native SwiftUI-App, siehe `Fuhrpark-iOS/PROJEKT.md` |
| `online/`, Wurzelordner | Ältere Varianten und der lokale Python-Prototyp (unten beschrieben) |

`.private/` (DB-Snapshots, alte Git-Verzeichnisse) ist von der Versionsverwaltung ausgeschlossen.

## Webverwaltung bauen und prüfen

```bash
cd Fuhrpark-Verlauf
npm install
npm run build
node --test tests/*.test.mjs
python3 tests/vehicle-change-mail.test.py
```

Der Build bündelt Server und Verwaltungsoberfläche mit esbuild und bricht ab, wenn ein Import fehlt oder ein Bezeichner nirgends deklariert ist. Ergebnis ist `dist/server/index.js`.

Sicherheit: Alle HTML-Seiten erhalten eine Content-Security-Policy, die Inline-Skripte nur über ihren Hash erlaubt. Inline-Handler wie `onclick="…"` funktionieren deshalb nicht; stattdessen `addEventListener` verwenden. Die öffentlichen Formulare sind je IP-Adresse und Stunde begrenzt.

Datenbank: Häufig abgefragte Felder der Anfragen (`req_start`, `req_status`, `request_group` …) sind generierte Spalten aus `requests.data` (Migration 0027). Geschrieben wird weiterhin nur `data`.

## Eigene Cloudflare-Instanz

`Fuhrpark-Verlauf/wrangler.toml` beschreibt die Instanz `wuerzburg.fuhrpark-planer.de` (Worker, D1, R2, Cron jede Minute).

- Anmeldung: Sind `ACCESS_TEAM_DOMAIN` und `ACCESS_AUD` gesetzt, schützt Cloudflare Access nur den Pfad `/anmelden`. Die App prüft dort das signierte Access-JWT und setzt ein eigenes Sitzungs-Cookie (`fp_session`, 12 Stunden). `/abmelden` beendet beide Sitzungen. Ohne diese Werte gilt weiter die ChatGPT-Anmeldung.
- `PUBLIC_ORIGIN` bestimmt die Adresse in Mail-Links und im Google-Hinweis.
- Secrets: `npx wrangler secret put FUHRPARK_ADMIN_EMAIL` (ebenso `APNS_*`).
- Die Verwaltungsadresse lässt sich danach in der App unter Einstellungen → Verwaltung ändern; `FUHRPARK_ADMIN_EMAIL` gilt nur, solange dort keine gespeichert ist. Notfall-Rücksetzung: `npx wrangler d1 execute DB --remote --command "DELETE FROM settings WHERE name='adminEmail'"`.
- Cloudflare Access lässt jede E-Mail-Adresse mit Einmal-Code zu; wer Verwaltung oder Materialwart ist, entscheidet allein die App.
- Deploy: `npx wrangler deploy`, Migrationen: `npx wrangler d1 migrations apply DB --remote`.

# Lokaler Prototyp

Zielkalender: juh.fuhrpark@gmail.com

## Start auf dem Mac

`Start.command` doppelklicken. Alternativ im Terminal in diesem Ordner `python3 server.py` ausführen und http://localhost:8765 öffnen. Python 3.9 oder neuer wird benötigt; keine zusätzlichen Python-Pakete.

Die index.html allein bietet keine Google-Verbindung. Der Server bindet ausschließlich an die lokale Adresse 127.0.0.1. Es gibt noch keine Benutzeranmeldung; nicht öffentlich bereitstellen.

## Eigene Adresse auf dem Mac

Für `http://fuhrpark.test:8765` im Finder einmal `Mac-Adresse.command` öffnen. Nach Bestätigung ergänzt das Skript mit macOS-Administratorrechten einen lokalen Namenseintrag und startet denselben Python-Server. Für spätere Starts genügt `Start.command`. Das Terminalfenster während der Nutzung offen lassen. Mit Strg+C beendest du den Server. Die Adresse gilt ausschließlich auf diesem Mac. Die für Google registrierte Rücksprungadresse bleibt `http://localhost:8765/oauth/callback`. Zum Entfernen des Namens den Eintrag `127.0.0.1 fuhrpark.test` aus `/etc/hosts` löschen.

## Google einmalig einrichten

1. https://console.cloud.google.com/ mit dem Kalenderkonto öffnen und ein Projekt für die Fuhrparkverwaltung erstellen.
2. Die Google Calendar API aktivieren.
3. Google Auth Platform konfigurieren. Bei externem Testbetrieb juh.fuhrpark@gmail.com als Testnutzer hinzufügen.
4. OAuth-Client vom Typ **Webanwendung** erstellen. Weiterleitungs-URI exakt: `http://localhost:8765/oauth/callback`.
5. Client-JSON herunterladen. In der lokalen Website unter **Kalender & Infos** importieren.
6. **Mit Google verbinden** auswählen und Zugriff bei Google erteilen. Anschließend öffnet sich wieder **Kalender & Infos**. Die Anwendung prüft automatisch die Erreichbarkeit und das Schreibrecht im Zielkalender.
7. Mit **Verbindung prüfen** kannst du diesen Zugriff jederzeit erneut prüfen. Die Prüfung legt keinen Testtermin an. „Autorisiert“ bedeutet lediglich, dass Zugangstokens gespeichert sind; erst die erfolgreiche Zugriffsprüfung bestätigt das Kalender-Schreibrecht zum Prüfzeitpunkt.

Der beantragte Scope `calendar.events` kann Termine in den für das Konto zugänglichen Kalendern lesen und bearbeiten. Die Anwendung verwendet ausschließlich die oben festgelegte Kalender-ID. Zugangsdaten nicht in Chats posten. Bei Google im Testmodus können Refresh-Tokens zeitlich begrenzt sein; dauerhaften Betrieb vor Veröffentlichung gesondert einrichten.

## Ablauf

- Neue Anfragen sind offen und erzeugen noch keinen Termin.
- Freigabe erstellt einen Termin; Änderungen an freigegebenen Anfragen aktualisieren ihn.
- Ablehnung, Zurücksetzen auf offen oder Stornierung entfernen den von der Anwendung verwalteten Termin.
- Bei Google-Fehlern bleibt der Vorgang als **Kalenderabgleich ausstehend** markiert. Anfrage erneut speichern, um den Vorgang zu wiederholen. Keine automatische Hintergrund-Wiederholung.
- Stabile Event-IDs verhindern doppelte Termine bei wiederholtem Speichern.
- Zeiten werden serverseitig als Europe/Berlin interpretiert.
- Bestehende Google-Termine werden als Belegung erkannt, wenn der exakte Fahrzeugrufname im Titel steht oder sie von der Anwendung entsprechend markiert sind. Andere Termine werden nicht als Fahrzeugsperre behandelt. Gleichzeitige externe Google-Änderungen können nicht atomar ausgeschlossen werden.
- Synchronisierung geht von der Website zu Google. Änderungen direkt in Google werden nicht in die Anfrage zurückgeschrieben.
- Vorhandene Browser-Demoanfragen werden nicht automatisch übernommen; der Server startet mit einer leeren Anfrageliste.

## Daten und Betrieb

Anfragen, Client-Konfiguration und Tokens liegen in `.private/` mit eingeschränkten Dateirechten. Der Webserver liefert ausschließlich index.html und die definierten API-Endpunkte aus; der private Ordner ist nicht über HTTP abrufbar. Dateien sind nicht zusätzlich verschlüsselt. Nur auf einem vertrauenswürdigen Mac erproben.

Vor einem gemeinsamen Echtbetrieb fehlen insbesondere Benutzerrollen, Adminanmeldung, HTTPS-Hosting, Backups und ein verbindliches Konzept für Aufbewahrung und Zugriffsrechte.

## Prüfung

`python3 test_server.py`

Die automatisierten Tests prüfen unter anderem Winter-/Sommerzeit, Überschneidungen, stabile Kalender-IDs, Aktualisierung, Stornierung, Google-Konflikte, OAuth mit PKCE und einmaligen States, abgelehnte Berechtigungen, Token-Erneuerung und Kalender-Schreibrechte mit simulierten API-Antworten. Die HTTP-Endpunkte werden ohne offenen Netzwerkport geprüft. Ein echter Google-Test benötigt die fertige Autorisierung und den laufenden lokalen Server.

## Stand nach Übernahme am 24.11.2026

Der Prototyp wurde aus dem bisherigen Ausgabeordner in diesen Projektordner übernommen. Im bisherigen privaten Datenordner lagen keine Zugangsdaten oder Anfragen. Der ursprüngliche Ausgabeordner bleibt bestehen.

Der Serverstart aus der Codex-Ausführungsumgebung wird weiterhin durch deren lokale Netzwerkberechtigungen blockiert. Das ist unabhängig von der Google-Einrichtung. Starte `Start.command` direkt im Finder auf dem Mac. Die Google-Cloud-Einrichtung und Autorisierung sind noch ausstehend; ein echter Kalenderabgleich wurde noch nicht durchgeführt.

Die Prüfung verwendet die von Google zurückgegebene Kalenderrolle (`accessRole`); `owner`, `writer` und `writerWithoutPrivateAccess` erlauben das Bearbeiten von Terminen. Sie zeigt den Zeitpunkt der letzten Prüfung an und ersetzt keine Prüfung bei einer späteren Freigabe. Bei Serverneustart wird der Prüfstatus zurückgesetzt.

Technische Referenzen: [Google OAuth für Webserver](https://developers.google.com/identity/protocols/oauth2/web-server), [Events.list und Kalenderrollen](https://developers.google.com/workspace/calendar/api/v3/reference/events/list).
