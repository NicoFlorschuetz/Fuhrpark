import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
import {testDatabase} from './sqlite-db.mjs';

const origin='https://test.invalid',review='app-review@example.test';
test('Apple-Prüfzugang arbeitet nur in der Demo-Datenbank',async t=>{
  const DB=testDatabase(t),DEMO_DB=testDatabase(t);
  const env={DB,DEMO_DB,FUHRPARK_ADMIN_EMAIL:'chef@example.test',REVIEW_EMAIL:review,REVIEW_LOGIN_CODE:'246810',
    APNS_TEAM_ID:'t',APNS_KEY_ID:'k',APNS_PRIVATE_KEY:'p',APNS_TOPIC:'x'};
  DEMO_DB.prepare('INSERT INTO users(email,roles) VALUES(?,?)').bind(review,'["admin","material"]').run();
  DEMO_DB.prepare("UPDATE vehicles SET name='DEMO-FAHRZEUG' WHERE id=(SELECT id FROM vehicles ORDER BY id LIMIT 1)").run();
  const post=(path,body,headers={})=>worker.fetch(new Request(origin+path,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)}),env);
  const oldFetch=globalThis.fetch;t.after(()=>globalThis.fetch=oldFetch);
  globalThis.fetch=()=>{throw Error('Kein Versand in der Demo erwartet')};

  assert.deepEqual(await (await post('/ios/code',{email:review})).json(),{sent:true});
  assert.equal((await post('/ios/verify',{email:review,code:'111111'})).status,401);
  const ok=await post('/ios/verify',{email:review,code:'246810'});
  assert.equal(ok.status,200);
  const {token}=await ok.json();
  assert.equal(DB.prepare("SELECT count(*) AS n FROM oauth_states WHERE id LIKE 'device-session:%'").first().n,0);

  const get=path=>worker.fetch(new Request(origin+path,{headers:{'X-Fuhrpark-Session':token}}),env);
  const session=await (await get('/api/session')).json();
  assert.deepEqual([session.roles,session.fleetRole],[['fleet','material'],'admin']);
  const state=await (await get('/api/bootstrap')).json();
  assert.ok(JSON.stringify(state.vehicles).includes('DEMO-FAHRZEUG'));
  // Dieselbe Sitzung gilt nicht in der echten Datenbank, und ohne Sitzung sieht niemand die Demo.
  assert.equal((await worker.fetch(new Request(origin+'/api/session',{headers:{'X-Fuhrpark-Session':token}}),{...env,DEMO_DB:undefined})).status,401);
  assert.equal(DB.prepare("SELECT count(*) AS n FROM fleet_assets WHERE name='DEMO-FAHRZEUG'").first().n,0);
});
