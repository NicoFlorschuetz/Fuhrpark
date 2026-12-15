// Änderungsprotokoll: wer hat wann was geändert. Einträge werden vor der Änderung beschrieben
// (damit auch gelöschte Datensätze noch benannt werden können) und nur bei Erfolg gespeichert.
// Einträge älter als ein Jahr werden beim Schreiben entfernt.
const keepDays=365;
const roleTitles={admin:'Verwaltung',dispatch:'Disposition',material:'Materialwart',viewer:'Einsicht'};
const workshopActions={drop:'Fahrzeug in Werkstatt abgegeben',cancel:'Werkstatttermin abgesagt',return:'Fahrzeug aus Werkstatt zurück',delete:'Werkstatttermin gelöscht'};
const calendarPaths=new Set(['/api/calendar/targets','/api/calendar/display','/api/calendar/sources','/api/calendar/links','/api/calendar/entries']);

const text=(value,max=160)=>typeof value==='string'?value.trim().replace(/\s+/g,' ').slice(0,max):'';
const day=value=>{
  const match=/^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''));
  return match?match[3]+'.'+match[2]+'.'+match[1]:'';
};
async function vehicleName(db,id) {
  if (typeof id!=='string' || !id) return '';
  const row=await db.prepare('SELECT name FROM fleet_assets AS vehicles WHERE id=?').bind(id).first();
  return row?.name || '';
}
async function requestLabel(db,id) {
  if (typeof id!=='string' || !id) return {};
  const row=await db.prepare('SELECT data FROM requests WHERE id=?').bind(id).first();
  if (!row) return {};
  const data=JSON.parse(row.data);
  const target=[text(data.purpose) || 'Anfrage',day(data.start)].filter(Boolean).join(' · ');
  return {data,target};
}

// Beschreibt eine Änderung; null heißt: nicht protokollieren.
async function describeChange(db,path,input,flags={}) {
  input=input || {};
  if (flags.submit) {
    const slots=Array.isArray(input.slots)?input.slots.length:1;
    return {area:'Anfragen',action:'Anfrage eingegangen',target:text(input.purpose),detail:slots>1?slots+' Termine':'',public:true};
  }
  if (flags.revise) return {area:'Anfragen',action:'Änderungswunsch über Bearbeitungslink',target:'',detail:'',public:true};
  if (path==='/api/checklist-refill') {
    const row=await db.prepare('SELECT vehicle_name,template_title FROM checklist_runs WHERE id=?').bind(input.id || '').first();
    const count=Array.isArray(input.keys)?input.keys.length:0;
    return row?{area:'Checklisten',action:'Material aufgefüllt',target:row.vehicle_name,detail:text(input.name,80)+' · '+count+' Position'+(count===1?'':'en')+' · '+row.template_title,public:true}:null;
  }
  if (path==='/api/checklist-run') {
    const problems=Array.isArray(input.problems)?input.problems.length:0;
    return {area:'Checklisten',action:'Check durchgeführt',target:await vehicleName(db,input.vehicleId),
      detail:text(input.checker,80)+(problems?' · '+problems+' Abweichungen':' · alles in Ordnung'),public:true};
  }
  if (flags.report) {
    const material=input.area==='material';
    return {area:material?'Material':'Instandhaltung',action:material?'Materialmangel gemeldet':'Mangel gemeldet',
      target:await vehicleName(db,input.vehicleId),detail:material?text(input.item):'',public:true};
  }
  const request=/^\/api\/requests\/([a-f0-9]{32})$/.exec(path);
  if (request) {
    const {data,target}=await requestLabel(db,request[1]);
    if (!data) return null;
    let action='Anfrage bearbeitet';
    if (input.dismissProposal) action='Änderungswunsch abgelehnt';
    else if (data.proposal) action='Änderungswunsch übernommen';
    else if (input.status && input.status!==data.status) action='Status: '+input.status;
    const vehicle=input.dismissProposal?'':await vehicleName(db,input.vehicleId);
    return {area:'Anfragen',action,target,detail:vehicle?'Fahrzeug: '+vehicle:''};
  }
  switch (path) {
    case '/api/requests/delete': {
      const {target}=await requestLabel(db,input.id);
      return {area:'Anfragen',action:'Anfrage gelöscht',target:target || ''};
    }
    case '/api/requests/delete-group': {
      const first=Array.isArray(input.positions)?input.positions[0]?.id:'';
      const {target}=await requestLabel(db,first);
      const count=Array.isArray(input.positions)?input.positions.length:0;
      return {area:'Anfragen',action:'Sammelanfrage gelöscht',target:target || '',detail:count+' Positionen'};
    }
    case '/api/direct-booking':
      return {area:'Anfragen',action:'Direkt gebucht',target:[text(input.purpose),day(input.start)].filter(Boolean).join(' · '),
        detail:'Fahrzeug: '+(await vehicleName(db,input.vehicleId) || text(input.type))};
    case '/api/vehicles': {
      const existing=await vehicleName(db,input.id);
      return {area:'Fahrzeuge',action:existing?'Fahrzeug geändert':'Fahrzeug angelegt',target:text(input.name) || existing};
    }
    case '/api/checklists/save':
      return {area:'Checklisten',action:input.template?.id?'Checkliste geändert':'Checkliste angelegt',target:text(input.template?.title)};
    case '/api/checklist-runs/resolve': {
      const row=await db.prepare('SELECT vehicle_name,template_title FROM checklist_runs WHERE id=?').bind(input.id || '').first();
      return row?{area:'Checklisten',action:'Abweichungen erledigt',target:row.vehicle_name,detail:row.template_title}:null;
    }
    case '/api/checklist-runs/delete': {
      const row=await db.prepare('SELECT vehicle_name,template_title,checker,submitted_at FROM checklist_runs WHERE id=?').bind(input.id || '').first();
      return row?{area:'Checklisten',action:'Check gelöscht',target:row.vehicle_name,
        detail:row.template_title+' · '+new Date(row.submitted_at).toLocaleDateString('de-DE',{timeZone:'Europe/Berlin'})+' · '+text(row.checker,80)}:null;
    }
    case '/api/checklists/delete':
      return {area:'Checklisten',action:'Checkliste gelöscht',target:text(input.title)};
    case '/api/vehicles/qr-key':
      return {area:'Fahrzeuge',action:'Neuer QR-Schlüssel (alte Meldekarte ungültig)',target:await vehicleName(db,input.id)};
    case '/api/vehicles/delete':
      return {area:'Fahrzeuge',action:'Fahrzeug gelöscht',target:await vehicleName(db,input.id)};
    case '/api/role-rights': {
      const labels={dispatch:'Disposition',viewer:'Einsicht',material:'Materialwart'};
      const detail=Object.entries(input.rights || {}).map(([role,list])=>(labels[role] || role)+': '+(Array.isArray(list)?list.length:0)).join(' · ');
      return {area:'Benutzer',action:'Rechte der Rollen geändert',target:'',detail};
    }
    case '/api/users/save': {
      const email=text(input.email,254).toLowerCase();
      const exists=email && await db.prepare('SELECT 1 FROM users WHERE email=?').bind(email).first();
      const roles=Array.isArray(input.roles)?input.roles.map(role=>roleTitles[role]).filter(Boolean).join(', '):'';
      return {area:'Benutzer',action:exists?'Person geändert':'Person hinzugefügt',target:email,detail:roles?'Rollen: '+roles:''};
    }
    case '/api/users/delete':
      return {area:'Benutzer',action:'Person entfernt',target:text(input.email,254).toLowerCase()};
    case '/api/defect-create':
      return {area:'Instandhaltung',action:'Mangel erfasst',target:await vehicleName(db,input.vehicleId),detail:text(input.description,80)};
    case '/api/defect-to-material': {
      const row=typeof input.id==='string'?await db.prepare('SELECT callsign FROM vehicle_defects WHERE id=?').bind(input.id).first():null;
      return {area:'Instandhaltung',action:'Mangel an Materialwart übergeben',target:row?.callsign || '',detail:text(input.item,80)};
    }
    case '/api/defect-review':
    case '/api/defect-delete': {
      const row=await db.prepare('SELECT vehicle_id,public_title,status FROM vehicle_defects WHERE id=?').bind(input.id || '').first();
      if (!row) return null;
      const target=[await vehicleName(db,row.vehicle_id),text(row.public_title,80)].filter(Boolean).join(' · ');
      if (path==='/api/defect-delete') return {area:'Instandhaltung',action:'Mangel gelöscht',target};
      const detail=[input.status && input.status!==row.status?'Status: '+input.status:'',input.blocked===true?'gesperrt':''].filter(Boolean).join(' · ');
      return {area:'Instandhaltung',action:'Mangel bearbeitet',target,detail};
    }
    case '/api/workshop/save': {
      const exists=await db.prepare('SELECT 1 FROM workshop_visits WHERE id=?').bind(input.id || '').first();
      return {area:'Instandhaltung',action:exists?'Werkstatttermin geändert':'Werkstatttermin geplant',
        target:await vehicleName(db,input.vehicleId),detail:[text(input.shop,80),day(input.start)].filter(Boolean).join(' · ')};
    }
    case '/api/workshop/action': {
      if (!workshopActions[input.action]) return null;
      const row=await db.prepare('SELECT vehicle_id,shop FROM workshop_visits WHERE id=?').bind(input.id || '').first();
      if (!row) return null;
      return {area:'Instandhaltung',action:workshopActions[input.action],target:await vehicleName(db,row.vehicle_id),detail:text(row.shop,80)};
    }
    case '/api/workshop/register':
      return {area:'Instandhaltung',action:'Werkstatt eingetragen',target:text(input.name,120),detail:text(input.kind,100)};
    case '/api/material/review': {
      const row=await db.prepare('SELECT vehicle_id,item,status FROM material_reports WHERE id=?').bind(input.id || '').first();
      if (!row) return null;
      const target=[await vehicleName(db,row.vehicle_id),text(row.item,80)].filter(Boolean).join(' · ');
      if (input.action==='replacement') return {area:'Material',action:'Ersatz angefordert',target,detail:text(input.replacementItem,80)};
      const detail=[input.status && input.status!==row.status?'Status: '+input.status:'',input.blocked===true?'gesperrt':''].filter(Boolean).join(' · ');
      return {area:'Material',action:'Materialmeldung bearbeitet',target,detail};
    }
    case '/api/tasks/create': return {area:'Aufgaben',action:'Aufgabe angelegt',target:text(input.title)};
    case '/api/tasks/delete': {
      const row=typeof input.id==='string'?await db.prepare('SELECT title FROM manual_tasks WHERE id=?').bind(input.id).first():null;
      return {area:'Aufgaben',action:'Aufgabe gelöscht',target:row?.title || ''};
    }
    case '/api/mail/preferences': return {area:'Einstellungen',action:'E-Mail-Einstellungen geändert',target:''};
    case '/api/config': return {area:'Einstellungen',action:'Google-Webclient importiert',target:''};
    case '/api/migration/activate': return {area:'Einstellungen',action:'Google-Client gewechselt',target:''};
    case '/api/meistertask': return {area:'Einstellungen',action:'MeisterTask-Anbindung geändert',target:'',detail:[input.fleet?'Fahrzeugmängel an':'Fahrzeugmängel aus',input.material?'Materialmängel an':'Materialmängel aus',input.sync?'Abgleich an':'Abgleich aus'].join(' · ')};
    case '/api/meistertask/retry': return {area:'Einstellungen',action:'MeisterTask: erneut senden',target:''};
  }
  if (calendarPaths.has(path)) return {area:'Einstellungen',action:'Kalendereinstellungen geändert',target:''};
  return null;
}

async function recordChange(db,entry,actor) {
  if (!entry) return;
  const email=entry.public?'':(actor || '');
  const name=email?(await db.prepare('SELECT name FROM users WHERE email=?').bind(email).first())?.name || '':'';
  await db.batch([
    db.prepare('INSERT INTO audit_log(actor,actor_name,area,action,target,detail) VALUES(?,?,?,?,?,?)')
      .bind(email,name,entry.area,entry.action,text(entry.target,200),text(entry.detail,200)),
    db.prepare('DELETE FROM audit_log WHERE at<?').bind(Date.now()-keepDays*86400000)
  ]);
}

// Seitenweise, neueste zuerst. before: id des letzten bereits geladenen Eintrags.
async function auditPage(db,before,area) {
  const cursor=Number.isSafeInteger(Number(before)) && Number(before)>0?Number(before):Number.MAX_SAFE_INTEGER;
  const filter=typeof area==='string' && area?area:null;
  const {results}=await db.prepare(`SELECT id,at,actor,actor_name,area,action,target,detail FROM audit_log
    WHERE id<? AND (? IS NULL OR area=?) ORDER BY id DESC LIMIT 51`).bind(cursor,filter,filter).all();
  const entries=results.slice(0,50).map(row=>({id:row.id,at:row.at,actor:row.actor,actorName:row.actor_name,
    area:row.area,action:row.action,target:row.target,detail:row.detail}));
  return {entries,next:results.length>50?entries.at(-1).id:null};
}

export {describeChange,recordChange,auditPage};
