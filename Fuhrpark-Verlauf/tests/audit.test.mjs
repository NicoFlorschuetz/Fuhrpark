import test from 'node:test';
import assert from 'node:assert/strict';
import {testDatabase} from './sqlite-db.mjs';
import worker from '../dist/server/index.js';

const origin='https://fleet.invalid',admin='admin@fleet.test';
const as=(email,path,body,method='POST')=>new Request(origin+path,{method,headers:{'oai-authenticated-user-id':email,'oai-authenticated-user-email':email,
  Origin:origin,'X-CSRF-Token':'same-origin'},...(method==='POST'?{body:JSON.stringify(body)}:{})});

test('changes are logged with actor, failed changes are not, and only Verwaltung can read the log',async t=>{
  const DB=testDatabase(t),env={DB,FUHRPARK_ADMIN_EMAIL:admin};
  DB.prepare('INSERT INTO users(email,name,roles) VALUES(?,?,?)').bind(admin,'Anna Admin','["admin"]').run();
  DB.prepare('INSERT INTO users(email,name,roles) VALUES(?,?,?)').bind('dispo@fleet.test','Dora Dispo','["dispatch"]').run();
  const run=async(...args)=>{const pending=[];const response=await worker.fetch(as(...args),env,{waitUntil:p=>pending.push(p)});await Promise.all(pending);return response};
  assert.equal((await run('dispo@fleet.test','/api/vehicles',{name:'KTW 9',type:'KTW',inspectionDate:''})).status,200);
  const id=DB.prepare("SELECT id FROM vehicles WHERE name='KTW 9'").first().id;
  assert.equal((await run(admin,'/api/users/save',{email:'neu@fleet.test',name:'Neu',roles:['viewer','material']})).status,200);
  assert.equal((await run(admin,'/api/users/delete',{email:'fehlt@fleet.test'})).status,400);
  assert.equal((await run(admin,'/api/vehicles/delete',{id})).status,200);
  assert.equal((await run('dispo@fleet.test','/api/audit',null,'GET')).status,403);
  const page=await (await run(admin,'/api/audit',null,'GET')).json();
  assert.deepEqual(page.entries.map(e=>[e.actorName,e.area,e.action,e.target]),[
    ['Anna Admin','Fahrzeuge','Fahrzeug gelöscht','KTW 9'],
    ['Anna Admin','Benutzer','Person hinzugefügt','neu@fleet.test'],
    ['Dora Dispo','Fahrzeuge','Fahrzeug angelegt','KTW 9']
  ]);
  assert.equal(page.entries[1].detail,'Rollen: Einsicht, Materialwart');
  assert.equal(page.next,null);
  const filtered=await (await run(admin,'/api/audit?area=Benutzer',null,'GET')).json();
  assert.equal(filtered.entries.length,1);
  // Alte Einträge werden beim nächsten Schreiben entfernt.
  DB.prepare('UPDATE audit_log SET at=0').run();
  await run(admin,'/api/vehicles',{name:'KTW 10',type:'KTW',inspectionDate:''});
  assert.equal(DB.prepare('SELECT count(*) AS n FROM audit_log').first().n,1);
});
