import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
import {testDatabase} from './sqlite-db.mjs';

test('Direct booking uses admin permissions, actual availability and one approved calendar booking',async t=>{
  const DB=testDatabase(t),origin='https://test.invalid',email='admin@test.invalid';
  const env={DB,FUHRPARK_ADMIN_EMAIL:email};
  DB.prepare('INSERT INTO settings(name,value) VALUES(?,?)').bind('tokens',JSON.stringify({access_token:'test',expiresAt:Date.now()+600000})).run();
  const events=[];
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    if(options.method==='PATCH')return Response.json({}, {status:404});
    if(options.method==='POST'){events.push(JSON.parse(options.body));return Response.json({htmlLink:'calendar.test'})}
    return Response.json({items:events});
  });
  async function call(path,body,admin=true) {
    const headers=admin?{'oai-authenticated-user-id':'test','oai-authenticated-user-email':email}:{};
    if(body)Object.assign(headers,{Origin:origin,'Content-Type':'application/json','X-CSRF-Token':'same-origin'});
    return worker.fetch(new Request(origin+path,{method:body?'POST':'GET',headers,body:body && JSON.stringify(body)}),env);
  }
  for(const path of ['/','/status'])assert.doesNotMatch(await (await call(path)).text(),/Zur Anfragenliste|href="\/verwaltung#anfragen"/);
  assert.match(await (await call('/verwaltung')).text(),/class="new-request" href="\/verwaltung\/buchen"/);
  assert.equal((await call('/verwaltung/buchen',null,false)).status,302);
  assert.match(await (await call('/verwaltung/buchen')).text(),/Verbindlich buchen/);
  const draft={type:'RTW',start:'2026-12-05T00:00',end:'2026-12-07T00:00',allDay:true};
  const get=body=>call('/api/direct-booking/options',body);
  const save=body=>call('/api/direct-booking',body);
  for(const path of ['/api/direct-booking','/api/direct-booking/options'])assert.equal((await call(path,draft,false)).status,403);
  const options=await (await get(draft)).json(),free=options.find(v=>!v.reason);
  assert.ok(free);
  const input={...draft,name:'Test',purpose:'Dienst',vehicleId:free.id,requestKey:'a'.repeat(32)};
  DB.prepare('UPDATE vehicles SET workshop=1 WHERE id=?').bind(free.id).run();
  assert.ok((await (await get(draft)).json()).find(v=>v.id===free.id).reason);
  assert.equal((await save(input)).status,400);
  assert.equal(DB.prepare('SELECT count(*) AS n FROM requests').first().n,0);
  DB.prepare('UPDATE vehicles SET workshop=0 WHERE id=?').bind(free.id).run();
  const booked=await (await save(input)).json();
  assert.equal(booked.syncState,'synced',booked.error);
  assert.equal(JSON.parse(DB.prepare('SELECT data FROM requests').first().data).status,'Freigegeben');
  assert.deepEqual(events[0].end,{date:'2026-12-07'});
  assert.equal((await (await save(input)).json()).id,booked.id);
  assert.equal((await save({...input,requestKey:'c'.repeat(32)})).status,400);
  assert.equal(events.length,1);
  assert.equal(DB.prepare('SELECT count(*) AS n FROM requests').first().n,1);
});
