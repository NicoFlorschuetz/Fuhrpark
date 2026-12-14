// Entwürfe für Fahrzeug-Checklisten, abgetippt aus den Papierlisten der JUH Würzburg (BVS).
// Noch nicht freigeschaltet: dient zum Abgleichen, bevor Helfer die Listen über den QR-Code abhaken.
// i(Menge, Bezeichnung, Unterpunkte, Hinweis, Farbe der Modultasche) · h(Zwischenüberschrift)
const i=(qty,text,items=null,note='',color='')=>({qty,text,items:items || [],note:note || '',color:color || ''});
const h=text=>({heading:text});

const checklistDrafts=[
  {
  id:'seg-ktw-monat', title:'Monatscheck SEG-KTW', interval:'monatlich', types:['KTW'],
  vehicles:['AK WÜ 41/72/70','AK WÜ 42/72/70'],
  intro:'Beladung auf Sauberkeit, Funktion, Vollständigkeit und Verfall prüfen.',
  source:'Monatscheckliste SEG-KTW, V1.1, Stand 24.07.2026 (Nicola Ihrig), Geltungsbereich JUH WÜ BVS',
  sections:[
    {title:'Patientenraum',items:[
      i('1x','Stryker Trage mit Kopfkissen, Einmaldecke, Umbetttuch, Rollboard'),
      i('1x','Tragestuhl und Rampe'),
      i('je 1x','Packung Einmalhandschuhe (Gr. S/M/L/XL)'),
      i('1x','Handdesinfektionsspender mit Anbruchdatum'),
      i('1x','Papierhandtuchspender mit Papierhandtüchern'),
      i('1x','Notfallrucksack (Bestückung siehe Abschnitt Notfallrucksack)'),
      i('1x','Absaugpumpe mit Zubehör',[i('je 1x','Absaugkatheter 6 CH bis 18 CH')]),
      i('1x','Mülleimer mit leerer Mülltüte'),
      i('1x','Gepäckfixierungsnetz'),
      i('1x','Corpuls C1 mit EKG-Elektroden und Patches',null,'nur 41/72/70')]},
    {title:'Fach 1: Sauerstoff',items:[
      i('1x','Mobile Sauerstoffeinheit mit Wandanschlussleitung und Druckminderer'),
      i('1x','Sauerstoffflasche 2 Liter mit Druckminderer und mind. 50 bar Restdruck')]},
    {title:'Fach 2',items:[
      h('Reihe 1'),
      i('1x','Modultasche Inhalation',[i('2x','Sauerstoffbrille'),i('2x','Sauerstoffmaske mit Reservoir'),i('1x','Hyperventilationsmaske')],null,'rot'),
      i('1x','EKG-Elektroden (41/72/70) bzw. Pulsoxymeter (42/72/70)'),
      i('je 10x','Alkoholtupfer, BZ-Lanzetten, BZ-Teststreifen'),
      i('1x','Packung unsterile Tupfer 5x5 cm'),
      h('Reihe 2'),
      i('1x','SamSplint'),
      i('2x','Mullbinde 8 cm'),
      i('5x','Coldpack'),
      h('Reihe 3'),
      i('3x','Notfallverpflegung EPA mit Göffel')]},
    {title:'Fach 3',items:[
      i('5x','Brechbeutel SickSac'),i('2x','Patienteneigentumstüten'),i('2x','Prothesentüten'),i('1x','Kleine Müllbeutelrolle')]},
    {title:'Fach 4',items:[
      i('1x','Sauerstoffflasche 10 Liter mit Druckminderer und mind. 50 bar Restdruck')]},
    {title:'Fach 5',items:[
      i('1x','Tragetuch'),i('1x','Vakuummatratze'),i('je 1x','Stifneck Erwachsener und Kind'),i('1x','Umlagerungstuch'),i('10–20','Einmaltragelaken')]},
    {title:'Fach 6: Infektschutz',items:[
      i('6x','Einmalinfektschutzkittel'),i('je 5x','FFP2-Maske und Mund-Nase-Schutz'),i('5x','Kopfhaube'),i('5x','Schutzbrille'),i('1x','Müllbeutelrolle rot')]},
    {title:'Fach 7',items:[
      i('1x','Urinflasche'),i('1x','Steckbecken'),i('1x','Urinbeutel „Johnny Wee“')]},
    {title:'Fach 8',items:[
      i('3x','Wolldecke'),i('je 3x','Schutzhelm und THL-Handschuhe (Paar)'),i('1x','Brechstange'),i('1x','Bacilloltücher mit Anbruchsaufkleber'),i('5x','Einmaldecken')]},
    {title:'Fach 9 (unter der Trage)',items:[
      i('1x','Schaufeltrage mit 3 Gurten')]},
    {title:'Fahrerkabine',items:[
      i('1x','Schneeketten (jede Jahreszeit)'),i('1x','Handfunkgerät mit Sprechgarnitur'),i('1x','Digitalfunkgerät fest verbaut'),
      i('1x','Funkgerät (analog)'),i('1x','Navigationssystem Lardis'),i('1x','12V Scheinwerfer'),
      i('1x','Handlampe mit 2 Aufsätzen und Ladegerät'),i('1x','Feuerlöscher'),i('1x','Notfallhammer'),
      h('Mittelkonsole'),
      i('1x','Bordordner'),
      i('1x','Schreibkladde',[i('10x','Transportschein'),i('10x','Patientenprotokoll SanWD Version 1.1'),i('10x','Divi-Notfallprotokoll')]),
      i('1x','Tunneleinsatzpläne'),
      h('Handschuhfach'),
      i('je 1x','Stadtplan Würzburg und Deutschlandkarte'),i('1x','Packung Ohrstöpsel'),i('1x','Mobiltelefon',null,'nur 42/72/70'),
      h('Türen'),
      i('2x','Händedesinfektionsmittel'),i('1x','Handbesen'),i('1x','Fahrtenbuch mit Kugelschreiber'),i('1x','Dreikantschlüssel'),
      i('1x','Warndreieck und KFZ-Verbandkasten'),i('1x','Handcreme'),i('3x','Warnweste'),i('2x','Wasserflasche geschlossen')]},
    {title:'Fahrzeugtechnik',items:[
      i('','Karosserie (Schäden?)'),i('','Öl- und Kühlmittelstand (Füllstand in Ordnung?)'),i('','Reifendruck, Profiltiefe'),
      i('','Sondersignalanlage, Funk, Rückfahrkamera, Lichtanlage'),i('','Hauptuntersuchung')]},
    {title:'Notfallrucksack',items:[
      h('Am Griff'),i('1x','CO-Warner'),
      h('Reißverschluss Rückenfach'),i('1x','Verbandtuch 80 x 120 cm nicht-metallisiert'),
      h('Langes Seitenfach'),
      i('1x','Blutdruckmanschette'),i('1x','Stethoskop'),
      i('1x','Blutzuckermessgerät',[i('5x','BZ-Lanzetten'),i('5x','BZ-Teststreifen'),i('5x','Alkoholtupfer')]),
      i('1x','Ohrthermometer'),i('1x','Ersatz-Thermometerhüllen'),i('1x','Pupillenleuchte'),
      h('Kleines Seitenfach oben'),i('1x','Tourniquet'),i('1x','Notverband'),
      h('Kleines Seitenfach unten'),i('1x','Einmaluntersuchungshandschuhe'),i('1x','Rolle Mülltüten'),i('2x','Brechbeutel SickSac'),
      h('Oberes Frontfach'),i('1x','AED mit Einmalklebeelektroden',null,'nur 42/72/70'),
      h('Unteres Frontfach'),
      i('1x','Modultasche i.v.-Zugang',[i('je 2x','Venenverweilkanüle G18, G20, G22'),i('1x','Hautdesinfektionsmittel'),i('4x','Zugangsfixierpflaster'),
        i('1x','Stauband'),i('1x','Abwurfbox Kontamed klein'),i('1x','Mullbinde 4 cm'),i('1x','Pflasterrolle'),i('1x','selbsthaftende Mullbinde'),i('1x','unsterile Tupfer 5x5 cm')],null,'rot'),
      i('2x','Jonosteril'),i('je 2x','Infusionssystem, Dreiwegehahn mit Verlängerung'),
      h('Hauptfach'),
      i('1x','Edding'),i('1x','Set Handabsaugpumpe'),
      i('1x','Modultasche Beatmung',[i('1x','Beatmungsbeutel mit Reservoir und Maske 5 / L'),i('je 1x','Beatmungsmaske Gr. 3, 4 (bzw. S, M)'),i('1x','Gänsegurgel')]),
      i('1x','Modultasche „Kind – Beatmung“',[i('1x','Beatmungsbeutel Kind mit Manometer'),i('je 1x','Beatmungsmaske 0, 1, 2')],null,'grün'),
      i('1x','Modultasche Inhalation',[i('1x','Sauerstoffbrille'),i('1x','Sauerstoffmaske mit Reservoir'),i('1x','Hyperventilationsmaske')],null,'lila'),
      i('1x','Modultasche Atemweg',[i('je 1x','iGel-Maske Gr. 3, 4, 5'),i('je 1x','Guedel-Tubus Gr. 2, 3, 4'),i('1x','Magill-Zange mittel')],null,'blau'),
      i('1x','Modultasche Verbandmittel',[i('1x','nicht-metallisiertes Verbandtuch 60x80 cm'),i('1x','Saugkompresse 10x20 cm'),i('5x','sterile Kompresse 10x10 cm'),
        i('2x','Dreiecktuch'),i('2x','Rettungsdecke'),i('2x','Verbandpäckchen'),i('2x','Mullbinde 8 cm'),i('2x','Mullbinde 4 cm'),i('2x','Coldpack'),
        i('2x','Wundschnellverband'),i('1x','SamSplint'),i('1x','Pflasterrolle Leukosilk'),i('1x','Verbandschere')],null,'schwarz')]}
  ]
},
  {
    id:'seg-rtw-monat', title:'Monatscheck SEG-RTW', interval:'monatlich', types:['RTW'],
    vehicles:['AK WÜ 41/71/70','AK WÜ 42/71/70'],
    intro:'Beladung auf Sauberkeit, Funktion, Vollständigkeit und Verfall prüfen.',
    source:'Monatscheckliste SEG-RTW, V1.1, Stand 16.07.2026 (Nicola Ihrig), Geltungsbereich JUH WÜ BVS',
    sections:[
    {title:'Patientenraum',items:[
      i('1x','Stryker Trage mit Kopfkissen, Einmaldecke, Umbetttuch, Rollboard'),
      i('1x','Weinmann Oxyway Click (Inhalation)'),
      i('je 1x','Packung Einmalhandschuhe (Gr. S/M/L/XL)'),
      i('je 1x','Handdesinfektionsspender, Papierhandtuchspender'),
      i('1x','Digitalfunkhörer'),i('1x','Kleiderschere S-Cut'),i('2x','Gepäckbänder')]},
    {title:'Gerätewand',items:[
      i('1x','Absaugpumpe mit Zubehör',[i('je 1x','Absaugkatheter 6 CH, 8 CH, 10 CH, 12 CH, 14 CH'),i('je 2x','Absaugkatheter 16 CH, 18 CH'),
        i('1x','RSI-Sauger (Yankauer)'),i('1x','Einwegabsaugschlauch mit Fingertip und Sekretbeutel')]),
      i('1x','EKG Corpuls C3 mit Zubehör',[i('1x','Stammkabel mit vierpoliger Patientenableitung'),i('1x','Zusatzkabel Brustwandableitungen'),
        i('1x','NIBP-Manschette mit Kabel (Erwachsener / Adipositas)'),i('1x','SpO₂ Finger-Clip Erwachsener'),
        i('1x','Fast-Patch Kabel mit Defibrillationselektroden'),i('1x','CPR-Feedbacksensor'),i('2x','Einwegrasierer'),
        i('1x','Packung EKG-Elektroden'),i('1x','SpCO₂-Messung'),i('je 1x','SpCO₂-Küvette Tubus und nasal'),i('1x','SpO₂ Einmalkinderklebeelektrode')]),
      i('1x','Beatmungsgerät Medumat Standard 2',[i('1x','Beatmungsschlauch mit Medutrigger'),i('1x','Sauerstoffwandanschlussleitung'),i('je 1x','Beatmungsfilter, Gänsegurgel')]),
      i('1x','Oxybag',[i('1x','Sauerstoffflasche 2 Liter mit Druckminderer (> 50 bar)'),i('1x','Hyperventilationsmaske'),i('je 1x','Sauerstoffmaske Erwachsener, Sauerstoffbrille')])]},
    {title:'Fach 1: Apothekerschrank',note:'von links nach rechts, von oben nach unten',items:[
      i('5x','Sauerstoffbrille'),i('4x','Sauerstoffmaske mit Reservoir'),i('1x','Sauerstoffverlängerung'),i('1x','Verneblermaske Erwachsener'),
      i('1x','Verneblermaske Kind'),i('2x','Beatmungsfilter'),i('1x','Hyperventilationsmaske'),i('1x','Sauerstoffmaske Kind'),
      i('1x','Blutdruckmessgerät mit Stethoskop'),i('1x','Thermometer'),i('1x','Packung Ersatzhülsen Thermometer'),
      i('1x','BZ-Messgerät mit je mind. 5 Messstreifen, Alkoholtupfer, Lanzetten'),i('1x','Packung Messstreifen BZ'),
      i('je 10x','BZ-Lanzetten und Alkoholtupfer'),i('je 1x','Reflexhammer, Pupillenleuchte'),i('2x','Ersatzbatterien Größe C'),
      i('2x','Ersatzbatterien Größe 2032 (Knopfzellen)'),i('je 4x','Ersatzbatterien Größe AA und AAA'),i('1x','Rolle kleine Müllbeutel'),
      i('1x','BTM-Safe'),i('3x','Einmalrasierer'),i('1x','SpO₂ Kindersensor'),i('2x','Ersatz Druckerpapier C3'),i('2x','EKG-Elektroden (Packung)'),
      i('1x','Defibrillationselektrode Erwachsener'),i('1x','CPR-Feedbacksensor'),i('je 2x','Schere / Skalpell / Einmalpinzette (steril)'),
      i('je 2x','Sterile Handschuhe Gr. 6½ / 7½ / 8½'),i('4x','Cold-Pack'),i('2x','SAM-Splint'),
      i('1x','Einweg-Beatmungsbeutel mit Reservoir und Maske 5 bzw. L'),i('je 1x','Beatmungsmaske (Gr. 3 / 4 bzw. S / M)'),
      i('je 5x','Tüten für Patienteneigentum und Zahnprothesen'),i('1x','C3-Defibrillationsdummy'),i('1x','Prüflunge für Medumat'),
      i('1x','Testspatel für Laryngoskopgriff'),i('1x','Magnet'),i('1x','Einwegabsaugschlauch mit Fingertip'),i('1x','Einwegsekretbeutel'),
      i('1x','RSI-Sauger (Yankauer)'),i('1x','Modultasche Ersatz-Absaugkatheter mit je 2x 6 CH – 18 CH')]},
    {title:'Fach 2: Dach-Fach',items:[
      i('1x','Zugangsset',[i('je 2x','Venenverweilkanüle G22, G20, G18, G16, G14'),i('1x','Stauband'),i('1x','Hautdesinfektionsspray'),i('1x','Kleiderschere'),
        i('1x','Tupfer 5x5 cm, unsteril (Packung)'),i('8x','Zugangsfixierungspflaster'),i('1x','selbsthaftende Binde'),i('1x','Pflasterrolle Leukosilk'),i('1x','Kanülenabwurfbox klein')]),
      i('1x','Thoraxdrainage-Set (CH 28 / 20 / 2x 12)'),i('1x','Führungsstab Intubationshilfe 15 FR'),
      i('1x','Modultasche „Chirurgisches Besteck“',null,'verplombt'),
      i('1x','Modultasche „CPAP-Masken“',[i('je 1x','Beatmungsmaske (Gr. S / M / L)'),i('1x','Silikon-Kopfspinne')]),
      i('1x','Handabsaugpumpe mit Zubehör'),i('1x','Ersatzbeatmungsschlauch Medumat Standard 2')]},
    {title:'Fach 3: Tür (Medikamente)',note:'Wirkstoff, daneben Handelsname',items:[i('3x','Adenosin',null,'Adrekar'),i('3x','Amiodaron',null,'Cordarex'),i('2x','Atropinsulfat',null,'Atropin'),i('2x','Cafedrin/Theodrenalin',null,'Akrinor'),i('1x','Butylscopolamin',null,'Buscopan'),i('2x','Dimenhydrinat',null,'Vomex'),i('2x','Dimetinden',null,'Histakut, Fenistil'),i('1x','Epinephrin 1 mg',null,'Suprarenin'),i('3x','Esketamin',null,'Ketanest-S'),i('1x','Fenoterol',null,'Partusisten'),i('1x','Flumazenil',null,'Anexate'),i('2x','Furosemid',null,'Lasix'),i('5x','Glucose 40%',null,'G40'),i('1x','Haloperidol',null,'Haldol'),i('2x','Heparin',null,'Heparin'),i('2x','Levetiracetam',null,'Keppra'),i('1x','Magnesium',null,'Cormagnesin'),i('2x','Metamizol',null,'Novalgin'),i('2x','Metoprolol',null,'Beloc'),i('2x','Midazolam 5 mg/5 ml',null,'Dormicum'),i('2x','Midazolam 15 mg/3 ml',null,'Dormicum'),i('2x','Naloxon',null,'Naloxon'),i('5x','Natriumchlorid 10 ml',null,'NaCl 10 ml'),i('1x','Norepinephrin 10 mg / 10 ml',null,'Sinora'),i('2x','Ondansetron',null,'Ondansetron'),i('3x','Oxytocin',null,'Oxytocin'),i('1x','Promethazin',null,'Atosil'),i('2x','Propofol',null,'Propofol'),i('1x','Reproterol',null,'Bronchospasmin'),i('1x','Thiamin',null,'Thiamin'),i('2x','Tranexamsäure',null,'Cyklokapron'),i('2x','Urapidil',null,'Urapidil')]},
    {title:'Fach 3: Schrank',items:[h('Oberste Reihe von links nach rechts'),i('je 4x','Venenverweilkanüle 14 G orange, 24 G gelb'),i('je 6x','Venenverweilkanüle 16 G grau, 18 G grün, 20 G rosa'),i('4x','Venenverweilkanüle 22 G blau'),h('Zweite Reihe von links nach rechts'),i('1x','Ceftriaxon mit Doppeldorn',null,'Ceftriaxon'),i('1x','Glyceroltrinitrat',null,'Nitrolingual'),i('2x','Natriumchlorid 100 ml',null,'NaCl-Kurzinfusion'),i('1x','Glucose 5%',null,'G5'),i('1x','Glucosegel',null,'Jubin'),i('1x','Epinephrin 25 mg',null,'Suprarenin'),i('1x','Noradrenalin 5 mg / 50 ml',null,'Sinora'),h('Becher 1'),i('2x','Ipratropiumbromid',null,'Atrovent'),i('2x','Salbutamol',null,'Salbutamol'),h('Becher 2'),i('2x','Captopril – Tablette',null,'Captopril'),i('2x','Lorazepam – Tablette',null,'Tavor'),i('2x','Acetylsalicylsäure – Tablette',null,'Aspirin'),i('1x','Paracetamol 75 mg Supp.',null,'Paracetamol-Zäpfchen'),i('1x','Paracetamol 125 mg Supp.',null,'Paracetamol-Zäpfchen'),i('1x','Paracetamol 250 mg Supp.',null,'Paracetamol-Zäpfchen'),i('1x','Paracetamol 500 mg Supp.',null,'Paracetamol-Zäpfchen'),h('Schale'),i('1x','Prednison',null,'Rectodelt'),i('2x','Acetylsalicylsäure mit Aqua',null,'Aspirin'),i('2x','Prednisolon mit Aqua',null,'Solu-Decortin'),i('4x','Rocuronium',null,'Rocuronium'),i('1x','Thiopental mit 20 ml Aqua',null,'Trapanal'),i('1x','Naloxon nasal',null,'Nyoxid'),i('2x','Diazepam',null,'Diazepam'),h('Dritte Reihe von links nach rechts'),i('5x','Spritze 20 ml'),
      i('10x','Spritze 10 ml'),i('10x','Spritze 5 ml'),i('10x','Spritze 2 ml'),i('2x','Spritze 1 ml'),i('1x','Stift (wasserfest)'),i('5x','Taky-Spike'),
      h('Vierte Reihe von links nach rechts'),
      i('2x','MAD mit Luerlock-Spritze'),i('15x','Kombi-Stopfen blau'),i('2x','Tupfer 5x5 cm, unsteril (Packung)'),i('2x','Kanülenabwurfbox klein'),
      i('1x','Hautdesinfektionsmittel'),i('1x','Stauband'),i('5x','Drei-Wege-Hahn mit Verlängerung'),i('10x','Zugangsfixierpflaster'),
      i('2x','Kanüle i.m. 22G'),i('20x','Aufziehkanülen'),
      h('Unterste Reihe'),
      i('2x','Gelatinelösung Gelafundin'),i('5x','Nierenschale zur Spritzenablage'),
      i('1x','Modultasche „Magensonden“',[i('je 1x','Magensonde CH 18 / Sekretbeutel')]),
      i('1x','Modultasche „Perfusor-Zubehör“',[i('je 2x','Perfusorspritze / Perfusorleitung')]),
      i('1x','Wasserfester Stift'),i('5x','Bogen Medikamentenaufkleber')]},
    {title:'Fach 4',items:[i('6x','Jonosteril 500 ml'),i('1x','NaCl-Infusionsbeutel 500 ml'),i('10x','Infusionssystem mit Rückschlagventil'),i('1x','Temperatursensor')]},
    {title:'Fach 5',items:[i('8x','Verbandpäckchen'),i('8x','Mullbinde 8 cm'),i('4x','Mullbinde 4 cm'),i('1x','Selbsthaftende Mullbinde'),
      i('10x','Wundauflage steril 10x10 cm'),i('5x','Saugkompresse steril 20x10 cm'),i('1x','Wundschnellverband (Druckverschlusstütchen)'),i('1x','Kleiderschere'),
      i('5x','Rettungsdecken'),i('4x','Dreiecktuch'),i('1x','Kinderpflaster Packung'),i('2x','Pflasterrolle Leukosilk')]},
    {title:'Fach 6',items:[i('je 1x','Verbandtuch (metallisiert) 80x120 cm / 60x80 cm'),i('je 1x','Verbandtuch (nicht-metallisiert) 80x120 cm / 60x80 cm'),i('je 1x','Replantat-Set „Bein“ / „Hand“')]},
    {title:'Fach 7',items:[i('1x','Defi-Hardpaddels und Elektrodengel'),i('1x','Künstliches Eis')]},
    {title:'Fach 8',items:[i('1x','Kanülenabwurfbox groß'),i('1x','Abfalleimer mit leerer Mülltüte')]},
    {title:'Fach 9',items:[i('min. 8x','Brechbeutel'),i('1x','Bacillol-Desinfektionstücher'),i('1x','Packung FFP2-Masken'),i('1x','Packung Mund-Nase-Schutz')]},
    {title:'Fach 10 (hinter Notsitz)',items:[i('min. 6x','Infektionsschutzkittel'),i('6x','Mundschutzmaske FFP2'),i('3x','Mundschutzmaske FFP3'),i('10x','Mund-Nase-Schutz'),
      i('5x','Schutzbrille'),i('6x','Kopfhaube'),i('1x','Rolle Müllsäcke (groß, rot)'),i('je 1x','Urinflasche und Urinbeutel Johnny Wee'),i('1x','Steckbecken'),i('1x','Wärmedecke Ready-Heat')]},
    {title:'Fach 11',items:[i('je 1x','Larynxmaske iGel (Gr. 3 / 4 / 5)'),i('je 1x','Endotrachealtubus (Gr. 5,5 / 6 / 6,5 / 7 / 7,5 / 8)'),i('je 1x','Wendl-Tubus (CH 26 / 28 / 30)'),
      i('1x','Instilla-Gel'),i('1x','Laryngoskop-Griff'),i('je 1x','Laryngoskop-Einmalspatel Macintosh (Gr. 2 / 3 / 4)'),i('1x','Gänsegurgel'),i('je 1x','Magillzange mittel/klein'),
      i('1x','Cuffdruckmesser'),i('2x','Entlastungskanüle'),i('2x','Skalpell'),i('1x','Tubusfixierung Thomas Holder (Erwachsener)'),i('je 1x','Guedel-Tubus (Gr. 2 / 3 / 4)'),
      i('2x','CO₂-Küvette Tubus'),i('1x','CO₂-Nasenküvette (mit rotem Punkt)'),i('1x','Rolle Fixierbänder')]},
    {title:'Fach 12',items:[
      i('1x','PAX – Multiorganizer mit Klemmbrett',[i('> 10','Transportscheine'),i('> 10','Notfallprotokolle'),i('> 10','Sanitätsdienstprotokolle V1.1'),i('> 10','Telefonnummern KHs'),i('2–3','Dienstebroschüren')]),
      i('1x','Set „Critical Bleeding“',[i('1x','Notverband'),i('1x','Tourniquet')])]},
    {title:'Fach 13',items:[i('1x','Kindernotfalltasche',null,'siehe Abschnitt Kindernotfalltasche'),i('1x','Teddybär')]},
    {title:'Fach 14',items:[i('1x','Notfallrucksäcke (Kreislauf / Beatmung)',null,'siehe Abschnitte Notfallrucksack Kreislauf und Beatmung')]},
    {title:'Fach 15',items:[i('1x','Vakuummatratze mit Umbetttuch'),i('je 1x','Vakuumschiene Bein / Arm'),
      i('1x','Tasche „REBEL-Set“',[i('4x','Tourniquet'),i('2x','Hämostyptika'),i('2x','Thoraxpunktionsnadel'),i('1x','Beckenschlinge'),i('3x','SamSplint'),i('2x','Thoraxverschlusspflaster mit Ventil')],'verplombt'),
      i('1x','Sichtungstasche MAN',null,'verplombt; Bestückung gemäß Inhaltsverzeichnis')]},
    {title:'Fach 16',items:[i('8x','Einmaldecke'),i('1x','Umbetttuch')]},
    {title:'Fach 17',items:[i('10x','Tragelaken'),i('1x','Perfusor (inkl. Ladekabel)')]},
    {title:'Fach 18',items:[i('1x','Sauerstoffflasche 10 Liter (< 30 bar Restdruck) mit Druckminderer'),i('1x','Ersatzsauerstoffflasche 10 Liter (unbenutzt/voll) mit Druckminderer'),
      i('1x','Ersatzsauerstoffflasche 2 Liter (unbenutzt/voll)'),i('1x','Desinfektionstücher Bacillol')]},
    {title:'Fach 19',note:'leer',items:[]},
    {title:'Außenfach',items:[i('1x','Schaufeltrage'),i('1x','Spineboard mit Kopfplatte'),i('1x','KED-System'),i('1x','Tragestuhl'),i('1x','Tragetuch (orange/rot)'),
      i('1x','Traumatasche',[i('1x','Head-Block-Set Spineboard'),i('1x','Gurtsystem Spineboard'),i('2x','Zervikalstütze Erwachsen (verstellbar)'),i('2x','Zervikalstütze Kind (verstellbar)'),
        i('3x','Schaufeltragengurte'),i('je 1x','Beckenschlinge Small / Standard'),i('1x','Ersatzset Schaumstoffpolsterung Head-Block'),i('1x','Tourniquet')]),
      i('1x','Feuerlöscher'),i('1x','Unterlegkeil'),i('1x','Bolzenschneider'),i('1x','Brecheisen'),i('1x','Fangleine')]},
    {title:'Führerhaus',items:[i('1x','Handfunkgerät Sepura HBC 2'),i('1x','Funkgerät STP 9000 in Aktivhaltung'),i('1x','Sprechgarnitur für HRT'),i('1x','Navigationssystem Lardis'),
      i('1x','Fahrtenbuch mit Kugelschreiber'),i('1x','Funkgerät (analog)'),i('1x','Kartenordner'),i('1x','Deutschlandkarte'),i('1x','Tunneleinsatzpläne'),i('1x','Handbesen'),
      i('1x','12V Scheinwerfer'),i('1x','Handlampe mit 2 Aufsätzen und Ladegerät'),i('1x','Warndreieck'),i('3x','Warnweste'),i('3x','Feuerwehrhelm mit Visier und Feuerwehrhandschuhen'),
      i('1x','Dreikantschlüssel'),i('1x','Handcreme'),i('2x','Händedesinfektionsmittel'),i('1x','Tasche mit Fahrzeugunterlagen'),i('1x','Schneeketten hinter Fahrersitz'),
      i('1x','Tütchen mit Ohropax'),i('1x','Mobiltelefon',null,'nur 42/71/70'),i('2x','Geschlossene Wasserflaschen in den Türen'),i('1x','KFZ-Verbandkasten'),
      i('1x','Multiorganizer „Ersteintreffender RTW“',[i('1x','Inhaltsverzeichnis'),i('1x','Kennzeichnungsweste gelb „1. RTW“'),i('1x','Checkliste „1. RTW“'),i('2x','Kugelschreiber'),
        i('1x','Edding'),i('1x','Notizblock'),i('5x','MAN-Formular „A1 Patientenerfassung“'),i('5x','MAN-Formular „A2 Patienten- und Kräfteübersicht“'),i('5x','MAN-Formular „D Einsatzmittelübersicht“')])]},
    {title:'Fahrzeugtechnik',items:[i('','Karosserie (Schäden?)'),i('','Öl- und Kühlmittelstand (Füllstand in Ordnung?)'),i('','Reifendruck, Profiltiefe'),
      i('','Sondersignalanlage, Funk, Rückfahrkamera'),i('','Lichtanlage'),i('','Termin 360°-Aufbaucheck'),i('','Hauptuntersuchung')]},
    {title:'Notfallrucksack 1 – Kreislauf',items:[h('Seitliches Reißverschlussfach'),i('je 1x','Verbandtuch (nicht-metallisiert) 60x80 cm / 80x120 cm'),i('1x','Müllbeutel rot'),h('Hauptfach'),i('1x','Ampullarium plus PZC-Liste DIN A6'),h('Ampullarium – Deckel'),i('3x','Adenosin',null,'Adrekar'),i('3x','Amiodaron',null,'Cordarex'),i('2x','Atropinsulfat',null,'Atropin'),i('1x','Butylscopolamin',null,'Buscopan'),i('2x','Cafedrin/Theodrenalin',null,'Akrinor'),i('1x','Flumazenil',null,'Anexate'),i('1x','Dimenhydrinat',null,'Vomex'),i('2x','Dimetinden',null,'Histakut'),i('1x','Epinephrin 1 ml',null,'Adrenalin'),i('2x','Esketamin',null,'Ketanest-S'),i('2x','Furosemid',null,'Lasix'),i('5x','Glucose 40 %',null,'G40'),i('1x','Heparin-Natrium',null,'Heparin'),i('1x','Lidocain',null,'Lidocain'),h('Ampullarium – Boden'),i('2x','Levetiracetam',null,'Keppra'),i('1x','Magnesium',null,'Cormagnesin'),i('1x','Metamizol',null,'Novalgin'),i('1x','Metoprolol',null,'Beloc'),i('2x','Midazolam 5 mg/5 ml',null,'Dormicum'),i('1x','Midazolam 15 mg/3 ml',null,'Dormicum'),i('1x','Naloxon',null,'Naloxon'),i('1x','Ondansetron',null,'Ondansetron'),i('2x','Prednisolon + Aqua',null,'Solu-Decortin'),i('1x','Promethazin',null,'Atosil'),i('2x','Propofol',null,'Propofol'),i('1x','Reproterol',null,'Bronchospasmin'),i('3x','Rocuronium',null,'Esmeron'),i('1x','Thiamin',null,'Thiamin'),i('2x','Tranexamsäure',null,'Cyklokapron'),i('1x','Urapidil',null,'Urapidil'),i('1x','Naloxon Spray',null,'Nyoxid'),h('Klappe 1 – oben'),i('10x','Aufziehkanüle'),i('2x','i.m.-Nadel 22G'),h('Klappe 1 – unten'),i('2x','20 ml Spritze'),i('5x','10 ml Spritze'),i('4x','5 ml Spritze'),i('5x','2 ml Spritze'),i('2x','1 ml Spritze'),h('Klappe 2 – oben'),i('5x','NaCl 10 ml'),i('1x','wasserfester Stift'),i('1x','Thiopental + Aqua 20 ml'),h('Klappe 2 – unten'),i('10x','Kombistopfen'),i('2x','MAD mit Luerlock-Spritze'),i('1x','Glyceroltrinitrat',null,'Nitrospray'),i('1x','Oxymetazolin',null,'Otriven'),i('1x','Diazepam-Rectiole'),i('je 1x','Paracetamol-Zäpfchen 75/125/250/500 mg'),i('1x','Prednison',null,'Rectodelt'),i('1x','Aspirin + Aqua'),i('1x','Aspirin-Tablette'),i('2x','Captopril'),i('2x','Lorazepam 1 mg',null,'Tavor'),
      i('1x','Modultasche Trauma',[i('1x','Tourniquet'),i('1x','Hämostyptika'),i('2x','Entlastungsnadel'),i('1x','Chestseal mit Ventil'),i('1x','Notverband'),i('','Einmaluntersuchungshandschuhe')],null,'gelb'),
      i('1x','Modultasche i.v.-Zugang',[i('1x','Venenverweilkanüle G24'),i('je 3x','Venenverweilkanülen G22 / 20 / 18 / 16 / 14'),i('1x','Staubinde'),i('1x','Hautdesinfektionsspray 50 ml'),i('1x','Kleiderschere'),i('1x','Tupfer 5x5 cm unsteril (Packung)'),i('5x','Zugangsfixierpflaster'),i('1x','Pflasterrolle Leukosilk'),i('1x','Mullbinde (4 cm)'),i('1x','Kanülenabwurfbox klein'),i('1x','selbsthaftende Binde'),i('1x','Balanc. Elektrolytlösung'),i('1x','Infusionssystem'),i('1x','Dreiwegehahn'),i('1x','NaCl-Fertigspritze')],null,'rot'),
      i('1x','Modultasche Reanimation',[i('1x','Epinephrin 25 ml'),i('1x','Norepinephrin 50 ml'),i('1x','Norepinephrin 10 ml'),i('4x','Spritze 10 ml'),i('3x','Taky-Spike'),i('1x','Drei-Wege-Hahn mit Verlängerung'),i('4x','Aufziehkanüle'),i('5x','Kombistopfen'),i('1x','NaCl 100 ml'),i('1x','i.m.-Kanüle 22 G'),i('1x','1 ml-Spritze')],null,'schwarz'),
      i('1x','Modultasche Verbandmittel',[i('2x','Verbandpäckchen'),i('je 2x','Mullbinde 4 cm / 8 cm'),i('6x','Wundauflage 10x10 cm'),i('2x','Saugkompresse 10x20 cm'),i('1x','Wundschnellverband'),i('1x','Pflasterrolle Leukosilk'),i('1x','Verbandschere'),i('1x','Sam-Splint'),i('1x','Cold-Pack'),i('2x','Rettungsdecke'),i('2x','Dreiecktuch')],null,'magenta'),
      i('1x','Modultasche Diagnostik',[i('1x','Blutdruckmessgerät'),i('1x','Blutzuckermessgerät'),i('1x','Blutzuckermessstreifen Dose'),i('5x','Blutzuckerlanzetten'),i('5x','Alkoholtupfer'),i('5x','BZ/Hkt/Hb-Messstreifen'),i('1x','Stethoskop'),i('2x','Brechbeutel'),i('1x','Pupillenleuchte'),i('1x','Thermometer'),i('1x','Ersatzpackung Thermometerhülsen'),i('1x','Ersatzrolle EKG-Papier C3'),i('1x','Müllbeutelrolle klein'),i('1x','Kleiderschere groß')],null,'orange'),
      i('1x','Modultasche EZ-IO Zugang/Infusion',[i('1x','EZ-IO Bohrmaschine'),i('je 1x','EZ-IO Nadeln (15 mm, 25 mm, 45 mm)'),i('1x','EZ-IO Fixierpflaster'),i('1x','EZ-IO 10 ml Spritze (Luer-Lock-Verschluss)'),i('1x','10 ml Fertigspritze NaCl 0,9%'),i('1x','Druckinfusionsmanschette'),i('2x','Drei-Wege-Hahn mit Verlängerung'),i('1x','Balanc. Elektrolytlösung'),i('1x','Infusionssystem'),i('1x','NaCl 100 ml'),i('1x','Glucosegel'),i('1x','Glucose 5%/100 ml'),i('4x','Alkoholtupfer')],null,'dunkelgrün')]},
    {title:'Notfallrucksack 2 – Beatmung',items:[
      i('1x','Sauerstoffflasche 2 Liter (mind. 50 bar Restdruck) mit Druckminderer'),i('1x','Demandventil'),i('1x','Führungsstab Intubationshilfe FR 15'),
      i('1x','Modultasche Inhalation',[i('1x','Sauerstoffbrille'),i('1x','Sauerstoffmaske mit Reservoir (Erw.)')],null,'orange'),
      i('1x','Modultasche Beatmung/Zubehör',[i('1x','Beatmungsfilter'),i('1x','Einwegbeatmungsbeutel inkl. Reservoir und Maske 5 / L'),i('je 1x','Beatmungsmaske (Gr. 3 / 4 bzw. S / M)'),i('1x','Hyperventilationsmaske')],null,'grau'),
      i('1x','Modultasche iGel/Magensonde',[i('je 1x','Larynxmaske iGel (Gr. 3 / 4 / 5)'),i('1x','Magensonde CH 18'),i('1x','Sekretbeutel Magensonde')],null,'grün'),
      i('1x','Modultasche Intubation',[i('je 1x','Endotrachealtubus inkl. Führungsstab (Gr. 5,5 / 6 / 6,5 / 7 / 7,5 / 8)'),i('1x','Instilla-Gel'),i('1x','Gänsegurgel'),
        i('1x','Tubusfixierung Thomas-Holder (Erwachsener)'),i('1x','Magillzange'),i('1x','Laryngoskop-Griff'),i('je 1x','Einmallaryngoskop-Spatel Macintosh (Gr. 2/3/4)'),
        i('2x','Entlastungsnadel'),i('1x','Einmalskalpell'),i('1x','Cuffdruckmesser')],null,'blau'),
      i('1x','Modultasche Guedel/Wendl',[i('je 1x','Guedel-Tubus (Gr. 2 / 3 / 4)'),i('je 1x','Wendl-Tubus (CH 26 / 28 / 30)')],null,'gelb'),
      i('1x','Modultasche Vernebler',[i('je 1x','Verneblermaske Erwachsener / Kind'),i('2x','Ipratropiumbromid (Atrovent)'),i('2x','Salbutamol')],null,'magenta')]},
    {title:'Kindernotfalltasche',items:[
      h('Hauptfach'),
      i('1x','Modultasche Diagnostik',[i('1x','Kinderstethoskop'),i('1x','Blutdruckmessgerät inkl. Manschette (Kind und Säugling)'),i('1x','Pulsoxy-Sensor Kinder'),
        i('1x','Kinder EKG-Elektroden (Packung)'),i('1x','Einmaldefibrillationspatches (Kind)'),i('1x','Kindernotfallband (Kindersicher)'),i('1x','DIVI-Kindernotfallkarte'),
        i('1x','Fieberthermometer (rektal)'),i('3x','Fieberthermometerhüllen'),i('1x','Packung Kinderpflaster')],null,'rot'),
      i('1x','Modultasche Abnabelung',[i('2x','Nabelklemme',null,'im Original „j2x“'),i('1x','Silberwindel'),i('je 1x','Schere stumpf (steril) / Einmalskalpell'),
        i('je 1x','Einmalhandschuhe Gr. 6½ / 7½ / 8½ (steril)'),i('1x','Pflasterrolle Leukosilk'),i('1x','Oro-Sauger')],'verplombt','rot'),
      i('1x','Modultasche Atmung',[i('1x','Larynxmasken-Set (Gr. 1 / 1,5 / 2 / 2,5)'),i('je 1x','Wendl-Tubus (CH 16 / 18 / 20)')],'verplombt'),
      i('1x','Modultasche Zugang',[i('1x','Venenstauband'),i('1x','Tupfer 5x5 cm, unsteril (Packung)'),i('3x','Venenkatheterfixierungspflaster'),
        i('je 3x','Venenverweilkanüle 26G lila / 24G gelb'),i('2x','Venenverweilkanüle 22G blau'),i('2x','Mullbinde 4 cm'),i('2x','Dreiwegehahn'),i('3x','Spritze 1 ml'),
        i('1x','selbsthaftende elastische Fixierbinde'),i('2x','MAD mit Luerlock-Spritze (Set)'),i('1x','Perfusorspritze mit Leitung')],null,'gelb'),
      i('1x','Beatmungsbeutel mit Druckmanometer inkl. Reservoir (Säugling) + PEEP-Ventil'),i('1x','Beatmungsfilter Kind'),i('1x','Sauerstoffmaske Kind'),
      i('je 1x','Beatmungsmaske (Gr. 0 / 1 / 2)'),
      h('Deckelfach'),
      i('1x','Magensonde 12 CH'),i('je 1x','Guedel-Tubus (Gr. 000 / 00 / 0 / 1)'),i('je 1x','Endotrachealtubus ohne Cuff (Gr. 2,5 / 3 / 3,5)'),
      i('je 1x','Endotrachealtubus mit Cuff (Gr. 3 / 3,5 / 4 / 4,5 / 5)'),i('1x','Gänsegurgel (Kind)'),i('je 1x','Führungsstab 6 CH, 12 CH'),i('1x','Tubusfixierung'),
      i('1x','Blockerspritze'),i('1x','Magillzange klein und mittel'),i('1x','Laryngoskop-Griff'),i('je 1x','Einmallaryngoskop-Spatel Miller (Gr. 0 / 1)'),
      i('je 1x','Laryngoskop-Spatel Macintosh (Gr. 0 / 1)'),i('1x','Instillagel'),i('1x','Otriven Nasentropfen')]},
    {title:'Medikamententausch',items:[
      i('','Epinephrin (25 mg): halbjähriger Tausch zum 01.01. / 01.07. durchgeführt (wenn nicht beschriftet)'),
      i('','Oxytocin: vierteljähriger Tausch zum 01.01. / 01.04. / 01.07. / 01.10. durchgeführt')]}
    ]
  },
  {
    id:'santasche-monat', title:'Monatscheck San-Taschen', interval:'monatlich', types:[],
    vehicles:['AK Ufr 21/12/1','AK WÜ 46/54/1','AK WÜ 46/14/1','AK WÜ 21/11/1','AK WÜ 10/6'],
    intro:'Beladung der Tasche auf Sauberkeit, Funktion, Vollständigkeit und Verfall prüfen.',
    source:'Monatscheckliste San-Taschen, V1.0, Stand 17.05.2025 (Nicola Ihrig), Geltungsbereich JUH WÜ BVS',
    sections:[
      {title:'Bodenfach',items:[
        i('1x','Beatmungsbeutel'),i('je 1x','Beatmungsmaske S, L'),i('2x','Brechbeutel SicSac'),i('1x','Samsplint'),
        i('je 1x','Tourniquet, Notverband'),i('1x','Blutdruckmanschette'),i('1x','Stethoskop'),
        i('1x','Blutzuckermessgerät',[i('mind. 5x','Blutzuckerlanzetten'),i('mind. 5x','BZ-Teststreifen'),i('mind. 5x','Alkoholtupfer')])]},
      {title:'Deckelfach',items:[
        i('1x','Modultasche Guedeltubus',[i('je 1x','Guedeltubus Gr. 3, 4, 5')]),
        i('1x','Modultasche Verband',[i('5x','Kompresse 10x10 cm'),i('2x','Saugkompresse'),i('2x','Dreiecktuch'),i('3x','Verbandpäckchen'),
          i('3x','Mullbinde groß'),i('3x','Mullbinde klein'),i('2x','Packung Wundschnellverband'),i('1x','Leukosilk-Rolle'),i('1x','selbsthaftende Mullbinde'),i('1x','Schere')]),
        i('je 2x','Untersuchungshandschuhe Gr. S – XL')]}
    ]
  }
];

// Abzuhakende Positionen: Unterpunkte zählen einzeln, Zwischenüberschriften nicht.
function countItems(items) {
  return items.reduce((sum,item)=>sum+(item.heading?0:item.items.length?countItems(item.items):1),0);
}

export {checklistDrafts,countItems};
