import test from 'node:test';
import assert from 'node:assert/strict';
import {testDatabase} from './sqlite-db.mjs';
import worker from '../dist/server/index.js';

test('Eigene Aufgaben: anlegen, doppelt senden, abhaken, löschen, Rechte',async t=>{
  const DB=testDatabase(t);
  const origin='https://test.invalid',admin='fleet@test.invalid',dispo='dispo@test.invalid',viewer='view@test.invalid';
  function call(path,email,body) {
    const headers={'oai-authenticated-user-id':email,'oai-authenticated-user-email':email};
    if(body)Object.assign(headers,{Origin:origin,'X-CSRF-Token':'same-origin','Content-Type':'application/json'});
    return worker.fetch(new Request(origin+path,{headers,method:body?'POST':'GET',body:body && JSON.stringify(body)}),{DB,FUHRPARK_ADMIN_EMAIL:admin,PLATFORM_ADMIN_EMAIL:admin});
  }
  for (const [email,roles] of [[dispo,['dispatch']],[viewer,['viewer']]])
    assert.equal((await call('/api/users/save',admin,{email,roles})).status,200);
  const id='a'.repeat(32),task={id,title:'  Reifen   bestellen ',note:'Winterreifen für KTW 1',due:'2027-01-15'};

  assert.equal((await call('/api/tasks/create',viewer,task)).status,403);
  const created=await call('/api/tasks/create',dispo,task);
  assert.equal(created.status,200);
  const {tasks}=await created.json();
  assert.equal(tasks.length,1);
  assert.deepEqual({...tasks[0],created_at:0},{id,title:'Reifen bestellen',note:'Winterreifen für KTW 1',due:'2027-01-15',created_by:dispo,created_at:0});
  // Ein wiederholtes Senden (z. B. nach Verbindungsabbruch) legt keine zweite Aufgabe an.
  assert.equal((await (await call('/api/tasks/create',dispo,task)).json()).tasks.length,1);

  for (const bad of [{...task,id:'x'},{...task,id:'b'.repeat(32),title:' '},{...task,id:'b'.repeat(32),due:'2027-13-40'},{...task,id:'b'.repeat(32),title:'x'.repeat(161)}])
    assert.equal((await call('/api/tasks/create',admin,bad)).status,400);

  const key=id+'/manual/Reifen bestellen';
  assert.equal((await call('/api/task-check',dispo,{key,revision:'1',checked:true})).status,200);
  assert.ok((await (await call('/api/bootstrap',admin)).json()).checkmarks.some(c=>c.task_key===key));

  assert.equal((await call('/api/tasks/delete',viewer,{id})).status,403);
  const removed=await (await call('/api/tasks/delete',dispo,{id})).json();
  assert.deepEqual(removed.tasks,[]);
  assert.ok(!removed.checkmarks.some(c=>c.task_key===key));

  const audit=await (await call('/api/audit?area=Aufgaben',admin)).json();
  assert.deepEqual(audit.entries.map(e=>e.action),['Aufgabe gelöscht','Aufgabe angelegt','Aufgabe angelegt']);
  assert.equal(audit.entries[0].target,'Reifen bestellen');
});
