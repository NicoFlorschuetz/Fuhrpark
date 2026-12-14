import test from 'node:test';
import assert from 'node:assert/strict';
import {testDatabase} from './sqlite-db.mjs';
import worker from '../dist/server/index.js';

test('Rechte der Rollen: Verwaltung vergibt und entzieht, Server setzt sie durch',async t=>{
  const DB=testDatabase(t);
  const origin='https://test.invalid',admin='fleet@test.invalid',dispo='dispo@test.invalid',viewer='view@test.invalid',material='lager@test.invalid';
  function call(path,email,body) {
    const headers={'oai-authenticated-user-id':email,'oai-authenticated-user-email':email};
    if(body)Object.assign(headers,{Origin:origin,'X-CSRF-Token':'same-origin','Content-Type':'application/json'});
    return worker.fetch(new Request(origin+path,{headers,method:body?'POST':'GET',body:body && JSON.stringify(body)}),{DB,FUHRPARK_ADMIN_EMAIL:admin,PLATFORM_ADMIN_EMAIL:admin});
  }
  for (const [email,roles] of [[dispo,['dispatch']],[viewer,['viewer']],[material,['material']]])
    assert.equal((await call('/api/users/save',admin,{email,roles})).status,200);
  const state=async email=>await (await call('/api/bootstrap',email)).json();
  const adminState=await state(admin);
  assert.deepEqual(adminState.roleRights.config,{dispatch:['anfragen','kalender','fahrzeuge','instandhaltung','aufgaben','checklistenErledigen'],viewer:[],material:['checklistenErledigen','checklistenVorlagen']});
  assert.equal(adminState.platformDashboard,true);
  const dispoState=await state(dispo);
  assert.equal(dispoState.platformDashboard,false);assert.equal(dispoState.roleRights,undefined);
  assert.ok(dispoState.me.rights.includes('fahrzeuge'));

  const task={key:'k',revision:'r',checked:true};
  assert.equal((await call('/api/task-check',viewer,task)).status,403);
  // Nur die Verwaltung darf Rechte ändern.
  const rights={dispatch:['anfragen','kalender','instandhaltung','aufgaben'],viewer:['aufgaben'],material:['checklistenErledigen']};
  assert.equal((await call('/api/role-rights',dispo,{rights})).status,403);
  assert.equal((await call('/api/role-rights',admin,{rights:{...rights,viewer:['gibtsnicht']}})).status,400);
  const saved=await call('/api/role-rights',admin,{rights:{...rights,material:['checklistenErledigen','anfragen']}});
  assert.equal(saved.status,200);
  // Rechte außerhalb des Bereichs einer Rolle fallen weg.
  assert.deepEqual((await saved.json()).roleRights.config.material,['checklistenErledigen']);

  assert.equal((await call('/api/task-check',viewer,task)).status,200);
  assert.deepEqual((await state(viewer)).me.rights,['aufgaben']);
  const denied=await call('/api/vehicles',dispo,{name:'KTW 9',type:'KTW',inspectionDate:''});
  assert.equal(denied.status,403);
  const body=await denied.json();assert.equal(body.permission,true);assert.match(body.error,/Fahrzeuge anlegen und ändern/);
  assert.equal((await call('/api/vehicles',admin,{name:'KTW 9',type:'KTW',inspectionDate:''})).status,200);

  // Checklisten: Materialwart darf keine Vorlagen mehr ändern, aber weiter erledigen.
  const list=await (await call('/api/checklists',material)).json();
  assert.deepEqual(list.may,{templates:false,resolve:true,delete:false});
  assert.equal((await call('/api/checklists/save',material,{template:list.templates[0],revision:0})).status,403);
  assert.deepEqual((await (await call('/api/checklist-overview',dispo)).json()).may,{templates:false,resolve:false,delete:false});

  const audit=(await (await call('/api/audit?area=Benutzer',admin)).json()).entries.map(e=>e.action);
  assert.ok(audit.includes('Rechte der Rollen geändert'),audit.join());
});
