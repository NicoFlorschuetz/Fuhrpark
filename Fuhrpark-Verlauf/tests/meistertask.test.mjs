import test from 'node:test';
import assert from 'node:assert/strict';
import {testDatabase} from './sqlite-db.mjs';
import worker from '../dist/server/index.js';

test('MeisterTask: neue Mängel werden Aufgaben, Erledigt wird abgeglichen',async t=>{
  const DB=testDatabase(t);
  const origin='https://test.invalid',admin='fleet@test.invalid',dispo='dispo@test.invalid';
  const calls=[];
  const sections=[{id:12,name:'Erledigt',project_id:1,sequence:2},{id:11,name:'Offen',project_id:1,sequence:1}];
  const tasks=new Map();
  let nextTask=500;
  const realFetch=globalThis.fetch;
  t.after(()=>{globalThis.fetch=realFetch});
  globalThis.fetch=async(url,options={})=>{
    const target=new URL(String(url));
    assert.equal(target.origin,'https://www.meistertask.com');
    assert.equal(options.headers.Authorization,'Bearer geheim');
    const path=target.pathname.replace('/api','');
    calls.push({method:options.method || 'GET',path,body:typeof options.body==='string'?JSON.parse(options.body):options.body});
    const reply=value=>new Response(JSON.stringify(value),{headers:{'Content-Type':'application/json'}});
    if (path==='/projects') return reply([{id:1,token:'AdlG1kHk',name:'Material Fuhrparkmanagement'},{id:2,token:'x',name:'Leer'}]);
    if (path==='/sections') return reply(sections);
    const create=/^\/sections\/(\d+)\/tasks$/.exec(path);
    if (create && options.method==='POST') {
      const task={id:nextTask++,token:'T'+nextTask,status:1,project_id:1,section_id:Number(create[1]),created_at:new Date(Date.now()-600000).toISOString(),...JSON.parse(options.body)};
      tasks.set(task.id,task);return reply(task);
    }
    if (path==='/tasks') {
      assert.equal(target.searchParams.get('status'),'open');
      const page=Number(target.searchParams.get('page'));
      return reply(page===1?[...tasks.values()].filter(task=>task.status===1).sort((a,b)=>b.id-a.id):[]);
    }
    const one=/^\/tasks\/(\d+)$/.exec(path);
    if (one && tasks.has(Number(one[1]))) {
      const task=tasks.get(Number(one[1]));
      if (options.method==='PUT') Object.assign(task,JSON.parse(options.body));
      return reply(task);
    }
    if (/^\/tasks\/\d+\/attachments$/.test(path)) return reply({id:1});
    return new Response('{}',{status:404});
  };
  let env={DB,FUHRPARK_ADMIN_EMAIL:admin};
  let ip=1;
  function call(path,email,body) {
    const headers=email?{'oai-authenticated-user-id':email,'oai-authenticated-user-email':email}:{};
    if(body)Object.assign(headers,{Origin:origin,'X-CSRF-Token':'same-origin','Content-Type':'application/json','CF-Connecting-IP':'198.51.100.'+(ip++)});
    return worker.fetch(new Request(origin+path,{headers,method:body?'POST':'GET',body:body && JSON.stringify(body)}),env);
  }
  async function tick() {
    const jobs=[];
    await worker.scheduled({},env,{waitUntil:promise=>jobs.push(promise)});
    await Promise.all(jobs);
  }
  assert.equal((await call('/api/users/save',admin,{email:dispo,roles:['dispatch']})).status,200);
  const ktw=(await (await call('/api/defect-vehicles')).json()).find(v=>v.type==='KTW');
  const report=(k,description,extra={})=>call('/api/defect-report',null,{requestKey:k.repeat(32),area:'fleet',vehicleId:ktw.id,description,assessment:'Bedingt',contact:'Anna 0171',...extra});

  // Ohne Zugangsschlüssel: nicht verfügbar, nichts wird vorgemerkt.
  assert.equal((await (await call('/api/meistertask',admin)).json()).available,false);
  assert.equal((await report('a','Vorher gemeldet')).status,201);

  env={...env,MEISTERTASK_TOKEN:'geheim'};
  assert.equal((await call('/api/meistertask',dispo)).status,403);
  assert.equal((await call('/api/meistertask',dispo,{fleet:11,material:null,sync:true})).status,403);
  const state=await (await call('/api/meistertask',admin)).json();
  assert.equal(state.available,true);
  assert.deepEqual(state.projects.map(p=>[p.name,p.sections.map(s=>s.name)]),[['Material Fuhrparkmanagement',['Offen','Erledigt']]]);
  assert.equal((await call('/api/meistertask',admin,{fleet:99,material:null,sync:true})).status,400);
  const saved=await (await call('/api/meistertask',admin,{fleet:'11',material:null,sync:true})).json();
  assert.equal(saved.config.fleet.sectionName,'Offen');assert.equal(saved.config.material,null);

  // Neue Fahrzeugmeldung → Aufgabe in Spalte 11 (alte Meldungen nicht nachträglich).
  calls.length=0;
  assert.equal((await report('b','Schiebetür klemmt\nBeim Schließen hakt es.')).status,201);
  const created=calls.filter(c=>c.method==='POST' && c.path==='/sections/11/tasks');
  assert.equal(created.length,1);
  assert.equal(created[0].body.name,ktw.name+' – Schiebetür klemmt');
  assert.match(created[0].body.notes,/\*\*Weiter einsetzbar:\*\* Bedingt/);
  assert.match(created[0].body.notes,/Anna 0171/);
  assert.equal(tasks.size,1);
  // Materialmängel sind ausgeschaltet.
  assert.equal((await report('c','Fehlt komplett',{area:'material',item:'Absaugpumpe',issue:'Fehlt'})).status,201);
  assert.equal(tasks.size,1);

  // In MeisterTask erledigt → Mangel behoben (Zeitplan, höchstens alle fünf Minuten je Aufgabe).
  const first=[...tasks.values()][0];
  first.status=2;
  await DB.prepare('UPDATE meistertask_tasks SET checked_at=0').run();
  await tick();
  const defects=async()=>(await (await call('/api/bootstrap',admin)).json()).defects;
  const fixed=(await defects()).find(d=>d.description.startsWith('Schiebetür'));
  assert.equal(fixed.status,'Behoben');
  assert.equal(fixed.history.at(-1).note,'In MeisterTask als erledigt markiert.');
  const audit=await (await call('/api/audit',admin)).json();
  assert.ok(audit.entries.some(e=>e.action==='In MeisterTask erledigt'));

  // Im Fuhrparkplaner behoben → Aufgabe wird erledigt.
  assert.equal((await report('d','Blaulicht defekt')).status,201);
  const second=[...tasks.values()][1];
  const open=(await defects()).find(d=>d.description==='Blaulicht defekt');
  assert.equal((await call('/api/defect-review',admin,{id:open.id,version:open.version,status:'Behoben',blocked:false,note:'Lampe getauscht'})).status,200);
  await tick();
  assert.equal(second.status,2);
  const states=(await DB.prepare('SELECT state FROM meistertask_tasks ORDER BY created_at').all()).results.map(r=>r.state);
  assert.deepEqual(states,['done','done']);

  // Fehler beim Anlegen: bleibt vorgemerkt und wird später erneut gesendet.
  const working=globalThis.fetch;
  globalThis.fetch=async(url,options)=>String(url).includes('/sections/11/tasks')?new Response('{}',{status:503}):working(url,options);
  assert.equal((await report('e','Reifen platt')).status,201);
  const waiting=await DB.prepare("SELECT state,attempts,error FROM meistertask_tasks WHERE state='pending'").first();
  assert.equal(waiting.attempts,1);assert.match(waiting.error,/503/);
  globalThis.fetch=working;
  await DB.prepare('UPDATE meistertask_tasks SET retry_at=0').run();
  await tick();
  assert.equal(tasks.size,3);

  // Je Fahrzeug: Spalte mit dem Namen des Fahrzeugs, sonst Ausweich-Spalte; Zuordnung aus den Einstellungen gewinnt.
  const fleet=await (await call('/api/defect-vehicles')).json();
  const other=fleet.find(v=>v.id!==ktw.id);
  sections.push({id:20,name:ktw.name.split(' ').pop(),project_id:1,sequence:3},{id:21,name:'Sonstiges',project_id:1,sequence:4});
  assert.equal((await call('/api/meistertask',admin,{fleet:{section:11,perVehicle:true,vehicles:{[other.id]:99}},material:null,sync:true})).status,400);
  const per=await (await call('/api/meistertask',admin,{fleet:{section:11,perVehicle:true,vehicles:{[other.id]:21}},material:null,sync:true})).json();
  assert.equal(per.config.fleet.perVehicle,true);
  calls.length=0;
  assert.equal((await report('f','Spiegel lose')).status,201);
  const hupe=await call('/api/defect-report',null,{requestKey:'1'.repeat(32),area:'fleet',vehicleId:other.id,description:'Hupe leise',assessment:'Ja',contact:''});assert.equal(hupe.status,201,await hupe.clone().text());
  assert.deepEqual(calls.filter(c=>c.method==='POST' && c.path.endsWith('/tasks')).map(c=>c.path),['/sections/20/tasks','/sections/21/tasks']);
  // Bewusst die Ausweich-Spalte (null), obwohl eine passende Spalte existiert.
  await call('/api/meistertask',admin,{fleet:{section:11,perVehicle:true,vehicles:{[ktw.id]:null}},material:null,sync:true});
  calls.length=0;
  assert.equal((await report('2','Wischer schmiert')).status,201);
  assert.deepEqual(calls.filter(c=>c.method==='POST' && c.path.endsWith('/tasks')).map(c=>c.path),['/sections/11/tasks']);

  // Rückrichtung: neue Aufgaben in Fahrzeug-Spalten werden Mängel – nur ab Stichtag, nicht aus der
  // Ausweich-Spalte, nicht ganz frisch, nicht aus anderen Boards und nie die eigenen.
  const choice={section:11,perVehicle:true,vehicles:{[other.id]:21},importTasks:true};
  const withImport=await (await call('/api/meistertask',admin,{fleet:choice,material:null,sync:true})).json();
  assert.ok(withImport.config.fleet.importSince>Date.now()-60000);
  await DB.prepare("UPDATE settings SET value=json_set(value,'$.fleet.importSince',?) WHERE name='meistertask'").bind(Date.now()-3600000).run();
  const ago=minutes=>new Date(Date.now()-minutes*60000).toISOString();
  for (const [id,section,project,minutes,name] of [[900,20,1,10,'Kratzer am Spiegel'],[901,11,1,10,'Allgemein'],[902,20,1,1,'Zu frisch'],
    [903,20,2,10,'Anderes Board'],[904,20,1,120,'Vor dem Stichtag'],[905,21,1,20,'Hupe schnarrt']])
    tasks.set(id,{id,token:'X'+id,name,notes:id===900?'Beifahrerseite':'',status:1,project_id:project,section_id:section,section_name:String(section),created_at:ago(minutes)});
  const before=(await defects()).length;
  await DB.prepare("DELETE FROM settings WHERE name='meistertaskImportAt'").run();
  await tick();
  const imported=(await defects()).filter(d=>d.history.some(h=>h.kind==='meistertask'));
  assert.deepEqual(imported.map(d=>[d.vehicleId,d.description,d.status,d.assessment]).sort(),
    [[ktw.id,'Kratzer am Spiegel\n\nBeifahrerseite','Neu','Unsicher'],[other.id,'Hupe schnarrt','Neu','Unsicher']].sort());
  assert.equal((await defects()).length,before+2);
  assert.ok((await (await call('/api/audit',admin)).json()).entries.some(e=>e.action==='Mangel aus MeisterTask übernommen'));
  // Kein zweites Mal; erledigt in MeisterTask → behoben.
  await DB.prepare("DELETE FROM settings WHERE name='meistertaskImportAt'").run();
  tasks.get(900).status=2;
  await DB.prepare('UPDATE meistertask_tasks SET checked_at=0').run();
  await tick();
  assert.equal((await defects()).length,before+2);
  assert.equal((await defects()).find(d=>d.description.startsWith('Kratzer')).status,'Behoben');
  // Ausschalten: Stichtag fällt weg.
  const off=await (await call('/api/meistertask',admin,{fleet:{...choice,importTasks:false},material:null,sync:true})).json();
  assert.equal(off.config.fleet.importSince,null);

  // Demo (Apple-Prüfzugang) und andere Organisationen bleiben außen vor.
  env={...env,REVIEW_DEMO:true};
  assert.equal((await (await call('/api/meistertask',admin)).json()).available,false);
});
