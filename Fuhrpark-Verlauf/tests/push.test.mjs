import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync} from 'node:crypto';
import {testDatabase} from './sqlite-db.mjs';
import worker from '../dist/server/index.js';

const origin='https://fleet.invalid',admin='admin@fleet.test';
const token='a'.repeat(64),device='b'.repeat(64);
const session='device-session:'+createHash('sha256').update(token).digest('hex');
function fixture(t) {
  const DB=testDatabase(t),env={DB,FUHRPARK_ADMIN_EMAIL:admin};
  DB.prepare('INSERT INTO oauth_states VALUES(?,?,?,?)').bind(session,'admin-user',admin,Date.now()+86400000).run();
  const register=(enabled=true,sound=true)=>worker.fetch(new Request(origin+'/api/push/device',{
    method:'POST',headers:{'X-Fuhrpark-Session':token,Origin:origin,'X-CSRF-Token':'same-origin'},
    body:JSON.stringify({token:device,environment:'development',enabled,sound})
  }),env);
  const insert=(id,group,status='Offen')=>DB.prepare('INSERT INTO requests(id,data) VALUES(?,?)')
    .bind(id,JSON.stringify({id,requestGroup:group,status})).run();
  const jobs=()=>DB.prepare('SELECT * FROM push_jobs').all().results;
  return {DB,env,register,insert,jobs};
}
async function dispatch(env) {
  const pending=[];
  await worker.scheduled({},env,{waitUntil:p=>pending.push(p)});
  await Promise.all(pending);
}
function configure(env) {
  const {privateKey}=generateKeyPairSync('ec',{namedCurve:'P-256'});
  Object.assign(env,{APNS_PRIVATE_KEY:privateKey.export({type:'pkcs8',format:'pem'}),APNS_KEY_ID:'KEY',APNS_TEAM_ID:'TEAM',APNS_TOPIC:'de.nicofl.fuhrpark.verwaltung'});
}

test('push registration requires admin device session; grouped requests deduplicate; opt-out clears queue',async t=>{
  const {DB,env,register,insert,jobs}=fixture(t);
  const response=await register();
  assert.equal(response.status,200);assert.equal((await response.json()).configured,false);
  insert('one','group');insert('two','group');insert('approved','direct','Freigegeben');
  assert.equal(jobs().length,1);
  assert.equal((await register(false)).status,200);assert.equal(jobs().length,0);
  insert('three','other');assert.equal(jobs().length,0);
  DB.prepare('UPDATE oauth_states SET verifier=? WHERE id=?').bind('material@fleet.test',session).run();
  DB.prepare('INSERT INTO users(email,roles) VALUES(?,?)').bind('material@fleet.test','["material"]').run();
  // Materialwart darf sich anmelden, bekommt aber keine Anfragen-Mitteilungen.
  const material=await register();
  assert.equal(material.status,200);assert.equal((await material.json()).enabled,false);
  insert('four','another');assert.equal(jobs().length,0);
  const noSession=await worker.fetch(new Request(origin+'/api/push/device',{method:'POST',headers:{'oai-authenticated-user-id':'admin-user','oai-authenticated-user-email':admin,Origin:origin,'X-CSRF-Token':'same-origin'},body:'{}'}),env);
  assert.equal(noSession.status,403);
});

test('push delivery uses APNs and sound preference, avoids resending, and invalidates bad tokens',async t=>{
  const {DB,env,register,insert,jobs}=fixture(t);configure(env);
  await register(true,false);insert('one','group');
  const oldFetch=globalThis.fetch; t.after(()=>globalThis.fetch=oldFetch);
  const sent=[];
  globalThis.fetch=async(url,options)=>{sent.push({url,options});return new Response(null,{status:200})};
  await dispatch(env);await dispatch(env);
  assert.equal(sent.length,1);assert.match(sent[0].url,/api.sandbox.push.apple.com/);
  const body=JSON.parse(sent[0].options.body);
  assert.equal(body.kind,'request');assert.equal(body.aps.sound,undefined);
  assert.equal(sent[0].options.headers.authorization.split('.')[2].length,86);
  assert.equal(jobs()[0].done,1);
  insert('two','next');
  globalThis.fetch=async()=>new Response(JSON.stringify({reason:'Unregistered'}),{status:410});
  await dispatch(env);
  assert.equal(DB.prepare('SELECT * FROM push_devices').all().results.length,0);
});

test('expired/revoked sessions receive no pushes and transient errors remain retryable',async t=>{
  const {DB,env,register,insert,jobs}=fixture(t);configure(env);
  await register();insert('one','group');
  const oldFetch=globalThis.fetch;t.after(()=>globalThis.fetch=oldFetch);
  let calls=0;
  globalThis.fetch=async()=>{calls++;return new Response(JSON.stringify({reason:'ServiceUnavailable'}),{status:503})};
  await dispatch(env);
  assert.equal(jobs()[0].done,0);assert.equal(jobs()[0].attempts,1);assert.ok(jobs()[0].next_at>Date.now());
  DB.prepare('UPDATE oauth_states SET expires=0 WHERE id=?').bind(session).run();
  await dispatch(env);assert.equal(calls,1);assert.equal(jobs().length,0);
});

test('defect and material subscriptions are independent and deliver vehicle destinations',async t=>{
  const {DB,env,jobs}=fixture(t);configure(env);
  const register=async(defects,materialBlocks,enabled=false)=>worker.fetch(new Request(origin+'/api/push/device',{
    method:'POST',headers:{'X-Fuhrpark-Session':token,Origin:origin,'X-CSRF-Token':'same-origin'},
    body:JSON.stringify({token:device,environment:'development',enabled,sound:true,defects,materialBlocks})
  }),env);
  const addDefect=id=>DB.prepare(`INSERT OR IGNORE INTO vehicle_defects(id,vehicle_id,callsign,description,assessment,contact,created_at)
    VALUES(?,'car','Car','Private details','Ja','Private contact',?)`).bind(id,Date.now()).run();
  const addMaterial=id=>DB.prepare(`INSERT INTO material_reports(id,vehicle_id,callsign,item,issue,description,assessment,contact,created_at)
    VALUES(?,'car','Car','Item','Fehlt','Private details','Nein','Private contact',?)`).bind(id,Date.now()).run();
  const block=(id,value)=>DB.prepare('UPDATE material_reports SET blocked=?,version=version+1 WHERE id=?').bind(value,id).run();
  let response=await register(true,true);assert.equal(response.status,200);
  assert.equal((await response.json()).materialBlocksSupported,true);
  addDefect('d');addDefect('d');addMaterial('m');addMaterial('m2');
  block('m',1);block('m',1);block('m2',1);
  assert.deepEqual(jobs().map(j=>j.kind).sort(),['defect','materialBlock']);
  const oldFetch=globalThis.fetch;t.after(()=>globalThis.fetch=oldFetch);
  const sent=[];globalThis.fetch=async(url,options)=>{sent.push(JSON.parse(options.body));return new Response(null,{status:200})};
  await dispatch(env);await dispatch(env);
  assert.equal(sent.length,2);
  for(const payload of sent) {assert.equal(payload.vehicleId,'car');assert.equal(payload.aps.sound,'default');assert.ok(!JSON.stringify(payload).includes('Private'));}
  assert.equal(sent.find(p=>p.kind==='defect').defectId,'d');
  assert.equal(sent.find(p=>p.kind==='materialBlock').materialId,'m');
  block('m',0);block('m2',0);block('m',1);
  assert.equal(jobs().filter(j=>j.kind==='materialBlock').length,2);
  addDefect('d2');await register(false,true);
  assert.equal(jobs().filter(j=>j.kind==='defect').length,0);
  assert.equal(jobs().filter(j=>j.kind==='materialBlock').length,2);
  await register(false,false);assert.equal(jobs().length,0);
  addDefect('d3');block('m',0);block('m',1);assert.equal(jobs().length,0);
});

test('material review triggers immediate push only for a successful new block',async t=>{
  const {DB,env}=fixture(t);configure(env);
  await worker.fetch(new Request(origin+'/api/push/device',{method:'POST',headers:{'X-Fuhrpark-Session':token,Origin:origin,'X-CSRF-Token':'same-origin'},
    body:JSON.stringify({token:device,environment:'development',enabled:false,sound:false,materialBlocks:true})}),env);
  DB.prepare('INSERT INTO users(email,roles) VALUES(?,?)').bind('material@fleet.test','["material"]').run();
  DB.prepare(`INSERT INTO material_reports(id,vehicle_id,callsign,item,issue,description,assessment,contact,created_at)
    VALUES('m','car','Car','Item','Fehlt','Description','Nein','',?)`).bind(Date.now()).run();
  const oldFetch=globalThis.fetch;t.after(()=>globalThis.fetch=oldFetch);
  const sent=[];globalThis.fetch=async(url,options)=>{sent.push(JSON.parse(options.body));return new Response(null,{status:200})};
  const review=version=>worker.fetch(new Request(origin+'/api/material/review',{method:'POST',headers:{'oai-authenticated-user-id':'material-user','oai-authenticated-user-email':'material@fleet.test',Origin:origin,'X-CSRF-Token':'same-origin'},
    body:JSON.stringify({id:'m',version,status:'In Bearbeitung',blocked:true,note:'Fehlendes Material',publicTitle:''})}),env);
  assert.equal((await review(1)).status,200);assert.equal(sent.length,1);
  assert.equal((await review(1)).status,409);assert.equal(sent.length,1);
  assert.equal((await review(2)).status,200);assert.equal(sent.length,1);
});

test('material reports reach material role and viewers get requests but not material reports',async t=>{
  const {DB,env,jobs}=fixture(t);configure(env);
  const register=body=>worker.fetch(new Request(origin+'/api/push/device',{
    method:'POST',headers:{'X-Fuhrpark-Session':token,Origin:origin,'X-CSRF-Token':'same-origin'},
    body:JSON.stringify({token:device,environment:'development',sound:true,enabled:true,defects:true,materialBlocks:true,materialReports:true,...body})
  }),env);
  const addMaterial=id=>DB.prepare(`INSERT INTO material_reports(id,vehicle_id,callsign,item,issue,description,assessment,contact,created_at)
    VALUES(?,'car','Car','Item','Fehlt','Private details','Ja','',?)`).bind(id,Date.now()).run();
  DB.prepare('INSERT INTO users(email,roles) VALUES(?,?)').bind('chef@fleet.test','["admin"]').run();
  DB.prepare('INSERT INTO users(email,roles) VALUES(?,?)').bind('viewer@fleet.test','["viewer"]').run();
  DB.prepare('UPDATE oauth_states SET verifier=? WHERE id=?').bind('viewer@fleet.test',session).run();
  let answer=await (await register({})).json();
  assert.deepEqual([answer.enabled,answer.defects,answer.materialBlocks,answer.materialReports],[true,true,true,false]);
  addMaterial('m1');assert.equal(jobs().length,0);
  DB.prepare('INSERT INTO users(email,roles) VALUES(?,?)').bind('material@fleet.test','["material"]').run();
  DB.prepare('UPDATE oauth_states SET verifier=? WHERE id=?').bind('material@fleet.test',session).run();
  answer=await (await register({})).json();
  assert.deepEqual([answer.enabled,answer.defects,answer.materialBlocks,answer.materialReports],[false,false,true,true]);
  addMaterial('m2');
  assert.deepEqual(jobs().map(j=>j.kind),['materialReport']);
  const oldFetch=globalThis.fetch;t.after(()=>globalThis.fetch=oldFetch);
  const sent=[];globalThis.fetch=async(url,options)=>{sent.push(JSON.parse(options.body));return new Response(null,{status:200})};
  await dispatch(env);
  assert.equal(sent.length,1);assert.equal(sent[0].kind,'materialReport');assert.equal(sent[0].materialId,'m2');
  assert.ok(!JSON.stringify(sent[0]).includes('Private'));
  // Rolle entzogen: wartende Mitteilungen verfallen.
  addMaterial('m3');
  DB.prepare('UPDATE users SET roles=? WHERE email=?').bind('["viewer"]','material@fleet.test').run();
  await dispatch(env);
  assert.equal(sent.length,1);assert.equal(jobs().filter(j=>j.done===0).length,0);
});
