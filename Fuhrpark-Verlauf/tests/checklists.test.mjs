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
