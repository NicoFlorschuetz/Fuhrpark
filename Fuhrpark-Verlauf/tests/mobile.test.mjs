import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {testDatabase} from './sqlite-db.mjs';
import worker from '../dist/server/index.js';
const origin='https://fleet.invalid',admin='fleet@test.invalid',material='material@test.invalid';
const hash=s=>createHash('sha256').update(s).digest('hex');
function fixture(t) {
 const DB=testDatabase(t),env={DB,FUHRPARK_ADMIN_EMAIL:admin};
 DB.prepare('INSERT INTO users(email,roles) VALUES(?,?)').bind(material,'["material"]').run();
 const tokens={fleet:'a'.repeat(64),material:'b'.repeat(64),revoked:'c'.repeat(64)};
 for(const [role,token] of Object.entries(tokens)) DB.prepare('INSERT INTO oauth_states VALUES(?,?,?,?)').bind('device-session:'+hash(token),role+'-user',role==='fleet'?admin:role==='material'?material:'revoked@test.invalid',Date.now()+86400000).run();
 const call=(role,path,body)=>worker.fetch(new Request(origin+path,{method:body?'POST':'GET',headers:{'X-Fuhrpark-Session':tokens[role],Origin:origin,'X-CSRF-Token':'same-origin','Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}),env);
 const vehicle=DB.prepare('SELECT id FROM fleet_assets ORDER BY id LIMIT 1').first().id;
 return {DB,call,vehicle,tokens};
}
test('current account roles, revoked entry and logout independent of role',async t=>{
 const {DB,call}=fixture(t);
 const a=await (await call('fleet','/api/session')).json();assert.deepEqual(a.roles,['fleet']);
 const b=await (await call('material','/api/session')).json();assert.deepEqual(b.roles,['material']);assert.notEqual(a.accountId,b.accountId);
 assert.equal((await call('revoked','/api/session')).status,401);
 DB.prepare('UPDATE users SET email=? WHERE email=?').bind('different@test.invalid',material).run();
 assert.equal((await call('material','/api/session')).status,401);
 assert.equal((await call('material','/api/device-logout',{})).status,200);
 DB.prepare('UPDATE users SET email=? WHERE email=?').bind(material,'different@test.invalid').run();
 assert.equal((await call('material','/api/session')).status,401);
 DB.prepare('UPDATE oauth_states SET owner=? WHERE owner=?').bind('material-user','fleet-user').run();
 assert.equal((await (await call('fleet','/api/session')).json()).accountId,b.accountId);
});
test('handover roles, stale revisions, identity and idempotent acknowledgement',async t=>{
 const {DB,call,vehicle}=fixture(t);
 const query='/api/handover?role=fleet&vehicle='+encodeURIComponent(vehicle);
 assert.equal((await call('material',query)).status,403);
 assert.equal((await call('revoked',query)).status,401);
 const response=await call('fleet',query);assert.equal(response.status,200);
 const snapshot=await response.json();
 const body={vehicleId:vehicle,revision:snapshot.revision,snapshotKey:snapshot.snapshotKey,requestKey:'d'.repeat(32),accountId:'forged',seenAt:1};
 const [confirmed,repeat]=await Promise.all([call('fleet',query,body),call('fleet',query,body)]);
 assert.equal(confirmed.status,200);assert.equal(repeat.status,200);
 const receipt=await confirmed.json();assert.equal(receipt.confirmed,true);assert.notEqual(receipt.accountId,'forged');assert.ok(receipt.seenAt>1);
 assert.deepEqual(await repeat.json(),receipt);
 assert.deepEqual(await (await call('fleet',query,body)).json(),receipt);
 assert.equal(DB.prepare('SELECT count(*) AS n FROM vehicle_handovers').first().n,1);
 DB.prepare('UPDATE vehicles SET workshop=1 WHERE id=?').bind(vehicle).run();
 assert.equal((await call('fleet',query,{...body,requestKey:'e'.repeat(32)})).status,409);
 assert.equal((await call('fleet',query,{...body,snapshotKey:'wrong'})).status,409);
 const materialQuery='/api/handover?role=material&vehicle='+encodeURIComponent(vehicle);
 const m=await (await call('material',materialQuery)).json();
 assert.equal((await call('material',materialQuery,{vehicleId:vehicle,revision:m.revision,snapshotKey:m.snapshotKey,requestKey:'f'.repeat(32)})).status,200);
});
test('persistent report key retries do not duplicate vehicle or material report',async t=>{
 const {DB,call,vehicle}=fixture(t);
 for(const area of ['fleet','material']) {
  const body={area,vehicleId:vehicle,requestKey:(area==='fleet'?'1':'2').repeat(32),description:'TEST ONLY',assessment:'Unsicher',contact:'',item:'Testmaterial',issue:'Fehlt'};
  for(let i=0;i<2;i++) {const result=await call('material','/api/defect-report',body);assert.ok(result.ok);assert.equal((await result.json()).received,true);}
  const table=area==='fleet'?'vehicle_defects':'material_reports';
  assert.equal(DB.prepare('SELECT count(*) AS n FROM '+table).first().n,1);
 }
 assert.equal(DB.prepare('SELECT workshop FROM fleet_assets WHERE id=?').bind(vehicle).first().workshop,0);
});
test('App: Checklisten-Übersicht für Verwaltung und Materialwart über die Gerätesitzung',async t=>{
 const {call}=fixture(t);
 for (const role of ['fleet','material']) {
  const response=await call(role,'/api/checklist-overview');
  assert.equal(response.status,200,role);
  const body=await response.json();
  assert.ok(Array.isArray(body.due) && Array.isArray(body.open) && Array.isArray(body.recent),role);
 }
 assert.equal((await call('revoked','/api/checklist-overview')).status,401);
 // Unbekannter Check: Rechte stimmen, daher kein 403 (die App würde sonst die Sitzung verwerfen).
 const missing=await call('material','/api/checklist-runs/resolve',{id:'f'.repeat(32)});
 assert.equal(missing.status,400);
});
