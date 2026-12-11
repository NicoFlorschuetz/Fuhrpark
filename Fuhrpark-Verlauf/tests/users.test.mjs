import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import worker from '../dist/server/index.js';
import {testDatabase} from './sqlite-db.mjs';

const origin='https://test.invalid';
const hash=text=>createHash('sha256').update(text).digest('hex');

function setup(t) {
  const DB=testDatabase(t), env={DB,FUHRPARK_ADMIN_EMAIL:'start@example.test'};
  const as=email=>({'oai-authenticated-user-id':email,'oai-authenticated-user-email':email});
  const get=(email,path)=>worker.fetch(new Request(origin+path,{headers:as(email)}),env);
  const post=(email,path,body)=>worker.fetch(new Request(origin+path,{method:'POST',
    headers:{...as(email),Origin:origin,'Content-Type':'application/json','X-CSRF-Token':'same-origin'},body:JSON.stringify(body)}),env);
  return {DB,env,get,post};
}

test('Verwaltung legt Personen mit mehreren Rollen an, Rechte folgen den Rollen',async t=>{
  const {get,post}=setup(t);
  // Die Startadresse ist Verwaltung, solange niemand sonst Verwaltung ist.
  assert.equal((await get('start@example.test','/verwaltung')).status,200);
  assert.equal((await post('start@example.test','/api/users/save',{email:'Chef@Example.test',name:'Chef',roles:['admin','material']})).status,200);
  // Ab jetzt gilt die Liste; die Startadresse hat keinen Zugang mehr.
  assert.equal((await get('start@example.test','/verwaltung')).status,403);

  const saved=await post('chef@example.test','/api/users/save',{email:'dispo@example.test',name:'Dispo',roles:['dispatch']});
  const state=await saved.json();
  assert.deepEqual(state.users.map(u=>[u.email,u.roles]),[['chef@example.test',['admin','material']],['dispo@example.test',['dispatch']]]);
  await post('chef@example.test','/api/users/save',{email:'blick@example.test',roles:['viewer']});

  // Disposition: Fuhrpark ja, Einstellungen und Benutzer nein, Benutzerliste nicht sichtbar.
  const dispo=await get('dispo@example.test','/api/bootstrap');
  assert.equal(dispo.status,200);
  const dispoState=await dispo.json();
  assert.equal(dispoState.users,undefined);
  assert.deepEqual(dispoState.me.roles,['dispatch']);
  assert.equal((await post('dispo@example.test','/api/task-check',{key:'k',revision:'r',checked:true})).status,200);
  const blocked=await post('dispo@example.test','/api/users/save',{email:'x@example.test',roles:['admin']});
  assert.equal(blocked.status,403);
  assert.equal((await blocked.json()).permission,true);
  assert.equal((await post('dispo@example.test','/api/mail/preferences',{})).status,403);

  // Einsicht: lesen ja, ändern nein.
  assert.equal((await get('blick@example.test','/verwaltung')).status,200);
  assert.equal((await get('blick@example.test','/api/bootstrap')).status,200);
  const readOnly=await post('blick@example.test','/api/task-check',{key:'k',revision:'r',checked:false});
  assert.equal(readOnly.status,403);
  assert.match((await readOnly.json()).error,/Einsicht/);

  // Materialwart allein sieht keinen Fuhrparkbereich.
  await post('chef@example.test','/api/users/save',{email:'lager@example.test',roles:['material']});
  assert.equal((await get('lager@example.test','/verwaltung')).headers.get('location'),'/materialverwaltung');
  assert.equal((await get('lager@example.test','/api/material/list')).status,200);
  assert.equal((await get('dispo@example.test','/api/material/list')).status,403);
});

test('Es bleibt immer mindestens eine Verwaltung, Entfernen beendet Sitzungen',async t=>{
  const {DB,get,post}=setup(t);
  await post('start@example.test','/api/users/save',{email:'chef@example.test',roles:['admin']});
  await post('chef@example.test','/api/users/save',{email:'dispo@example.test',roles:['dispatch']});

  const demote=await post('chef@example.test','/api/users/save',{email:'chef@example.test',roles:['dispatch']});
  assert.equal(demote.status,400);
  assert.match((await demote.json()).error,/mindestens eine Person/);
  assert.match((await (await post('chef@example.test','/api/users/delete',{email:'chef@example.test'})).json()).error,/selbst/);
  assert.equal((await post('chef@example.test','/api/users/save',{email:'dispo@example.test',roles:[]})).status,400);
  assert.equal((await post('chef@example.test','/api/users/save',{email:'kein-mail',roles:['viewer']})).status,400);

  // Eine App-Sitzung der entfernten Person endet sofort.
  const token='d'.repeat(64);
  await DB.prepare('INSERT INTO oauth_states VALUES(?,?,?,?)').bind('device-session:'+hash(token),'email:dispo@example.test','dispo@example.test',Date.now()+3600000).run();
  const session=()=>worker.fetch(new Request(origin+'/api/session',{headers:{'X-Fuhrpark-Session':token}}),{DB,FUHRPARK_ADMIN_EMAIL:'start@example.test'});
  const before=await (await session()).json();
  assert.deepEqual([before.roles,before.fleetRole],[['fleet'],'dispatch']);
  assert.equal((await post('chef@example.test','/api/users/delete',{email:'dispo@example.test'})).status,200);
  assert.equal((await session()).status,401);
  assert.equal((await get('dispo@example.test','/api/bootstrap')).status,403);

  // Mit einer zweiten Verwaltung darf die erste ihre Rolle abgeben.
  await post('chef@example.test','/api/users/save',{email:'vertretung@example.test',roles:['admin']});
  assert.equal((await post('chef@example.test','/api/users/save',{email:'chef@example.test',roles:['viewer']})).status,200);
});
