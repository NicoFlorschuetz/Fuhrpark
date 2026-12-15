import {withSecurityHeaders} from './security-headers.mjs';
import {rateLimited} from './rate-limit.mjs';
import {bookingCalendarEvents,calendarChange,calendarSettings,setCalendarVisibility,setTarget,subscriptionFeed,targetOptions} from './calendar-service.mjs';
import {addDefectObservation,defectBlock,defectCard,defectList,defectOccupancy,defectText,deleteDefect,knownDefects,moveDefectToMaterial,materialBlock,reportDefect,reviewDefect,vehicleReady} from './defects.mjs';
import {calendarMonth,fleet,saveVehicle,vehicleFor,vehicleTypes} from './fleet.mjs';
import {checklistPage,defectPage,directBookingPage,legalPages,materialPage,page,platformPage,productImages,productPages,publicPage} from './generated/pages.mjs';
import {route,scheduledAll} from './platform.mjs';
import {deviceExchange,deviceHex,deviceLogin} from './ios-session.mjs';
import {requestCode,verifyCode} from './native-login.mjs';
import {emailForm,webLogin} from './web-login.mjs';
import {demoEnv,demoRequest} from './review-demo.mjs';
import {adminAddress,deleteUser,listUsers,permissions,rolesFor,saveUser} from './users.mjs';
import {codeMode,accessMode,accessSignIn,accessSignOut,identify,loginUrl,providerLabel,safeReturn,signInUrl,signOutUrl} from './auth.mjs';
import {configureOrigin,dispatchMail,gmailScope,linkOrigin,mailPreferences,mailState,publicMailOptions,recipientAddress,sendMail,validateMailPreferences} from './mail.mjs';
import {materialList,reportPhoto,reviewMaterial,validPost} from './material.mjs';
import {mobileAccess,mobileHandover} from './mobile.mjs';
import {dispatchPush,registerPush} from './push.mjs';
import {describeChange,recordChange,auditPage} from './audit.mjs';
import {flushMeisterTask,meisterTaskState,retryMeisterTask,saveMeisterTask,scheduledMeisterTask} from './meistertask.mjs';
import {replacementAlerts} from './replacement-alerts.mjs';
import {listChecklists,saveChecklist,deleteChecklist} from './checklists.mjs';
import {rightCatalog,configurableRoles,defaultRights,rightForPath,deniedMessage,roleRights,rightsFor,saveRoleRights} from './rights.mjs';
import {vehicleKeys,vehicleKey,rotateVehicleKey,vehicleAccess,accessMessage,qrStatus} from './vehicle-keys.mjs';
import {checklistsForVehicle,submitRun,checklistOverview,resolveRun,refillRun,deleteRun} from './checklist-runs.mjs';
import {tenant} from './tenant.mjs';
import {noVisitInPeriod,registerWorkshop,repairWorkshopCalendar,saveWorkshop,visitOverlaps,workshopAction,workshopCheck,workshopInput,workshopVisits} from './workshop.mjs';
// Google-Konto der Organisation: fest für Würzburg, sonst das beim Verbinden bestätigte Konto.
const calendarAccount = () => tenant().fixedAccount;
const scope = 'https://www.googleapis.com/auth/calendar.events';
const eventsURL = () => 'https://www.googleapis.com/calendar/v3/calendars/' + encodeURIComponent(tenant().calendarId) + '/events';
const berlin = new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const encoder = new TextEncoder();
const random = () => crypto.randomUUID().replaceAll('-','');
const headers = {'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
const json = (value,status=200) => Response.json(value,{status,headers});

function instant(local) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(local)) throw Error('Ungültige Zeitangabe.');
  for (const offset of ['+02:00','+01:00']) {
    const date = new Date(local+offset);
    if (!Number.isNaN(+date) && berlin.format(date).replace(' ','T')===local) return date.toISOString();
  }
  throw Error('Diese Ortszeit gibt es in Würzburg nicht.');
}

async function booking(db,input,existing) {
  const vehicle = await vehicleFor(db,input.vehicleId,existing);
  return bookingDetails(vehicle,input);
}

function bookingDetails(vehicle,input) {
  const data = {vehicleId:vehicle.id,vehicle:vehicle.name,allDay:input.allDay===true};
  for (const [key,limit] of Object.entries({purpose:150,name:100,location:200,start:16,end:16,notes:2000,admin:2000})) {
    const val = input[key] ?? '';
    if (typeof val !== 'string' || val.length>limit) throw Error('Ungültiges Feld: '+key);
    data[key]=val.trim();
  }
  if (!data.purpose || !data.name) throw Error('Bitte alle Pflichtfelder ausfüllen.');
  if (instant(data.end)<=instant(data.start)) throw Error('Das Ende muss nach dem Beginn liegen.');
  if (data.allDay && (!data.start.endsWith('T00:00') || !data.end.endsWith('T00:00'))) throw Error('Ganztägige Termine müssen ganze Kalendertage umfassen.');
  return data;
}

async function setting(db,name) {
  const row = await db.prepare('SELECT value FROM settings WHERE name=?').bind(name).first();
  return row ? JSON.parse(row.value) : null;
}
function put(db,name,value) {
  return db.prepare('INSERT INTO settings(name,value) VALUES(?,?) ON CONFLICT(name) DO UPDATE SET value=excluded.value').bind(name,JSON.stringify(value)).run();
}

async function google(url, options={}) {
  const response = await fetch(url,{...options,signal:AbortSignal.timeout(12000)});
  if (!response.ok) {
    const error = Error('Google meldet HTTP '+response.status+'. Bitte Konto, API und Berechtigung prüfen.');
    error.status=response.status;
    throw error;
  }
  const text=await response.text();
  return text ? JSON.parse(text) : {};
}
function exchange(params) {
  return google('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams(params)});
}
async function access(db,tokenKey='tokens') {
  const tokens=await setting(db,tokenKey);
  if (!tokens) throw Error('Bitte zuerst Google verbinden.');
  if (tokens.expiresAt>Date.now()+60000) return tokens.access_token;
  const client=await setting(db,'client');
  const fresh=await exchange({...client,grant_type:'refresh_token',refresh_token:tokens.refresh_token});
  const updated=await db.prepare('UPDATE settings SET value=? WHERE name=? AND value=?')
    .bind(JSON.stringify({...tokens,...fresh,expiresAt:Date.now()+fresh.expires_in*1000}),tokenKey,JSON.stringify(tokens)).run();
  if (!updated.meta.changes) return access(db,tokenKey);
  return fresh.access_token;
}
function eventAPI(token,path='',method='GET',data) {
  return google(eventsURL()+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:data && JSON.stringify(data)});
}
async function verifyCalendar(token) {
  const response=await eventAPI(token,'?maxResults=1&fields=accessRole');
  if (!['owner','writer','writerWithoutPrivateAccess'].includes(response.accessRole)) throw Error('Das verbundene Konto hat kein Schreibrecht im Zielkalender.');
}
async function activateMigration(db,id) {
  const ready=`name='oauthMigration' AND json_extract(value,'$.id')=?
    AND json_type(value,'$.tokens')='object' AND json_type(value,'$.mailTokens')='object'`;
  const changes=['client','tokens','mailTokens'].map(key=>db.prepare(`INSERT INTO settings(name,value)
    SELECT ?, json_extract(value,?) FROM settings WHERE ${ready}
    ON CONFLICT(name) DO UPDATE SET value=excluded.value`).bind(key,'$.'+key,id));
  changes.push(db.prepare(`DELETE FROM oauth_states WHERE EXISTS(SELECT 1 FROM settings WHERE ${ready})`).bind(id));
  changes.push(db.prepare(`DELETE FROM settings WHERE ${ready}`).bind(id));
  const results=await db.batch(changes);
  if (!results.at(-1).meta.changes) throw Error('Bitte die Einstellungen neu laden und beide Google-Freigaben abschließen.');
}
async function check(db) {
  let result;
  try {
    await verifyCalendar(await access(db));
    result={status:'ok',message:'Kalender erreichbar und Schreibrecht bestätigt.'};
  } catch(error) {
    result={status:'error',message:error.message};
  }
  await put(db,'check',{...result,checkedAt:Date.now()/1000});
}

async function googleEventsForPeriod(db,start,end) {
  return bookingCalendarEvents(db,instant(start),instant(end));
}

async function googleEventsBetween(db,timeMin,timeMax) {
  if(!await setting(db,'tokens'))return [];
  const token=await access(db),events=[];
  const query=new URLSearchParams({timeMin,timeMax,singleEvents:'true',timeZone:'Europe/Berlin',fields:'nextPageToken,items(id,status,summary,description,location,start,end,transparency,extendedProperties)'});
  do {
    const result=await eventAPI(token,'?'+query);
    events.push(...(result.items || []));
    if (!result.nextPageToken) break;
    query.set('pageToken',result.nextPageToken);
  } while (true);
  return events;
}

function calendarText(value) {
  return String(value || '').normalize('NFKC').toLowerCase()
    .replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/gi,' ')
    .replace(/[\u2010-\u2015\u2212]/g,'-').replace(/\s+/g,' ').trim();
}

function escapePattern(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
}

function calendarVehiclePattern(name) {
  const fullName=calendarText(name);
  const number=fullName.match(/(?:^|\s)(\d+(?:\s*[/-]\s*\d+){1,2})$/);
  const aliases=[escapePattern(fullName)];
  if (number) {
    const parts=number[1].split(/\s*[/-]\s*/).map(part=>'0*'+String(Number(part)));
    aliases.push(parts.join('\\s*[/\\-]\\s*'));
  }
  return new RegExp('(?<![\\p{L}\\d/])(?:'+aliases.join('|')+')(?![\\p{L}\\d/]|-\\d)','iu');
}

function matchingGoogleEvent(events,row) {
  const namePattern=calendarVehiclePattern(row.vehicle);
  return events.find(event=>{
    if ((row.eventKey && event.id===row.eventKey) || event.status==='cancelled' || event.transparency==='transparent') return false;
    if(event.assignedAsset)return event.assignedAsset===row.vehicleId;
    const details=event.extendedProperties?.private;
    if (details?.fuhrparkEntry || details?.fuhrparkWorkshop) return false;
    if (row.vehicleId && [details?.vehicleId,details?.towVehicleId].includes(row.vehicleId)) return true;
    return [details?.vehicle,event.summary,event.description,event.location].some(field=>field && namePattern.test(calendarText(field)));
  });
}

async function checkGoogleCollision(db,row) {
  const conflict=matchingGoogleEvent(await googleEventsForPeriod(db,row.start,row.end),row);
  if (conflict) {
      const lastDay=conflict.end?.date;
      return {vehicle:row.vehicleId,reason:conflict.calendarSource || 'Google-Kalendertermin',purpose:conflict.summary || 'Ohne Titel',start:conflict.start?.dateTime || conflict.start?.date,end:conflict.end?.dateTime || (lastDay && new Date(Date.parse(lastDay+'T00:00:00Z')-86400000).toISOString().slice(0,10))};
  }
}

function assignedName(row) {
  return row.towVehicle?row.vehicle+' + '+row.towVehicle:row.vehicle;
}
async function suggestions(db,input) {
  const record=await db.prepare('SELECT data FROM requests WHERE id=?').bind(input.requestId).first();
  if (!record) throw Error('Die Anfrage existiert nicht mehr.');
  const row=JSON.parse(record.data);
  return availableOptions(db,input,row.proposal?.requestedType || row.requestedType,row.eventKey);
}

// Checks several open requests in one call. A failing request is reported per item, not for the whole batch.
async function suggestionBatch(db,input) {
  const items=Array.isArray(input.items)?input.items:[];
  if (items.length>50) throw Error('Bitte höchstens 50 Anfragen auf einmal prüfen.');
  const results={};
  for (const item of items) {
    const requestId=typeof item?.requestId==='string'?item.requestId:'';
    if (!requestId || Object.hasOwn(results,requestId)) continue;
    try { results[requestId]={options:await suggestions(db,{requestId,start:item.start,end:item.end})}; }
    catch (error) { results[requestId]={error:error.message || 'Verfügbarkeit konnte nicht geprüft werden.'}; }
  }
  return {results};
}

async function availableOptions(db,input,type,eventKey) {
  if ((type && !vehicleTypes.includes(type)) || instant(input.end)<=instant(input.start)) throw Error('Bitte Fahrzeugtyp und Zeitraum prüfen.');
  const inventory=await fleet(db,true);
  const occupied=await conflictQuery(db,input.token || '',input.requestId || '',input.start,input.end,Date.now()).all();
  const events=await googleEventsForPeriod(db,input.start,input.end);
  const options=inventory.map(vehicle=>{
    const local=occupied.results.find(item=>item.vehicle===vehicle.id);
    const event=matchingGoogleEvent(events,{vehicle:vehicle.name,vehicleId:vehicle.id,eventKey});
    return {id:vehicle.id,name:vehicle.name,reason:local?conflictLabel(local):event?(event.calendarSource || 'Google-Kalendertermin')+' · '+(event.summary || 'Ohne Titel'):''};
  }).sort((a,b)=>a.name.localeCompare(b.name,'de',{numeric:true}));
  const byId=new Map(inventory.map(v=>[v.id,v]));
  return options.filter(v=>!type || byId.get(v.id).type===type).map(item=>{
    const asset=byId.get(item.id);
    if (asset.type!=='Anhänger') return item;
    const towOptions=options.filter(v=>byId.get(v.id).type!=='Anhänger' && !v.reason && asset.towIds.includes(v.id));
    return {...item,towOptions,reason:item.reason || (!towOptions.length?'Kein passendes Zugfahrzeug frei':'')};
  });
}

async function sync(db,row) {
  if(row.calendarTarget==='fleet' || (!row.calendarTarget && !row.googleEventId && !await setting(db,'tokens'))){row.syncState='local';return}
  const token=await access(db);
  const id=row.eventKey;
  if (row.status!=='Freigegeben') {
    try { await eventAPI(token,'/'+id,'DELETE'); }
    catch(error) { if (![404,410].includes(error.status)) throw error; }
    delete row.googleEventId;
    delete row.googleUrl;
    row.eventKey=random();
    row.syncState='none';
    return;
  }
  const start=instant(row.start), end=instant(row.end);
  const event={summary:assignedName(row)+' · '+row.purpose,description:'Anfrage von '+row.name+'\n'+row.notes,location:row.location,start:row.allDay?{date:row.start.slice(0,10)}:{dateTime:start,timeZone:'Europe/Berlin'},end:row.allDay?{date:row.end.slice(0,10)}:{dateTime:end,timeZone:'Europe/Berlin'},extendedProperties:{private:{vehicle:row.vehicle,vehicleId:row.vehicleId,...(row.towVehicleId?{towVehicleId:row.towVehicleId}:{}),fuhrparkRequest:row.id}}};
  let saved;
  try { saved=await eventAPI(token,'/'+id,'PATCH',event); }
  catch(error) {
    if (error.status!==404) throw error;
    try {saved=await eventAPI(token,'','POST',{...event,id});}
    catch(insertError) {
      if(insertError.status!==409) throw insertError;
      saved=await eventAPI(token,'/'+id,'PATCH',event);
    }
  }
  row.syncState='synced';
  row.googleEventId=id;
  row.googleUrl=saved.htmlLink||'';
}

const occupied="(r.req_status='Freigegeben' OR r.sync_state='pending')";
const reservedVehicle="coalesce(r.vehicle_id,r.vehicle_name)";

const reservedTow="r.tow_vehicle_id";
const occupiedByVehicle=`? IN (${reservedVehicle},${reservedTow})`;

function periodLabel(value) {
  if (!value) return '';
  const local=value.length>16 ? berlin.format(new Date(value)).replace(' ','T') : value;
  const [day,time]=local.split('T');
  return day.split('-').reverse().join('.')+(time?' '+time:'');
}

function conflictLabel(item) {
  const parts=[item.reason];
  if (item.purpose) parts.push(item.purpose);
  if (item.start && item.end) parts.push(periodLabel(item.start)+' bis '+periodLabel(item.end));
  if (item.name) parts.push('Verantwortlich: '+item.name);
  return parts.join(' · ');
}

function conflictQuery(db,token,requestId,start,end,now) {
  // D1 allows five terms per compound SELECT. Group standing vehicle blocks separately.
  return db.prepare(`WITH vehicle_blocks(vehicle,reason) AS (
      SELECT id,'Fahrzeug in der Werkstatt' FROM fleet_assets AS vehicles WHERE workshop=1
      UNION ALL SELECT id,'Wegen Mangel gesperrt' FROM fleet_assets AS vehicles WHERE ${defectBlock}
      UNION ALL SELECT id,'Materialsperre' FROM fleet_assets AS vehicles WHERE ${materialBlock}
    )
    SELECT h.vehicle,'Andere Anfrage in Bearbeitung' AS reason,
      r.purpose AS purpose,h.start,h.end,r.requester_name AS name
      FROM edit_holds h LEFT JOIN requests r ON r.id=h.request_id
      WHERE h.token!=? AND h.expires>? AND h.start<? AND h.end>?
    UNION ALL SELECT booked.value,
      CASE WHEN r.req_status='Freigegeben' THEN 'Freigegebene Reservierung' ELSE 'Kalenderabgleich ausstehend' END,
      r.purpose,r.req_start,r.req_end,r.requester_name
      FROM requests r JOIN json_each(json_array(${reservedVehicle},${reservedTow})) booked ON booked.value IS NOT NULL WHERE r.id!=? AND ${occupied} AND r.req_start<? AND r.req_end>?
    UNION ALL SELECT vehicle_id,'Werkstatttermin',shop,coalesce(dropped,start),finish,NULL
      FROM workshop_visits WHERE ${visitOverlaps}
    UNION ALL SELECT vehicle,reason,NULL,NULL,NULL,NULL FROM vehicle_blocks`)
    .bind(token,now,end,start,requestId,end,start,end,start);
}

async function reconcileDeletedEvents(db,cursor='') {
  if (typeof cursor!=='string' || (cursor && !/^[a-f0-9]{32}$/.test(cursor))) throw Error('Ungültige Abgleichposition.');
  const limit=12;
  const {results}=await db.prepare(`SELECT id,version,data FROM requests WHERE id>? AND
    req_status='Freigegeben' AND sync_state='synced'
    AND coalesce(lock_until,0)<=? AND google_event_id IS NOT NULL ORDER BY id LIMIT ?`).bind(cursor,Date.now(),limit+1).all();
  if (!results.length || !await setting(db,'tokens')) return {changed:0,next:null};
  const token=await access(db);
  // Confirm calendar access before interpreting a missing event as a deletion.
  const calendarInfo=await eventAPI(token,'?maxResults=1&fields=accessRole');
  if (!['owner','writer'].includes(calendarInfo.accessRole)) throw Error('Google-Löschungen können mit dem aktuellen Kalenderzugriff nicht geprüft werden.');
  let changed=0;
  for (const entry of results.slice(0,limit)) {
    const row=JSON.parse(entry.data);
    try {
      const event=await eventAPI(token,'/'+encodeURIComponent(row.googleEventId)+'?fields=id,status');
      if (event.status!=='cancelled') continue;
    } catch(error) {
      if (error.status!==404 && error.status!==410) throw error;
    }
    // The local reservation remains authoritative when its external copy disappears.
    row.syncState='pending';
    row.syncError='Google-Kopie fehlt. Zum erneuten Übertragen die Buchung speichern.';
    row.eventKey=random();
    delete row.googleEventId;
    delete row.googleUrl;
    const saved=await db.prepare('UPDATE requests SET data=?,version=version+1 WHERE id=? AND version=?')
      .bind(JSON.stringify(row),entry.id,entry.version).run();
    changed+=saved.meta.changes;
  }
  return {changed,next:results.length>limit?results[limit-1].id:null};
}

async function editHold(db,input) {
  const {token,requestId,vehicleId,start,end}=input;
  if (!/^[a-f0-9]{32}$/.test(token)) throw Error('Ungültige Bearbeitung.');
  if (input.release) {
    await db.prepare('DELETE FROM edit_holds WHERE token=?').bind(token).run();
    return {released:true};
  }
  if (instant(end)<=instant(start)) throw Error('Das Ende muss nach dem Beginn liegen.');
  const now=Date.now();
  const results=await db.batch([
    db.prepare('DELETE FROM edit_holds WHERE token=? OR expires<=?').bind(token,now),
    db.prepare(`INSERT INTO edit_holds(token,vehicle,start,end,expires,request_id) SELECT ?,?,?,?,?,?
      WHERE EXISTS(SELECT 1 FROM requests WHERE id=?)
      AND EXISTS(SELECT 1 FROM fleet_assets AS vehicles WHERE id=? AND ${vehicleReady} AND ${noVisitInPeriod})
      AND NOT EXISTS(SELECT 1 FROM edit_holds WHERE vehicle=? AND expires>? AND start<? AND end>?)
      AND NOT EXISTS(SELECT 1 FROM requests r WHERE r.id!=? AND ${occupied} AND ${occupiedByVehicle}
        AND r.req_start<? AND r.req_end>?)`)
      .bind(token,vehicleId,start,end,now+90000,requestId,requestId,vehicleId,end,start,vehicleId,now,end,start,requestId,vehicleId,end,start),
    conflictQuery(db,token,requestId,start,end,now)
  ]);
  const blocked=results[2].results;
  if (results[1].meta.changes) {
    const request=await db.prepare('SELECT data FROM requests WHERE id=?').bind(requestId).first();
    const vehicle=await vehicleFor(db,vehicleId,JSON.parse(request.data));
    const conflict=await checkGoogleCollision(db,{vehicle:vehicle.name,vehicleId,start,end,eventKey:JSON.parse(request.data).eventKey});
    if (conflict) blocked.push(conflict);
  }
  return {held:Boolean(results[1].meta.changes) && !blocked.some(item=>item.vehicle===vehicleId),blocked:blocked.map(item=>({...item,detail:conflictLabel(item)}))};
}

async function update(db,id,input) {
  const previous=await db.prepare('SELECT data,version FROM requests WHERE id=?').bind(id).first();
  if (!previous || previous.version!==input.version) throw Error('Die Anfrage hat sich geändert. Bitte Seite neu laden.');
  const old=JSON.parse(previous.data);
  if ((old.lockUntil||0)>Date.now()) throw Error('Der Kalenderabgleich läuft noch.');
  if (input.dismissProposal && old.proposal) {
    delete old.proposal;
    old.changeDecision='Änderung abgelehnt';
    const result=await db.prepare('UPDATE requests SET data=?,version=version+1 WHERE id=? AND version=?').bind(JSON.stringify(old),id,input.version).run();
    if (!result.meta.changes) throw Error('Anfrage inzwischen geändert.');
    return;
  }
  const requestedType=old.proposal?.requestedType || old.requestedType;
  let details;
  if (requestedType && (!input.vehicleId || input.status==='Offen')) {
    if (input.status==='Freigegeben') throw Error('Bitte vor der Freigabe ein verfügbares Fahrzeug zuteilen.');
    details=bookingDetails({id:'',name:requestedType+' angefragt'},input);
  } else {
    details=await booking(db,input,old);
    if (requestedType) {
      const match=await db.prepare('SELECT 1 FROM fleet_assets AS vehicles WHERE id=? AND type=?').bind(input.vehicleId,requestedType).first();
      if (!match) throw Error('Bitte ein Fahrzeug vom angefragten Typ '+requestedType+' wählen.');
    }
  }
  const row={...old,...details,...(requestedType?{requestedType}:{}),status:input.status};
  if (old.proposal) {
    delete row.proposal;
    row.changeDecision='Änderung geprüft';
  }
  if (!['Offen','Freigegeben','Storniert','Abgelehnt'].includes(row.status)) throw Error('Unbekannter Status.');
  if(row.status==='Freigegeben' && !row.calendarTarget){
    row.calendarTarget=old.googleEventId || old.syncState==='pending'?'both':
      old.status==='Freigegeben'?(old.syncState==='local'?'fleet':'both'):(await targetOptions(db)).defaults.booking;
  }
  const needed=row.status==='Freigegeben'||old.syncState==='pending'||Boolean(old.googleEventId);
  if (needed) {row.syncState='pending';row.lockUntil=Date.now()+180000;}
  await saveBookingRow(db,row,input,previous.version,needed);
}

async function saveBookingRow(db,row,input,version,needsSync) {
  const {id,requestedType}=row;
  // Reserve and check overlaps in the same atomic database statement.
  let towing=false;
  if (row.status==='Freigegeben') {
    const vehicle=await db.prepare('SELECT type FROM fleet_assets AS vehicles WHERE id=?').bind(row.vehicleId).first();
    towing=vehicle?.type==='Anhänger';
    if (towing) {
      const tow=await db.prepare(`SELECT v.id,v.name FROM trailers t JOIN vehicles v ON v.id IN
        (SELECT value FROM json_each(t.tow_ids)) WHERE t.id=? AND v.id=?`).bind(row.vehicleId,input.towVehicleId || '').first();
      if (!tow) throw Error('Bitte ein hinterlegtes Zugfahrzeug auswählen.');
      row.towVehicleId=tow.id;row.towVehicle=tow.name;
    } else {delete row.towVehicleId;delete row.towVehicle}
    const events=await googleEventsForPeriod(db,row.start,row.end);
    for (const asset of [row,...(towing?[{vehicle:row.towVehicle,vehicleId:row.towVehicleId,eventKey:row.eventKey}]:[])]) {
      const conflict=matchingGoogleEvent(events,asset);
      if (conflict) throw Error((conflict.calendarSource || 'Google-Kalendertermin')+' für '+asset.vehicle+' · '+(conflict.summary || 'Ohne Titel'));
    }
    delete row.cancelledInGoogle;
  } else if (row.status==='Offen') {delete row.towVehicleId;delete row.towVehicle}
  const available=`EXISTS (SELECT 1 FROM fleet_assets AS vehicles WHERE id=? AND ${vehicleReady} AND ${noVisitInPeriod})
      AND NOT EXISTS (SELECT 1 FROM edit_holds WHERE vehicle=? AND token!=? AND expires>? AND start<? AND end>?)
      AND NOT EXISTS (SELECT 1 FROM requests r WHERE r.id!=? AND ${occupied} AND ${occupiedByVehicle}
        AND r.req_start<? AND r.req_end>?)`;
  const args=vehicle=>[vehicle,row.end,row.start,vehicle,input.editToken || '',Date.now(),row.end,row.start,id,vehicle,row.end,row.start];
  const write=version===null?'INSERT INTO requests(data,id) SELECT ?,? WHERE':
    'UPDATE requests SET data=?,version=version+1 WHERE id=? AND version=? AND';
  const sql=`${write} (? != 'Freigegeben' OR (
      EXISTS(SELECT 1 FROM fleet_assets WHERE id=? AND (? IS NULL OR type=?))
      AND ${available}${towing?' AND '+available+' AND EXISTS(SELECT 1 FROM trailers t,json_each(t.tow_ids) j WHERE t.id=? AND j.value=?)':''}))`;
  const saved=await db.prepare(sql).bind(JSON.stringify(row),id,...(version===null?[]:[version]),row.status,row.vehicleId,requestedType || null,requestedType || null,
    ...args(row.vehicleId),...(towing?[...args(row.towVehicleId),row.vehicleId,row.towVehicleId]:[])).run();
  if (!saved.meta.changes) {
    const {results}=await conflictQuery(db,input.editToken || '',id,row.start,row.end,Date.now()).all();
    const details=results.filter(item=>[row.vehicleId,row.towVehicleId].includes(item.vehicle)).map(conflictLabel);
    throw Error(details.join(' · ') || 'Anfrage oder Fahrzeug inzwischen geändert. Bitte die Übersicht neu laden.');
  }
  if (needsSync) {
    try {await sync(db,row);row.syncError='';}
    catch(error) {row.syncError=error.message;}
    delete row.lockUntil;
    await db.prepare('UPDATE requests SET data=?,version=version+1 WHERE id=? AND version=?').bind(JSON.stringify(row),id,(version ?? 0)+1).run();
  }
}

async function directBooking(db,input) {
  if (!vehicleTypes.includes(input.type) || !/^[a-f0-9]{32}$/.test(input.requestKey)) throw Error('Bitte die Buchungsseite neu öffnen.');
  const details=await booking(db,input);
  const fingerprint=await digest(JSON.stringify([input.requestKey,details,input.type,input.towVehicleId || '']));
  const id=fingerprint.slice(0,32);
  const existing=async()=>await db.prepare('SELECT data FROM requests WHERE id=?').bind(id).first();
  const receipt=row=>({id,vehicle:assignedName(row),syncState:row.syncState,calendarTarget:row.calendarTarget});
  const previous=await existing();
  if (previous) return receipt(JSON.parse(previous.data));
  const row={...details,id,calendarTarget:(await targetOptions(db)).defaults.booking,eventKey:random(),requestedType:input.type,status:'Freigegeben',syncState:'pending',lockUntil:Date.now()+180000};
  try {
    await saveBookingRow(db,row,{towVehicleId:input.towVehicleId},null,true);
  } catch(error) {
    const saved=await existing();
    if (saved) return receipt(JSON.parse(saved.data));
    throw error;
  }
  return receipt(row);
}

async function digest(text) {
  const bytes=await crypto.subtle.digest('SHA-256',encoder.encode(text));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}

function bookingWindow(now=new Date()) {
  const first=berlin.format(now).slice(0,10);
  const [year,month,day]=first.split('-').map(Number);
  const last=new Date(Date.UTC(year,month+2,1));
  const monthEnd=new Date(Date.UTC(year,month+3,0)).getUTCDate();
  last.setUTCDate(Math.min(day,monthEnd));
  return {first,last:last.toISOString().slice(0,10)};
}
function checkWindow(start) {
  const {first,last}=bookingWindow();
  const day=String(start).slice(0,10);
  if (day<first || day>last) throw Error('Der Beginn muss zwischen '+periodLabel(first)+' und '+periodLabel(last)+' liegen.');
}
async function grantFor(db,header) {
  const key=/^Bearer edit\.([a-f0-9]{64})$/.exec(header || '')?.[1];
  return key && db.prepare('SELECT request_id,group_id FROM request_edit_links WHERE token_hash=?').bind(await digest(key)).first();
}
const editableKeys=['vehicleId','name','purpose','start','end','allDay'];
function publicFields(row) {
  return Object.fromEntries(editableKeys.map(key=>[key,key==='vehicleId'?(row.vehicleId || row.vehicle):row[key]]));
}
async function editableStatus(db,grant) {
  const {results}=await db.prepare("SELECT data,version FROM requests WHERE id=? OR request_group=? ORDER BY req_start")
    .bind(grant.request_id,grant.group_id).all();
  if (!results.length) return json({error:'Diese Anfrage existiert nicht mehr.'},404);
  return json({window:bookingWindow(),items:results.map(({data,version})=>{
    const row=JSON.parse(data);
    return {...publicFields(row),requestedType:row.requestedType,id:row.id,version,vehicle:assignedName(row),status:row.status,reference:row.reference || row.id.slice(0,10).toUpperCase(),
      proposal:row.proposal || null,changeDecision:row.changeDecision || ''};
  })});
}
async function propose(db,grant,input) {
  if (!grant) return json({error:'Bearbeitungslink ungültig.'},403);
  const record=await db.prepare("SELECT data,version FROM requests WHERE id=? AND (id=? OR request_group=?)")
    .bind(input.id,grant.request_id,grant.group_id).first();
  if (!record) return json({error:'Anfrage nicht gefunden.'},404);
  const old=JSON.parse(record.data);
  if (input.version!==record.version || old.lockUntil>Date.now()) throw Error('Die Anfrage wurde inzwischen geändert. Bitte den Status aktualisieren.');
  checkWindow(input.start);
  let vehicle;
  if (old.requestedType) {
    if (!vehicleTypes.includes(input.requestedType)) throw Error('Bitte einen Fahrzeugtyp auswählen.');
    vehicle=input.requestedType===old.requestedType?{id:old.vehicleId,name:old.vehicle}:{id:'',name:input.requestedType+' angefragt'};
  } else {
    vehicle=await db.prepare(`SELECT id,name FROM fleet_assets AS vehicles WHERE id=? AND ${vehicleReady} AND ${noVisitInPeriod}`).bind(input.vehicleId,input.end,input.start).first();
    if (!vehicle) throw Error('Dieses Fahrzeug steht nicht zur Verfügung.');
  }
  const changes=bookingDetails(vehicle,input);
  const previous=old.proposal || old;
  if (editableKeys.every(key=>changes[key]===(key==='allDay'?Boolean(previous.allDay):previous[key])) && input.requestedType===previous.requestedType) throw Error('Es wurden keine Angaben geändert.');
  old.proposal={...Object.fromEntries(editableKeys.map(key=>[key,changes[key]])),vehicle:vehicle.name,...(old.requestedType?{requestedType:input.requestedType}:{})};
  old.revisedAt=new Date().toISOString();
  delete old.changeDecision;
  const saved=await db.prepare('UPDATE requests SET data=?,version=version+1 WHERE id=? AND version=?')
    .bind(JSON.stringify(old),input.id,input.version).run();
  if (!saved.meta.changes) throw Error('Die Anfrage wurde inzwischen geändert. Bitte erneut öffnen.');
  return json({ok:true});
}
async function deleteRequest(db,id,version,groupId) {
  const entry=await db.prepare('SELECT data,version FROM requests WHERE id=?').bind(id).first();
  if (!entry) return;
  if (entry.version!==version) throw Error('Anfrage wurde inzwischen geändert. Bitte neu öffnen.');
  const row=JSON.parse(entry.data);
  if (groupId && row.requestGroup!==groupId) throw Error('Die Position gehört nicht zu dieser Anfrage.');
  if (row.lockUntil>Date.now()) throw Error('Kalenderabgleich läuft. Bitte anschließend erneut versuchen.');
  const locked=await db.prepare("UPDATE requests SET data=json_set(data,'$.lockUntil',?),version=version+1 WHERE id=? AND version=?")
    .bind(Date.now()+180000,id,version).run();
  if (!locked.meta.changes) throw Error('Anfrage wurde inzwischen geändert.');
  try {
    if (row.googleEventId || row.syncState==='pending') {
      try {await eventAPI(await access(db),'/'+encodeURIComponent(row.googleEventId || row.eventKey),'DELETE')}
      catch(error){if (![404,410].includes(error.status)) throw error}
    }
    const cleanup=[
      db.prepare('DELETE FROM requests WHERE id=? AND version=?').bind(id,version+1),
      ...['edit_holds','mail_queue','request_edit_links'].map(table=>db.prepare(
        'DELETE FROM '+table+' WHERE request_id=? AND NOT EXISTS (SELECT 1 FROM requests WHERE id=?)').bind(id,id))
    ];
    if (row.requestGroup) {
      for (const table of ['request_edit_links','mail_queue']) cleanup.push(db.prepare(
        "DELETE FROM "+table+" WHERE group_id=? AND NOT EXISTS (SELECT 1 FROM requests WHERE request_group=?)")
        .bind(row.requestGroup,row.requestGroup));
    }
    const [removed]=await db.batch(cleanup);
    if (!removed.meta.changes) throw Error('Anfrage wurde inzwischen geändert.');
  } catch(error) {
    await db.prepare("UPDATE requests SET data=json_remove(data,'$.lockUntil') WHERE id=? AND version=?").bind(id,version+1).run();
    throw Error('Anfrage konnte nicht gelöscht werden. '+error.message+' Bitte erneut öffnen.');
  }
}

async function deleteRequestGroup(db,{groupId,positions}) {
  if (typeof groupId!=='string' || !groupId || !Array.isArray(positions) || !positions.length || positions.length>250)
    throw Error('Bitte die Anfrage erneut öffnen.');
  const confirmed=new Map(positions.map(p=>[p.id,p.version]));
  const {results}=await db.prepare("SELECT id,version FROM requests WHERE request_group=? ORDER BY id").bind(groupId).all();
  if (results.some(r=>confirmed.get(r.id)!==r.version)) throw Error('Die Anfrage wurde inzwischen geändert. Bitte erneut prüfen.');
  // Bound each worker invocation, including Google requests for synced positions.
  const batch=results.slice(0,4);
  for (const row of batch) await deleteRequest(db,row.id,row.version,groupId);
  return {remaining:results.length-batch.length};
}

async function submitRequest(db,input) {
  const slots=input.slots ?? [{start:input.start,end:input.end,allDay:input.allDay,vehicleIds:[input.vehicleId]}];
  if (!Array.isArray(slots) || !slots.length) throw Error('Bitte einen Termin hinzufügen.');
  const notifyEmail=input.notifyEmail ? recipientAddress(input.notifyEmail) : '';
  let notifyKinds;
  if (notifyEmail) {
    const {options,enabled}=await publicMailOptions(db);
    notifyKinds=Object.fromEntries(Object.keys(options).map(key=>[key,options[key] && (!input.notifyKinds || input.notifyKinds[key]===true)]));
    if (!enabled || !Object.values(notifyKinds).some(Boolean)) throw Error('Die E-Mail-Einstellungen haben sich geändert. Bitte lade das Formular neu oder sende die Anfrage ohne E-Mail-Adresse.');
  }
  const clientKey=input.requestKey ?? random();
  if (typeof clientKey!=='string' || !/^[a-f0-9]{32}$/.test(clientKey)) throw Error('Bitte die Seite neu laden.');
  const token=await digest(JSON.stringify([clientKey,input.name,input.purpose,slots]));
  const group=await digest(token);
  const reference=group.slice(0,10).toUpperCase();
  const editKey=await digest('edit:'+clientKey+':'+token);
  const receipt={ok:true,statusPath:'/status#'+token,editPath:'/status#edit.'+editKey,reference};
  const exists=()=>db.prepare("SELECT 1 FROM requests WHERE request_group=? LIMIT 1").bind(group).first();
  if (await exists()) return json(receipt);
  const inventory=await fleet(db,true);
  const names=new Map(inventory.filter(v=>!v.workshop && !v.defectBlocked && !v.materialBlocked).map(v=>[v.id,v.name]));
  const totals=new Map();
  for (const vehicle of inventory) totals.set(vehicle.type,(totals.get(vehicle.type) || 0)+1);
  const rows=[],seen=new Set();
  for (const slot of slots) {
    if (!slot) throw Error('Bitte den Termin prüfen.');
    checkWindow(slot.start);
    const items=slot.demands ?? slot.vehicleIds?.map(id=>({id}));
    if (!Array.isArray(items) || !items.length) throw Error('Bitte mindestens einen Fahrzeugtyp auswählen.');
    for (const item of items) {
      const typed=slot.demands!==undefined;
      if (typed) {
        const total=totals.get(item?.type);
        if (!total) throw Error('Dieser Fahrzeugtyp ist nicht mehr angelegt. Bitte lade das Formular neu.');
        if (!Number.isInteger(item.count) || item.count<1 || item.count>total)
          throw Error('Für '+item.type+' kannst du pro Termin höchstens '+total+' anfragen.');
      }
      if (!typed && (!names.has(item.id) || !await db.prepare(`SELECT 1 FROM fleet_assets AS vehicles WHERE id=? AND ${noVisitInPeriod}`).bind(item.id,slot.end,slot.start).first())) throw Error('Ein ausgewähltes Fahrzeug ist nicht mehr verfügbar.');
      const key=JSON.stringify([typed,item.type || item.id,slot.start,slot.end]);
      if (seen.has(key)) throw Error('Doppelter Eintrag für denselben Zeitraum. Bitte die Anzahl im Termin anpassen.');
      seen.add(key);
      const vehicle=typed?{id:'',name:item.type+' angefragt'}:{id:item.id,name:names.get(item.id)};
      const details=bookingDetails(vehicle,{name:input.name,purpose:input.purpose,start:slot.start,end:slot.end,allDay:slot.allDay});
      const count=typed?item.count:1;
      if (rows.length+count>250) throw Error('Bitte höchstens 250 Fahrzeugpositionen je Anfrage einreichen.');
      for (let position=1;position<=count;position++) {
        rows.push({...details,...(typed?{requestedType:item.type,quantity:count,position}:{}),id:random(),eventKey:random(),requestGroup:group,reference,...(notifyEmail?{notifyEmail,notifyKinds,notifyStatusToken:token}:{}),status:'Offen',syncState:'none'});
      }
    }
  }
  const [result]=await db.batch([db.prepare(`WITH pending AS (SELECT value AS row FROM json_each(?))
    INSERT INTO requests(id,data)
    SELECT json_extract(row,'$.id'),row FROM pending
    WHERE NOT EXISTS (SELECT 1 FROM pending p WHERE
      CASE WHEN json_extract(p.row,'$.requestedType') IS NULL THEN NOT EXISTS
        (SELECT 1 FROM fleet_assets AS vehicles WHERE ${vehicleReady} AND id=json_extract(p.row,'$.vehicleId'))
      ELSE json_extract(p.row,'$.quantity') >
        (SELECT count(*) FROM fleet_assets AS vehicles WHERE type=json_extract(p.row,'$.requestedType')) END)
    AND NOT EXISTS (SELECT 1 FROM requests WHERE request_group=?)`)
    .bind(JSON.stringify(rows),group),
    db.prepare("INSERT OR IGNORE INTO request_edit_links(token_hash,group_id) SELECT ?,? WHERE EXISTS (SELECT 1 FROM requests WHERE request_group=?)").bind(await digest(editKey),group,group)
  ]);
  if (!result.meta.changes && !await exists()) throw Error('Fahrzeugauswahl hat sich geändert. Bitte lade die Seite neu.');
  return json(receipt,201);
}

async function requestStatus(db,authorization) {
  const grant=await grantFor(db,authorization);
  if (grant) return editableStatus(db,grant);
  const token=/^Bearer ([a-f0-9]{64})$/.exec(authorization || '')?.[1];
  if (token) {
    const {results}=await db.prepare(`SELECT vehicle_name || coalesce(' + ' || tow_vehicle_name,'') AS vehicle,
      req_start AS start,req_end AS end,
      req_status AS status,reference AS reference,all_day AS allDay
      FROM requests WHERE request_group=? ORDER BY start,end,vehicle`)
      .bind(await digest(token)).all();
    if (results.length) return json({items:results});
  }
  return json({error:'Zu diesem Link wurde keine Anfrage gefunden.'},404);
}


const legacyOrigin='https://fuhrpark-wuerzburg.nifl01.chatgpt.site';
function adaptHtml(body,env,origin) {
  let text=String(body).replaceAll(legacyOrigin,origin);
  // Seitentitel und Kopfzeilen tragen den Namen der Organisation.
  const name=String(tenant().name || '').replace(/[&<>"']/g,char=>'&#'+char.charCodeAt(0)+';');
  if (name && name!=='Würzburg') text=text.replaceAll('Fuhrparkverwaltung Würzburg','Fuhrparkverwaltung · '+name).replaceAll('Fuhrpark Würzburg','Fuhrpark · '+name);
  if (accessMode(env)) text=text.replaceAll('/signout-with-chatgpt?return_to=','/abmelden?return_to=').replaceAll('/signin-with-chatgpt?return_to=','/anmelden?return_to=');
  if (codeMode(env)) text=text.replaceAll('/signout-with-chatgpt?return_to=','/abmelden?return_to=').replaceAll('/signin-with-chatgpt?return_to=','/login?return_to=');
  return text;
}
// Lesende Abfragen, die als POST gesendet werden; auch mit der Rolle Einsicht erlaubt.
const checklistPaths=new Set(['/api/checklists','/api/checklist-overview','/api/checklists/save','/api/checklists/delete','/api/checklist-runs/resolve','/api/checklist-runs/delete']);
const readPosts=new Set(['/api/vehicle-suggestions','/api/vehicle-suggestions/batch','/api/workshop/check','/api/direct-booking/options']);
// Funktionen, die nur die Rolle Verwaltung nutzen darf.
const settingsPaths=new Set(['/api/users/save','/api/role-rights','/api/users/delete','/api/mail/preferences','/api/mail/test','/api/mail/retry',
  '/api/config','/api/migration/activate','/api/connect','/api/mail/connect','/api/migration/calendar','/api/migration/mail',
  '/api/calendar/check','/api/calendar/targets','/api/calendar/display','/api/calendar/sources','/api/calendar/links','/api/meistertask','/api/meistertask/retry']);
const iosAdminSections=new Set(['dashboard','aufgaben','woche','anfragen','calendar','fleet','instandhaltung','defects','werkstatt','mail','settings']);
function iosAdminPage(template) {
  return template.replace(/<!-- web-only -->[\s\S]*?<!-- \/web-only -->/g,'')
    .replaceAll('href="/verwaltung','href="/ios/verwaltung');
}
async function handleRequest(request,env,ctx,audit={}) {
  const url=new URL(request.url), path=url.pathname, db=env.DB;
  configureOrigin(env);
  // Öffentliche Adresse dieser Organisation, z. B. https://fuhrpark-planer.de/wue.
  const base=tenant().base || url.origin;
  if (codeMode(env)) {
    const render=(body,status=200)=>new Response(adaptHtml(productPages.login.replace('<!-- zugang -->',body),env,base),{status,headers:{...headers,'Content-Type':'text/html; charset=utf-8'}});
    const login=await webLogin(request,url,env,ctx,render);
    if (login) return login;
  }
  if (accessMode(env) && request.method==='GET') {
    if (path==='/anmelden') return await accessSignIn(request,url,env,headers);
    if (path==='/abmelden') return await accessSignOut(request,url,env,headers);
  }
  let {user,email}=await identify(request,env);
  const adminEmail = await adminAddress(db,env);
  let roles=user?await rolesFor(db,env,email):new Set();
  let can=permissions(roles);
  // admin: Einstellungen, Benutzer und Verbindungen; can.fleetRead/fleetWrite: Fuhrparkbereich.
  let admin=can.admin;
  const submit = request.method === 'POST' && path === '/api/requests';
  const redirect=base+'/oauth/callback';
  const flush=async()=>{
    const task=Promise.all([dispatchMail(db,env).catch(()=>{}),dispatchPush(db,env).catch(()=>console.error('Push dispatch failed')),
      flushMeisterTask(db,env).catch(()=>console.error('MeisterTask failed'))]);
    if (ctx?.waitUntil) ctx.waitUntil(task);
    else await task;
  };
  try {
    const feed=/^\/kalender\/abo\/([a-f0-9]{64})\.ics$/.exec(path);
    if(request.method==='GET' && feed)return await subscriptionFeed(db,feed[1]);
    if(path==='/ios/login') return await deviceLogin(request,url,db,roles,user,email,env);
    if(path==='/ios/exchange') return await deviceExchange(request,db,env);
    // Anmeldung der App per E-Mail-Code, ohne Browserfenster.
    if(path==='/ios/code') return await requestCode(request,db,env,ctx);
    if(path==='/ios/verify') return await verifyCode(request,db,env);
    const deviceToken=request.headers.get('X-Fuhrpark-Session');
    if(deviceToken && path.startsWith('/api/')) {
      if(!deviceHex.test(deviceToken)) return json({error:'Bitte erneut anmelden.'},401);
      const key='device-session:'+await digest(deviceToken);
      const session=await db.prepare('SELECT owner,verifier FROM oauth_states WHERE id=? AND expires>?').bind(key,Date.now()).first();
      if(!session) return json({error:'Bitte erneut anmelden.'},401);
      if(path==='/api/device-logout' && request.method==='POST') {
        await db.batch([db.prepare('DELETE FROM push_jobs WHERE session_key=?').bind(key),db.prepare('DELETE FROM push_devices WHERE session_key=?').bind(key),db.prepare('DELETE FROM oauth_states WHERE id=?').bind(key)]);
        return json({signedOut:true});
      }
      const sessionRoles=await rolesFor(db,env,session.verifier);
      if(!sessionRoles.size) return json({error:'Verwaltungszugang entzogen.'},401);
      user=session.owner;email=session.verifier;roles=sessionRoles;can=permissions(roles);admin=can.admin;
    }
    if(path==='/api/session' || path==='/api/handover') {
      if(!deviceToken || !user || !email) return json({error:'Bestätigte iOS-Sitzung erforderlich.'},401);
      const access=await mobileAccess(user,roles);
      if(!access.roles.length) return json({error:'Verwaltungszugang entzogen.'},403);
      if(path==='/api/session') return request.method==='GET'?json(access):json({error:'Methode nicht erlaubt.'},405);
      return await mobileHandover(request,url,db,access,'device-session:'+await digest(deviceToken));
    }
    if(path==='/api/push/device') {
      if((!can.fleetRead && !can.material) || !deviceToken) return json({error:'Zugang erforderlich.'},403);
      return await registerPush(request,url,db,env,'device-session:'+await digest(deviceToken),roles);
    }
    // Checklisten: Fuhrparkrollen und Materialwart teilen dieselben Vorlagen und Ergebnisse.
    if (checklistPaths.has(path)) {
      if (!user || !email || (!can.fleetRead && !can.material)) return json({error:'Nur für Fuhrpark- und Materialverwaltung.'},403);
      // Fälligkeit mit Schlüssel je Fahrzeug, damit „Check öffnen“ auch nach der Übergangszeit klappt.
      const overview=async()=>{
        const result=await checklistOverview(db,env), keys=await vehicleKeys(db,[...new Set(result.due.map(d=>d.vehicleId))]);
        for (const row of result.due) row.key=keys[row.vehicleId];
        return result;
      };
      const rights=await rightsFor(db,roles), may={templates:rights.has('checklistenVorlagen'),resolve:rights.has('checklistenErledigen'),delete:rights.has('checklistenVorlagen')};
      if (request.method==='GET' && path==='/api/checklists') return json({...await listChecklists(db,env),may});
      if (request.method==='GET' && path==='/api/checklist-overview') return json({...await overview(),may});
      if (request.method!=='POST' || path==='/api/checklists' || path==='/api/checklist-overview') return json({error:'Nicht gefunden.'},404);
      if (!validPost(request,url)) return json({error:'Seite bitte neu laden.'},403);
      const needed=rightForPath(path);
      if (!rights.has(needed)) return json({error:deniedMessage(needed),permission:true},403);
      const raw=await request.text();
      if (raw.length>400000) return json({error:'Checkliste zu groß.'},413);
      const input=JSON.parse(raw);
      Object.assign(audit,{db,actor:email,entry:await describeChange(db,path,input).catch(()=>null)});
      if (path==='/api/checklists/save') return json({...await saveChecklist(db,env,input,email),may});
      if (path==='/api/checklists/delete') return json({...await deleteChecklist(db,env,input),may});
      if (path==='/api/checklist-runs/delete') await deleteRun(db,input);
      else await resolveRun(db,input,email);
      return json({...await overview(),may});
    }
    const materialPageRoute=path==='/materialverwaltung' || path==='/materialverwaltung/';
    const materialApi=path==='/api/material/list' || path==='/api/material/review' || path.startsWith('/api/material/photo/');
    if (materialPageRoute || materialApi) {
      if (!user && materialPageRoute) return new Response(null,{status:302,headers:{...headers,Location:loginUrl(env,'/materialverwaltung')}});
      if (!user || !email || !can.material) return json({error:'Für die Materialverwaltung ist eine freigeschaltete '+providerLabel(env)+' erforderlich.'},403);
      if (request.method==='GET' && materialPageRoute) return new Response(adaptHtml(materialPage,env,base),{headers:{...headers,'Content-Type':'text/html; charset=utf-8'}});
      if (request.method==='GET' && path==='/api/material/list') return json(await materialList(db));
      if (request.method==='GET' && path.startsWith('/api/material/photo/')) return await reportPhoto(env,path.split('/').pop(),true);
      if (request.method!=='POST' || path!=='/api/material/review') return json({error:'Nicht gefunden.'},404);
      if (!validPost(request,url)) return json({error:'Seite bitte neu laden.'},403);
      const body=await request.text();
      if (body.length>12000) return json({error:'Eingabe zu lang.'},413);
      const input=JSON.parse(body);
      Object.assign(audit,{db,actor:email,entry:await describeChange(db,path,input).catch(()=>null)});
      const response=await reviewMaterial(db,input);
      if(response.ok) await flush();
      return response;
    }
    if (request.method==='GET') {
      const html = body => new Response(adaptHtml(body,env,base),{headers:{...headers,'Content-Type':'text/html; charset=utf-8'}});
      if (path==='/maengelmeldung' || path==='/maengelmeldung/') return html(defectPage);
      if (path==='/checkliste' || path==='/checkliste/') return html(checklistPage);
      if (path==='/api/checklist-vehicle') {
        const vehicle=url.searchParams.get('fahrzeug') || '';
        // Angemeldete Fuhrpark- und Materialrollen brauchen keinen Schlüssel aus dem QR-Code.
        const access=user && (can.fleetRead || can.material)?'staff':await vehicleAccess(db,vehicle,url.searchParams.get('k') || '');
        return json({...await checklistsForVehicle(db,env,vehicle),access,accessMessage:accessMessage[access] || '',
          ...(access==='staff' && vehicle?{key:(await vehicleKeys(db,[vehicle]))[vehicle]}:{})});
      }
      if (path==='/api/known-defects') return await knownDefects(db,url.searchParams.get('vehicle') || '',url.searchParams.get('bereich')==='material');
      if (path==='/api/defect-vehicles') return json((await db.prepare('SELECT id,name,type FROM fleet_assets AS vehicles ORDER BY name COLLATE NOCASE').all()).results);
      if ((path==='/verwaltung/meldekarte' || path==='/ios/verwaltung/meldekarte') && can.fleetRead) {
        const vehicle=await db.prepare('SELECT id,name FROM fleet_assets AS vehicles WHERE id=?').bind(url.searchParams.get('fahrzeug') || '').first();
        if (!vehicle) return json({error:'Fahrzeug nicht gefunden.'},404);
        return html(defectCard(base,vehicle,path.startsWith('/ios/'),await vehicleKey(db,vehicle.id)));
      }
      if (path.startsWith('/api/defect-photo/') && can.fleetRead) {
        return await reportPhoto(env,path.split('/').pop(),false);
      }
      if (Object.hasOwn(legalPages,path)) return html(legalPages[path]);
      if (path==='/') return html(productPages.willkommen);
      if (path.startsWith('/produkt/')) {
        const detailPath=path.replace(/\/$/,'');
        if (Object.hasOwn(productPages,detailPath)) return html(productPages[detailPath]);
        return new Response('Produktbereich nicht gefunden.',{status:404,headers});
      }
      if (Object.hasOwn(productImages,path)) {
        const bytes=Uint8Array.from(atob(productImages[path]),char=>char.charCodeAt(0));
        return new Response(bytes,{headers:{'Content-Type':path.endsWith('.png')?'image/png':'image/webp','Cache-Control':'public, max-age=86400','X-Content-Type-Options':'nosniff'}});
      }
      if (path==='/login' || path==='/login/') {
        const returnTo=url.searchParams.has('return_to')?safeReturn(url.searchParams.get('return_to')):'/login';
        if(can.fleetRead) return Response.redirect(url.origin+(returnTo==='/login'?'/verwaltung':returnTo),302);
        if(can.material) return Response.redirect(url.origin+(returnTo==='/login'?'/materialverwaltung':returnTo),302);
        const account=user
          ? '<h1>Zugang ausstehend</h1><p>Für dieses Konto ist noch kein Arbeitsbereich freigeschaltet. Bitte wende dich an deine Fuhrparkverwaltung.</p><a class="button" href="'+signOutUrl(env,'/login')+'" target="_top">Konto wechseln</a>'
          : codeMode(env)?emailForm(url.origin,returnTo):(accessMode(env)?'<h1>Anmelden</h1><p>Du erhältst einen Anmeldecode an deine freigeschaltete E-Mail-Adresse.</p><a class="button" href="'+signInUrl(env,returnTo)+'" target="_top">Mit E-Mail anmelden</a><p class="hint">Auf der nächsten Seite wählst du E-Mail-Code oder Passkey.</p>':'<h1>Anmelden oder registrieren</h1><p>Nutze dein ChatGPT-Konto für den Zugang. Wenn du noch kein Konto hast, kannst du bei der Anmeldung eines erstellen.</p><a class="button" href="/signin-with-chatgpt?return_to=%2Flogin" target="_top">Mit ChatGPT fortfahren</a><p class="hint">Deine Verwaltung schaltet deinen Arbeitsbereich separat frei.</p>');
        return html(productPages.login.replace('<!-- zugang -->',account));
      }
      if (path==='/anfrage' || path==='/anfrage/' || path==='/status') {
        const {options,enabled}=await publicMailOptions(db);
        const labels={receipt:'Eingangsbestätigungen',decision:'Entscheidungen einschließlich späterer Fahrzeugwechsel',cancel:'Stornierungen'};
        const topics=Object.keys(options).filter(key=>options[key]).map(key=>labels[key]);
        const help='Mit deiner Adresse erhältst du '+new Intl.ListFormat('de').format(topics)+' per E-Mail. Den persönlichen Bearbeitungslink bekommst du auch ohne Adresse. Deine Einwilligung kannst du über den Datenschutzkontakt widerrufen.';
        return html(publicPage
          .replace('{{emailHidden}}',enabled?'':'hidden')
          .replace('{{emailDisabled}}',enabled?'':'disabled').replace('{{emailKinds}}',JSON.stringify(options)).replace('{{emailHelp}}',help));

      }
      if (path==='/api/status') return await requestStatus(db,request.headers.get('X-Request-Status'));
      if (path==='/api/request-window') {
        await flush();
        return json({...bookingWindow(),mailEnabled:(await publicMailOptions(db)).enabled});
      }
      if (path==='/api/vehicle-types') {
        const {results}=await db.prepare('SELECT type,count(*) AS total FROM fleet_assets AS vehicles GROUP BY type ORDER BY type').all();
        return json(url.searchParams.get('counts')==='1'?results:results.map(v=>v.type));
      }
      if (path==='/api/vehicles') return json(await fleet(db));
      const ios=path==='/ios/verwaltung' || path==='/ios/verwaltung/buchen';
      if (ios || path==='/verwaltung' || path==='/verwaltung/' || path==='/verwaltung/buchen') {
        const section=ios && iosAdminSections.has(url.searchParams.get('bereich')) ? url.searchParams.get('bereich') : '';
        if (!user) {
          const destination=path+(section?'?bereich='+section:'');
          return new Response(null,{status:302,headers:{...headers,Location:loginUrl(env,destination)}});
        }
        if (!ios && !can.fleetRead && can.material) return new Response(null,{status:302,headers:{...headers,Location:'/materialverwaltung'}});
        if (!can.fleetRead) return new Response('Diese '+providerLabel(env)+' ist für die Fuhrparkverwaltung nicht freigeschaltet.',{status:403,headers:{...headers,'Content-Type':'text/plain; charset=utf-8'}});
        if (section) return new Response(null,{status:302,headers:{...headers,Location:path+'#'+section}});
        const template=path.endsWith('/buchen')?directBookingPage:page;
        return html(ios?iosAdminPage(template):template);
      }
    }
    if(path==='/oauth/callback' && !user && request.method==='GET' && url.searchParams.get('state')?.endsWith('-native')) {
      return Response.redirect(url.origin+signInUrl(env,url.pathname+url.search),302);
    }
    const revise=request.method==='POST' && path==='/api/status/revise';
    const report=request.method==='POST' && (path==='/api/defect-report' || path==='/api/checklist-run' || path==='/api/checklist-refill');
    const observe=request.method==='POST' && path==='/api/defect-observation';
    if (!can.fleetRead && !submit && !revise && !report && !observe) return json({error:'Nur für die Fuhrparkverwaltung.'},403);
    // Rechte je Funktion: Einsicht nur lesen, Disposition ohne Einstellungen, Verwaltung alles.
    const forbidden=message=>json({error:message,permission:true},403);
    // Änderungen: einstellbare Rechte je Rolle (rights.mjs); was dort nicht steht, regelt weiter die Rolle.
    if (request.method==='POST' && !submit && !revise && !report && !observe && !readPosts.has(path)) {
      const right=rightForPath(path);
      if (right) {if (!(await rightsFor(db,roles)).has(right)) return forbidden(can.fleetWrite?deniedMessage(right):'Mit der Rolle Einsicht kannst du nur ansehen, nicht ändern. '+deniedMessage(right).split('. ').pop())}
      else if (!can.fleetWrite) return forbidden('Mit der Rolle Einsicht kannst du nur ansehen, nicht ändern.');
    }
    if (!admin && settingsPaths.has(path)) return forbidden('Diese Einstellung darf nur die Verwaltung ändern.');
    if (!admin && request.method==='GET' && path==='/oauth/callback') return forbidden('Diese Einstellung darf nur die Verwaltung ändern.');
    const state=async()=>{
      const {results}=await db.prepare('SELECT data,version FROM requests ORDER BY rowid DESC').all();
      const pending=await setting(db,'oauthMigration');
      const migration=pending?{id:pending.id,calendarReady:!!pending.tokens,mailReady:!!pending.mailTokens}:null;
      const directory=(await db.prepare('SELECT name,kind FROM workshop_directory ORDER BY name,kind').all()).results;
      const checkmarks=(await db.prepare('SELECT task_key,revision FROM task_checkmarks').all()).results;
      const tasks=(await db.prepare('SELECT id,title,note,due,created_by,created_at FROM manual_tasks ORDER BY created_at,id').all()).results;
      return json({adminEmail,me:{email,roles:[...roles],rights:[...await rightsFor(db,roles)]},users:admin?await listUsers(db):undefined,
        roleRights:admin?{catalog:rightCatalog,roles:configurableRoles,defaults:defaultRights,config:await roleRights(db)}:undefined,
        qr:await qrStatus(db),
        platformDashboard:Boolean(email) && email===String(env.PLATFORM_ADMIN_EMAIL || env.FUHRPARK_ADMIN_EMAIL || '').trim().toLowerCase(),checkmarks,tasks,directory,visits:await workshopVisits(db),defects:await defectList(db),migration,mail:await mailState(db,env),vehicles:await fleet(db,true),requests:results.map(r=>({...JSON.parse(r.data),version:r.version})),configured:!!await setting(db,'client'),connected:!!await setting(db,'tokens'),calendarCheck:await setting(db,'check'),calendar:calendarAccount() || await setting(db,'googleAccount') || '',redirect,csrf:'same-origin'});
    };
    if (request.method==='GET' && path==='/api/bootstrap') {await flush();return await state()}
    if (request.method==='GET' && path==='/api/audit') {
      if (!admin) return forbidden('Das Änderungsprotokoll sieht nur die Verwaltung.');
      return json(await auditPage(db,url.searchParams.get('before'),url.searchParams.get('area')));
    }
    if (request.method==='GET' && path==='/api/meistertask') {
      if (!admin) return forbidden('Diese Einstellung darf nur die Verwaltung ändern.');
      return json(await meisterTaskState(db,env));
    }
    if(request.method==='GET' && path==='/api/calendar/settings')return json(await calendarSettings(db));
    if(request.method==='GET' && path==='/api/replacement-alerts')return json(await replacementAlerts(db));
    if (request.method==='GET' && path==='/api/defect-occupancy') return json(await defectOccupancy(db));
    if (request.method==='GET' && path==='/api/calendar') return json(await calendarMonth(db,url.searchParams.get('month'),url.searchParams.get('week'),url.searchParams.get('view')==='display'));
    if (request.method==='GET' && path==='/oauth/callback') {
      if((url.searchParams.get('state') || '').startsWith('device-')) return json({error:'Ungültiger Status.'},400);
      const session=await db.prepare('DELETE FROM oauth_states WHERE id=? AND owner=? AND expires>? RETURNING verifier').bind(url.searchParams.get('state')||'',user,Date.now()).first();
      if (!session || !url.searchParams.get('code')) throw Error('Google-Anmeldung abgelaufen oder abgebrochen.');
      const authState=url.searchParams.get('state');
      const migrationId=authState.split('-')[0]==='switch'?authState.split('-')[1]:null;
      const pending=migrationId?await setting(db,'oauthMigration'):null;
      if (migrationId && pending?.id!==migrationId) throw Error('Dieser Wechsel wurde ersetzt. Bitte den Vorgang in der Verwaltung neu starten.');
      const client=migrationId?pending.client:await setting(db,'client');
      const tokens=await exchange({...client,code:url.searchParams.get('code'),grant_type:'authorization_code',redirect_uri:redirect,code_verifier:session.verifier});
      const mailGrant=authState.startsWith('mail-') || authState.startsWith('switch-'+migrationId+'-mail-');
      const requiredScope=mailGrant?gmailScope:scope;
      if (!tokens.refresh_token || !tokens.access_token || !(tokens.scope||'').split(' ').includes(requiredScope)) throw Error('Google hat die angeforderte Berechtigung nicht dauerhaft erteilt.');
      if (mailGrant) {
        const profile=await google('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:'Bearer '+tokens.access_token}});
        const fixed=calendarAccount();
        if (profile.email_verified!==true || (fixed && profile.email?.toLowerCase()!==fixed)) throw Error('Bitte den Mailversand mit '+(fixed || 'einem bestätigten Google-Konto')+' verbinden.');
        if (!fixed && !migrationId) await put(db,'googleAccount',profile.email.toLowerCase());
      }
      const key=mailGrant?'mailTokens':'tokens';
      const grant=JSON.stringify({...tokens,expiresAt:Date.now()+tokens.expires_in*1000});
      if (migrationId) {
        if (!mailGrant) await verifyCalendar(tokens.access_token);
        const updated=await db.prepare("UPDATE settings SET value=json_set(value,?,json(?)) WHERE name='oauthMigration' AND json_extract(value,'$.id')=?")
          .bind('$.'+key,grant,migrationId).run();
        if (!updated.meta.changes) throw Error('Dieser Wechsel ist nicht mehr aktuell.');
      } else {
        const updated=await db.prepare(`INSERT INTO settings(name,value) SELECT ?,? FROM settings WHERE name='client' AND value=?
          ON CONFLICT(name) DO UPDATE SET value=excluded.value`).bind(key,grant,JSON.stringify(client)).run();
        if (!updated.meta.changes) throw Error('Der Google-Client wurde inzwischen gewechselt.');
        if (!mailGrant) await check(db);
      }
      return new Response(null,{status:303,headers:{...headers,Location:authState.endsWith('-native')?'juhfuhrpark://google':(authState.endsWith('-ios')?'/ios/verwaltung':'/verwaltung')+(mailGrant && !migrationId?'#mail':'#settings')}});
    }
    if (request.method!=='POST') return json({error:'Nicht gefunden.'},404);
    if (!validPost(request,url)) return json({error:'Seite bitte neu laden.'},403);
    if (!can.fleetWrite) {const limited=await rateLimited(db,request,path);if(limited) return limited}
    const adminReport=path==='/api/defect-create';
    const limit=(report || adminReport)?1450000:100000;
    if (Number(request.headers.get('Content-Length'))>limit) return json({error:'Datei zu groß.'},413);
    const raw=await request.text();
    if (raw.length>limit) return json({error:'Datei zu groß.'},413);
    const input=JSON.parse(raw);
    Object.assign(audit,{db,actor:email,entry:await describeChange(db,path,input,{submit,revise,report}).catch(()=>null)});
    if (observe) return await addDefectObservation(db,input,input.area==='material');
    // Ohne Anmeldung: Check und Auffüllen nur mit dem Schlüssel aus dem QR-Code am Fahrzeug.
    const staff=Boolean(user) && (can.fleetRead || can.material);
    const onSite=async vehicleId=>staff?'staff':await vehicleAccess(db,String(vehicleId || ''),typeof input.key==='string'?input.key:'');
    if (path==='/api/checklist-run' || path==='/api/checklist-refill') {
      const vehicleId=path==='/api/checklist-run'?input.vehicleId
        :(await db.prepare('SELECT vehicle_id FROM checklist_runs WHERE id=?').bind(typeof input.id==='string'?input.id:'').first())?.vehicle_id;
      const access=await onSite(vehicleId);
      if (accessMessage[access]) return json({error:accessMessage[access],qr:true},403);
      if (path==='/api/checklist-run') return json(await submitRun(db,env,input),201);
      return json(await refillRun(db,input));
    }
    if (report) {
      // Mängel gehen auch ohne Schlüssel – dann aber als „nicht am Fahrzeug bestätigt“ markiert.
      const offSite=['none','wrong'].includes(await onSite(input.vehicleId));
      const response=await reportDefect(env,input,false,input.area==='material',{offSite});if(response.ok) await flush();return response;
    }
    if(path==='/api/direct-booking/options') {
      if (!vehicleTypes.includes(input.type)) throw Error('Bitte einen Fahrzeugtyp wählen.');
      return json(await availableOptions(db,{start:input.start,end:input.end},input.type));
    }
    if(path==='/api/direct-booking') return json(await directBooking(db,input));
    if(path==='/api/users/save') {await saveUser(db,input);return await state()}
    if(path==='/api/meistertask') {await saveMeisterTask(db,env,input);await flush();return json(await meisterTaskState(db,env))}
    if(path==='/api/meistertask/retry') {await retryMeisterTask(db);await flush();return json(await meisterTaskState(db,env))}
    if(path==='/api/role-rights') {await saveRoleRights(db,input);return await state()}
    if(path==='/api/users/delete') {
      if (String(input.email || '').trim().toLowerCase()===email) throw Error('Du kannst dich nicht selbst entfernen.');
      await deleteUser(db,input);
      return await state();
    }
    if(path==='/api/task-check') {
      const {key,revision,checked}=input;
      if(typeof key!=='string' || key.length>256 || !key || typeof revision!=='string' || revision.length>160 || typeof checked!=='boolean') throw Error('Ungültiger Checklistenpunkt.');
      if(checked) await db.prepare('INSERT INTO task_checkmarks(task_key,revision) VALUES(?,?) ON CONFLICT(task_key) DO UPDATE SET revision=excluded.revision').bind(key,revision).run();
      else await db.prepare('DELETE FROM task_checkmarks WHERE task_key=? AND revision=?').bind(key,revision).run();
      return json({checked});
    }
    if(path==='/api/tasks/create') {
      const id=String(input.id || ''),title=String(input.title ?? '').trim().replace(/\s+/g,' '),note=String(input.note ?? '').trim(),due=String(input.due ?? '');
      if(!/^[a-f0-9]{32}$/.test(id)) throw Error('Ungültige Aufgabe.');
      if(!title || title.length>160) throw Error('Bitte einen Titel mit höchstens 160 Zeichen eingeben.');
      if(note.length>2000) throw Error('Die Notiz darf höchstens 2000 Zeichen lang sein.');
      if(due && (!/^\d{4}-\d{2}-\d{2}$/.test(due) || Number.isNaN(Date.parse(due+'T00:00:00Z')))) throw Error('Ungültiges Fälligkeitsdatum.');
      if((await db.prepare('SELECT COUNT(*) AS n FROM manual_tasks').first()).n>=500) throw Error('Es sind bereits 500 eigene Aufgaben angelegt. Bitte erledigte Aufgaben löschen.');
      await db.prepare('INSERT INTO manual_tasks(id,title,note,due,created_by,created_at) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING').bind(id,title,note,due,email || '',Date.now()).run();
      return await state();
    }
    if(path==='/api/tasks/delete') {
      const id=String(input.id || '');
      if(!/^[a-f0-9]{32}$/.test(id)) throw Error('Ungültige Aufgabe.');
      await db.batch([db.prepare('DELETE FROM manual_tasks WHERE id=?').bind(id),db.prepare('DELETE FROM task_checkmarks WHERE task_key LIKE ?').bind(id+'/manual/%')]);
      return await state();
    }
    if (path==='/api/workshop/check') return json(await workshopCheck(db,workshopInput(input)));
    if (path==='/api/workshop/register') {await registerWorkshop(db,input);return await state()}
    if (path==='/api/workshop/save') {
      const result=await saveWorkshop(db,workshopInput(input));
      if (result) return json({review:result});
      return await state();
    }
    if (path==='/api/workshop/action') {await workshopAction(db,input);return await state()}
    if (adminReport) {await reportDefect(env,input,true);await flush();return await state()}
    if (path==='/api/defect-delete') {await deleteDefect(env,input);return await state()}
    if (path==='/api/defect-to-material') {await moveDefectToMaterial(db,input);return await state()}
    if (path==='/api/defect-review') {await reviewDefect(db,input);return await state()}
    if (revise) {const response=await propose(db,await grantFor(db,request.headers.get('X-Request-Status')),input);if(response.ok) await flush();return response}
    if (path==='/api/mail/preferences') {
      const prefs=validateMailPreferences(input);
      const value=JSON.stringify(prefs);
      await db.batch([
        db.prepare("INSERT INTO settings(name,value) VALUES('mailPreferences',?) ON CONFLICT(name) DO UPDATE SET value=excluded.value").bind(value),
        db.prepare("DELETE FROM mail_queue WHERE json_extract(?,'$.' || kind)=0").bind(value)
      ]);
      await flush();
      return await state();
    }
    if (path==='/api/mail/test') {
      const prefs=await mailPreferences(db);
      await sendMail(db,adminEmail,prefs.replyTo,'Fuhrpark · Testmail',['Der Mailversand aus deiner Fuhrparkverwaltung funktioniert.',linkOrigin()+'/verwaltung#mail']);
      return json({sent:true});
    }
    if (path==='/api/mail/retry') {
      await db.prepare('UPDATE mail_queue SET ready=0 WHERE last_error IS NOT NULL AND ready>unixepoch() AND attempts>0').run();
      await dispatchMail(db,env);
      return await state();
    }
    if (path==='/api/requests/delete-group') return json(await deleteRequestGroup(db,input));
    if (path==='/api/requests/delete') {
      await deleteRequest(db,input.id,input.version);
      return await state();
    }
    if (path==='/api/requests/edit-link') {
      const key=random()+random();
      const result=await db.prepare('INSERT INTO request_edit_links(token_hash,request_id) SELECT ?,id FROM requests WHERE id=?')
        .bind(await digest(key),input.id).run();
      if (!result.meta.changes) throw Error('Anfrage nicht gefunden.');
      return json({path:'/status#edit.'+key});
    }
    if(path==='/api/calendar/targets')return json(await setTarget(db,input));
    if(path==='/api/calendar/display')return json(await setCalendarVisibility(db,input));
    if(['/api/calendar/sources','/api/calendar/links','/api/calendar/entries'].includes(path))return json(await calendarChange(db,path,input,base));
    if(path==='/api/calendar/reconcile') {if(!input.cursor) await repairWorkshopCalendar(db);const result=await reconcileDeletedEvents(db,input.cursor);if (result.changed) await flush();return json(result)}
    if(path==='/api/vehicle-suggestions') return json(await suggestions(db,input));
    if(path==='/api/vehicle-suggestions/batch') return json(await suggestionBatch(db,input));
    if(path==='/api/edit-hold') return json(await editHold(db,input));
    if(path==='/api/config') {
      const client=input.web;
      if (!client?.client_id?.endsWith('.apps.googleusercontent.com') || !client.client_secret || !client.redirect_uris?.includes(redirect)) throw Error('Bitte einen Google-Webclient mit dieser Weiterleitungs-URI importieren: '+redirect);
      const credentials={client_id:client.client_id,client_secret:client.client_secret};
      const active=await setting(db,'client');
      if (!active) await put(db,'client',credentials);
      else {
        if (active.client_id===client.client_id && active.client_secret===client.client_secret) throw Error('Diese Zugangsdaten sind bereits aktiv. Für den Wechsel bitte die JSON-Datei des neuen Clients auswählen.');
        const pending=await setting(db,'oauthMigration');
        if (pending?.client.client_id!==client.client_id || pending.client.client_secret!==client.client_secret)
          await put(db,'oauthMigration',{id:random(),client:credentials});
      }
    } else if(path==='/api/migration/activate') {
      if (typeof input.id!=='string') throw Error('Bitte den Wechsel neu öffnen.');
      await activateMigration(db,input.id);
      await check(db);
    } else if(['/api/connect','/api/mail/connect','/api/migration/calendar','/api/migration/mail'].includes(path)) {
      const migrating=path.startsWith('/api/migration/');
      const mailGrant=path==='/api/mail/connect' || path==='/api/migration/mail';
      const pending=migrating?await setting(db,'oauthMigration'):null;
      if (migrating && (!pending || pending.id!==input.id)) throw Error('Bitte die Einstellungen neu laden.');
      const client=migrating?pending.client:await setting(db,'client');
      if(!client) throw Error('Bitte zuerst den Google-Webclient importieren.');
      const id=(migrating?'switch-'+pending.id+'-':'')+(mailGrant?'mail-':'')+random()+(deviceToken?'-native':input.ios===true?'-ios':''), verifier=random()+random();
      const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(verifier)));
      const challenge=btoa(String.fromCharCode(...hash)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
      await db.batch([db.prepare('DELETE FROM oauth_states WHERE expires<=?').bind(Date.now()),db.prepare('INSERT INTO oauth_states VALUES(?,?,?,?)').bind(id,user,verifier,Date.now()+600000)]);
      return json({url:'https://accounts.google.com/o/oauth2/v2/auth?'+new URLSearchParams({client_id:client.client_id,redirect_uri:redirect,response_type:'code',scope:mailGrant?'openid email '+gmailScope:scope,access_type:'offline',prompt:'consent',state:id,code_challenge:challenge,code_challenge_method:'S256',...(calendarAccount()?{login_hint:calendarAccount()}:{})})});
    } else if(path==='/api/calendar/check') {
      await check(db);
    } else if(path==='/api/vehicles') {
      await saveVehicle(db,input);
    } else if(path==='/api/vehicles/qr-key') {
      // Neuer Schlüssel: die bisherige Meldekarte des Fahrzeugs gilt sofort nicht mehr.
      await rotateVehicleKey(db,typeof input.id==='string'?input.id:'');
    } else if(path==='/api/vehicles/delete') {
      if (typeof input.id !== 'string' || !input.id || input.id.length>100) throw Error('Ungültiges Fahrzeug.');
      const trailer=await db.prepare('SELECT 1 FROM trailers WHERE id=?').bind(input.id).first();
      const table=trailer?'trailers':'vehicles';
      const deleted=await db.prepare(`DELETE FROM ${table} WHERE id=? AND NOT EXISTS(SELECT 1 FROM workshop_visits WHERE vehicle_id=${table}.id AND status IN ('Geplant','In der Werkstatt'))`).bind(input.id).run();
      if (!deleted.meta.changes) throw Error('Fahrzeug fehlt oder hat noch einen offenen Werkstatttermin.');
    } else if(submit) {
      const receipt=await submitRequest(db,input);
      await flush();
      return receipt;
    } else if(/^\/api\/requests\/[a-f0-9]{32}$/.test(path)) {
      await update(db,path.split('/').pop(),input);
      await flush();
    } else return json({error:'Nicht gefunden.'},404);
    return await state();
  } catch(error) {
    const message = /D1_ERROR|SQLITE/i.test(error.message) ? 'Die Daten konnten gerade nicht verarbeitet werden.' : error.message;
    return json({error:message},400);
  }
}
// Bisherige Fachlogik einer Organisation: Demo-Weiche, Anfrage, Änderungsprotokoll.
async function handleOrganisation(request,env,ctx) {
  // App-Sitzungen des Apple-Prüfzugangs sehen nur die Demo-Datenbank.
  if (await demoRequest(request,env).catch(()=>false)) env=demoEnv(env);
  const audit={};
  const response=await handleRequest(request,env,ctx,audit);
  if (audit.entry && response.status<300) {
    const task=recordChange(audit.db,audit.entry,audit.actor).catch(()=>console.error('Audit failed'));
    if (ctx?.waitUntil) ctx.waitUntil(task); else await task;
  }
  return response;
}
export default {async fetch(request,env,ctx) {
  // Der Verteiler (platform.mjs) wählt die Organisation und schreibt Pfade auf /<kürzel> um.
  const response=await route(request,env,ctx,handleOrganisation,{login:productPages.login,platform:platformPage});
  return withSecurityHeaders(response,env);
},async scheduled(event,env,ctx) {
  configureOrigin(env);
  ctx.waitUntil(scheduledAll(env,orgEnv=>Promise.all([dispatchPush(orgEnv.DB,orgEnv),
    scheduledMeisterTask(orgEnv.DB,orgEnv,recordChange).catch(()=>console.error('MeisterTask schedule failed'))])));
}};
export {adminAddress,calendarAccount,scope,eventsURL,berlin,encoder,random,headers,json,instant,booking,bookingDetails,setting,put,google,exchange,access,eventAPI,verifyCalendar,activateMigration,check,googleEventsForPeriod,googleEventsBetween,calendarText,escapePattern,calendarVehiclePattern,matchingGoogleEvent,checkGoogleCollision,assignedName,suggestions,suggestionBatch,availableOptions,sync,occupied,reservedVehicle,reservedTow,occupiedByVehicle,periodLabel,conflictLabel,conflictQuery,reconcileDeletedEvents,editHold,update,saveBookingRow,directBooking,digest,bookingWindow,checkWindow,grantFor,editableKeys,publicFields,editableStatus,propose,deleteRequest,deleteRequestGroup,submitRequest,requestStatus,iosAdminSections,iosAdminPage};
