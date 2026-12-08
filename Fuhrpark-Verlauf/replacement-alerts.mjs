import {bookingCalendarEvents} from './calendar-service.mjs';
import {fleet} from './fleet.mjs';
import {instant,matchingGoogleEvent,occupied} from './worker.mjs';
import {berlinMinute} from './workshop.mjs';
// Availability is checked for the full booking, even when it extends beyond the alert window.
function alertStamp(value) {
  if(value.length===10)return value+'T00:00';
  return value.length===16?value:berlinMinute(new Date(value));
}
function overlapsSlot(a,b){return a.start<b.end && b.start<a.end}
function workshopLocks(visits){
  return visits.map(v=>({vehicleId:v.vehicle_id,start:v.all_day?(v.dropped || v.start).slice(0,10)+'T00:00':v.dropped || v.start,
    end:v.status==='In der Werkstatt' || !v.finish?'9999-12-31T23:59':v.finish,reason:'Werkstatt · '+v.shop}));
}
async function replacementAlerts(db){
  const now=Date.now(),stop=now+7*86400000;
  const window={start:berlinMinute(new Date(now)),end:berlinMinute(new Date(stop))};
  const fleetRows=await fleet(db,true);
  const visits=(await db.prepare("SELECT * FROM workshop_visits WHERE status IN ('Geplant','In der Werkstatt')").all()).results;
  const locks=workshopLocks(visits);
  const reason=(v,slot)=>v.materialBlocked?'Materialsperre':v.defectBlocked?'Mängelsperre':v.workshop?'Werkstattsperre':locks.find(w=>w.vehicleId===v.id && overlapsSlot(w,slot))?.reason;
  if(!fleetRows.some(v=>reason(v,window)))return {alerts:[]};
  const bookings=(await db.prepare(`SELECT data FROM requests r WHERE ${occupied} OR json_extract(data,'$.status')='Offen'`).all()).results.map(r=>JSON.parse(r.data));
  const holds=(await db.prepare('SELECT vehicle,start,end,request_id FROM edit_holds WHERE expires>?').bind(now).all()).results;
  const byId=new Map(fleetRows.map(v=>[v.id,v]));
  const slots=[],busySlots=[];
  function add(row,ids,reserved=true){
    if(!ids.length)return;
    const slot={...row,ids};
    if(reserved)busySlots.push(slot);
    if(overlapsSlot(slot,window))slots.push(slot);
  }
  for(const r of bookings){
    const main=byId.get(r.vehicleId) || fleetRows.find(v=>v.name===r.vehicle);
    const ids=[...new Set([main?.id,r.towVehicleId].filter(Boolean))];
    add({start:r.start,end:r.end,allDay:r.allDay,title:r.purpose,source:r.status==='Offen'?'Fahrzeuganfrage':'Buchung',requestId:r.id,
      googleId:r.googleEventId || r.eventKey,mainId:main?.id,towId:r.towVehicleId},ids,r.status==='Freigegeben' || r.syncState==='pending');
  }
  for(const h of holds)add({start:h.start,end:h.end,title:'Anfrage in Bearbeitung',source:'Vorläufig reserviert',requestId:h.request_id},[h.vehicle]);
  const seen=new Set();
  function addGoogle(events){
    for(const e of events){
      if(seen.has(e.id))continue;seen.add(e.id);
      const a=e.start?.dateTime || e.start?.date,b=e.end?.dateTime || e.end?.date;
      if(!a || !b)continue;
      const ids=fleetRows.filter(v=>matchingGoogleEvent([e],{vehicle:v.name,vehicleId:v.id})).map(v=>v.id);
      const requestId=e.extendedProperties?.private?.fuhrparkRequest;
      add({start:alertStamp(a),end:alertStamp(b),allDay:a.length===10,title:e.summary || 'Kalenderbelegung',source:e.calendarSource || 'Google Kalender',requestId,googleId:e.id},ids);
    }
  }
  let error='';
  try{addGoogle(await bookingCalendarEvents(db,new Date(now).toISOString(),new Date(stop).toISOString()))}
  catch{error='Google Kalender ist nicht vollständig erreichbar.'}
  const affected=[];
  for(const slot of slots){
    for(const id of slot.ids){
      const car=byId.get(id);
      // The lock and the need must coincide within the next seven days.
      const block=car && reason(car,{start:slot.start>window.start?slot.start:window.start,end:slot.end<window.end?slot.end:window.end});
      if(!block)continue;
      if(affected.some(a=>a.car.id===id && a.slot.start===slot.start && a.slot.end===slot.end &&
        ((slot.requestId && a.slot.requestId===slot.requestId) || (slot.googleId && a.slot.googleId===slot.googleId))))continue;
      affected.push({car,slot,block});
    }
  }
  if(affected.length && !error){
    const from=affected.reduce((a,{slot})=>slot.start<a?slot.start:a,window.start);
    const to=affected.reduce((a,{slot})=>slot.end>a?slot.end:a,window.end);
    try{
      if(from<window.start)addGoogle(await bookingCalendarEvents(db,instant(from),new Date(now).toISOString()));
      if(to>window.end)addGoogle(await bookingCalendarEvents(db,new Date(stop).toISOString(),instant(to)));
    }catch{error='Google Kalender ist nicht für den gesamten Buchungszeitraum erreichbar.'}
  }
  const alerts=affected.sort((a,b)=>a.slot.start.localeCompare(b.slot.start) || a.car.name.localeCompare(b.car.name,'de')).map(({car,slot,block})=>{
    const free=(candidate,companion=false)=>!reason(candidate,slot) && !busySlots.some(s=>{
      if(!s.ids.includes(candidate.id) || !overlapsSlot(s,slot))return false;
      const same=(slot.requestId && slot.requestId===s.requestId) || (slot.googleId && slot.googleId===s.googleId);
      return !(companion && same && slot.towId===candidate.id);
    });
    const main=byId.get(slot.mainId);
    const alternatives=[];
    if(!error)for(const candidate of fleetRows){
      if(candidate.type!==car.type || slot.ids.includes(candidate.id) || !free(candidate))continue;
      if(car.id===slot.towId && main?.type==='Anhänger' && !main.towIds.includes(candidate.id))continue;
      if(candidate.type==='Anhänger'){
        const towing=fleetRows.filter(v=>candidate.towIds.includes(v.id) && free(v,true));
        if(towing.length)alternatives.push(candidate.name+' (mit '+towing.map(v=>v.name).join(' oder ')+')');
      }else alternatives.push(candidate.name);
    }
    return {vehicle:car.name,type:car.type,reason:block,start:slot.start,end:slot.end,source:slot.source,title:slot.title,
      allDay:slot.allDay ?? false,requestId:slot.requestId,alternatives};
  });
  return {alerts,error};
}
export {alertStamp,overlapsSlot,workshopLocks,replacementAlerts};
