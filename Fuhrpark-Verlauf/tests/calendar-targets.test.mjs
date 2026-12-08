import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
import {testDatabase} from './sqlite-db.mjs';

test('calendar destinations control writing, operational occupancy, visibility and idempotent retry',async t=>{
  const DB=testDatabase(t),origin='https://fleet.invalid',admin='fleet@test.invalid';
  async function req(path,body){
    const headers={'oai-authenticated-user-id':'fixture','oai-authenticated-user-email':admin};
    if(body)Object.assign(headers,{Origin:origin,'Content-Type':'application/json','X-CSRF-Token':'same-origin'});
    const response=await worker.fetch(new Request(origin+path,{headers,method:body?'POST':'GET',body:body && JSON.stringify(body)}),{DB,FUHRPARK_ADMIN_EMAIL:admin});
    const result=await response.json();assert.equal(response.status,200,result.error);return result;
  }
  const route='/api/calendar/entries',view=()=>req('/api/calendar?month=2026-12&view=display');
  const target=(kind,target)=>req('/api/calendar/targets',{kind,target});
  const toggle=(sourceId,visible)=>req('/api/calendar/display',{sourceId,visible});
  const dbSetting=(k,v)=>DB.prepare('INSERT INTO settings(name,value) VALUES(?,?)').bind(k,JSON.stringify(v)).run();
  dbSetting('tokens',{access_token:'test',expiresAt:Date.now()+600000});dbSetting('check',{status:'ok'});
  const google=new Map();let offline=false,posts=0;
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    const key=new URL(url).pathname.split('/').pop(),method=options.method;
    if(method==='GET'){
      const params=new URL(url).searchParams;
      const first=Date.parse(params.get('timeMin')),last=Date.parse(params.get('timeMax'));
      const items=[...google.values()].filter(e=>Date.parse(e.start.dateTime || e.start.date)<last && Date.parse(e.end.dateTime || e.end.date)>first);
      return Response.json({items});
    }
    if(offline)return new Response('',{status:503});
    if(method==='DELETE'){google.delete(key);return Response.json({})}
    if(method!=='POST' && !google.has(key))return new Response('',{status:404});
    const details=JSON.parse(options.body),id=method==='POST'?details.id:key;
    if(method==='POST')posts++;
    google.set(id,{...details,id});return Response.json({id});
  });
  const period={start:'2026-12-12T18:00',end:'2026-12-12T20:00',allDay:false};
  const form={...period,title:'Ausbildung',calendarTarget:'fleet'};
  await target('entry','google');
  const own=await req(route,form);
  assert.equal(google.size,0);
  assert.deepEqual((await view()).entries.map(e=>e.id),[own.id]);
  await toggle('fleet',false);assert.equal((await view()).entries.length,0);
  const remote=await req(route,{title:'Fortbildung',allDay:true,start:'2026-12-12T00:00',end:'2026-12-14T00:00'});
  assert.equal(remote.calendarTarget,'google');
  assert.deepEqual(google.get('b'+remote.id).end,{date:'2026-12-14'});
  await toggle('fleet',true);
  assert.deepEqual((await view()).events.map(e=>e.title),['Fortbildung']);
  await target('entry','fleet');
  await req(route,{...form,id:remote.id,version:remote.version,title:'Nachbesprechung'});
  assert.equal(google.get('b'+remote.id).summary,'Nachbesprechung');
  const input={...form,requestKey:'a'.repeat(32),calendarTarget:'both'};
  offline=true;
  const pending=await req(route,input);assert.equal(pending.syncState,'pending');
  offline=false;await req(route,{id:pending.id,version:pending.version,action:'retry'});
  const count=posts;await req(route,input);assert.equal(posts,count);
  assert.deepEqual((await view()).events.map(e=>e.title),['Nachbesprechung']);
  await toggle('fleet',false);assert.equal((await view()).events.length,2);
  const current=(await view()).managedEntries.find(e=>e.id===pending.id);
  await req(route,{id:current.id,version:current.version,action:'delete'});
  assert.equal(google.has('b'+current.id),false);
  await target('booking','google');
  const car='AK Wü 41/71/70';
  const booking=await req('/api/direct-booking',{...period,vehicleId:car,type:'RTW',name:'Test',purpose:'Dienst',requestKey:'c'.repeat(32)});
  assert.equal(booking.calendarTarget,'google');
  await toggle('fleet',true);await toggle('google',false);
  assert.equal((await view()).reservations.length,0);
  assert.ok((await req('/api/direct-booking/options',{...period,type:'RTW'})).find(v=>v.id===car).reason);
  await target('workshop','fleet');
  const workshop={id:'d'.repeat(32),vehicleId:car,shop:'Service',kind:'Kontrolle',start:'2026-12-20',finish:'2026-12-20',allDay:true,defectIds:[]};
  const saved=await req('/api/workshop/save',workshop);
  assert.equal(saved.visits.find(v=>v.id===workshop.id).calendar_target,'fleet');
  assert.equal(google.has('a'+workshop.id),false);
  await target('workshop','google');
  const other={...workshop,id:'e'.repeat(32),start:'2026-12-24',finish:'2026-12-24'};
  const stored=await req('/api/workshop/save',other);
  assert.equal(stored.visits.find(v=>v.id===other.id).calendar_target,'google');
  assert.equal(google.get('a'+other.id).extendedProperties.private.fuhrparkTarget,'google');
  await toggle('google',true);
  assert.ok((await view()).events.some(e=>e.title.includes('Werkstatt')));
});
