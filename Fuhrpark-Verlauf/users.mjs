// Benutzer und Rollen. Eine Person kann mehrere Rollen haben:
//   admin     Verwaltung: alles, auch Einstellungen, Benutzer, Google und Mailversand
//   dispatch  Disposition: Anfragen, Buchungen, Kalender, Fahrzeuge, Mängel und Werkstatt
//   material  Materialwart: Materialmeldungen, Ersatz und Sperren
//   viewer    Einsicht: Fahrzeugtafel, Anfragen und Kalender nur ansehen
// Solange niemand die Rolle Verwaltung hat, gilt FUHRPARK_ADMIN_EMAIL als Verwaltung,
// damit sich eine neue Instanz einrichten lässt und sich niemand dauerhaft aussperren kann.
const roleNames=['admin','dispatch','material','viewer'];
const fleetReaders=['admin','dispatch','viewer'];
const fleetWriters=['admin','dispatch'];
const emailPattern=/^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;

function cleanEmail(value) {
  const email=String(value || '').trim().toLowerCase();
  return email.length<=254 && emailPattern.test(email) ? email : '';
}
function parseRoles(text) {
  try {
    const roles=JSON.parse(text);
    return Array.isArray(roles)?roles.filter(role=>roleNames.includes(role)):[];
  } catch { return []; }
}
async function adminCount(db) {
  const row=await db.prepare("SELECT count(*) AS total FROM users, json_each(users.roles) AS r WHERE r.value='admin'").first();
  return Number(row?.total || 0);
}
function bootstrapAdmin(env) {
  return cleanEmail(env?.FUHRPARK_ADMIN_EMAIL);
}
async function rolesFor(db,env,email) {
  const address=cleanEmail(email);
  if (!address) return new Set();
  const row=await db.prepare('SELECT roles FROM users WHERE email=?').bind(address).first();
  const roles=new Set(row?parseRoles(row.roles):[]);
  if (address===bootstrapAdmin(env) && !await adminCount(db)) roles.add('admin');
  return roles;
}
// Rechte, die sich aus den Rollen ergeben.
function permissions(roles) {
  return {
    admin:roles.has('admin'),
    fleetRead:fleetReaders.some(role=>roles.has(role)),
    fleetWrite:fleetWriters.some(role=>roles.has(role)),
    material:roles.has('material')
  };
}
// Stufe im Fuhrparkbereich, für die App: die höchste vorhandene Rolle.
function fleetLevel(roles) {
  return roles.has('admin')?'admin':roles.has('dispatch')?'dispatch':roles.has('viewer')?'viewer':null;
}
// Empfänger für Mails an die Verwaltung: die zuerst eingetragene Person mit der Rolle Verwaltung.
async function adminAddress(db,env) {
  const row=await db.prepare(`SELECT email FROM users, json_each(users.roles) AS r
    WHERE r.value='admin' ORDER BY users.created_at, users.email LIMIT 1`).first();
  return row?.email || bootstrapAdmin(env);
}
// Welche Rollen welche Push-Mitteilungen abonnieren dürfen.
const pushKinds={
  request:roles=>permissions(roles).fleetRead,
  defect:roles=>permissions(roles).fleetRead,
  materialBlock:roles=>permissions(roles).fleetRead || roles.has('material'),
  materialReport:roles=>permissions(roles).fleetWrite || roles.has('material')
};
// Adressen je Mitteilungsart, deren Geräte Push erhalten dürfen.
async function pushAudiences(db,env) {
  const {results}=await db.prepare('SELECT email,roles FROM users').all();
  const people=results.map(row=>[row.email,new Set(parseRoles(row.roles))]);
  if (!await adminCount(db) && bootstrapAdmin(env)) {
    const own=people.find(([email])=>email===bootstrapAdmin(env));
    if (own) own[1].add('admin'); else people.push([bootstrapAdmin(env),new Set(['admin'])]);
  }
  return Object.fromEntries(Object.entries(pushKinds).map(([kind,allowed])=>[kind,people.filter(([,roles])=>allowed(roles)).map(([email])=>email)]));
}
async function listUsers(db) {
  const {results}=await db.prepare('SELECT email,name,roles,created_at FROM users ORDER BY created_at, email').all();
  return results.map(row=>({email:row.email,name:row.name,roles:parseRoles(row.roles),createdAt:row.created_at}));
}
// Legt eine Person an oder ändert Name und Rollen. Es bleibt immer mindestens eine Verwaltung.
async function saveUser(db,input) {
  const email=cleanEmail(input?.email);
  if (!email) throw Error('Bitte eine gültige E-Mail-Adresse eingeben.');
  const name=String(input?.name || '').trim().slice(0,100);
  const roles=Array.isArray(input?.roles)?[...new Set(input.roles)].filter(role=>roleNames.includes(role)):[];
  if (!roles.length) throw Error('Bitte mindestens eine Rolle auswählen.');
  const value=JSON.stringify(roleNames.filter(role=>roles.includes(role)));
  // Nur speichern, wenn danach noch jemand Verwaltung ist; geprüft in derselben Anweisung.
  const saved=await db.prepare(`INSERT INTO users(email,name,roles) SELECT ?,?,?
    WHERE EXISTS(SELECT 1 FROM json_each(?) WHERE value='admin')
      OR EXISTS(SELECT 1 FROM users, json_each(users.roles) AS r WHERE r.value='admin' AND users.email<>?)
      OR NOT EXISTS(SELECT 1 FROM users, json_each(users.roles) AS r WHERE r.value='admin')
    ON CONFLICT(email) DO UPDATE SET name=excluded.name, roles=excluded.roles`)
    .bind(email,name,value,value,email).run();
  if (!saved.meta.changes) throw Error('Es muss immer mindestens eine Person mit der Rolle Verwaltung geben.');
  return {email,name,roles:JSON.parse(value)};
}
async function deleteUser(db,input) {
  const email=cleanEmail(input?.email);
  if (!email) throw Error('Bitte eine gültige E-Mail-Adresse angeben.');
  const deleted=await db.prepare(`DELETE FROM users WHERE email=?
    AND (NOT EXISTS(SELECT 1 FROM json_each(users.roles) WHERE value='admin')
      OR EXISTS(SELECT 1 FROM users AS other, json_each(other.roles) AS r WHERE r.value='admin' AND other.email<>?))`)
    .bind(email,email).run();
  if (!deleted.meta.changes) {
    const exists=await db.prepare('SELECT 1 FROM users WHERE email=?').bind(email).first();
    throw Error(exists?'Es muss immer mindestens eine Person mit der Rolle Verwaltung geben.':'Diese Person ist nicht eingetragen.');
  }
  // Laufende Sitzungen der Person sofort beenden, auch in der App.
  await db.batch([
    db.prepare("DELETE FROM push_jobs WHERE session_key IN (SELECT id FROM oauth_states WHERE verifier=? AND (id LIKE 'device-session:%' OR id LIKE 'web-session:%'))").bind(email),
    db.prepare("DELETE FROM push_devices WHERE session_key IN (SELECT id FROM oauth_states WHERE verifier=? AND (id LIKE 'device-session:%' OR id LIKE 'web-session:%'))").bind(email),
    db.prepare("DELETE FROM oauth_states WHERE verifier=? AND (id LIKE 'device-session:%' OR id LIKE 'web-session:%')").bind(email)
  ]);
  return {email};
}

export {roleNames,cleanEmail,rolesFor,permissions,fleetLevel,adminAddress,pushKinds,pushAudiences,listUsers,saveUser,deleteUser};
