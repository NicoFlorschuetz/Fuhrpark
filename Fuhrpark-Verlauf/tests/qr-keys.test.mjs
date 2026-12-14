import test from 'node:test';
import assert from 'node:assert/strict';
import {testDatabase} from './sqlite-db.mjs';
import worker from '../dist/server/index.js';

test('QR-Schlüssel: ohne Anmeldung Check und Auffüllen nur vom Fahrzeug aus',async t=>{
  const DB=testDatabase(t);
  const origin='https://test.invalid',admin='fleet@test.invalid',dispo='dispo@test.invalid',viewer='view@test.invalid';
  let ip=1;
  function call(path,email,body) {
    const headers=email?{'oai-authenticated-user-id':email,'oai-authenticated-user-email':email}:{};
    if(body)Object.assign(headers,{Origin:origin,'X-CSRF-Token':'same-origin','Content-Type':'application/json','CF-Connecting-IP':'198.51.100.'+(ip++)});
    return worker.fetch(new Request(origin+path,{headers,method:body?'POST':'GET',body:body && JSON.stringify(body)}),{DB,FUHRPARK_ADMIN_EMAIL:admin});
  }
  for (const [email,roles] of [[dispo,['dispatch']],[viewer,['viewer']]]) assert.equal((await call('/api/users/save',admin,{email,roles})).status,200);
  const ktw=(await (await call('/api/defect-vehicles')).json()).find(v=>v.type==='KTW');
  const draft=(await (await call('/api/checklists',admin)).json()).templates[0];
  const small={...draft,status:'aktiv',sections:[{title:'Fach 1',items:[{qty:'1x',text:'Decke'},{qty:'2x',text:'Schere'}]}]};
  assert.equal((await call('/api/checklists/save',admin,{template:small,revision:0})).status,200);
  const enc=encodeURIComponent(ktw.id);

  // Meldekarte legt den Schlüssel an; Angemeldete bekommen ihn für „Check öffnen“.
  assert.equal((await call('/verwaltung/meldekarte?fahrzeug='+enc,admin)).status,200);
  const key=JSON.parse((await DB.prepare("SELECT value FROM settings WHERE name='vehicleKeys'").first()).value)[ktw.id];
  assert.match(key,/^[A-Za-z0-9]{16}$/);
  const staffView=await (await call('/api/checklist-vehicle?fahrzeug='+enc,admin)).json();
  assert.equal(staffView.access,'staff');assert.equal(staffView.key,key);
  assert.equal((await (await call('/api/checklist-overview',admin)).json()).due.find(d=>d.vehicleId===ktw.id).key,key);

  const vehicle=await (await call('/api/checklist-vehicle?fahrzeug='+enc)).json();
  assert.equal(vehicle.access,'transition');assert.equal(vehicle.key,undefined);
  const run=(runKey,extra={})=>call('/api/checklist-run',null,{runKey,vehicleId:ktw.id,templateId:draft.id,revision:vehicle.templates[0].revision,
    checker:'Helfer',confirmed:1,problems:[{key:'0.1',kind:'fehlt'}],...extra});
  // Übergangszeit: alte Karten ohne Schlüssel gehen noch.
  assert.equal((await run('a'.repeat(32))).status,201);

  // Nach der Übergangszeit nur noch mit Schlüssel.
  await DB.prepare("UPDATE settings SET value=? WHERE name='qrTransitionUntil'").bind(JSON.stringify(Date.now()-1000)).run();
  assert.equal((await (await call('/api/checklist-vehicle?fahrzeug='+enc)).json()).access,'none');
  const blocked=await run('b'.repeat(32));
  assert.equal(blocked.status,403);assert.match((await blocked.json()).error,/QR-Code am Fahrzeug/);
  assert.equal((await run('b'.repeat(32),{key:'falsch'})).status,403);
  assert.equal((await run('b'.repeat(32),{key})).status,201);
  assert.equal((await (await call('/api/checklist-vehicle?fahrzeug='+enc+'&k='+key)).json()).access,'key');
  // Auffüllen: Schlüssel des Fahrzeugs, zu dem der Check gehört.
  assert.equal((await call('/api/checklist-refill',null,{id:'b'.repeat(32),name:'Tom',keys:['0.1']})).status,403);
  assert.deepEqual(await (await call('/api/checklist-refill',null,{id:'b'.repeat(32),name:'Tom',key,keys:['0.1']})).json(),{open:0});

  // Mängel gehen auch ohne Schlüssel, aber markiert.
  const report=(k,description,extra={})=>call('/api/defect-report',null,{requestKey:k.repeat(32),area:'fleet',vehicleId:ktw.id,description,assessment:'Ja',contact:'',...extra});
  assert.equal((await report('c','Tür klemmt')).status,201);
  assert.equal((await report('d','Licht flackert',{key})).status,201);
  const defects=(await (await call('/api/bootstrap',admin)).json()).defects;
  const offsite=d=>d.history.some(h=>h.kind==='offsite');
  assert.equal(offsite(defects.find(d=>d.description==='Tür klemmt')),true);
  assert.equal(offsite(defects.find(d=>d.description==='Licht flackert')),false);

  // Neuer Schlüssel: Fahrzeugrecht nötig, alte Karte sofort ungültig.
  assert.equal((await call('/api/vehicles/qr-key',viewer,{id:ktw.id})).status,403);
  assert.equal((await call('/api/vehicles/qr-key',dispo,{id:ktw.id})).status,200);
  assert.equal((await (await call('/api/checklist-vehicle?fahrzeug='+enc+'&k='+key)).json()).access,'wrong');
  assert.equal((await run('e'.repeat(32),{key})).status,403);
  const log=((await (await call('/api/audit?area=Fahrzeuge',admin)).json()).entries || []).map(e=>e.action);
  assert.ok(log.some(a=>a.startsWith('Neuer QR-Schlüssel')),log.join());
});
