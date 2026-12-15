// Spalte zum Fahrzeug: Eine MeisterTask-Spalte passt, wenn ihr Name als eigenes Wort im Fahrzeugnamen
// steht, z. B. Spalte „41/71/70“ zu „AK Wü 41/71/70“ (nicht aber „41/71/7“). Bei mehreren gewinnt die längste.
// Wird von der Webverwaltung (Vorschlag) und vom Server (später angelegte Fahrzeuge) genutzt.
function normalized(text) {
  return String(text || '').toLowerCase().replace(/\s+/g,' ').trim();
}
function matchSection(sections,vehicleName) {
  const name=normalized(vehicleName);
  let best=null;
  for (const section of sections) {
    const label=normalized(section.name);
    if (!label) continue;
    let at=name.indexOf(label);
    while (at>=0) {
      const before=name[at-1] || ' ', after=name[at+label.length] || ' ';
      if (!/[\p{L}\p{N}/]/u.test(before) && !/[\p{L}\p{N}/]/u.test(after)) {
        if (!best || label.length>normalized(best.name).length) best=section;
        break;
      }
      at=name.indexOf(label,at+1);
    }
  }
  return best;
}
export {matchSection};
