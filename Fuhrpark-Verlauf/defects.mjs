import {bookingCalendarEvents} from './calendar-service.mjs';
import QRCode from './vendor/qr/index.js';
import {berlin,digest,json,matchingGoogleEvent,update} from './worker.mjs';
import {syncWorkshop} from './workshop.mjs';
import {queueMeisterTask} from './meistertask.mjs';
const defectBlock="EXISTS (SELECT 1 FROM vehicle_defects d WHERE d.vehicle_id=vehicles.id AND d.blocked=1 AND d.status<>'Behoben')";
const materialBlock="EXISTS (SELECT 1 FROM material_reports m WHERE m.vehicle_id=vehicles.id AND m.blocked=1 AND m.status<>'Behoben')";
const vehicleReady='workshop=0 AND NOT '+defectBlock+' AND NOT '+materialBlock;
function reportTable(material) {
  return material?'material_reports':'vehicle_defects';
}


function defectText(value,max,required=false) {
  if (typeof value!=='string' || value.length>max || (required && !value.trim())) throw Error('Bitte die Angaben zur Meldung prüfen.');
  return value.trim();
}

// Stored values: 1 = required, 0 = undecided (including legacy reports), -1 = explicitly waived.
function readWorkshopDecision(input,previous=0) {
  if (input.workshopDecision!==undefined) {
    switch (input.workshopDecision) {
      case 'required': return 1;
      case 'undecided': return 0;
      case 'waived': return -1;
      default: throw Error('Werkstattbedarf ungültig.');
    }
  }
  if (input.workshopRequired===true) return 1;
  if (input.workshopRequired===false && previous===1) return -1;
  return previous;
}
async function reportDefect(env,input,fromAdmin=false,material=false,{offSite=false}={}) {
  const {vehicleId,assessment,requestKey}=input;
  if (!/^[a-f0-9]{32}$/.test(requestKey) || !['Ja','Bedingt','Nein','Unsicher'].includes(assessment)) throw Error('Bitte Fahrzeug und Einschätzung prüfen.');
  const description=defectText(input.description,2000,true),contact=defectText(input.contact ?? '',150);
  const photo=input.photo || '';
  if (typeof photo!=='string' || photo.length>1400000) throw Error('Das Foto ist zu groß.');
  const status=fromAdmin?input.status:'Neu',blocked=fromAdmin?input.blocked:false;
  if (!['Neu','Bekannt','In Prüfung'].includes(status) || typeof blocked!=='boolean') throw Error('Bitte den Bearbeitungsstand prüfen.');
  const identity=[requestKey,vehicleId,description,assessment,contact,photo];
  const table=reportTable(material);
  const item=material?defectText(input.item,120,true):'';
  if (material) {
    if (!['Defekt','Fehlt','Sonstiges'].includes(input.issue)) throw Error('Bitte die Art des Materialmangels wählen.');
    identity.push('material',item,input.issue);
  }
  if (fromAdmin) identity.push('verwaltung',status,blocked);
  const decision=fromAdmin?readWorkshopDecision(input):0;
  if (decision===1) identity.push('werkstatt');
  if (decision===-1) identity.push('kein-werkstatttermin');
  const id=await digest(JSON.stringify(identity));
  const db=env.DB;
  if (await db.prepare(`SELECT 1 FROM ${table} WHERE id=?`).bind(id).first()) return json({received:true});
  const vehicle=await db.prepare('SELECT name FROM fleet_assets AS vehicles WHERE id=?').bind(vehicleId).first();
  if (!vehicle) throw Error('Das Fahrzeug ist nicht mehr angelegt. Bitte lade das Formular neu.');
  let photoKey=null;
  if (photo) {
    const bytes=Uint8Array.from(atob(photo),char=>char.charCodeAt(0));
    if (bytes[0]!==255 || bytes[1]!==216 || bytes[2]!==255 || bytes.at(-2)!==255 || bytes.at(-1)!==217) throw Error('Bitte ein gültiges Foto auswählen.');
    photoKey=(material?'material/':'defects/')+id+'.jpg';
    await env.BUCKET.put(photoKey,bytes,{httpMetadata:{contentType:'image/jpeg'}});
  }
  const createdAt=Date.now();
  const history=fromAdmin?[{at:createdAt,status,blocked,note:'In der Verwaltung angelegt.'}]
    :offSite?[{at:createdAt,kind:'offsite',note:'Ohne gültigen QR-Code des Fahrzeugs gemeldet – nicht am Fahrzeug bestätigt.'}]:[];
  if (material) {
    await db.prepare(`INSERT OR IGNORE INTO material_reports(id,vehicle_id,callsign,item,issue,description,assessment,contact,photo_key,created_at,history)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`).bind(id,vehicleId,vehicle.name,item,input.issue,description,assessment,contact,photoKey,createdAt,JSON.stringify(history)).run();
    await queueMeisterTask(db,env,id,'material');
    return json({received:true},201);
  }
  await db.prepare(`INSERT OR IGNORE INTO vehicle_defects(id,vehicle_id,callsign,description,assessment,contact,photo_key,created_at,status,blocked,history,workshop_required)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).bind(id,vehicleId,vehicle.name,description,assessment,contact,photoKey,createdAt,status,Number(blocked),JSON.stringify(history),decision).run();
  await queueMeisterTask(db,env,id,'fleet');
  return json({received:true},201);
}

// Legacy free text can contain names, phone numbers and internal details.
// Derive public fallback labels exclusively from a fixed vocabulary.
function publicDefectTitle(row) {
  if (row.public_title) return row.public_title;
  const components=[
    [/schiebetür (?:klemmt|hakt)\b/i,'Schiebetür schwergängig'],[/schiebetür/i,'Schiebetür'],[/hecktür|heckklappe/i,'Hecktür oder Heckklappe'],
    [/tür/i,'Tür'],[/scheinwerfer|rücklicht|blinker|beleuchtung|abblendlicht/i,'Beleuchtung'],
    [/bremse|bremsen|bremsanlage/i,'Bremsanlage'],[/reifen|felge/i,'Bereifung oder Rad'],
    [/batterie/i,'Batterie'],[/funkgerät|handfunk|sprechfunk/i,'Funkgerät'],
    [/klimaanlage|heizung/i,'Heizung oder Klimaanlage'],[/scheibenwischer/i,'Scheibenwischer'],
    [/fahrtrage|krankentrage|\btrage\b/i,'Trage'],[/blaulicht|martinshorn/i,'Sondersignalanlage'],[/motor/i,'Motor']
  ];
  const match=components.find(([pattern])=>pattern.test(row.description));
  // Ohne erkennbares Bauteil gibt es keinen sinnvollen öffentlichen Titel (die Beschreibung bleibt intern).
  if (!match) return null;
  const day=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit'}).format(row.created_at);
  return match[1]+' · gemeldet am '+day+'.';
}
const publicOpenDefect="status IN ('Neu','Bekannt','In Prüfung')";
function openReportCondition(material) {
  return material?"status IN ('Neu','In Bearbeitung')":publicOpenDefect;
}
async function knownDefects(db,vehicle,material=false) {
  const columns=material?'id,item,issue,public_title,created_at':'id,description,public_title,created_at';
  const {results}=await db.prepare(`SELECT ${columns} FROM ${reportTable(material)}
    WHERE vehicle_id=? AND ${openReportCondition(material)} ORDER BY created_at DESC,id`).bind(vehicle).all();
  // Nur Mängel mit erkennbarem Titel lassen sich auswählen; die übrigen zählt die Seite nur mit.
  return json(results.map(row=>{
    const title=material?(row.public_title || String(row.item || '').slice(0,60)+' · '+row.issue):publicDefectTitle(row);
    return {id:row.id,title:title || 'Weiterer gemeldeter Mangel',named:Boolean(title)};
  }));
}
async function addDefectObservation(db,input,material=false) {
  const table=reportTable(material);
  const {reportId,vehicleId,requestKey}=input;
  if (typeof reportId!=='string' || typeof vehicleId!=='string' || !/^[a-f0-9]{32}$/.test(requestKey)) throw Error('Bitte Mangel und Fahrzeug erneut auswählen.');
  const note=defectText(input.description,2000,true);
  const contact=defectText(input.contact ?? '',150);
  const receipt=await digest(JSON.stringify([requestKey,vehicleId,reportId,note,contact]));
  const entry={kind:'observation',at:Date.now(),note,contact,receipt};
  const saved=await db.prepare(`UPDATE ${table} SET history=json_insert(history,'$[#]',json(?)),version=version+1
    WHERE id=? AND vehicle_id=? AND ${openReportCondition(material)}
    AND NOT EXISTS (SELECT 1 FROM json_each(history) WHERE json_extract(value,'$.receipt')=?)`)
    .bind(JSON.stringify(entry),reportId,vehicleId,receipt).run();
  if (saved.meta.changes) return json({received:true},201);
  const duplicate=await db.prepare(`SELECT 1 FROM ${table},json_each(history)
    WHERE ${table}.id=? AND vehicle_id=? AND json_extract(json_each.value,'$.receipt')=?`).bind(reportId,vehicleId,receipt).first();
  return duplicate?json({received:true}):json({error:'Dieser Mangel ist nicht mehr offen. Bitte prüfe die aktuelle Liste.'},409);
}

async function defectList(db) {
  const {results}=await db.prepare(`SELECT id,vehicle_id AS vehicleId,callsign,description,assessment,reviewed_assessment AS reviewedAssessment,contact,
    public_title AS publicTitle,photo_key IS NOT NULL AS hasPhoto,created_at AS createdAt,status,blocked,workshop_required AS workshopRequired,history,version FROM vehicle_defects ORDER BY created_at DESC`).all();
  return results.map(r=>({...r,workshopDecision:r.workshopRequired===1?'required':r.workshopRequired===-1?'waived':'undecided',workshopRequired:r.workshopRequired===1,history:JSON.parse(r.history)}));
}

async function reviewDefect(db,input) {
  const {id,version,status}=input;
  const note=defectText(input.note ?? '',1500);
  if (!['Neu','Bekannt','In Prüfung','Behoben'].includes(status) || typeof input.blocked!=='boolean') throw Error('Bitte die Bearbeitung prüfen.');
  const old=await db.prepare('SELECT status,blocked,version,workshop_required,public_title,reviewed_assessment FROM vehicle_defects WHERE id=?').bind(id).first();
  if (!old || old.version!==version || old.status==='Wird gelöscht') throw Error('Die Meldung hat sich geändert. Bitte die Ansicht aktualisieren.');
  const reviewed=input.reviewedAssessment===undefined?old.reviewed_assessment:input.reviewedAssessment;
  if (reviewed!==null && !['Ja','Bedingt','Nein','Unsicher'].includes(reviewed)) throw Error('Bitte die Einsatzfähigkeit prüfen.');
  const blocked=status!=='Behoben' && (input.blocked || reviewed==='Nein');
  if (status==='Behoben' && old.status!==status && !note) throw Error('Bitte dokumentiere kurz, wie der Mangel behoben wurde.');
  if (old.blocked && !blocked && status!=='Behoben') throw Error('Bitte zuerst die Behebung dokumentieren, bevor du diese Sperre aufhebst.');
  const required=status==='Behoben'?0:readWorkshopDecision(input,old.workshop_required);
  const publicTitle=input.publicTitle===undefined?old.public_title:defectText(input.publicTitle,120);
  if (reviewed===old.reviewed_assessment && publicTitle===old.public_title && old.workshop_required===required && old.status===status && Boolean(old.blocked)===blocked && !note) throw Error('Bitte einen Vermerk oder eine Änderung eintragen.');
  const entry={at:Date.now(),status,blocked,note,...(reviewed!==old.reviewed_assessment?{reviewedAssessment:reviewed}:{})};
  const update=db.prepare(`UPDATE vehicle_defects SET status=?,blocked=?,workshop_required=?,public_title=?,reviewed_assessment=?,history=json_insert(history,'$[#]',json(?)),version=version+1
    WHERE id=? AND version=? AND status<>'Wird gelöscht'`).bind(status,Number(blocked),required,publicTitle,reviewed,JSON.stringify(entry),id,version);
  let result;
  if (status==='Behoben' && old.status!==status) {
    // Drop this repair from a shared appointment. An empty plan has no remaining work.
    const [saved,changed]=await db.batch([update,db.prepare(`UPDATE workshop_visits
      SET defects=(SELECT json_group_array(json(value)) FROM json_each(workshop_visits.defects) WHERE json_extract(value,'$.id')<>?),
        status=CASE WHEN is_inspection=0 AND json_array_length(defects)=1 THEN 'Abgesagt' ELSE status END,
        delete_pending=(is_inspection=0 AND json_array_length(defects)=1),version=version+1,calendar_repair_after=0,sync_error=''
      WHERE status='Geplant' AND EXISTS (SELECT 1 FROM json_each(defects) WHERE json_extract(value,'$.id')=?)
        AND EXISTS (SELECT 1 FROM vehicle_defects WHERE id=? AND status='Behoben') RETURNING id`).bind(id,id,id)]);
    result=saved;
    for (const visit of changed.results) await syncWorkshop(db,visit.id);
  } else result=await update.run();
  if (!result.meta.changes) throw Error('Die Meldung wurde gerade geändert. Bitte erneut öffnen.');
}

async function deleteDefect(env,{id,version}) {
  const db=env.DB;
  // Claim this revision before removing its photo. A failed cleanup can be retried.
  const row=await db.prepare(`UPDATE vehicle_defects SET status='Wird gelöscht'
    WHERE id=? AND version=? RETURNING photo_key`).bind(id,version).first();
  if (!row) {
    if (await db.prepare('SELECT 1 FROM vehicle_defects WHERE id=?').bind(id).first()) {
      throw Error('Die Meldung wurde inzwischen geändert. Bitte aktualisiere die Ansicht vor dem Löschen.');
    }
    return;
  }
  if (row.photo_key) await env.BUCKET.delete(row.photo_key);
  await db.prepare("DELETE FROM vehicle_defects WHERE id=? AND version=? AND status='Wird gelöscht'").bind(id,version).run();
}

// Falsch zugeordnet: Ein Fahrzeugmangel wird zur Materialmeldung für den Materialwart. Foto, Verlauf,
// Sperre und eine MeisterTask-Verknüpfung ziehen mit um; Einfügen und Löschen laufen in einem Schritt.
async function moveDefectToMaterial(db,input) {
  const {id,version}=input;
  const item=defectText(input.item ?? '',120,true);
  const issue=['Defekt','Fehlt','Sonstiges'].includes(input.issue)?input.issue:'';
  const note=defectText(input.note ?? '',1500);
  if (typeof id!=='string' || !Number.isSafeInteger(version) || !item || !issue) throw Error('Bitte Material und Art der Meldung angeben.');
  const old=await db.prepare('SELECT status,version FROM vehicle_defects WHERE id=?').bind(id).first();
  if (!old || old.version!==version || old.status==='Wird gelöscht') throw Error('Die Meldung hat sich geändert. Bitte die Ansicht aktualisieren.');
  if (old.status==='Behoben') throw Error('Behobene Mängel lassen sich nicht mehr übergeben.');
  const visit=await db.prepare(`SELECT 1 FROM workshop_visits w, json_each(w.defects) j
    WHERE w.status IN ('Geplant','In der Werkstatt') AND json_extract(j.value,'$.id')=?`).bind(id).first();
  if (visit) throw Error('Der Mangel hängt an einem Werkstatttermin. Bitte ihn dort zuerst entfernen.');
  const entry={at:Date.now(),kind:'moved',status:'Neu',note:'Als Materialmeldung an den Materialwart übergeben.'+(note?' '+note:'')};
  const [inserted]=await db.batch([
    db.prepare(`INSERT INTO material_reports(id,vehicle_id,callsign,item,issue,description,assessment,contact,photo_key,created_at,status,blocked,public_title,history)
      SELECT id,vehicle_id,callsign,?,?,description,coalesce(reviewed_assessment,assessment),contact,photo_key,created_at,'Neu',blocked,public_title,json_insert(history,'$[#]',json(?))
      FROM vehicle_defects WHERE id=? AND version=? AND status NOT IN ('Behoben','Wird gelöscht')`).bind(item,issue,JSON.stringify(entry),id,version),
    db.prepare(`DELETE FROM vehicle_defects WHERE id=? AND version=? AND EXISTS (SELECT 1 FROM material_reports WHERE id=?)`).bind(id,version,id),
    db.prepare(`UPDATE meistertask_tasks SET area='material' WHERE report_id=? AND area='fleet' AND EXISTS (SELECT 1 FROM material_reports WHERE id=?)`).bind(id,id)
  ]);
  if (!inserted.meta.changes) throw Error('Die Meldung hat sich geändert. Bitte die Ansicht aktualisieren.');
}

function defectCard(origin,vehicle,ios=false,key='') {
  // origin enthält das Kürzel (…/juhw); new URL('/…',origin) würde es verwerfen.
  const link=new URL(String(origin).replace(/\/$/,'')+'/maengelmeldung');
  link.searchParams.set('fahrzeug',vehicle.id);
  if (key) link.searchParams.set('k',key);
  const qr=new QRCode(0,0);
  qr.addData(link.href);qr.make();
  const n=qr.getModuleCount();
  let path='';
  for (let y=0;y<n;y++) for(let x=0;x<n;x++) if(qr.isDark(y,x)) path+='M'+(x+4)+' '+(y+4)+'h1v1h-1z';
  const safe=s=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  return '<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Meldekarte · '+safe(vehicle.name)+'</title><style>body{font:18px system-ui;margin:2rem;color:#14343e}main{max-width:25rem;border:1px solid #9ab4b4;border-radius:1rem;padding:2rem;text-align:center}svg{width:min(100%,58mm)}a{color:inherit;overflow-wrap:anywhere}button{font:inherit;padding:.5rem 1rem}@media print{button{display:none}}</style><main><p>Fuhrpark Würzburg</p><h1>Mangel melden</h1><h2>'+safe(vehicle.name)+'</h2><svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="QR-Code zum Meldeformular" viewBox="0 0 '+(n+8)+' '+(n+8)+'" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d="'+path+'"/></svg><p>Scannen und Mangel für dieses Fahrzeug melden.</p>'+(ios?safe(link.href):'<a href="'+safe(link.href)+'">'+safe(link.href)+'</a>')+'</main><p><button id="printCard">Meldekarte drucken</button></p><script>document.getElementById("printCard").addEventListener("click",()=>print())</script></html>';
}

async function defectOccupancy(db) {
  const now=Date.now(), end=now+14*86400000;
  const local=ms=>berlin.format(new Date(ms)).replace(' ','T');
  const reports=(await db.prepare(`SELECT DISTINCT d.vehicle_id AS id,d.callsign,v.name
    FROM vehicle_defects d LEFT JOIN fleet_assets v ON v.id=d.vehicle_id
    WHERE d.status NOT IN ('Behoben','Wird gelöscht')`).all()).results;
  const entries=[];
  if (!reports.length) return {entries};
  const vehicles=new Map();
  for (const {id,callsign,name} of reports) {
    if (!vehicles.has(id)) vehicles.set(id,new Set());
    vehicles.get(id).add(name || callsign).add(callsign);
  }
  const holds=(await db.prepare('SELECT vehicle,start,end,request_id FROM edit_holds WHERE expires>? AND start<? AND end>?')
    .bind(now,local(Math.ceil(end/60000)*60000),local(now)).all()).results;
  for (const h of holds) {
    if (vehicles.has(h.vehicle)) entries.push({vehicleId:h.vehicle,start:h.start,end:h.end,title:'Vorläufig reserviert · Anfrage in Bearbeitung',requestId:h.request_id});
  }
  try {
    const events=await bookingCalendarEvents(db,new Date(now).toISOString(),new Date(end).toISOString());
    for (const event of events) {
      const start=event.start?.dateTime || event.start?.date, finish=event.end?.dateTime || event.end?.date;
      if (!start || !finish) continue;
      for (const [vehicleId,names] of vehicles) {
        if (![...names].some(vehicle=>matchingGoogleEvent([event],{vehicleId,vehicle}))) continue;
        entries.push({vehicleId,start,end:finish,title:event.summary || 'Kalenderbelegung',eventId:event.id,requestId:event.extendedProperties?.private?.fuhrparkRequest});
      }
    }
    return {entries};
  } catch {
    return {entries,error:'Belegungen aus Google Kalender konnten nicht geprüft werden.'};
  }
}
export {defectBlock,materialBlock,vehicleReady,reportTable,defectText,readWorkshopDecision,reportDefect,publicDefectTitle,publicOpenDefect,openReportCondition,knownDefects,addDefectObservation,defectList,reviewDefect,deleteDefect,moveDefectToMaterial,defectCard,defectOccupancy};
