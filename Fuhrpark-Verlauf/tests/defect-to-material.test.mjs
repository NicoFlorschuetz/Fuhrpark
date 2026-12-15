import test from 'node:test';
import assert from 'node:assert/strict';
import {testDatabase} from './sqlite-db.mjs';
import worker from '../dist/server/index.js';

test('Fahrzeugmangel an den Materialwart übergeben',async t=>{
  const DB=testDatabase(t);
  const origin='https://test.invalid',admin='fleet@test.invalid',manager='material@test.invalid',viewer='view@test.invalid';
  function call(path,email,body) {
    const headers=email?{'oai-authenticated-user-id':email,'oai-authenticated-user-email':email}:{};
    if(body)Object.assign(headers,{Origin:origin,'X-CSRF-Token':'same-origin','Content-Type':'application/json'});
    return worker.fetch(new Request(origin+path,{headers,method:body?'POST':'GET',body:body && JSON.stringify(body)}),{DB,FUHRPARK_ADMIN_EMAIL:admin});
  }
  for (const [email,roles] of [[manager,['material']],[viewer,['viewer']]])
    assert.equal((await call('/api/users/save',admin,{email,roles})).status,200);
  const vehicleId='AK Wü 41/71/70';
  assert.equal((await call('/api/defect-report',null,{requestKey:'b'.repeat(32),vehicleId,description:'Verbandkasten fehlt',assessment:'Bedingt',contact:'',blocked:true})).status,201);
  const state=async()=>await (await call('/api/bootstrap',admin)).json();
  const [d]=(await state()).defects;
  assert.equal(d.description,'Verbandkasten fehlt');
  await DB.prepare("INSERT INTO meistertask_tasks(report_id,area,task_id,state,created_at) VALUES(?,'fleet',7,'linked',0)").bind(d.id).run();

  const move={id:d.id,version:d.version,item:'Verbandkasten',issue:'Fehlt',note:'Gehört zum Material'};
  assert.equal((await call('/api/defect-to-material',viewer,move)).status,403);
  assert.equal((await call('/api/defect-to-material',admin,{...move,issue:'Kaputt'})).status,400);
  assert.equal((await call('/api/defect-to-material',admin,{...move,version:d.version+1})).status,400);

  const moved=await call('/api/defect-to-material',admin,move);
  assert.equal(moved.status,200);
  assert.deepEqual((await moved.json()).defects,[]);
  const [m]=await (await call('/api/material/list',manager)).json();
  assert.equal(m.id,d.id);
  assert.equal(m.item,'Verbandkasten');assert.equal(m.issue,'Fehlt');assert.equal(m.status,'Neu');
  assert.equal(m.description,'Verbandkasten fehlt');assert.equal(m.blocked,d.blocked);
  assert.match(m.history.at(-1).note,/an den Materialwart übergeben\. Gehört zum Material/);
  const link=await DB.prepare('SELECT area FROM meistertask_tasks WHERE report_id=?').bind(d.id).first();
  assert.equal(link.area,'material');
  // Ein zweites Senden findet den Mangel nicht mehr.
  assert.equal((await call('/api/defect-to-material',admin,move)).status,400);
  const audit=await (await call('/api/audit?area=Instandhaltung',admin)).json();
  assert.equal(audit.entries[0].action,'Mangel an Materialwart übergeben');
  assert.equal(audit.entries[0].detail,'Verbandkasten');
});
