// Rechte je Rolle, einstellbar durch die Verwaltung (Einstellungen → Benutzer und Rechte).
// Die Verwaltung hat immer alle Rechte; Benutzer, Einstellungen, Google und Mailversand bleiben ihr
// vorbehalten, damit sich niemand selbst höhere Rollen geben oder die Verwaltung aussperren kann.
// Welche Bereiche eine Rolle überhaupt sieht (Webverwaltung, Materialverwaltung), legt weiter die Rolle fest.
const rightCatalog=[
  {id:'anfragen',label:'Anfragen und Buchungen bearbeiten',detail:'Anfragen entscheiden und ändern, Fahrzeuge zuteilen, direkt buchen, löschen',roles:['dispatch','viewer']},
  {id:'kalender',label:'Kalendereinträge bearbeiten',detail:'Planungstermine anlegen, ändern und löschen',roles:['dispatch','viewer']},
  {id:'fahrzeuge',label:'Fahrzeuge anlegen und ändern',detail:'Stammdaten, Kennzeichen, TÜV, Anhänger, Fahrzeuge löschen',roles:['dispatch','viewer']},
  {id:'instandhaltung',label:'Mängel und Werkstatt bearbeiten',detail:'Mängel prüfen, sperren, löschen; Werkstatttermine planen',roles:['dispatch','viewer']},
  {id:'aufgaben',label:'Aufgaben anlegen und abhaken',detail:'Eigene Aufgaben anlegen und löschen, erledigte Aufgaben auf der Aufgabenliste markieren',roles:['dispatch','viewer']},
  {id:'checklistenErledigen',label:'Checklisten: Abweichungen erledigen',detail:'Aufgefüllte Abweichungen aus Fahrzeugchecks abhaken',roles:['dispatch','viewer','material']},
  {id:'checklistenVorlagen',label:'Checklisten: Vorlagen bearbeiten',detail:'Listen anlegen, ändern, aktiv setzen und löschen; durchgeführte Checks löschen',roles:['dispatch','viewer','material']}
];
const configurableRoles=['dispatch','viewer','material'];
const defaultRights={
  dispatch:['anfragen','kalender','fahrzeuge','instandhaltung','aufgaben','checklistenErledigen'],
  viewer:[],
  material:['checklistenErledigen','checklistenVorlagen']
};
const rightIds=rightCatalog.map(right=>right.id);

// Welche Änderung welches Recht braucht. Nicht aufgeführte Pfade regelt weiter die Rolle.
const rightPaths={
  anfragen:['/api/direct-booking','/api/requests/delete-group','/api/requests/delete','/api/requests/edit-link','/api/edit-hold'],
  kalender:['/api/calendar/entries','/api/calendar/reconcile'],
  fahrzeuge:['/api/vehicles','/api/vehicles/delete','/api/vehicles/qr-key'],
  instandhaltung:['/api/defect-create','/api/defect-delete','/api/defect-to-material','/api/defect-review','/api/workshop/register','/api/workshop/save','/api/workshop/action'],
  aufgaben:['/api/task-check','/api/tasks/create','/api/tasks/delete'],
  checklistenErledigen:['/api/checklist-runs/resolve'],
  checklistenVorlagen:['/api/checklists/save','/api/checklists/delete','/api/checklist-runs/delete']
};
const pathRight=new Map(Object.entries(rightPaths).flatMap(([right,paths])=>paths.map(path=>[path,right])));
function rightForPath(path) {
  if (/^\/api\/requests\/[a-f0-9]{32}$/.test(path)) return 'anfragen';
  return pathRight.get(path) || null;
}
function deniedMessage(right) {
  const entry=rightCatalog.find(item=>item.id===right);
  return 'Deine Rolle darf „'+(entry?.label || right)+'“ nicht. Die Verwaltung kann das unter Einstellungen → Benutzer und Rechte freigeben.';
}

function clean(config) {
  const result={};
  for (const role of configurableRoles) {
    const allowed=rightCatalog.filter(right=>right.roles.includes(role)).map(right=>right.id);
    const chosen=Array.isArray(config?.[role])?config[role]:defaultRights[role];
    result[role]=allowed.filter(id=>chosen.includes(id));
  }
  return result;
}
async function roleRights(db) {
  const row=await db.prepare("SELECT value FROM settings WHERE name='roleRights'").first();
  return clean(row?JSON.parse(row.value):{});
}
async function rightsFor(db,roles) {
  if (roles.has('admin')) return new Set(rightIds);
  const config=await roleRights(db), result=new Set();
  for (const role of roles) for (const id of config[role] || []) result.add(id);
  return result;
}
async function saveRoleRights(db,input) {
  if (!input || typeof input.rights!=='object' || Array.isArray(input.rights)) throw Error('Ungültige Rechte.');
  for (const role of configurableRoles) {
    const list=input.rights[role];
    if (!Array.isArray(list) || list.some(id=>!rightIds.includes(id))) throw Error('Ungültige Rechte für eine Rolle.');
  }
  const config=clean(input.rights);
  await db.prepare("INSERT INTO settings(name,value) VALUES('roleRights',?) ON CONFLICT(name) DO UPDATE SET value=excluded.value").bind(JSON.stringify(config)).run();
  return config;
}

export {rightCatalog,configurableRoles,defaultRights,rightIds,rightForPath,deniedMessage,roleRights,rightsFor,saveRoleRights};
