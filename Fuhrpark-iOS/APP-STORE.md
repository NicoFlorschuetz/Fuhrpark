# App Store Connect – alles zum Einfügen

Alle Texte sind auf Apples Längenbegrenzung geprüft. Die Bilder liegen im Ordner `Fuhrpark-iOS/AppStore/`.

## 1. App-Informationen

| Feld | Inhalt |
|---|---|
| Name (max. 30) | `Fuhrpark` – falls vergeben: `Fuhrpark Planer` |
| **Untertitel** (max. 30) | `Fahrzeuge, Anfragen, Material` |
| Primäre Kategorie | Wirtschaft (Business) |
| Sekundäre Kategorie | Produktivität |
| Altersfreigabe | alle Fragen mit „Nein“ beantworten → 4+ |
| Copyright | `2026 Nico Florschütz` |
| **Datenschutz-URL** | `https://wuerzburg.fuhrpark-planer.de/datenschutz` |
| **Support-URL** | `https://wuerzburg.fuhrpark-planer.de/support` |
| **Marketing-URL** | `https://wuerzburg.fuhrpark-planer.de/` |

Hinweis: `https://fuhrpark-planer.de` (ohne „wuerzburg.“) zeigt derzeit nichts an – nicht verwenden.

## 2. Version (Produktseite)

### Werbetext (max. 170, jederzeit ohne neue Prüfung änderbar)

```
Fahrzeuganfragen freigeben, Mängel und Werkstatt planen, Material sichern: die Fuhrparkverwaltung für Sanitätsdienst und Ehrenamt – mit Anmeldung per Code und Face ID.
```

### Schlüsselwörter (max. 100, nur Kommas, keine Leerzeichen)

```
Fahrzeugverwaltung,Buchung,Reservierung,Mängel,Werkstatt,Sanitätsdienst,Ehrenamt,KTW,RTW,TÜV,Einsatz
```

Wörter aus Name und Untertitel (Fuhrpark, Fahrzeuge, Anfragen, Material) zählt Apple automatisch mit; sie fehlen hier absichtlich.

### Beschreibung (max. 4000)

```
Fuhrpark bringt Fahrzeuge, Buchungen, Mängel, Werkstatt und Material einer Hilfsorganisation in eine App. Für alle, die Fahrzeuge vergeben, Einsatzbereitschaft sichern und den Überblick behalten müssen.

ALLES IM ÜBERBLICK
• Fahrzeugtafel mit Einsatzbereitschaft, offenen Anfragen und fälligen TÜV-Terminen
• Filter nach Fahrzeugtyp, etwa KTW, RTW, MTW oder ELW
• Ersatzfahrzeuge prüfen, wenn ein Fahrzeug ausfällt

ANFRAGEN UND BUCHUNGEN
• Fahrzeuganfragen prüfen, freigeben oder ablehnen
• Vorschläge für passende freie Fahrzeuge
• Fahrzeuge direkt buchen und Verfügbarkeit prüfen
• Wochen- und Monatsplan mit allen Terminen

MÄNGEL UND WERKSTATT
• Mängelmeldungen mit Fotos prüfen und bewerten
• Fahrzeuge sperren und nach der Reparatur wieder freigeben
• Werkstatttermine, HU/AU und Rückgabe planen
• Mangel melden per QR-Code am Fahrzeug

MATERIAL
• Fehlendes oder defektes Material erfassen und bearbeiten
• Ersatz bestätigen und Fahrzeuge bei Bedarf sperren
• Materialsperren auf einen Blick

ROLLEN FÜR DAS GANZE TEAM
• Verwaltung, Disposition, Materialwart und Einsicht
• Jede Person sieht genau das, was sie braucht
• Einsicht: alles ansehen, nichts ändern

SICHER UND OHNE PASSWORT
• Anmeldung mit einem Code per E-Mail
• Sperre mit Face ID, Touch ID oder Gerätecode
• Mitteilungen zu neuen Anfragen, Mängeln und Materialsperren

Hinweis: Die App richtet sich an Organisationen, die Fuhrpark nutzen. Anmelden kann sich nur, wer von der eigenen Fuhrparkverwaltung freigeschaltet wurde. Helferinnen und Helfer fragen Fahrzeuge ohne App und ohne Konto über ein Webformular an.
```

### Neue Funktionen in dieser Version (bei Updates)

```
• Anmeldung direkt in der App per Code aus der E-Mail
• Sperre mit Face ID, Touch ID oder Gerätecode
• Vier Rollen: Verwaltung, Disposition, Materialwart und Einsicht
```

## 3. Bilder

| Was | Datei(en) | Größe | Wo hochladen |
|---|---|---|---|
| iPhone-Screenshots, Pflichtfeld „iPhone mit Dynamic Island (mittel)“ / 6,3" | `iphone-1206x2622/screenshot-01.png` … `-07.png` | 1206 × 2622 | Version → „App-Vorschau und Screenshots“ → das Pflichtfeld |
| iPhone-Screenshots 6,5" (falls dieses Feld verlangt wird) | `iphone-1284x2778/…` | 1284 × 2778 | Feld „iPhone 6,5"“ / „Face ID (groß)“ |
| iPhone-Screenshots 6,9" (optional) | `iphone-1320x2868/…` | 1320 × 2868 | Feld „iPhone 6,9"“ / „Dynamic Island (groß)“ |
| Kopfzeile der Produktseite | `kopfzeile-3840x1646.png` | 3840 × 1646 (21:9) | Produktseite → Werbemittel → Kopfzeile |
| Suchergebnisse | `suchergebnisse-3840x2560.png` | 3840 × 2560 (3:2) | Produktseite → Werbemittel → Suchergebnisse |

Wichtig: Jeder Ordner passt nur in sein Feld. Ein 1320er-Bild im 6,3"-Feld meldet „ungültige Maße“.
Reihenfolge der Screenshots: 1 Überblick, 2 Anfragen, 3 Kalender, 4 Mängel, 5 Material, 6 Werkstatt, 7 Anmeldung.
Alle Bilder sind ohne Transparenz, wie Apple es verlangt. Die Kopfzeile hält App-Symbol und Titel im sicheren Bereich
(1646 × 661 ab x 1097, y 493); die Telefone links und rechts dürfen auf kleinen Geräten abgeschnitten werden.
App Store Connect zeigt eine Vorschau – dort einmal prüfen, ob nichts Wichtiges abgeschnitten wird.
Für iPad sind keine Screenshots nötig, solange die App nur für iPhone angeboten wird.

## 4. Anmeldung für die App-Prüfung (App Review Information)

Version → ganz unten „Informationen für die App-Prüfung“:

- **Anmeldung erforderlich:** Haken setzen
- **Benutzername:** `app-review@fuhrpark-planer.de`
- **Passwort:** der sechsstellige Code aus `~/Developer/Fuhrpark/Fuhrpark-iOS/APP-REVIEW-ZUGANG.local.txt` (nur lokal, nicht im Repository; öffnen mit `open -e ~/Developer/Fuhrpark/Fuhrpark-iOS/APP-REVIEW-ZUGANG.local.txt`)
- **Kontaktinformationen:** dein Name, deine Telefonnummer und E-Mail-Adresse
- **Hinweise** (Englisch, damit die Prüfer es sicher verstehen):

```
The app is used by aid organisations to manage their vehicle fleet. Sign-in works with a one-time code sent by email; for review we provide a fixed code.

1. If the app asks for an organisation code ("Kürzel der Organisation"), enter DEMO. Enter the user name app-review@fuhrpark-planer.de and tap "Code senden".
2. Enter the password above as the six-digit code and tap "Anmelden".
3. Choose "Fuhrpark" (vehicles, requests, defects, workshop) or "Materialwart" (equipment).

The review account only sees a separate demo database with fictitious data. No emails, calendar entries or push notifications are sent from it. Face ID is optional; if the lock screen appears, tap "Entsperren".
```

So funktioniert der Zugang technisch: Die Prüf-Adresse bekommt keinen Mail-Code, sondern den festen Code
(Cloudflare-Secret `REVIEW_LOGIN_CODE`). Ihre Sitzung arbeitet ausschließlich mit der D1-Datenbank `fuhrpark-demo`.
Code ändern: `npx wrangler secret put REVIEW_LOGIN_CODE` und die lokale Datei anpassen.
Demo-Daten zurücksetzen (Termine wieder ab heute):

```
cd Fuhrpark-Verlauf
node tools/demo-seed.mjs app-review@fuhrpark-planer.de > /tmp/demo.sql
npx wrangler d1 execute fuhrpark-demo --remote --file /tmp/demo.sql
```

Mögliche Rückfrage von Apple: Apps, die nur eine bestimmte Organisation nutzen kann, verweist Apple manchmal auf die
Verteilung als **„Nicht gelistete App“** (Unlisted). Das ist kein Problem – die App ist dann nur über einen direkten Link
installierbar. In dem Fall den Antrag auf nicht gelistete Verteilung stellen.

## 5. App-Datenschutz – Schritt für Schritt

App Store Connect → deine App → links **„App-Datenschutz“** → **„Los geht's“** bzw. **„Bearbeiten“**.

1. „Erfassen Sie oder Ihre Drittanbieter Daten von dieser App?“ → **Ja, wir erfassen Daten von dieser App** → Weiter.
2. Diese Datentypen ankreuzen (alles andere frei lassen):
   - **Kontaktinformationen:** ☑ Name, ☑ E-Mail-Adresse, ☑ Telefonnummer
   - **Benutzerinhalte:** ☑ Fotos oder Videos, ☑ Andere Benutzerinhalte
   - **Kennungen:** ☑ Benutzer-ID
   → Speichern.
3. Für **jeden** der sechs Datentypen erscheint „Einrichten“. Dort jeweils gleich beantworten:
   - Wofür? → nur **App-Funktionalität** ankreuzen → Weiter
   - „Sind die Daten mit der Identität des Benutzers verknüpft?“ → **Ja**
   - „Werden die Daten für Tracking verwendet?“ → **Nein**
   → Speichern.
4. Oben rechts **„Veröffentlichen“** klicken (geht erst, wenn alle sechs eingerichtet sind).
5. Ergebnis auf der Produktseite: „Mit dir verknüpfte Daten: Kontaktinformationen, Benutzerinhalte, Kennungen“ und
   „Daten, die zum Tracking verwendet werden: keine“.

Warum genau diese:
- *Name, E-Mail-Adresse:* Benutzerliste und Anmeldung per Code; Name der anfragenden Person.
- *Telefonnummer:* das freie Feld „Kontakt für Rückfragen“ enthält oft eine Telefonnummer.
- *Fotos:* Fotos zu Mängel- und Materialmeldungen; mit der Meldung und dem Kontakt gespeichert, daher verknüpft.
- *Andere Benutzerinhalte:* Anfragen, Meldungen, Notizen, Werkstatttermine.
- *Benutzer-ID:* Kennung der Anmeldesitzung.
- Nicht angeben: Standort, Kontakte, Diagnose, Nutzungsdaten, Werbung – die App erfasst nichts davon und enthält keine
  Analyse- oder Werbe-Software.

## 6. Screenshots neu aufnehmen (für später)

1. Demo-Sitzung holen: `POST /ios/verify` mit Prüf-Adresse und Code liefert ein `token`.
2. App im Simulator (iPhone, 6,9") starten (danach mit `sips -z` auf 1206 × 2622 und 1284 × 2778 verkleinern) mit der Umgebungsvariable `FUHRPARK_SCREENSHOT_TOKEN=<token>`
   (`SIMCTL_CHILD_FUHRPARK_SCREENSHOT_TOKEN=… xcrun simctl launch …`). Das funktioniert nur im Simulator;
   die Sperre ist dann aus und die App zeigt die Demo-Daten.
3. Statusleiste vereinheitlichen: `xcrun simctl status_bar <gerät> override --time 9:41 --batteryLevel 100`.
4. Screenshots mit `xcrun simctl io <gerät> screenshot datei.png` aufnehmen, dann Rahmen und Überschriften
   wie in `AppStore/` gestalten.

## 7. Signing & Capabilities

Für Code-Anmeldung, Face ID und den Prüf-Zugang ist nichts zu ergänzen. Face ID braucht nur den Hinweistext
`NSFaceIDUsageDescription` in `Fuhrpark-Info.plist` (vorhanden).
