export const bereiche = [
  {
    slug: 'planung', name: 'Planung', title: 'Von der Anfrage zur Buchung.',
    intro: 'Dein Team fragt einen Fahrzeugtyp für den gewünschten Zeitraum an. Die Fuhrparkverwaltung prüft die Verfügbarkeit, teilt ein Fahrzeug zu und gibt die Buchung frei.',
    bild: 'flottenhof.webp', alt: 'Geparkte Fahrzeuge auf einem Betriebshof aus der Vogelperspektive',
    thema: 'Anfragen und Termine',
    funktionen: [
      ["Was gehört in die Anfrage?", "Wähle den Fahrzeugtyp und die benötigte Anzahl. Trage Beginn und Ende mit Uhrzeit ein oder markiere den Termin als ganztägig. Ergänze den Grund und eine verantwortliche Person, damit die Verwaltung die Fahrt einordnen kann."],
      ["Mehrere Termine gemeinsam anfragen", "Für wiederkehrende Fahrten kannst du mehrere Termine in einer Sammelanfrage einreichen. Die Verwaltung sieht die Termine zusammen und prüft die Belegung für jeden Zeitraum einzeln. Ein Fahrzeug kann an einem Termin passen und am nächsten bereits verplant sein."],
      ["Wie wird aus der Anfrage eine Buchung?", "Nur die Verwaltung sieht, welche konkreten Fahrzeuge für Typ und Zeitraum infrage kommen. Sie prüft den Vorschlag und gibt die Zuteilung frei. Plant die Verwaltung selbst eine Fahrt, kann sie mit derselben Verfügbarkeitsprüfung direkt buchen."]
    ],
    vertiefung: "Wenn sich die Planung ändert",
    ablauf: [
      ["Entscheidung nachlesen", "Nach dem Absenden erhältst du einen persönlichen Link. Bewahre ihn auf, um die Entscheidung zu deiner Anfrage später nachzulesen. Hat die Verwaltung dir einen Bearbeitungslink gegeben, kannst du darüber auch Änderungen einreichen."],
      ["Engpässe im Wochenplan erkennen", "Im Wochenplan stehen die Fahrzeuge untereinander. Buchungen und Werkstattzeiten erscheinen entlang derselben Zeitachse. So kann die Verwaltung vor einer Umplanung sehen, welche Fahrt oder welcher Werkstattbesuch den Zeitraum belegt."],
      ["Kalenderanzeige und Zielkalender einstellen", "In den Einstellungen wählt die Verwaltung aus, welche Kalender angezeigt werden. Für Buchungen und Werkstatttermine legt sie separat fest, wohin die Einträge geschrieben werden. Einen eigenen Termin kann sie direkt am Kalendertag mit Uhrzeit oder als ganztägigen Eintrag anlegen."]
    ],
    weiter: ["Fahrzeugtafel und Werkstatt", "/produkt/fahrzeuge"],
    aktion: ['Fahrzeug anfragen', '/anfrage']
  },
  {
    slug: 'fahrzeuge', name: 'Fahrzeuge', title: 'Den Fuhrpark einsatzbereit halten.',
    intro: 'Die Fahrzeugtafel zeigt der Verwaltung die Einsatzbereitschaft, die nächste Buchung und den Werkstatttermin jedes Fahrzeugs.',
    bild: 'fahrzeuge.webp', alt: 'Unterschiedliche Fahrzeuge einer Flotte',
    thema: 'Fahrzeuge und Instandhaltung',
    funktionen: [
      ["Was steht auf der Fahrzeugtafel?", "Zu jedem Fahrzeug sieht die Verwaltung die Einsatzbereitschaft, die nächste freigegebene Buchung, offene Fahrzeugmängel und den Werkstatttermin. Ein einsatzbereites Fahrzeug kann bereits gebucht sein. Für eine neue Fahrt zählt deshalb immer auch der Zeitraum."],
      ["Fahrzeugdaten pflegen", "Fahrzeugname, Typ und Kennzeichen helfen, Meldungen und Buchungen richtig zuzuordnen. In den Fahrzeugdaten lässt sich auch der nächste TÜV-Termin hinterlegen, damit die Verwaltung anstehende Prüfungen einplanen kann."],
      ["Neue Schäden und weitere Beobachtungen", "Wer einen Schaden entdeckt, wählt im Meldeformular das Fahrzeug und beschreibt den Mangel. Ist derselbe Schaden bereits sichtbar, lässt sich eine Beobachtung ergänzen. Die Verwaltung prüft die Einsatzfähigkeit und hält ihre Entscheidung im Mängelverlauf fest."]
    ],
    vertiefung: "Werkstatt und Rückkehr",
    ablauf: [
      ["Einen Werkstattbesuch vorbereiten", "Für den Termin hinterlegt die Verwaltung Werkstatt, Zeitraum und Hinweise. Steht der Rückgabetag noch nicht fest, kann sie ihn offenlassen. Ein bestehender Termin lässt sich später öffnen, bearbeiten oder löschen."],
      ["Gebuchte Fahrten im Blick behalten", "Wird ein Fahrzeug gesperrt, kann das auch bereits freigegebene Fahrten betreffen. Die Verwaltung prüft betroffene Buchungen und die verfügbaren Alternativen, bevor sie ein anderes Fahrzeug zuteilt."],
      ["Die Reparatur abschließen", "Die Verwaltung kann einen Mangel als behoben melden. War er der einzige Anlass für einen geplanten, mit ihm verknüpften Werkstatttermin, entfällt dieser Termin. Bei mehreren verknüpften Mängeln bleibt der Termin für die noch offenen Punkte bestehen."]
    ],
    weiter: ["So wirkt eine Materialsperre", "/produkt/ausstattung"],
    aktion: ['Fahrzeugmangel melden', '/maengelmeldung']
  },
  {
    slug: 'ausstattung', name: 'Ausstattung', title: 'Material am Fahrzeug verwalten.',
    intro: 'Fehlende oder beschädigte Ausstattung lässt sich direkt beim Fahrzeug melden. Der Materialwart bearbeitet die Meldungen in seinem eigenen Arbeitsbereich.',
    bild: 'ausstattung.webp', alt: 'Werkzeugkoffer und Warnweste im Laderaum',
    thema: 'Materialmeldungen',
    funktionen: [
      ["Einen Gegenstand melden", "Wähle im öffentlichen Meldeformular das Fahrzeug und den Bereich Material. Benenne den Gegenstand und gib an, ob er fehlt oder defekt ist. Du kannst direkt beschreiben, was aufgefallen ist, auch wenn der Gegenstand zuvor nirgendwo erfasst wurde."],
      ["Dem Materialwart die Prüfung erleichtern", "Beschreibe, woran sich der Mangel erkennen lässt, und schätze ein, ob das Fahrzeug aus deiner Sicht weiter einsetzbar ist. Ein Foto und freiwillige Kontaktdaten helfen bei der Zuordnung und bei Rückfragen."],
      ["Offene Meldungen wiederfinden", "Im Materialbereich kann der Materialwart nach Gegenstand oder Fahrzeug suchen und nach Bearbeitungsstand filtern. Beim Öffnen einer Meldung sieht er Beschreibung, bisherige Bearbeitung und gegebenenfalls das zugehörige Foto."]
    ],
    vertiefung: "Von der Prüfung bis zur Behebung",
    ablauf: [
      ["Wer entscheidet über eine Materialsperre?", "Der Materialwart beurteilt den gemeldeten Zustand. Verhindert er den Einsatz, setzt der Materialwart eine Sperre für diesen Mangel. Die Fuhrparkverwaltung sieht die Auswirkung am Fahrzeug und kann sie bei der Zuteilung berücksichtigen."],
      ["Was passiert, wenn Ersatz an Bord ist?", "Mit „Ersatz verlastet“ hält der Materialwart fest, welcher Gegenstand tatsächlich an Bord gekommen ist. Dadurch wird die Sperre dieses Materialmangels aufgehoben. Die Meldung bleibt in Bearbeitung, damit der ursprüngliche Mangel weiterverfolgt werden kann."],
      ["Wie wird die Meldung abgeschlossen?", "Ist der Mangel behoben, dokumentiert der Materialwart die Erledigung. Im Verlauf bleiben Bearbeitungsstände, Vermerke und ergänzte Beobachtungen nachvollziehbar. Weitere offene Mängel am selben Fahrzeug werden jeweils für sich beurteilt."]
    ],
    weiter: ["Einsatzbereitschaft auf der Fahrzeugtafel", "/produkt/fahrzeuge"],
    aktion: ['Materialmangel melden', '/maengelmeldung']
  },
  {
    slug: 'ios-app', name: 'iOS-App', title: 'Die Übergabe in der Hand.',
    intro: 'Die native iPhone-App nutzt dieselben Daten wie die Webverwaltung. Dein freigeschalteter Arbeitsbereich bestimmt, welche Funktionen dir zur Verfügung stehen.',
    bild: 'mobil.webp', alt: 'Ein Smartphone in der Hand neben der offenen Fahrzeugtür',
    thema: 'Unterwegs mit dem iPhone',
    funktionen: [
      ["Im eigenen Arbeitsbereich anmelden", "Nach der Anmeldung richtet sich der Zugriff nach den freigeschalteten Rollen. In der Fuhrparkverwaltung lassen sich Anfragen, Fahrzeuge und Instandhaltung bearbeiten. Der Materialwart hat seinen eigenen Bereich für Ausstattung und Materialmeldungen."],
      ["Die Übergabe vorbereiten", "Öffne das betreffende Fahrzeug und lies die hinterlegten Sperrgründe, die offenen Fahrzeug- und Materialmängel sowie die nächste bestätigte Buchung. So sind vor der Fahrt sowohl der Zustand als auch der geplante Einsatz sichtbar."],
      ["Den gelesenen Stand bestätigen", "Bei der Kenntnisnahme werden Konto, Arbeitsbereich, Zeitpunkt und geprüfter Übergabestand festgehalten. Ändert sich der Stand vor der Bestätigung, muss die Übergabe erneut geprüft werden. Eine bestehende Sperre gilt auch nach der Kenntnisnahme."]
    ],
    vertiefung: "Mängel unterwegs erfassen",
    ablauf: [
      ["Fahrzeug auswählen oder QR-Code scannen", "Wähle das Fahrzeug in der App aus oder scanne seinen Fahrzeug-Meldecode. Entscheide, ob die Meldung das Fahrzeug selbst oder seine Ausstattung betrifft. Ergänze eine Beschreibung, deine Einschätzung zur Einsatzfähigkeit und bei Bedarf ein Foto."],
      ["Bei fehlendem Empfang weiterarbeiten", "Text und Foto lassen sich als geschützter Entwurf auf dem iPhone speichern. Für die Fahrzeugauswahl muss die Liste zuvor einmal online geladen worden sein. Solange die Meldung als Entwurf vorliegt, ändert sie den gemeinsamen Fahrzeugstatus nicht."],
      ["Die Meldung übermitteln", "Öffne den Entwurf bei bestehender Verbindung, prüfe die Angaben und wähle „Jetzt senden“. Für den Versand benötigt die App eine bestätigte Anmeldung und Rolle. Nach der Übermittlung kann der zuständige Arbeitsbereich die Meldung mit denselben Daten wie im Web bearbeiten."]
    ],
    weiter: ["Mehr zur Materialverwaltung", "/produkt/ausstattung"],
    aktion: ['Zum Login', '/login']
  }
];

// Kopfzeile: Sprungmarken zur Startseite, auf allen Produktseiten gleich.
const navigation = [['Funktionen', '/#funktionen'], ['Web', '/#web'], ['iOS-App', '/#app'], ['Rollen', '/#rollen']];
export function produktNavigation() {
  return navigation.map(([name, ziel]) => `<a href="${ziel}">${name}</a>`).join('');
}
