// Geheimer Schlüssel je Fahrzeug im QR-Code der Meldekarte.
// Ohne Anmeldung nimmt der Server Checks und Auffüllmeldungen nur mit dem Schlüssel des Fahrzeugs an –
// also nur von jemandem, der die Karte am Fahrzeug gescannt hat. Mängel gehen auch ohne Schlüssel,
// werden dann aber als „nicht am Fahrzeug bestätigt“ markiert.
// Alte Karten ohne Schlüssel gelten nach der Einführung noch eine Übergangszeit lang.
const transitionDays=28;
const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

function newKey() {
  // 16 Zeichen aus 57 → rund 93 Bit Zufall; nicht erratbar.
  const bytes=crypto.getRandomValues(new Uint8Array(16));
  return [...bytes].map(b=>alphabet[b%alphabet.length]).join('');
}
async function read(db,name,fallback) {
  const row=await db.prepare('SELECT value FROM settings WHERE name=?').bind(name).first();
  return row?JSON.parse(row.value):fallback;
}
function write(db,name,value) {
  return db.prepare('INSERT INTO settings(name,value) VALUES(?,?) ON CONFLICT(name) DO UPDATE SET value=excluded.value').bind(name,JSON.stringify(value)).run();
}
async function transitionUntil(db) {
  let until=await read(db,'qrTransitionUntil',null);
  if (!until) {until=Date.now()+transitionDays*86400000;await write(db,'qrTransitionUntil',until)}
  return until;
}
// Schlüssel des Fahrzeugs; wird beim ersten Bedarf angelegt.
async function vehicleKey(db,vehicleId) {
  await transitionUntil(db);
  const keys=await read(db,'vehicleKeys',{});
  if (keys[vehicleId]) return keys[vehicleId];
  keys[vehicleId]=newKey();
  await write(db,'vehicleKeys',keys);
  return keys[vehicleId];
}
// Schlüssel für mehrere Fahrzeuge auf einmal (Links „Check öffnen“ für angemeldete Rollen).
async function vehicleKeys(db,vehicleIds) {
  await transitionUntil(db);
  const keys=await read(db,'vehicleKeys',{});
  let changed=false;
  for (const id of vehicleIds) if (!keys[id]) {keys[id]=newKey();changed=true}
  if (changed) await write(db,'vehicleKeys',keys);
  return keys;
}
async function rotateVehicleKey(db,vehicleId) {
  const exists=await db.prepare('SELECT 1 FROM fleet_assets AS vehicles WHERE id=?').bind(vehicleId || '').first();
  if (!exists) throw Error('Fahrzeug nicht gefunden.');
  const keys=await read(db,'vehicleKeys',{});
  keys[vehicleId]=newKey();
  await write(db,'vehicleKeys',keys);
  return keys[vehicleId];
}
// 'key': richtiger Schlüssel · 'transition': ohne Schlüssel, Übergangszeit läuft
// 'none': ohne Schlüssel nach der Übergangszeit · 'wrong': falscher oder ersetzter Schlüssel
async function vehicleAccess(db,vehicleId,key) {
  const keys=await read(db,'vehicleKeys',{});
  if (key) return keys[vehicleId] && key===keys[vehicleId]?'key':'wrong';
  return Date.now()<await transitionUntil(db)?'transition':'none';
}
const accessMessage={
  none:'Bitte den QR-Code am Fahrzeug scannen. Ohne ihn sind Check und Auffüllen nicht möglich.',
  wrong:'Dieser QR-Code ist nicht mehr gültig. Bitte die aktuelle Meldekarte am Fahrzeug scannen.'
};
async function qrStatus(db) {
  return {transitionUntil:await transitionUntil(db)};
}
export {vehicleKeys,vehicleKey,rotateVehicleKey,vehicleAccess,accessMessage,qrStatus};
