import {calendarList,readSources,targetOptions} from './calendar-service.mjs';
import {defectText} from './defects.mjs';
import {fleet,validDate} from './fleet.mjs';
import {page} from './generated/pages.mjs';
import {access,berlin,check,digest,eventAPI,instant,json,matchingGoogleEvent,occupied,occupiedByVehicle,periodLabel,random,setting,sync} from './worker.mjs';
const visitOverlaps="status IN ('Geplant','In der Werkstatt') AND (CASE WHEN all_day=1 AND dropped IS NOT NULL THEN substr(dropped,1,10)||'T00:00' ELSE coalesce(dropped,start) END)<? AND (status='In der Werkstatt' OR finish IS NULL OR finish>?)";
const noVisitInPeriod='NOT EXISTS(SELECT 1 FROM workshop_visits WHERE vehicle_id=vehicles.id AND '+visitOverlaps+')';
const berlinMinute=date=>berlin.format(date).replace(' ','T');

async function workshopVisits(db) {
  const {results}=await db.prepare('SELECT * FROM workshop_visits WHERE delete_pending=0 ORDER BY start DESC').all();
  return results.map(v=>({...v,calendarRange:workshopCalendarRange(v),defects:JSON.parse(v.defects)}));
}

async function registerWorkshop(db,input) {
  const clean=(value,max)=>defectText(value,max,true).normalize('NFC').replace(/\s+/gu,' ');
  const name=clean(input.name,120),kind=clean(input.kind,100);
  await db.prepare(`INSERT INTO workshop_directory(name_key,kind_key,name,kind) VALUES(?,?,?,?)
    ON CONFLICT(name_key,kind_key) DO NOTHING`).bind(name.toLocaleLowerCase('de-DE'),kind.toLocaleLowerCase('de-DE'),name,kind).run();
}

function shiftVisitDay(day,offset) {
  const d=new Date(day+'T00:00:00Z');
  d.setUTCDate(d.getUTCDate()+offset);
  return d.toISOString().slice(0,10);
}
// Calendar visibility is separate from the open-ended availability hold.
function workshopCalendarRange(v) {
  const first=v.dropped || v.start, day=first.slice(0,10);
  const openEnd=!v.returned && !v.finish;
  const start=v.all_day ? day : first;
  let end;
  if (openEnd) end=shiftVisitDay(day,3)+(v.all_day?'':'T00:00');
  else if (v.all_day) end=v.returned?shiftVisitDay(v.returned.slice(0,10),1):v.finish.slice(0,10);
  else end=v.returned || v.finish;
  // A late drop-off can already be past the planned return.
  if(end<=start) end=v.all_day?shiftVisitDay(day,1):new Date(Date.parse(instant(start))+60000).toISOString();
  return {start,end,openEnd};
}

async function repairWorkshopCalendar(db) {
  const now=Date.now();
  const due=await db.prepare(`UPDATE workshop_visits SET calendar_repair_after=? WHERE id IN
    (SELECT id FROM workshop_visits WHERE calendar_repair_after<=? AND sync_until<=? ORDER BY calendar_repair_after,id LIMIT 3)
    RETURNING id`).bind(now+600000,now,now).all();
  for(const visit of due.results) await syncWorkshop(db,visit.id);
}

// Form dates are inclusive. Persist a half-open local interval for all availability checks.
function workshopInput(input) {
  if (input.allDay===false) return input;
  function day(value) {
    if (typeof value!=='string') throw Error('Bitte ein gültiges Datum wählen.');
    if (value.includes('T')) instant(value);
    const date=value.slice(0,10);
    if ((!value.includes('T') && value!==date) || !validDate(date) || date>'9998-12-31') throw Error('Bitte ein gültiges Datum wählen.');
    return date;
  }
  const first=day(input.start);
  const last=input.finish?day(input.finish):null;
  if (last && last<first) throw Error('Der letzte Werkstatttag liegt vor der Abgabe.');
  return {...input,allDay:true,start:first+'T00:00',finish:last?shiftVisitDay(last,1)+'T00:00':null};
}

function visitPeriod(input) {
  const start=instant(input.start);
  const end=input.finish?instant(input.finish):null;
  if (end && end<=start) throw Error('Die Rückgabe muss nach der Abgabe liegen.');
  return {start,end};
}

async function workshopCheck(db,input) {
  const {start,end}=visitPeriod(input);
  const vehicle=await db.prepare('SELECT name FROM fleet_assets AS vehicles WHERE id=?').bind(input.vehicleId).first();
  if (!vehicle) throw Error('Bitte ein angelegtes Fahrzeug wählen.');
  const until=input.finish || '9999-12-31T23:59';
  const hits=[];
  const {results}=await db.prepare(`SELECT data FROM requests r WHERE ${occupied} AND
    (${occupiedByVehicle} OR (coalesce(json_extract(data,'$.vehicleId'),'')='' AND json_extract(data,'$.vehicle')=?))
    AND json_extract(data,'$.start')<? AND json_extract(data,'$.end')>?`)
    .bind(input.vehicleId,vehicle.name,until,input.start).all();
  const linked=new Map();
  for (const {data} of results) {
    const row=JSON.parse(data);
    hits.push({title:row.purpose,start:row.start,end:row.end,source:'Fahrzeuganfrage'});
    for (const key of [row.id,row.eventKey,row.googleEventId]) if (key) linked.set(key,row);
  }
  const holds=await db.prepare('SELECT start,end FROM edit_holds WHERE vehicle=? AND expires>? AND start<? AND end>?')
    .bind(input.vehicleId,Date.now(),until,input.start).all();
  for (const h of holds.results) hits.push({...h,title:'Anfrage in Bearbeitung',source:'Vorläufig reserviert'});
  const visits=await db.prepare(`SELECT shop,start,finish FROM workshop_visits WHERE vehicle_id=? AND id!=? AND ${visitOverlaps}`)
    .bind(input.vehicleId,input.id || '',until,input.start).all();
  for (const v of visits.results) hits.push({title:v.shop,start:v.start,end:v.finish,source:'Weiterer Werkstatttermin'});
  let warning='';
  if(await setting(db,'tokens'))try {
    const token=await access(db);
    const query=new URLSearchParams({timeMin:start,singleEvents:'true',orderBy:'startTime',timeZone:'Europe/Berlin',maxResults:'250',
      fields:'nextPageToken,items(id,summary,description,location,status,transparency,start,end,extendedProperties)'});
    if (end) query.set('timeMax',end);
    // Without a return date recurring calendars can have infinitely many instances.
    for (let page=0;;page++) {
      const result=await eventAPI(token,'?'+query);
      for (const event of result.items || []) {
        const tags=event.extendedProperties?.private;
        if (tags?.fuhrparkWorkshop || !matchingGoogleEvent([event],{vehicle:vehicle.name,vehicleId:input.vehicleId})) continue;
        const a=event.start?.dateTime || event.start?.date,b=event.end?.dateTime || event.end?.date;
        if (!a || !b) continue;
        const local=linked.get(tags?.fuhrparkRequest) || linked.get(event.id);
        if (local && (a.length===10 ? a+'T00:00'===local.start && b+'T00:00'===local.end : Date.parse(a)===Date.parse(instant(local.start)) && Date.parse(b)===Date.parse(instant(local.end)))) continue;
        hits.push({title:event.summary || 'Kalenderbelegung',start:a,end:b,source:'Google Kalender'});
      }
      if (!result.nextPageToken) break;
      if (page>=7) {warning='Weitere Google-Termine vorhanden. Für eine vollständige Prüfung den Zeitraum eingrenzen.';break}
      query.set('pageToken',result.nextPageToken);
    }
  } catch {warning='Google Kalender konnte nicht vollständig geprüft werden.'}
  const sourceEnd=end || new Date(Date.parse(start)+366*86400000).toISOString();
  const external=await readSources(db,start,sourceEnd,true);
  for(const e of external.events)if(e.blocks && e.assetIds.includes(input.vehicleId))hits.push({title:e.title,start:e.start,end:e.end,source:e.source});
  const notices=external.warnings.filter(w=>w.vehicleId===input.vehicleId).map(w=>w.source+' · '+w.message);
  if(!end && (await calendarList(db,'calendarSources')).some(s=>s.vehicleId===input.vehicleId))notices.push('Externe Belegung für die ersten 366 Tage geprüft.');
  warning=[warning,...notices].filter(Boolean).join(' ');
  hits.sort((a,b)=>a.start.localeCompare(b.start) || a.title.localeCompare(b.title));
  const signature=await digest(JSON.stringify([input.vehicleId,input.id,input.start,input.finish || '',hits,warning]));
  return {hits,warning,signature};
}

async function correctWorkshop(db,v,input,shop,kind,note) {
  visitPeriod(input);
  const dropped=input.dropped ?? v.dropped,returned=input.returned ?? v.returned;
  const now=berlinMinute(new Date());
  if(v.dropped && (!dropped || !instant(dropped) || dropped>now)) throw Error('Bitte die tatsächliche Abgabe prüfen.');
  if(v.returned && (!returned || !instant(returned) || returned<dropped || returned>now)) throw Error('Bitte die tatsächliche Rücknahme prüfen.');
  if(v.status==='In der Werkstatt'){
    const check=await workshopCheck(db,{...input,start:input.allDay?dropped.slice(0,10)+'T00:00':dropped,finish:null});
    if((check.hits.length || check.warning) && input.confirmed!==check.signature)return check;
  }
  const saved=await db.prepare(`UPDATE workshop_visits SET shop=?,kind=?,note=?,start=?,finish=?,all_day=?,dropped=?,returned=?,version=version+1,sync_error=''
    WHERE id=? AND version=? AND status=? AND sync_until<=?`).bind(shop,kind,note,input.start,input.finish || null,Number(input.allDay),
    v.dropped?dropped:null,v.returned?returned:null,v.id,v.version,v.status,Date.now()).run();
  if(!saved.meta.changes)throw Error('Termin inzwischen geändert. Bitte erneut öffnen.');
  await syncWorkshop(db,v.id);
}


async function saveWorkshop(db,input) {
  if (!/^[a-f0-9]{32}$/.test(input.id)) throw Error('Bitte die Werkstattplanung erneut öffnen.');
  const shop=defectText(input.shop,120,true),kind=defectText(input.kind,100,true);
  const vehicle=await db.prepare('SELECT name FROM fleet_assets AS vehicles WHERE id=?').bind(input.vehicleId).first();
  if (!vehicle) throw Error('Fahrzeug nicht gefunden.');
  const old=await db.prepare('SELECT * FROM workshop_visits WHERE id=?').bind(input.id).first();
  if (old && (old.delete_pending || old.version!==input.version || old.vehicle_id!==input.vehicleId)) throw Error('Der Termin wurde bereits gespeichert oder geändert. Bitte neu öffnen.');
  if (!old && input.version) throw Error('Termin nicht gefunden.');
  const note=input.note===undefined?(old?.note || ''):defectText(input.note,2000);
  if(old && old.status!=='Geplant')return correctWorkshop(db,old,input,shop,kind,note);
  if (input.isInspection!==undefined && typeof input.isInspection!=='boolean') throw Error('Bitte den Anlass prüfen.');
  const inspection=input.isInspection===undefined?(old?.is_inspection || 0):Number(input.isInspection);
  if (inspection && await db.prepare(`SELECT 1 FROM workshop_visits WHERE vehicle_id=? AND id!=?
    AND is_inspection=1 AND delete_pending=0 AND status IN ('Geplant','In der Werkstatt')`).bind(input.vehicleId,input.id).first())
    throw Error('Für dieses Fahrzeug besteht bereits ein TÜV-Termin. Bitte den vorhandenen Termin öffnen.');
  const check=await workshopCheck(db,input);
  if ((check.hits.length || check.warning) && input.confirmed!==check.signature) return check;
  const ids=input.defectIds;
  if (!Array.isArray(ids) || ids.some(id=>typeof id!=='string') || new Set(ids).size!==ids.length) throw Error('Bitte die Mängelauswahl prüfen.');
  const {results}=await db.prepare(`SELECT id,description FROM vehicle_defects WHERE vehicle_id=? AND status NOT IN ('Behoben','Wird gelöscht')
    AND id IN (SELECT value FROM json_each(?))`).bind(input.vehicleId,JSON.stringify(ids)).all();
  if (results.length!==ids.length) throw Error('Die Mängelauswahl hat sich geändert. Bitte neu öffnen.');
  const selected=JSON.stringify(results);
  const guard=`EXISTS(SELECT 1 FROM fleet_assets AS vehicles WHERE id=?)
    AND NOT EXISTS(SELECT 1 FROM json_each(?) j LEFT JOIN vehicle_defects d ON d.id=json_extract(j.value,'$.id')
      WHERE d.vehicle_id IS NOT ? OR d.status IN ('Behoben','Wird gelöscht'))
    AND NOT EXISTS(SELECT 1 FROM workshop_visits w,json_each(w.defects) j
      WHERE w.id!=? AND w.status IN ('Geplant','In der Werkstatt') AND json_extract(j.value,'$.id') IN (SELECT value FROM json_each(?)))`;
  const guards=[input.vehicleId,selected,input.vehicleId,input.id,JSON.stringify(ids)];
  const args=[shop,kind,note,inspection,input.start,input.finish || null,selected];
  const saved=old?await db.prepare(`UPDATE workshop_visits SET all_day=?,shop=?,kind=?,note=?,is_inspection=?,start=?,finish=?,defects=?,version=version+1,sync_error=''
    WHERE id=? AND version=? AND status='Geplant' AND sync_until<=? AND ${guard}`).bind(Number(input.allDay),...args,input.id,input.version,Date.now(),...guards).run():
    await db.prepare(`INSERT INTO workshop_visits(shop,kind,note,is_inspection,start,finish,defects,id,vehicle_id,callsign,status,all_day,calendar_target)
      SELECT ?,?,?,?,?,?,?,?,?,?,'Geplant',?,? WHERE ${guard}`).bind(...args,input.id,input.vehicleId,vehicle.name,Number(input.allDay),(await targetOptions(db)).defaults.workshop,...guards).run();
  if (!saved.meta.changes) throw Error('Termin oder Mängelzuordnung inzwischen geändert. Bitte neu öffnen.');
  await syncWorkshop(db,input.id);
}

// Keep the row until Google confirms deletion so a failed calendar request can be retried.
const removeWorkshopFields="delete_pending=1,status='Abgesagt',version=version+1,calendar_repair_after=0,sync_error=''";

async function workshopAction(db,input) {
  const v=await db.prepare('SELECT * FROM workshop_visits WHERE id=?').bind(input.id).first();
  if (input.action==='delete') {
    if (!v || v.delete_pending) return;
    const saved=await db.prepare(`UPDATE workshop_visits SET ${removeWorkshopFields} WHERE id=? AND version=?`)
      .bind(v.id,input.version).run();
    if (!saved.meta.changes) throw Error('Der Termin hat sich geändert. Bitte erneut öffnen.');
    await syncWorkshop(db,v.id);
    return;
  }
  if (!v || v.delete_pending || v.version!==input.version) throw Error('Der Termin hat sich geändert. Bitte erneut öffnen.');
  if (input.action==='sync') {await syncWorkshop(db,v.id);return}
  const now=berlinMinute(new Date());
  let status,dropped=v.dropped,returned=null,items=JSON.parse(v.defects);
  if (input.action==='drop' && v.status==='Geplant') {
    if (await db.prepare("SELECT 1 FROM workshop_visits WHERE vehicle_id=? AND status='In der Werkstatt'").bind(v.vehicle_id).first()) throw Error('Dieses Fahrzeug ist bereits bei einer Werkstatt abgegeben.');
    status='In der Werkstatt';dropped=now;
  } else if (input.action==='cancel' && v.status==='Geplant') {
    status='Abgesagt';
  } else if (input.action==='return' && v.status==='In der Werkstatt') {
    status='Zurück';returned=now;
    const live=(await db.prepare('SELECT id,status,version FROM vehicle_defects WHERE id IN (SELECT json_extract(value,\'$.id\') FROM json_each(?))').bind(v.defects).all()).results;
    items=items.map(item=>{
      const report=live.find(r=>r.id===item.id);
      if (!report || report.status==='Behoben' || report.status==='Wird gelöscht') return {...item,note:report?.status || 'Meldung gelöscht'};
      const record=input.outcomes?.find(x=>x.id===item.id);
      if (!record || record.version!==report.version || typeof record.fixed!=='boolean') throw Error('Bitte das Ergebnis für jeden offenen Mangel prüfen.');
      return {...item,fixed:record.fixed,note:defectText(record.note,1000,true),reportVersion:report.version};
    });
  } else throw Error('Diese Aktion ist für den aktuellen Werkstattstatus nicht möglich.');
  const payload=JSON.stringify(items);
  const mutation=random();
  const nextDate=input.nextInspectionDate;
  let inspectionGuard='';
  const inspectionArgs=[];
  if (nextDate) {
    if (status!=='Zurück' || !v.is_inspection || !validDate(nextDate)) throw Error('Bitte die neue TÜV-Fälligkeit prüfen.');
    inspectionGuard=' AND EXISTS(SELECT 1 FROM fleet_assets WHERE id=? AND inspection_date IS ?)';
    inspectionArgs.push(v.vehicle_id,input.previousInspectionDate || null);
  }
  const transition=db.prepare(`UPDATE workshop_visits SET mutation=?,status=?,dropped=?,returned=?,defects=?,version=version+1,sync_error=''
    WHERE id=? AND version=? AND sync_until<=? AND NOT EXISTS (
      SELECT 1 FROM json_each(?) j LEFT JOIN vehicle_defects d ON d.id=json_extract(j.value,'$.id')
      WHERE json_type(j.value,'$.reportVersion') IS NOT NULL AND d.version IS NOT json_extract(j.value,'$.reportVersion'))${inspectionGuard}`)
    .bind(mutation,status,dropped,returned,payload,v.id,v.version,Date.now(),payload,...inspectionArgs);
  const statements=[transition];
  if (nextDate) {
    // The fleet view combines both tables. Update only the matching asset on successful return.
    for (const table of ['vehicles','trailers']) {
      statements.push(db.prepare(`UPDATE ${table} SET inspection_date=? WHERE id=?
        AND EXISTS(SELECT 1 FROM workshop_visits WHERE id=? AND mutation=?)`).bind(nextDate,v.vehicle_id,v.id,mutation));
    }
  }
  if (status==='Zurück') {
    // The visit and repair results commit together. The mutation guards against stale retries.
    statements.push(db.prepare(`UPDATE vehicle_defects SET
      history=json_insert(history,'$[#]',json_object('at',?,
        'status',CASE WHEN json_extract(item.value,'$.fixed') THEN 'Behoben' ELSE status END,
        'blocked',json(CASE WHEN json_extract(item.value,'$.fixed') OR blocked=0 THEN 'false' ELSE 'true' END),
        'note','Rücknahme von ' || ? || ' · ' || json_extract(item.value,'$.note'))),
      blocked=CASE WHEN json_extract(item.value,'$.fixed') THEN 0 ELSE blocked END,
      status=CASE WHEN json_extract(item.value,'$.fixed') THEN 'Behoben' ELSE status END,
      workshop_required=CASE WHEN json_extract(item.value,'$.fixed') THEN 0 ELSE 1 END,
      version=vehicle_defects.version+1 FROM json_each(?) AS item
      WHERE vehicle_defects.id=json_extract(item.value,'$.id') AND vehicle_defects.vehicle_id=?
        AND vehicle_defects.status NOT IN ('Behoben','Wird gelöscht')
        AND EXISTS(SELECT 1 FROM workshop_visits WHERE id=? AND mutation=?)`)
      .bind(Date.now(),v.shop,payload,v.vehicle_id,v.id,mutation));
    statements.push(db.prepare(`UPDATE workshop_visits SET ${removeWorkshopFields}
      WHERE id=? AND mutation=? AND is_inspection=0 AND json_array_length(defects)>0 AND NOT EXISTS (
        SELECT 1 FROM json_each(workshop_visits.defects) j LEFT JOIN vehicle_defects d ON d.id=json_extract(j.value,'$.id')
        WHERE d.status IS NOT 'Behoben')`).bind(v.id,mutation));
  }
  const [saved]=await db.batch(statements);
  if (!saved.meta.changes) throw Error('Termin, Mangel oder TÜV-Fälligkeit inzwischen geändert. Bitte aktualisieren.');
  await syncWorkshop(db,v.id);
}

async function syncWorkshop(db,id) {
  const now=Date.now();
  const v=await db.prepare('UPDATE workshop_visits SET sync_until=? WHERE id=? AND synced!=version AND sync_until<=? RETURNING *')
    .bind(now+90000,id,now).first();
  if (!v) return;
  let error='';
  if(v.calendar_target==='fleet' || (!v.calendar_target && !await setting(db,'tokens') && !v.synced)){
    if(v.delete_pending)await db.prepare('DELETE FROM workshop_visits WHERE id=? AND version=? AND sync_until=?').bind(id,v.version,now+90000).run();
    else await db.prepare("UPDATE workshop_visits SET sync_until=0,sync_error='',calendar_repair_after=NULL WHERE id=? AND version=? AND sync_until=?").bind(id,v.version,now+90000).run();
    return;
  }
  try {
    const token=await access(db),key='a'+v.id,path='/'+key;
    if (v.status==='Abgesagt') {
      try {await eventAPI(token,path,'DELETE')} catch(e){if (![404,410].includes(e.status)) throw e}
    } else {
      const shown=workshopCalendarRange(v);
      const time=value=>value.endsWith('Z')?value:instant(value);
      const range=v.all_day?{start:{date:shown.start},end:{date:shown.end}}:
        {start:{dateTime:time(shown.start),timeZone:'Europe/Berlin'},end:{dateTime:time(shown.end),timeZone:'Europe/Berlin'}};
      const event={summary:v.callsign+(v.is_inspection?' · TÜV · ':' · Werkstatt ')+v.shop,location:v.shop,
        description:v.kind+' · '+v.status+(v.finish?' · Geplante Rückgabe '+periodLabel(v.all_day?shiftVisitDay(v.finish.slice(0,10),-1):v.finish):' · Rückgabe offen'),
        ...range,
        extendedProperties:{private:{fuhrparkWorkshop:id,fuhrparkTarget:v.calendar_target || 'both',vehicleId:v.vehicle_id,vehicle:v.callsign}}};
      try {await eventAPI(token,path,'PUT',event)} catch(e) {
        if (e.status!==404) throw e;
        try {await eventAPI(token,'','POST',{...event,id:key})} catch(insert){if(insert.status!==409) throw insert;await eventAPI(token,path,'PUT',event)}
      }
    }
  } catch(e) {error=e.message}
  if (v.delete_pending && !error) {
    await db.prepare('DELETE FROM workshop_visits WHERE id=? AND version=? AND sync_until=? AND delete_pending=1')
      .bind(id,v.version,now+90000).run();
    return;
  }
  await db.prepare('UPDATE workshop_visits SET synced=?,sync_until=0,sync_error=?,calendar_repair_after=CASE WHEN length(?)=0 THEN NULL ELSE calendar_repair_after END WHERE id=? AND version=? AND sync_until=?')
    .bind(error?v.synced:v.version,error,error,v.id,v.version,now+90000).run();
}
export {visitOverlaps,noVisitInPeriod,berlinMinute,workshopVisits,registerWorkshop,shiftVisitDay,workshopCalendarRange,repairWorkshopCalendar,workshopInput,visitPeriod,workshopCheck,correctWorkshop,saveWorkshop,removeWorkshopFields,workshopAction,syncWorkshop};
