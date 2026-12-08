import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
import {testDatabase} from './sqlite-db.mjs';

test('local calendar, private subscription, external occupancy and independent reservations',async t=>{
  const DB=testDatabase(t),origin='https://fleet.invalid',admin='fleet@test.invalid';
  const env={DB,FUHRPARK_ADMIN_EMAIL:admin};
  async function req(path,body,auth=true){
    const headers=auth?{'oai-authenticated-user-id':'administrator','oai-authenticated-user-email':admin}:{};
    if(body)Object.assign(headers,{Origin:origin,'Content-Type':'application/json','X-CSRF-Token':'same-origin'});
    return worker.fetch(new Request(origin+path,{headers,method:body?'POST':'GET',body:body?JSON.stringify(body):undefined}),env);
  }
  async function ok(path,body){const r=await req(path,body),v=await r.json();assert.equal(r.status,200,v.error);return v}
  const car='AK Wü 41/71/70',period={start:'2026-12-05T10:00',end:'2026-12-05T11:00'};
  const note=await ok('/api/calendar/entries',{...period,title:'Ausbildung',allDay:false});
  assert.equal((await req('/api/calendar/settings',null,false)).status,403);
  let failed=false,googleItems=[];
  const ics=['BEGIN:VCALENDAR','VERSION:2.0','BEGIN:VEVENT','UID:weekly','DTSTART;TZID=Europe/Berlin:20261128T100000','DTEND;TZID=Europe/Berlin:20261128T110000','RRULE:FREQ=WEEKLY;COUNT=4','EXDATE;TZID=Europe/Berlin:20261212T100000','SUMMARY:Dienst','END:VEVENT','BEGIN:VEVENT','UID:weekly','RECURRENCE-ID;TZID=Europe/Berlin:20261128T100000','STATUS:CANCELLED','END:VEVENT','END:VCALENDAR'].join('\r\n');
  t.mock.method(globalThis,'fetch',async url=>{
    if(String(url).includes('googleapis.com/calendar/'))return Response.json({items:googleItems});
    assert.equal(String(url),'https://calendar.google.com/calendar/ical/example/basic.ics');return new Response(failed?'offline':ics,{status:failed?503:200});
  });
  assert.equal((await req('/api/calendar/sources',{name:'X',url:'http://localhost/internal'})).status,400);
  const input={name:'Dienstplan',url:'https://calendar.google.com/calendar/ical/example/basic.ics',color:'#223344'};
  const src=await ok('/api/calendar/sources',input);
  let month=await ok('/api/calendar?month=2026-12');
  assert.equal(month.googleError,'');assert.equal(month.entries[0].id,note.id);
  assert.deepEqual(month.externalEvents.map(e=>e.start),['2026-12-05T09:00:00.000Z','2026-12-19T09:00:00.000Z']);
  const check=async dates=>(await ok('/api/direct-booking/options',{...dates,type:'RTW'})).find(e=>e.id===car).reason;
  assert.equal(await check(period),'');
  const assigned=await ok('/api/calendar/sources',{...input,...src,url:'',vehicleId:car});
  const view=()=>ok('/api/calendar?month=2026-12&view=display');
  const toggle=(sourceId,visible)=>ok('/api/calendar/display',{sourceId,visible});
  assert.equal((await view()).displaySources.find(s=>s.id==='google').available,false);
  await toggle(src.id,false);
  assert.equal((await view()).externalEvents.length,0);
  assert.equal((await ok('/api/calendar/settings')).displaySources.find(s=>s.id===src.id).visible,false);
  assert.match(await check(period),/Dienstplan/);
  assert.equal((await req('/api/calendar/display',{sourceId:'missing',visible:true})).status,400);
  assert.equal((await req('/api/calendar/display',{sourceId:'fleet',visible:false},false)).status,403);
  const booking={...period,type:'RTW',vehicleId:car,requestKey:'6'.repeat(32),purpose:'Sanitätsdienst',name:'Privatkontakt',notes:'Privater Vermerk'};
  assert.equal((await req('/api/direct-booking',booking)).status,400);
  assert.equal(await check({start:period.end,end:'2026-12-05T12:00'}),'');
  failed=true;assert.match(await check(period),/nicht vollständig/);
  month=await ok('/api/calendar?month=2026-12');assert.equal(month.sourceWarnings[0].source,'Dienstplan');
  await ok('/api/calendar/sources',{...assigned,action:'delete'});
  const receipt=await ok('/api/direct-booking',booking);assert.equal(receipt.syncState,'local');
  const grant=await ok('/api/calendar/links',{vehicleId:car,name:'RTW-Abo'}),path=new URL(grant.url).pathname;
  const feed=await req(path,null,false);assert.equal(feed.status,200);assert.match(feed.headers.get('Content-Type'),/text\/calendar/);
  const text=await feed.text();assert.match(text,/BEGIN:VEVENT/);assert.match(text,/20261205T090000Z/);assert.match(text,/Sanitätsdienst/);assert.doesNotMatch(text,/Privatkontakt|Privater Vermerk|Ausbildung/);
  const settings=await ok('/api/calendar/settings');assert.ok(!('hash' in settings.links[0]));
  await ok('/api/calendar/links',{id:grant.id,version:grant.version,action:'delete'});
  assert.equal((await req(path,null,false)).status,404);
  DB.prepare('INSERT INTO settings (name,value) VALUES (?,?)').bind('tokens',JSON.stringify({access_token:'fixture',expiresAt:Date.now()+600000})).run();
  const reserved=(await view()).reservations[0];
  const base={start:{dateTime:'2026-12-05T10:00:00+01:00'},end:{dateTime:'2026-12-05T11:00:00+01:00'}};
  googleItems=[{...base,id:'a',summary:'Google-Kopie',extendedProperties:{private:{fuhrparkRequest:reserved.id}}},
    {...base,id:'b',summary:'Werkstattkopie',extendedProperties:{private:{fuhrparkWorkshop:'appointment'}}},
    {...base,id:'c',summary:'Google-Original'}];
  assert.deepEqual((await view()).events.map(e=>e.title),['Google-Original']);
  await toggle('fleet',false);
  let display=await view();
  assert.equal(display.reservations.length+display.entries.length,0);
  assert.deepEqual(display.events.map(e=>e.title),['Google-Kopie','Werkstattkopie','Google-Original']);
  await toggle('google',false);
  assert.equal((await view()).events.length,0);
  await toggle('fleet',true);
  display=await view();
  assert.deepEqual(display.reservations.map(r=>r.id),[reserved.id]);
  assert.equal(display.entries[0].id,note.id);
  assert.equal(display.events.length,0);
  assert.equal((await ok('/api/calendar?week=2026-12-05')).events.length,1);
  const changed=await ok('/api/calendar/entries',{...note,...period,title:'Neuer Titel'});
  assert.equal((await req('/api/calendar/entries',{...note,action:'delete'})).status,400);
  await ok('/api/calendar/entries',{...changed,action:'delete'});
});
