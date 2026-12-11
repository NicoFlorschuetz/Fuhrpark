# App Store und externes TestFlight – offene Punkte

Nur nötig, wenn die App an externe Tester (TestFlight mit Beta-Prüfung) oder in den App Store geht.
Für die eigene Installation aus Xcode und für interne TestFlight-Tester ist nichts davon nötig.

## Schritt 2: Prüf-Zugang für Apple (noch nicht gebaut)

Apple verlangt unter **App Store Connect → App → App-Informationen bzw. Version → App Review Information**
einen Testzugang. Mit der Code-Anmeldung können die Prüfer keinen Code empfangen, und sie dürfen keine
echten Daten (Namen von Helfern, Anfragen) sehen.

Geplante Umsetzung:

- Feste Prüf-Adresse, z. B. `review@fuhrpark-planer.de`, mit festem Code. Der Code liegt nur als
  Cloudflare-Secret (`REVIEW_LOGIN_CODE`) auf dem Server, nicht im Repository.
- Wer sich so anmeldet, arbeitet in einer **getrennten Demo-Datenbank** (eigene D1-Bindung, z. B. `DEMO_DB`)
  mit erfundenen Fahrzeugen, Anfragen, Mängeln und Materialmeldungen.
- In der Demo werden keine Mails, Push-Mitteilungen oder Google-Kalendereinträge erzeugt.
- Die Demo-Daten lassen sich zurücksetzen, damit jede Prüfung mit demselben Stand beginnt.
- In App Store Connect eintragen: Benutzername = Prüf-Adresse, Passwort = Code, Hinweis:
  „Nach Eingabe der Adresse auf ‚Code senden‘ tippen und den Code aus diesem Feld eingeben.“

## Schritt 3: App-Datenschutz in App Store Connect

**App Store Connect → App → App-Datenschutz → Erste Schritte**

- Erfassen Sie Daten von dieser App? **Ja**

| Kategorie → Datentyp | Zweck | Mit Identität verknüpft | Tracking |
|---|---|---|---|
| Kontaktinformationen → E-Mail-Adresse | App-Funktionalität | Ja | Nein |
| Kontaktinformationen → Name (Name in der Benutzerliste) | App-Funktionalität | Ja | Nein |
| Benutzerinhalte → Fotos oder Videos (Fotos zu Mängelmeldungen) | App-Funktionalität | Ja | Nein |
| Benutzerinhalte → Andere Benutzerinhalte (Meldungen, Notizen, Buchungen) | App-Funktionalität | Ja | Nein |
| Kennungen → Benutzer-ID (Kennung der Anmeldung) | App-Funktionalität | Ja | Nein |

- Keine Analyse, keine Werbung, kein Tracking, keine Weitergabe an Datenhändler.
- **Datenschutzrichtlinie-URL:** `https://wuerzburg.fuhrpark-planer.de/datenschutz`
- **Support-URL** (Pflichtfeld): z. B. `https://wuerzburg.fuhrpark-planer.de/impressum`

## Signing & Capabilities

Für Code-Anmeldung und Face ID ist nichts zu ergänzen. Face ID braucht nur den Hinweistext
`NSFaceIDUsageDescription` in `Fuhrpark-Info.plist` (vorhanden).
