import {calendarDisplay,calendarList,readSources,targetOptions} from './calendar-service.mjs';
import {defectBlock,materialBlock,vehicleReady} from './defects.mjs';
import {page} from './generated/pages.mjs';
import {access,assignedName,eventAPI,google,instant,matchingGoogleEvent,random,setting} from './worker.mjs';
import {shiftVisitDay} from './workshop.mjs';
const vehicleTypes = ['KTW', 'RTW', 'MTW', 'ELW', 'GW', 'Kommandowagen', 'Anhänger'];

async function fleet(db, includeInspection = false) {
  const columns = includeInspection ? 'id, name, type, license_plate AS licensePlate, workshop, inspection_date AS inspectionDate, tow_ids AS towIds, '+defectBlock+' AS defectBlocked, '+materialBlock+' AS materialBlocked' : 'id, name, type';
  const where = includeInspection ? '' : ' WHERE '+vehicleReady+" AND NOT EXISTS(SELECT 1 FROM workshop_visits WHERE vehicle_id=vehicles.id AND status='In der Werkstatt')";
  const {results} = await db.prepare('SELECT ' + columns + ' FROM fleet_assets AS vehicles' + where + ' ORDER BY name COLLATE NOCASE').all();
  return includeInspection?results.map(v=>({...v,towIds:JSON.parse(v.towIds || '[]')})):results;
}

async function vehicleFor(db, id, existing) {
  if (typeof id !== 'string' || !id || id.length > 100) throw Error('Bitte ein Fahrzeug auswählen.');
  const vehicle = await db.prepare('SELECT id,name FROM fleet_assets AS vehicles WHERE id=?').bind(id).first();
  if (vehicle) return vehicle;
  if (existing && id === (existing.vehicleId || existing.vehicle)) return {id, name: existing.vehicle};
  throw Error('Dieses Fahrzeug steht nicht zur Auswahl.');
}

async function saveVehicle(db, input) {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const {id, type, inspectionDate} = input;
  if (input.licensePlate !== undefined && (typeof input.licensePlate !== 'string' || input.licensePlate.trim().length > 32))
    throw Error('Bitte ein Kennzeichen mit höchstens 32 Zeichen eingeben.');
  const plate = input.licensePlate?.trim() ?? null;
  if (!name || name.length > 100 || !vehicleTypes.includes(type)) throw Error('Bitte Name und Fahrzeugtyp angeben.');
  if (inspectionDate !== '' && !validDate(inspectionDate)) throw Error('Bitte ein gültiges TÜV-Datum angeben.');
  if (id !== undefined && (typeof id !== 'string' || !id || id.length > 100)) throw Error('Ungültiges Fahrzeug.');
  const duplicate = await db.prepare('SELECT id FROM fleet_assets AS vehicles WHERE name=? COLLATE NOCASE AND id!=?').bind(name,id ?? '').first();
  if (duplicate) throw Error('Ein Fahrzeug mit diesem Namen ist bereits hinterlegt.');
  if (input.workshop !== undefined && !['0','1'].includes(input.workshop)) throw Error('Ungültiger Fahrzeugstatus.');
  const assetId=id ?? random();
  const trailer=type==='Anhänger';
  const existing=id && await db.prepare('SELECT type FROM fleet_assets WHERE id=?').bind(id).first();
  if (id && (!existing || (existing.type==='Anhänger')!==trailer)) throw Error('Motorfahrzeuge und Anhänger bitte getrennt anlegen.');
  const table=trailer?'trailers':'vehicles';
  let towIds=null;
  if (trailer && input.towIds!==undefined) {
    if (!Array.isArray(input.towIds) || input.towIds.some(x=>typeof x!=='string')) throw Error('Ungültige Zugfahrzeuge.');
    const ids=[...new Set(input.towIds)];
    const {results}=await db.prepare("SELECT id FROM vehicles WHERE id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(ids)).all();
    if (ids.length!==results.length) throw Error('Ein Zugfahrzeug existiert nicht mehr.');
    towIds=JSON.stringify(ids);
  }
  const property=trailer?'tow_ids':'type';
  const sql=id?`UPDATE ${table} SET name=?,license_plate=coalesce(?,license_plate),inspection_date=?,
      workshop=coalesce(?,workshop),${property}=coalesce(?,${property}) WHERE id=?`:
    `INSERT INTO ${table}(name,license_plate,inspection_date,workshop,${property},id)
      VALUES(?,coalesce(?,''),?,coalesce(?,0),${trailer?"coalesce(?,'[]')":"?"},?)`;
  const result=await db.prepare(sql).bind(name,plate,inspectionDate || null,input.workshop ?? null,trailer?towIds:type,assetId).run();
  if (!result.meta.changes) throw Error('Fahrzeug nicht gefunden.');
}

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value+'T00:00:00Z');
  return Number.isFinite(+date) && date.toISOString().slice(0,10) === value;
}

async function calendarMonth(db, month, week=null, useDisplay=false) {
  const start = week || month+'-01';
  if (!validDate(start) || start < '1900-01-01' || start > '9998-12-31') throw Error('Bitte einen gültigen Monat auswählen.');
  const next = new Date(start+'T00:00:00Z');
  next.setUTCMonth(next.getUTCMonth()+1);
  const end = week?shiftVisitDay(start,7):next.toISOString().slice(0,10);
  const {results} = await db.prepare(`SELECT data FROM requests
    WHERE json_extract(data,'$.status')='Freigegeben'
      AND json_extract(data,'$.start')<? AND json_extract(data,'$.end')>?
    ORDER BY json_extract(data,'$.start')`).bind(end+'T00:00',start+'T00:00').all();
  const reservations = results.map(({data})=>{
    const row = JSON.parse(data);
    return {id:row.id, googleEventId:row.googleEventId, calendarTarget:row.calendarTarget, title:assignedName(row)+' · '+row.purpose,
      start:row.allDay?row.start.slice(0,10):row.start, end:row.allDay?row.end.slice(0,10):row.end, location:row.location, syncState:row.syncState};
  });
  const assets=week?(await db.prepare('SELECT id,name FROM fleet_assets').all()).results:[];
  const connected=Boolean(await setting(db,'tokens'));
  const sources=await calendarList(db,'calendarSources');
  const display=useDisplay?await calendarDisplay(db,sources,connected):null;
  const visible=display && new Set(display.filter(s=>s.available && s.visible).map(s=>s.id));
  const showFleet=!visible || visible.has('fleet');
  const external=await readSources(db,instant(start+'T00:00'),instant(end+'T00:00'),false,
    visible?sources.filter(s=>visible.has(s.id)):sources);
  const entries=(await calendarList(db,'calendarNotes')).filter(e=>e.start<end+'T00:00' && e.end>start+'T00:00');
  const localRows=rows=>showFleet?rows.filter(r=>!useDisplay || r.calendarTarget!=='google'):[];
  const result={reservations:localRows(reservations),entries:localRows(entries).filter(e=>!e.deletePending),externalEvents:external.events,sourceWarnings:external.warnings,events:[],googleError:''};
  if(display){
    result.displaySources=display;
    result.targetOptions=await targetOptions(db);
    result.managedEntries=entries.filter(e=>e.syncState==='pending' || (showFleet && e.calendarTarget!=='google') || (visible.has('google') && ['both','google'].includes(e.calendarTarget)));
  }
  if(!connected || (visible && !visible.has('google')))return result;
  try {
    const token = await access(db);
    const query = new URLSearchParams({
      timeMin:instant(start+'T00:00'), timeMax:instant(end+'T00:00'),
      singleEvents:'true', orderBy:'startTime', timeZone:'Europe/Berlin', maxResults:'250',
      fields:week?'nextPageToken,items(id,summary,description,status,transparency,start,end,location,extendedProperties(private))':'nextPageToken,items(id,summary,start,end,location,extendedProperties(private(fuhrparkRequest,fuhrparkWorkshop,fuhrparkTarget,fuhrparkEntry)))'
    });
    const byRequest = new Map(reservations.map(row=>[row.id,row]));
    const byEvent = new Map(reservations.filter(row=>row.googleEventId).map(row=>[row.googleEventId,row]));
    do {
      const page = await eventAPI(token,'?'+query);
      for (const event of page.items || []) {
        const tags=event.extendedProperties?.private;
        if(showFleet && tags?.fuhrparkWorkshop && (!useDisplay || tags.fuhrparkTarget!=='google'))continue;
        if(tags?.fuhrparkEntry && result.entries.some(e=>e.id===tags.fuhrparkEntry))continue;
        const reservation = byRequest.get(event.extendedProperties?.private?.fuhrparkRequest) || byEvent.get(event.id);
        const start = event.start?.dateTime || event.start?.date;
        const end = event.end?.dateTime || event.end?.date;
        if (!start || !end) continue;
        const item = {title:event.summary || 'Google-Kalendertermin', start, end, location:event.location || ''};
        if (week && !reservation) item.assetIds=assets.filter(v=>matchingGoogleEvent([event],{vehicle:v.name,vehicleId:v.id})).map(v=>v.id);
        if (showFleet && reservation && (!useDisplay || reservation.calendarTarget!=='google')) reservation.google = item;
        else result.events.push(item);
      }
      if (!page.nextPageToken) break;
      query.set('pageToken',page.nextPageToken);
    } while (true);
  } catch (error) {
    result.googleError = error.message;
  }
  return result;
}
export {vehicleTypes,fleet,vehicleFor,saveVehicle,validDate,calendarMonth};
