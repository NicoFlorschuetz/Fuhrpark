import test from 'node:test';
import assert from 'node:assert/strict';
import {testDatabase} from './sqlite-db.mjs';
import worker from '../dist/server/index.js';

test('Checklisten: Startbestand, Bearbeiten nur durch die Verwaltung, Schutz vor Überschreiben',async t=>{
  const DB=testDatabase(t);
  const origin='https://test.invalid',admin='fleet@test.invalid',dispatch='dispo@test.invalid';
  function call(path,email,body) {
    const headers={'oai-authenticated-user-id':email,'oai-authenticated-user-email':email};
    if(body)Object.assign(headers,{Origin:origin,'X-CSRF-Token':'same-origin','Content-Type':'application/json'});
    return worker.fetch(new Request(origin+path,{headers,method:body?'POST':'GET',body:body && JSON.stringify(body)}),{DB,FUHRPARK_ADMIN_EMAIL:admin});
  }
  assert.equal((await call('/api/users/save',admin,{email:dispatch,roles:['dispatch']})).status,200);
  const list=async(email=admin)=>(await (await call('/api/checklists',email)).json()).templates;
  const start=await list();
  assert.deepEqual(start.map(x=>x.id),['seg-ktw-monat','seg-rtw-monat','santasche-monat']);
  assert.equal((await list(dispatch)).length,3);

  const ktw=start[0];
  const changed={...ktw,title:'Monatscheck KTW',sections:[...ktw.sections,{title:'Fach 9',items:[{heading:'Oben'},{qty:'2x',text:'Decke',color:'blau',items:[{qty:'1x',text:'Kissen'}]}]}]};
  assert.equal((await call('/api/checklists/save',dispatch,{template:changed,revision:0})).status,403);
  const saved=await call('/api/checklists/save',admin,{template:changed,revision:0});
  assert.equal(saved.status,200);
  const after=(await list()).find(x=>x.id===ktw.id);
  assert.equal(after.title,'Monatscheck KTW');assert.equal(after.revision,1);assert.equal(after.updatedBy,admin);
  assert.deepEqual(after.sections.at(-1).items[1].items,[{qty:'1x',text:'Kissen',note:'',color:'',items:[]}]);

  // Zweite Person speichert mit veraltetem Stand: abgewiesen, nichts überschrieben.
  const stale=await call('/api/checklists/save',admin,{template:{...ktw,title:'Alt'},revision:0});
  assert.equal(stale.status,400);
  assert.match((await stale.json()).error,/inzwischen/);

  // Ungültige Eingaben.
  for (const bad of [{...after,title:' '},{...after,sections:[{title:'X',items:[{qty:'1x',text:'A',color:'pink'}]}]},
    {...after,sections:[{title:'X',items:[{qty:'1x',text:'A',items:[{qty:'1x',text:'B',items:[{qty:'1x',text:'C'}]}]}]}]}])
    assert.equal((await call('/api/checklists/save',admin,{template:bad,revision:1})).status,400);

  // Neu anlegen, doppelter Titel, löschen.
  const created=await (await call('/api/checklists/save',admin,{template:{title:'Wochencheck MTW',interval:'wöchentlich',types:['MTW'],sections:[{title:'Innenraum',items:[{qty:'1x',text:'Verbandkasten'}]}]}})).json();
  const mtw=created.templates.find(x=>x.id===created.saved);
  assert.equal(mtw.interval,'wöchentlich');assert.equal(mtw.status,'entwurf');
  assert.equal((await call('/api/checklists/save',admin,{template:{title:'wochencheck mtw',sections:[]}})).status,400);
  assert.equal((await call('/api/checklists/delete',dispatch,{id:mtw.id,revision:1})).status,403);
  assert.equal((await call('/api/checklists/delete',admin,{id:mtw.id,revision:1,title:mtw.title})).status,200);
  assert.equal((await list()).length,3);

  const audit=await (await call('/api/audit?area=Checklisten',admin)).json();
  const actions=(audit.entries || audit).map(e=>e.action);
  assert.ok(actions.includes('Checkliste geändert') && actions.includes('Checkliste angelegt') && actions.includes('Checkliste gelöscht'),JSON.stringify(audit).slice(0,300));
});

test('Checklisten: Helfer prüfen über den QR-Code, Verwaltung sieht Abweichungen und Fälligkeit',async t=>{
  const DB=testDatabase(t);
  let ip='203.0.113.9';
  const origin='https://test.invalid',admin='fleet@test.invalid',viewer='view@test.invalid';
  function call(path,email,body) {
    const headers=email?{'oai-authenticated-user-id':email,'oai-authenticated-user-email':email}:{};
    if(body)Object.assign(headers,{Origin:origin,'X-CSRF-Token':'same-origin','Content-Type':'application/json','CF-Connecting-IP':ip});
    return worker.fetch(new Request(origin+path,{headers,method:body?'POST':'GET',body:body && JSON.stringify(body)}),{DB,FUHRPARK_ADMIN_EMAIL:admin});
  }
  assert.equal((await call('/api/users/save',admin,{email:viewer,roles:['viewer']})).status,200);
  const vehicles=await (await call('/api/defect-vehicles')).json();
  const ktw=vehicles.find(v=>v.type==='KTW'), elw=vehicles.find(v=>v.type==='MTW');
  assert.ok(ktw && elw);
  const forVehicle=async id=>(await (await call('/api/checklist-vehicle?fahrzeug='+encodeURIComponent(id))).json());
  // Entwürfe sind für Helfer unsichtbar.
  assert.equal((await forVehicle(ktw.id)).templates.length,0);
  assert.equal((await call('/checkliste?fahrzeug='+encodeURIComponent(ktw.id))).status,200);

  const draft=(await (await call('/api/checklists',admin)).json()).templates[0];
  const small={...draft,status:'aktiv',sections:[{title:'Fach 1',items:[{heading:'Oben'},{qty:'2x',text:'Decke'},{qty:'1x',text:'Tasche',color:'rot',items:[{qty:'1x',text:'Schere'},{qty:'3x',text:'Pflaster'}]}]},{title:'Fach 2',items:[{qty:'1x',text:'Trage'}]}]};
  assert.equal((await call('/api/checklists/save',admin,{template:small,revision:0})).status,200);
  const offered=await forVehicle(ktw.id);
  assert.equal(offered.templates.length,1);assert.equal(offered.templates[0].lastCheck,null);
  assert.equal((await forVehicle(elw.id)).templates.length,0);
  const revision=offered.templates[0].revision;

  const run={runKey:'c'.repeat(32),vehicleId:ktw.id,templateId:draft.id,revision,checker:'Erika Helferin',remark:'Fach 1 gereinigt',
    confirmed:2,problems:[{key:'0.2.1',kind:'zuwenig',note:'nur 1 statt 3'},{key:'1.0',kind:'defekt',note:''}]};
  for (const bad of [{...run,confirmed:1},{...run,checker:' '},{...run,revision:revision-1},{...run,problems:[{key:'0.0',kind:'fehlt'}],confirmed:3},
    {...run,problems:[{key:'0.1',kind:'weg'}],confirmed:3},{...run,vehicleId:elw.id},{...run,runKey:'x'}])
    assert.equal((await call('/api/checklist-run',null,bad)).status,400,JSON.stringify(bad).slice(0,120));
  const sent=await call('/api/checklist-run',null,run);
  assert.equal(sent.status,201);assert.deepEqual(await sent.json(),{received:true,duplicate:false,problems:2,total:4});
  assert.equal((await (await call('/api/checklist-run',null,run)).json()).duplicate,true);

  const overview=async(email=admin)=>(await (await call('/api/checklist-overview',email)).json());
  const seen=await overview(viewer);
  assert.equal(seen.open.length,1);
  assert.deepEqual(seen.open[0].problems.map(p=>[p.text,p.bag,p.kind,p.note]),[['Pflaster','Tasche','zuwenig','nur 1 statt 3'],['Trage','','defekt','']]);
  const row=seen.due.find(d=>d.vehicleId===ktw.id);
  assert.equal(row.state,'ok');assert.ok(row.dueAt>Date.now()+29*86400000);
  assert.ok(seen.due.filter(d=>d.vehicleId!==ktw.id).every(d=>d.state==='nie'));
  assert.equal((await forVehicle(ktw.id)).templates[0].lastCheck>0,true);

  assert.equal((await call('/api/checklist-runs/resolve',viewer,{id:run.runKey})).status,403);
  assert.equal((await call('/api/checklist-runs/resolve',admin,{id:run.runKey})).status,200);
  assert.equal((await call('/api/checklist-runs/resolve',admin,{id:run.runKey})).status,400);
  assert.equal((await overview()).open.length,0);

  // Ohne Abweichung gilt der Check sofort als erledigt.
  assert.equal((await call('/api/checklist-run',null,{...run,runKey:'d'.repeat(32),confirmed:4,problems:[]})).status,201);
  assert.equal((await overview()).open.length,0);assert.equal((await overview()).recent.length,2);
  const actions=((await (await call('/api/audit?area=Checklisten',admin)).json()).entries || []).map(e=>e.action);
  assert.ok(actions.includes('Check durchgeführt') && actions.includes('Abweichungen erledigt'),actions.join());

  // Später füllt jemand über den QR-Code auf – ohne Anmeldung, mit Namen.
  ip='203.0.113.10';
  const helper={...run,runKey:'e'.repeat(32)};
  assert.deepEqual(await (await call('/api/checklist-run',null,helper)).json(),{received:true,duplicate:false,problems:2,total:4});
  const refill=(await forVehicle(ktw.id)).refill;
  assert.equal(refill.length,1);assert.equal(refill[0].id,helper.runKey);assert.equal(refill[0].problems.length,2);
  assert.ok(!JSON.stringify(refill).includes('Erika'),'Prüfername bleibt intern');
  assert.equal((await call('/api/checklist-refill',null,{id:helper.runKey,name:' ',keys:['1.0']})).status,400);
  assert.equal((await call('/api/checklist-refill',null,{id:'f'.repeat(32),name:'Tom',keys:['1.0']})).status,400);
  assert.deepEqual(await (await call('/api/checklist-refill',null,{id:helper.runKey,name:'Tom Auffüller',keys:['1.0']})).json(),{open:1});
  let open=(await overview()).open;
  assert.equal(open.length,1);assert.equal(open[0].problems.find(p=>p.key==='1.0').fixedBy,'Tom Auffüller');
  assert.deepEqual((await forVehicle(ktw.id)).refill[0].problems.map(p=>p.key),['0.2.1']);
  assert.deepEqual(await (await call('/api/checklist-refill',null,{id:helper.runKey,name:'Tom Auffüller',keys:['0.2.1']})).json(),{open:0});
  assert.equal((await overview()).open.length,0);assert.equal((await forVehicle(ktw.id)).refill.length,0);
  assert.match((await overview()).recent.find(r=>r.id===helper.runKey).resolvedBy,/Tom Auffüller \(aufgefüllt\)/);

  // Löschen: nur mit dem Recht „Vorlagen bearbeiten“, mit Protokolleintrag.
  assert.equal((await call('/api/checklist-runs/delete',viewer,{id:helper.runKey})).status,403);
  const afterDelete=await (await call('/api/checklist-runs/delete',admin,{id:helper.runKey})).json();
  assert.equal(afterDelete.recent.some(r=>r.id===helper.runKey),false);assert.equal(afterDelete.may.delete,true);
  assert.equal((await call('/api/checklist-runs/delete',admin,{id:helper.runKey})).status,400);
  const log=((await (await call('/api/audit?area=Checklisten',admin)).json()).entries || []).map(e=>e.action);
  assert.ok(log.includes('Check gelöscht') && log.includes('Material aufgefüllt'),log.join());
});

test('Checklisten: Materialwart sieht und bearbeitet dieselben Listen wie die Verwaltung',async t=>{
  const DB=testDatabase(t);
  const origin='https://test.invalid',admin='fleet@test.invalid',material='material@test.invalid',dispatch='dispo@test.invalid';
  function call(path,email,body) {
    const headers=email?{'oai-authenticated-user-id':email,'oai-authenticated-user-email':email}:{};
    if(body)Object.assign(headers,{Origin:origin,'X-CSRF-Token':'same-origin','Content-Type':'application/json'});
    return worker.fetch(new Request(origin+path,{headers,method:body?'POST':'GET',body:body && JSON.stringify(body)}),{DB,FUHRPARK_ADMIN_EMAIL:admin});
  }
  assert.equal((await call('/api/users/save',admin,{email:material,roles:['material']})).status,200);
  assert.equal((await call('/api/users/save',admin,{email:dispatch,roles:['dispatch']})).status,200);
  const page=await (await call('/materialverwaltung',material)).text();
  assert.match(page,/data-tab="checklisten"/);assert.match(page,/id="checklistDrafts"/);assert.doesNotMatch(page,/checklists-js|checklists-css/);

  const list=async email=>(await (await call('/api/checklists',email)).json()).templates;
  const [ktw]=await list(material);
  assert.equal((await call('/api/checklists/save',material,{template:{...ktw,title:'KTW-Check Materialwart',status:'aktiv'},revision:0})).status,200);
  // Die Verwaltung sieht sofort die Fassung des Materialwarts und kann darauf weiterarbeiten.
  const seen=(await list(admin)).find(x=>x.id===ktw.id);
  assert.equal(seen.title,'KTW-Check Materialwart');assert.equal(seen.updatedBy,material);
  assert.equal((await call('/api/checklists/save',admin,{template:{...seen,title:'KTW-Check'},revision:seen.revision})).status,200);
  assert.equal((await list(material)).find(x=>x.id===ktw.id).title,'KTW-Check');
  // Veraltete Fassung des Materialwarts wird abgewiesen.
  assert.equal((await call('/api/checklists/save',material,{template:{...ktw,title:'Alt'},revision:1})).status,400);
  // Disposition darf ansehen, aber keine Vorlagen ändern.
  assert.equal((await list(dispatch)).length,3);
  assert.equal((await call('/api/checklists/save',dispatch,{template:{...seen},revision:2})).status,403);
  assert.equal((await call('/api/checklists',null)).status,403);

  const vehicle=(await (await call('/api/defect-vehicles')).json()).find(v=>v.type==='KTW');
  const t2=(await list(admin)).find(x=>x.id===ktw.id);
  const total=t2.sections.reduce((n,s)=>n+s.items.reduce((m,i)=>m+(i.heading!==undefined?0:i.items?.length||1),0),0);
  assert.equal((await call('/api/checklist-run',null,{runKey:'e'.repeat(32),vehicleId:vehicle.id,templateId:ktw.id,revision:t2.revision,checker:'Max',confirmed:total-1,problems:[{key:'0.0',kind:'fehlt'}]})).status,201);
  const open=(await (await call('/api/checklist-overview',material)).json()).open;
  assert.equal(open.length,1);
  assert.equal((await call('/api/checklist-runs/resolve',material,{id:open[0].id})).status,200);
  assert.equal((await (await call('/api/checklist-overview',admin)).json()).open.length,0);
  // Materialmeldungen bleiben für die Verwaltung gesperrt.
  assert.equal((await call('/api/material/list',admin)).status,403);
});
