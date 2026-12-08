import {defectText} from './defects.mjs';
import {fleet} from './fleet.mjs';
import ICAL from './vendor/ical/ical.js';
import {access,assignedName,booking,calendar,check,digest,encoder,eventAPI,google,googleEventsBetween,headers,instant,random,setting} from './worker.mjs';
import {workshopVisits} from './workshop.mjs';
// Configuration lives in existing settings rows. Conditional writes also protect edits from two devices.
async function calendarList(db,key) {
  const value=await setting(db,key);
  return Array.isArray(value)?value:[];
}
async function changeCalendarList(db,key,apply) {
  for(let attempt=0;attempt<4;attempt++){
    const stored=await db.prepare('SELECT value FROM settings WHERE name=?').bind(key).first();
    const rows=stored?JSON.parse(stored.value):[];
    const next=JSON.stringify(apply(rows));
    const saved=stored?await db.prepare('UPDATE settings SET value=? WHERE name=? AND value=?').bind(next,key,stored.value).run()
      :await db.prepare('INSERT OR IGNORE INTO settings(name,value) VALUES(?,?)').bind(key,next).run();
    if(saved.meta.changes)return;
  }
  throw Error('Kalender wurde parallel geändert. Bitte neu laden.');
}
async function calendarDisplay(db,sources,connected) {
  const hidden=await calendarList(db,'calendarHiddenSources');
  const choices=[
    {id:'fleet',name:'Eigener Fuhrparkkalender',available:true},
    {id:'google',name:'Google Kalender',available:connected},
    ...sources.map(s=>({id:s.id,name:s.name,available:true}))
  ];
  return choices.map(choice=>({...choice,visible:!hidden.includes(choice.id)}));
}
async function setCalendarVisibility(db,input) {
  const {sourceId,visible}=input;
  const sources=await calendarList(db,'calendarSources');
  if(typeof visible!=='boolean' || !['fleet','google',...sources.map(s=>s.id)].includes(sourceId))throw Error('Ungültige Kalenderauswahl.');
  await changeCalendarList(db,'calendarHiddenSources',rows=>{
    const others=rows.filter(id=>id!==sourceId);
    return visible?others:[...others,sourceId];
  });
  return {sourceId,visible};
}
const calendarKinds=['booking','workshop','entry'];
const calendarTargets=['fleet','google','both'];
async function targetOptions(db){
  const [values,tokens,check]=await Promise.all([calendarList(db,'calendarTargets'),setting(db,'tokens'),setting(db,'check')]);
  const defaults={booking:tokens?'both':'fleet',workshop:tokens?'both':'fleet',entry:'fleet'};
  for(const {kind,target} of values)if(calendarKinds.includes(kind) && calendarTargets.includes(target))defaults[kind]=target;
  return {defaults,googleWritable:Boolean(tokens && check?.status==='ok')};
}
async function setTarget(db,{kind,target}){
  if(!calendarKinds.includes(kind) || !calendarTargets.includes(target))throw Error('Ungültiger Zielkalender.');
  if(target!=='fleet' && !(await targetOptions(db)).googleWritable)throw Error('Bitte zuerst die Google-Verbindung auf Schreibzugriff prüfen.');
  await changeCalendarList(db,'calendarTargets',rows=>[...rows.filter(r=>r.kind!==kind),{kind,target}]);
  return targetOptions(db);
}
async function calendarSettings(db) {
  const [sources,links]=await Promise.all([calendarList(db,'calendarSources'),calendarList(db,'calendarLinks')]);
  return {targetOptions:await targetOptions(db),displaySources:await calendarDisplay(db,sources,Boolean(await setting(db,'tokens'))),sources:sources.map(({url,...info})=>info),links:links.map(({hash,...info})=>info)};
}
function removeCalendarItem(rows,id) {
  if(!rows.some(r=>r.id===id))throw Error('Eintrag nicht mehr vorhanden.');
  return rows.filter(r=>r.id!==id);
}
function calendarSourceURL(input) {
  let url;
  try {url=new URL(String(input).replace(/^webcal:/i,'https:'))} catch {throw Error('Bitte einen gültigen ICS-Abonnementlink eingeben.')}
  const host=url.hostname;
  const allowed=['calendar.google.com','outlook.live.com','outlook.office.com','outlook.office365.com','outlook.office365.de','caldav.icloud.com'].includes(host) || /^p\d+-caldav\.icloud\.com$/.test(host);
  if(!allowed || url.protocol!=='https:' || url.username || url.password || url.port || url.href.length>3000)throw Error('Bitte einen HTTPS-Kalenderlink von Google Kalender, Outlook oder iCloud verwenden.');
  return url.href;
}
async function downloadCalendar(url) {
  const response=await fetch(calendarSourceURL(url),{redirect:'manual',headers:{Accept:'text/calendar'},signal:AbortSignal.timeout(7000),cf:{cacheTtl:300,cacheEverything:true}});
  if(response.status!==200 || !response.body)throw Error('Kalenderquelle nicht erreichbar.');
  const reader=response.body.getReader(), decoder=new TextDecoder();
  let total=0,text='';
  try {
    for(;;){
      const {value,done}=await reader.read();if(done)break;
      total+=value.byteLength;
      if(total>900000){await reader.cancel();throw Error('Kalenderquelle zu groß.')}
      text+=decoder.decode(value,{stream:true});
    }
  } finally {reader.releaseLock()}
  text+=decoder.decode();
  if(!/^BEGIN:VCALENDAR\s*$/im.test(text))throw Error('Der Link liefert keinen iCalendar-Kalender.');
  return text;
}
const calendarZoneFormats=new Map();
function calendarTimeValue(time,zone='Europe/Berlin') {
  if(time.isDate)return time.toString();
  if(time.zone.tzid!=='floating')return new Date(time.toUnixTime()*1000).toISOString();
  // Some providers use IANA TZIDs without including a VTIMEZONE.
  const base=Date.UTC(time.year,time.month-1,time.day,time.hour,time.minute,time.second);
  if(calendarZoneFormats.size>=40)calendarZoneFormats.clear();
  if(!calendarZoneFormats.has(zone))calendarZoneFormats.set(zone,new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}));
  const fmt=calendarZoneFormats.get(zone);
  let ms=base;
  for(let i=0;i<3;i++){
    const delta=base-Date.parse(fmt.format(new Date(ms)).replace(' ','T')+'Z');
    if(!delta)return new Date(ms).toISOString();
    ms+=delta;
  }
  throw Error('Unbekannte Kalender-Ortszeit.');
}
function calendarMillis(value){return Date.parse(value.length===10?instant(value+'T00:00'):value)}
function parseCalendarEvents(text,source,from,to) {
  const root=new ICAL.Component(ICAL.parse(text));
  if(root.name!=='vcalendar')throw Error('Ungültiger Kalender.');
  const output=new Map(),components=root.getAllSubcomponents('vevent');
  const begin=Date.parse(from),until=Date.parse(to);
  let steps=0;
  const overrides=new Map();
  for(const c of components)if(c.hasProperty('recurrence-id')){
    const uid=c.getFirstPropertyValue('uid');
    if(!overrides.has(uid))overrides.set(uid,[]);
    // Providers may send a cancelled recurrence with only UID and RECURRENCE-ID.
    if(!c.hasProperty('dtstart') && String(c.getFirstPropertyValue('status')).toUpperCase()==='CANCELLED'){
      c.addPropertyWithValue('dtstart',c.getFirstPropertyValue('recurrence-id'));
    }
    overrides.get(uid).push(c);
  }
  function add(component,start,end,uid){
    if(String(component.getFirstPropertyValue('status')).toUpperCase()==='CANCELLED')return;
    const zone=component.getFirstProperty('dtstart')?.getParameter('tzid') || 'Europe/Berlin';
    const a=calendarTimeValue(start,zone),b=calendarTimeValue(end,component.getFirstProperty('dtend')?.getParameter('tzid') || zone);
    if(calendarMillis(a)>=until || calendarMillis(b)<=begin)return;
    const busy=String(component.getFirstPropertyValue('transp')).toUpperCase()!=='TRANSPARENT' && calendarMillis(b)>calendarMillis(a);
    output.set(uid+'|'+a,{id:source.id+'/'+uid+'/'+a,sourceId:source.id,source:source.name,color:source.color,title:String(component.getFirstPropertyValue('summary') || 'Kalendertermin').slice(0,250),
      start:a,end:b,location:String(component.getFirstPropertyValue('location') || '').slice(0,200),assetIds:source.vehicleId?[source.vehicleId]:[],blocks:Boolean(source.vehicleId && busy)});
  }
  for(const c of components){
    if(String(c.getFirstPropertyValue('status')).toUpperCase()==='CANCELLED')continue;
    const uid=c.getFirstPropertyValue('uid');
    const event=new ICAL.Event(c,{exceptions:c.hasProperty('recurrence-id')?[]:(overrides.get(uid) || [])});
    if(!event.isRecurring() || c.hasProperty('recurrence-id')){add(c,event.startDate,event.endDate,uid);continue}
    const rules=c.getAllProperties('rrule').map(p=>p.getFirstValue());
    if(rules.some(rule=>['SECONDLY','MINUTELY'].includes(rule.freq)))throw Error('Zu viele Serientermine.');
    const iter=event.iterator();let occurrence;
    while((occurrence=iter.next())){
      if(++steps>25000)throw Error('Serienkalender zu groß.');
      if(calendarMillis(calendarTimeValue(occurrence,c.getFirstProperty('dtstart')?.getParameter('tzid') || 'Europe/Berlin'))>=until)break;
      const item=event.getOccurrenceDetails(occurrence);
      add(item.item.component,item.startDate,item.endDate,uid);
    }
  }
  return [...output.values()];
}
async function readSources(db,from,to,blockingOnly=false,selectedSources=null) {
  const sources=(selectedSources ?? await calendarList(db,'calendarSources')).filter(s=>!blockingOnly || s.vehicleId);
  const results=await Promise.all(sources.map(async source=>{
    try{return {events:parseCalendarEvents(await downloadCalendar(source.url),source,from,to)}}
    catch{return {warning:{source:source.name,sourceId:source.id,vehicleId:source.vehicleId,message:'Kalender konnte nicht vollständig geprüft werden.'}}}
  }));
  return {events:results.flatMap(r=>r.events || []),warnings:results.flatMap(r=>r.warning?[r.warning]:[])};
}
async function bookingCalendarEvents(db,from,to) {
  const [google,external]=await Promise.all([googleEventsBetween(db,from,to),readSources(db,from,to,true)]);
  const time=s=>s.length===10?{date:s}:{dateTime:s};
  const events=external.events.filter(e=>e.blocks).map(e=>({id:e.id,summary:e.title,calendarSource:e.source,assignedAsset:e.assetIds[0],start:time(e.start),end:time(e.end)}));
  for(const w of external.warnings)events.push({id:w.sourceId+'/unavailable',summary:w.message,calendarSource:w.source,assignedAsset:w.vehicleId,start:time(from),end:time(to)});
  return [...google,...events];
}
function icsEscape(s){return String(s).replaceAll('\\','\\\\').replace(/\r\n|\r|\n/g,'\\n').replaceAll(';','\\;').replaceAll(',','\\,').replace(/[\x00-\x09\x0b-\x1f]/g,'')}
function icsLine(line){
  let bytes=0,result='';
  for(const char of line){const size=encoder.encode(char).length;if(bytes+size>75){result+='\r\n ';bytes=1}result+=char;bytes+=size}
  return result;
}
async function subscriptionFeed(db,key) {
  const hash=await digest(key),grant=(await calendarList(db,'calendarLinks')).find(g=>g.hash===hash);
  if(!grant)return new Response('Kalenderlink ungültig.',{status:404,headers});
  const rows=(await db.prepare("SELECT data FROM requests WHERE json_extract(data,'$.status')='Freigegeben'").all()).results;
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Fuhrpark//Kalender//DE','CALSCALE:GREGORIAN','METHOD:PUBLISH'];
  const stamp=s=>new Date(s).toISOString().replace(/[-:]/g,'').split('.')[0]+'Z';
  const now=stamp(Date.now());
  function add(id,title,a,b,allDay){
    const value=s=>allDay?';VALUE=DATE:'+s.slice(0,10).replaceAll('-',''):':'+stamp(s.endsWith('Z')?s:instant(s));
    lines.push('BEGIN:VEVENT','UID:'+icsEscape(id)+'@fuhrpark','DTSTAMP:'+now,'DTSTART'+value(a),'DTEND'+value(b),'SUMMARY:'+icsEscape(title),'END:VEVENT');
  }
  for(const {data} of rows){const r=JSON.parse(data);
    if(r.calendarTarget==='google')continue;
    if(!grant.vehicleId || [r.vehicleId || r.vehicle,r.towVehicleId].includes(grant.vehicleId))add('booking-'+r.id,assignedName(r)+' · '+r.purpose,r.start,r.end,r.allDay);
  }
  for(const w of await workshopVisits(db)){
    if(w.calendar_target==='google' || w.status==='Abgesagt' || (grant.vehicleId && w.vehicle_id!==grant.vehicleId))continue;
    const range=w.calendarRange;add('visit-'+w.id,w.callsign+' · Werkstatt',range.start,range.end,w.all_day);
  }
  if(!grant.vehicleId)for(const e of await calendarList(db,'calendarNotes'))if(e.calendarTarget!=='google' && !e.deletePending)add('event-'+e.id,e.title,e.start,e.end,e.allDay);
  lines.push('END:VCALENDAR');
  return new Response(lines.map(icsLine).join('\r\n')+'\r\n',{headers:{...headers,'Content-Type':'text/calendar; charset=utf-8','Content-Disposition':'inline; filename="fuhrpark.ics"'}});
}
async function writePlanningEvent(db,note){
  const token=await access(db),key='b'+note.id,path='/'+key;
  if(note.deletePending){
    try{await eventAPI(token,path,'DELETE')}catch(e){if(![404,410].includes(e.status))throw e}
    return;
  }
  const time=s=>note.allDay?{date:s.slice(0,10)}:{dateTime:instant(s),timeZone:'Europe/Berlin'};
  const event={summary:note.title,start:time(note.start),end:time(note.end),transparency:'transparent',
    extendedProperties:{private:{fuhrparkEntry:note.id}}};
  try{await eventAPI(token,path,'PUT',event)}catch(e){
    if(e.status!==404)throw e;
    try{await eventAPI(token,'','POST',{...event,id:key})}catch(insert){
      if(insert.status!==409)throw insert;
      await eventAPI(token,path,'PUT',event);
    }
  }
}
async function changePlanningEntry(db,input){
  const editing=Boolean(input.id),deleting=input.action==='delete',retry=input.action==='retry';
  if(input.requestKey && !/^[a-f0-9]{32}$/.test(input.requestKey))throw Error('Ungültiger Terminschlüssel.');
  const id=input.id || input.requestKey || random(),op=random();
  const options=await targetOptions(db);
  let payload;
  if(!deleting && !retry){
    const {start,end}=input;
    if(instant(start)>=instant(end) || (input.allDay && (!start.endsWith('T00:00') || !end.endsWith('T00:00'))))throw Error('Ungültiger Zeitraum.');
    payload={title:defectText(input.title,160,true),start,end,allDay:input.allDay===true};
  }
  let note,send;
  await changeCalendarList(db,'calendarNotes',rows=>{
    const old=rows.find(r=>r.id===id);
    send=false;
    if(!editing && old){note=old;return rows}
    if(editing && (!old || old.version!==input.version))throw Error('Eintrag wurde geändert. Bitte neu laden.');
    if(old?.lockUntil>Date.now())throw Error('Der Kalenderabgleich läuft noch.');
    if(!old && (deleting || retry || rows.length>=1000))throw Error('Termin kann nicht gespeichert werden.');
    const target=old?(old.calendarTarget || 'fleet'):(input.calendarTarget ?? options.defaults.entry);
    if(!calendarTargets.includes(target))throw Error('Ungültiger Zielkalender.');
    if(!old && target!=='fleet' && !options.googleWritable)throw Error('Bitte die Google-Schreibberechtigung prüfen oder den Fuhrparkkalender wählen.');
    if(old?.deletePending && !retry && !deleting)throw Error('Löschung ausstehend. Bitte Google-Abgleich wiederholen.');
    note={...old,...payload,id,calendarTarget:target,version:(old?.version || 0)+1};
    note.deletePending=deleting || Boolean(old?.deletePending);
    send=target!=='fleet';
    if(send){note.syncState='pending';note.syncError='';note.operation=op;note.lockUntil=Date.now()+90000}
    else note.syncState='local';
    const rest=rows.filter(r=>r.id!==id);
    return note.deletePending && !send?rest:[...rest,note];
  });
  if(send){
    let error='';
    try{await writePlanningEvent(db,note)}catch(e){error=e.message}
    await changeCalendarList(db,'calendarNotes',rows=>{
      if(!rows.some(r=>r.id===id && r.operation===op))throw Error('Termin wurde inzwischen geändert.');
      const rest=rows.filter(r=>r.id!==id);
      note={...note,syncState:error?'pending':'synced',syncError:error};
      delete note.operation;delete note.lockUntil;
      return note.deletePending && !error?rest:[...rest,note];
    });
  }
  return {id,version:note.version,calendarTarget:note.calendarTarget,syncState:note.syncState,syncError:note.syncError || '',deleted:Boolean(note.deletePending && note.syncState!=='pending')};
}
async function calendarChange(db,path,input,origin) {
  if(path==='/api/calendar/entries')return changePlanningEntry(db,input);
  const id=input.id;
  const table={'/api/calendar/sources':'calendarSources','/api/calendar/links':'calendarLinks'}[path];
  if(input.action==='delete'){
    await changeCalendarList(db,table,rows=>{
      if(!rows.some(r=>r.id===id && r.version===input.version))throw Error('Eintrag wurde geändert. Bitte neu laden.');
      return removeCalendarItem(rows,id);
    });
    return {deleted:true};
  }
  const vehicleId=String(input.vehicleId || '');
  if(vehicleId && !await db.prepare('SELECT id FROM fleet_assets WHERE id=?').bind(vehicleId).first())throw Error('Fahrzeug nicht gefunden.');
  const item={id:id || random()};
  let subscriptionURL;
  if(table==='calendarLinks'){
    if(id)throw Error('Bitte einen neuen Link erstellen.');
    const secret=random()+random();
    Object.assign(item,{vehicleId,name:defectText(input.name,80,true),hash:await digest(secret)});
    subscriptionURL=origin+'/kalender/abo/'+secret+'.ics';
  } else if(table==='calendarSources'){
    const old=id?(await calendarList(db,table)).find(s=>s.id===id):null;
    const color=String(input.color || '#526fba');
    if(!/^#[a-f0-9]{6}$/i.test(color))throw Error('Ungültige Kalenderfarbe.');
    Object.assign(item,{vehicleId,name:defectText(input.name,80,true),color,url:calendarSourceURL(input.url || old?.url || '')});
    const now=Date.now();parseCalendarEvents(await downloadCalendar(item.url),item,new Date(now).toISOString(),new Date(now+7*86400000).toISOString());

  }
  await changeCalendarList(db,table,rows=>{
    if(id && !rows.some(r=>r.id===id && r.version===input.version))throw Error('Eintrag wurde geändert. Bitte neu laden.');
    if(!id && rows.length>=(table==='calendarSources'?8:table==='calendarLinks'?100:1000))throw Error('Maximale Anzahl erreicht.');
    item.version=id?input.version+1:1;
    return id?rows.map(r=>r.id===id?item:r):[...rows,item];
  });
  return {id:item.id,version:item.version,...(subscriptionURL?{url:subscriptionURL}:{})};
}
export {calendarList,changeCalendarList,calendarDisplay,setCalendarVisibility,calendarKinds,calendarTargets,targetOptions,setTarget,calendarSettings,removeCalendarItem,calendarSourceURL,downloadCalendar,calendarZoneFormats,calendarTimeValue,calendarMillis,parseCalendarEvents,readSources,bookingCalendarEvents,icsEscape,icsLine,subscriptionFeed,writePlanningEvent,changePlanningEntry,calendarChange};
