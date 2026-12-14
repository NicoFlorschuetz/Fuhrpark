import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import worker from '../dist/server/index.js';
import {OrgDatabase,splitStatements} from '../org-db.mjs';
import {scopedPath} from '../platform.mjs';

const root='https://fuhrpark-planer.de';
const adminEmail='betrieb@example.test';
const plain=value=>typeof value==='boolean'?Number(value):value;

// D1-Hülle um node:sqlite (wie tests/sqlite-db.mjs, aber ohne Python).
function d1(db) {
  const run=(sql,args)=>{
    const rows=db.prepare(sql).all(...args.map(plain));
    const changes=/^\s*select/i.test(sql)?0:db.prepare('SELECT changes() AS c').get().c;
    return {success:true,results:rows.map(row=>({...row})),meta:{changes}};
  };
  const statement=(sql,args=[])=>({sql,args,bind:(...values)=>statement(sql,values),
    all:async()=>run(sql,args),run:async()=>run(sql,args),first:async()=>run(sql,args).results[0] ?? null});
  return {prepare:sql=>statement(sql),batch:async list=>{
    db.exec('BEGIN');
    try {const out=list.map(s=>run(s.sql,s.args));db.exec('COMMIT');return out;}
    catch (error) {db.exec('ROLLBACK');throw error;}
  }};
}
function database(dir) {
  const db=new DatabaseSync(':memory:');
  for (const file of readdirSync(dir).filter(name=>name.endsWith('.sql')).sort()) db.exec(readFileSync(dir+'/'+file,'utf8'));
  return db;
}
// Nachbau der Durable-Object-Umgebung: ctx.storage.sql auf node:sqlite.
function fakeNamespace() {
  const objects=new Map();
  const create=()=>{
    let db=new DatabaseSync(':memory:');
    const ctx={blockConcurrencyWhile:callback=>callback(),storage:{
      sql:{exec(sql,...args){
        const rows=db.prepare(sql).all(...args);
        const written=/^\s*select/i.test(sql)?0:db.prepare('SELECT changes() AS c').get().c;
        return {toArray:()=>rows.map(row=>({...row})),one:()=>({...rows[0]}),rowsWritten:written};
      }},
      transactionSync(callback){db.exec('BEGIN');try{const out=callback();db.exec('COMMIT');return out;}catch(error){db.exec('ROLLBACK');throw error;}},
      async deleteAll(){db=new DatabaseSync(':memory:');ctx.deleted=true;}
    }};
    return {ctx,object:new OrgDatabase(ctx)};
  };
  return {objects,idFromName:name=>name,get(id){
    if (!objects.has(id)) objects.set(id,create());
    const {object}=objects.get(id);
    return {fetch:(url,init)=>object.fetch(new Request(url,init))};
  }};
}
function memoryBucket() {
  const items=new Map();
  return {items,put:async(key,value)=>{items.set(key,value)},get:async key=>items.has(key)?{body:items.get(key)}:null,head:async key=>items.has(key)?{}:null,
    delete:async keys=>{for (const key of [].concat(keys)) items.delete(key)},
    list:async({prefix=''}={})=>({objects:[...items.keys()].filter(key=>key.startsWith(prefix)).map(key=>({key})),truncated:false})};
}
// Fängt Gmail-Aufrufe ab: Empfänger, Absenderzeile und Text der Mail.
function captureMail(t) {
  const sent=[], realFetch=globalThis.fetch;
  globalThis.fetch=async(url,options)=>{
    if (String(url).startsWith('https://gmail.googleapis.com/')) {
      const raw=JSON.parse(options.body).raw.replaceAll('-','+').replaceAll('_','/');
      const [head,body]=Buffer.from(raw,'base64').toString('utf8').split('\r\n\r\n');
      sent.push({to:/^To: (.*)$/m.exec(head)[1],from:/^From: (.*)$/m.exec(head)?.[1] || '',text:Buffer.from(body.replace(/\r\n/g,''),'base64').toString('utf8')});
      return Response.json({id:'sent'});
    }
    throw Error('Unerwarteter Abruf: '+url);
  };
  t.after(()=>{globalThis.fetch=realFetch});
  return sent;
}
const tokens=JSON.stringify({access_token:'test',refresh_token:'test',expiresAt:Date.now()+3600000});
function setup(t,{platformSender=true}={}) {
  const wue=database('drizzle'), platform=database('plattform-migrations');
  wue.prepare('INSERT INTO settings(name,value) VALUES(?,?)').run('mailTokens',tokens);
  wue.prepare('INSERT INTO users(email,roles) VALUES(?,?)').run('dispo@wue.test','["dispatch"]');
  if (platformSender) platform.prepare('INSERT INTO settings(name,value) VALUES(?,?)').run('mailTokens',tokens);
  const env={DB:d1(wue),PLATFORM:d1(platform),ORG_DB:fakeNamespace(),BUCKET:memoryBucket(),FUHRPARK_ADMIN_EMAIL:adminEmail,
    ACCESS_TEAM_DOMAIN:'team.example',ACCESS_AUD:'aud'};
  const jar={};
  const fetch=async(url,{method='GET',form,body,cookie,headers={}}={})=>{
    const init={method,headers:{...headers},redirect:'manual'};
    if (cookie) init.headers.Cookie=cookie;
    if (form) {init.body=new URLSearchParams(form).toString();init.headers['Content-Type']='application/x-www-form-urlencoded';init.headers.Origin=root;}
    if (body) {init.body=JSON.stringify(body);init.headers['Content-Type']='application/json';init.headers.Origin=root;}
    return worker.fetch(new Request(url,init),env,{waitUntil(){}});
  };
  return {env,fetch,jar,sent:captureMail(t),wue,platform};
}
const codeFrom=mail=>/\n(\d{6})\r?\n/.exec(mail.text)[1];
const cookieOf=response=>response.headers.get('Set-Cookie').split(';')[0];

test('Alle Migrationen laufen in der Datenbank einer neuen Organisation',()=>{
  const namespace=fakeNamespace();
  namespace.get('probe');
  const {ctx}=namespace.objects.get('probe');
  const tables=ctx.storage.sql.exec("SELECT name FROM sqlite_master WHERE type IN ('table','view','trigger')").toArray().map(row=>row.name);
  for (const name of ['users','requests','fleet_assets','push_devices','audit_log','material_report_push_insert']) assert.ok(tables.includes(name),name);
  assert.equal(ctx.storage.sql.exec('SELECT count(*) AS n FROM vehicles').one().n,0);
  const applied=ctx.storage.sql.exec('SELECT count(*) AS n FROM fuhrpark_migrations').one().n;
  assert.equal(applied,readdirSync('drizzle').filter(name=>/^\d{4}_.*\.sql$/.test(name)).length);
});

test('Trigger mit Semikolons bleiben eine Anweisung',()=>{
  const parts=splitStatements("CREATE TABLE a(x);\n--> statement-breakpoint\nCREATE TRIGGER t AFTER INSERT ON a BEGIN\n  INSERT INTO a VALUES('x;y');\n  DELETE FROM a;\nEND;\nSELECT 1;");
  assert.equal(parts.length,3);
  assert.match(parts[1],/^CREATE TRIGGER[\s\S]*END$/);
});

test('Pfade bekommen das Kürzel, Seiten der Startseite nicht',()=>{
  assert.equal(scopedPath('/api/requests','juhw'),'/juhw/api/requests');
  assert.equal(scopedPath('/juhw/verwaltung','juhw'),'/juhw/verwaltung');
  assert.equal(scopedPath('/datenschutz','juhw'),'/datenschutz');
  assert.equal(scopedPath('/','juhw'),'/');
  assert.equal(scopedPath('//evil.example/x','juhw'),'//evil.example/x');
  assert.equal(scopedPath('/wuerzburg','juhw'),'/juhw/wuerzburg');
});

test('Startseite fragt nach dem Kürzel und leitet weiter',async t=>{
  const {fetch}=setup(t);
  assert.equal((await fetch(root+'/')).status,200);
  const chooser=await fetch(root+'/anfrage');
  assert.match(await chooser.text(),/Kürzel der Organisation/);
  const go=await fetch(root+'/los?kuerzel=JUHW&ziel=anfrage');
  assert.equal(go.status,302);
  assert.equal(go.headers.get('Location'),root+'/juhw/anfrage');
  const unknown=await fetch(root+'/los?kuerzel=XYZ&ziel=login');
  assert.equal(unknown.status,404);
  assert.match(await unknown.text(),/keine Organisation/);
});

test('Alte Würzburger Adresse: Seiten ziehen um, API und App bleiben',async t=>{
  const {fetch}=setup(t);
  const page=await fetch('https://wuerzburg.fuhrpark-planer.de/maengelmeldung?fahrzeug=1');
  assert.equal(page.status,301);
  assert.equal(page.headers.get('Location'),root+'/juhw/maengelmeldung?fahrzeug=1');
  const api=await fetch('https://wuerzburg.fuhrpark-planer.de/api/vehicle-types');
  assert.equal(api.status,200);
  assert.ok(Array.isArray(await api.json()));
});

test('Seiten einer Organisation zeigen auf ihre eigenen Pfade',async t=>{
  const {fetch}=setup(t);
  const response=await fetch(root+'/juhw/anfrage');
  assert.equal(response.status,200);
  assert.equal(response.headers.get('Referrer-Policy'),'same-origin');
  const html=await response.text();
  assert.match(html,/window\.fuhrparkBase=b/);
  assert.doesNotMatch(html,/\s(?:href|src|action)="\/(?!juhw\/|datenschutz|impressum|nutzungsbedingungen|support|produkt|logo\.png|")/);
});

test('Plattform: anmelden, Organisation anlegen, dort anmelden, getrennte Daten',async t=>{
  const {fetch,sent,env}=setup(t);
  // Ohne Anmeldung gibt das Dashboard nichts heraus.
  assert.equal((await fetch(root+'/plattform/api/overview')).status,401);
  await fetch(root+'/plattform/api/code',{method:'POST',body:{email:'fremd@example.test'}});
  assert.equal(sent.length,0);
  await fetch(root+'/plattform/api/code',{method:'POST',body:{email:adminEmail}});
  assert.equal(sent.length,1);
  assert.equal(sent[0].from,'');
  const verify=await fetch(root+'/plattform/api/verify',{method:'POST',body:{email:adminEmail,code:codeFrom(sent[0])}});
  assert.equal(verify.status,200);
  assert.match(verify.headers.get('Set-Cookie'),/Path=\/plattform/);
  const platformCookie=cookieOf(verify);

  const reservedSlug=await fetch(root+'/plattform/api/create',{method:'POST',cookie:platformCookie,body:{name:'X',slug:'login',adminEmail:'a@b.test'}});
  assert.equal(reservedSlug.status,400);
  const created=await fetch(root+'/plattform/api/create',{method:'POST',cookie:platformCookie,body:{name:'Malteser Schweinfurt',slug:'SW',adminEmail:'chef@sw.test'}});
  assert.equal(created.status,200,await created.clone().text());
  const duplicate=await fetch(root+'/plattform/api/create',{method:'POST',cookie:platformCookie,body:{name:'Doppelt',slug:'sw',adminEmail:'x@sw.test'}});
  assert.equal(duplicate.status,409);
  const overview=await (await fetch(root+'/plattform/api/overview',{cookie:platformCookie})).json();
  assert.deepEqual(overview.organizations.map(org=>org.slug),['juhw','demo','sw']);
  assert.equal(overview.organizations[2].users,1);

  // Anmeldung in der neuen Organisation; der Code kommt über den Plattform-Absender.
  const form=await fetch(root+'/sw/login');
  assert.match(await form.text(),/Malteser Schweinfurt/);
  const requested=await fetch(root+'/sw/login/code',{method:'POST',form:{email:'chef@sw.test',return_to:'/login'}});
  assert.equal(requested.status,200);
  const mail=sent.at(-1);
  assert.equal(mail.to,'chef@sw.test');
  assert.match(mail.text,/Malteser Schweinfurt/);
  const wrong=await fetch(root+'/sw/login/verify',{method:'POST',form:{email:'chef@sw.test',code:'000000',return_to:'/login'}});
  assert.equal(wrong.status,401);
  const login=await fetch(root+'/sw/login/verify',{method:'POST',form:{email:'chef@sw.test',code:codeFrom(mail),return_to:'/verwaltung'}});
  assert.equal(login.status,303);
  assert.equal(login.headers.get('Location'),'/sw/verwaltung');
  assert.match(login.headers.get('Set-Cookie'),/Path=\/sw;/);
  const cookie=cookieOf(login);

  const page=await fetch(root+'/sw/verwaltung',{cookie});
  assert.equal(page.status,200);
  const bootstrap=await fetch(root+'/sw/api/bootstrap',{cookie});
  assert.equal(bootstrap.status,200);
  const state=await bootstrap.json();
  assert.equal(state.me.email,'chef@sw.test');
  assert.deepEqual(state.users.map(user=>user.email),['chef@sw.test']);
  assert.equal(state.redirect,root+'/sw/oauth/callback');

  // Ein Fahrzeug in SW taucht in Würzburg nicht auf.
  const saved=await fetch(root+'/sw/api/vehicles',{method:'POST',cookie,headers:{'X-CSRF-Token':'same-origin'},
    body:{name:'RTW Schweinfurt',type:'RTW',inspectionDate:''}});
  assert.equal(saved.status,200,await saved.clone().text());
  const names=async slug=>(await (await fetch(root+'/'+slug+'/api/defect-vehicles')).json()).map(vehicle=>vehicle.name);
  assert.deepEqual(await names('sw'),['RTW Schweinfurt']);
  assert.ok(!(await names('juhw')).includes('RTW Schweinfurt'));
  // Die SW-Sitzung gilt in Würzburg nicht.
  assert.equal((await fetch(root+'/juhw/api/bootstrap',{cookie})).status,403);
  // Das Verzeichnis kennt die Würzburger Benutzer nicht als SW-Benutzer.
  await fetch(root+'/sw/login/code',{method:'POST',form:{email:'dispo@wue.test',return_to:'/login'}});
  assert.notEqual(sent.at(-1).to,'dispo@wue.test');

  // Sperren und löschen.
  await fetch(root+'/plattform/api/update',{method:'POST',cookie:platformCookie,body:{slug:'sw',status:'gesperrt'}});
  assert.equal((await fetch(root+'/sw/login')).status,403);
  const badConfirm=await fetch(root+'/plattform/api/delete',{method:'POST',cookie:platformCookie,body:{slug:'sw',confirm:'nein'}});
  assert.equal(badConfirm.status,400);
  const removed=await fetch(root+'/plattform/api/delete',{method:'POST',cookie:platformCookie,body:{slug:'sw',confirm:'SW'}});
  assert.equal(removed.status,200);
  assert.ok(env.ORG_DB.objects.get('sw').ctx.deleted);
  assert.equal((await fetch(root+'/sw/login')).status,404);
  assert.equal((await fetch(root+'/plattform/api/delete',{method:'POST',cookie:platformCookie,body:{slug:'juhw',confirm:'juhw'}})).status,400);
});

test('Eigene Betreiberadresse hat Vorrang vor der Würzburger Startadresse',async t=>{
  const {fetch,sent,env}=setup(t);
  env.PLATFORM_ADMIN_EMAIL='betreiber@example.test';
  await fetch(root+'/plattform/api/code',{method:'POST',body:{email:adminEmail}});
  assert.equal(sent.length,0);
  await fetch(root+'/plattform/api/code',{method:'POST',body:{email:'betreiber@example.test'}});
  assert.equal(sent.at(-1).to,'betreiber@example.test');
});

test('Eigener Google-Client für den Plattform-Absender ersetzt die alte Verbindung',async t=>{
  const {fetch,sent}=setup(t);
  await fetch(root+'/plattform/api/code',{method:'POST',body:{email:adminEmail}});
  const verify=await fetch(root+'/plattform/api/verify',{method:'POST',body:{email:adminEmail,code:codeFrom(sent[0])}});
  const cookie=cookieOf(verify);
  const wrong=await fetch(root+'/plattform/api/client',{method:'POST',cookie,body:{web:{client_id:'x.apps.googleusercontent.com',client_secret:'s',redirect_uris:['https://example.test/cb']}}});
  assert.equal(wrong.status,400);
  const ok=await fetch(root+'/plattform/api/client',{method:'POST',cookie,body:{web:{client_id:'abc123def456ghi.apps.googleusercontent.com',client_secret:'s',redirect_uris:[root+'/plattform/oauth/callback']}}});
  assert.equal(ok.status,200);
  const overview=await (await fetch(root+'/plattform/api/overview',{cookie})).json();
  assert.equal(overview.sender.client,'eigen');
  assert.equal(overview.sender.connected,false);
  assert.ok(!JSON.stringify(overview).includes('"s"'));
});

test('Würzburg meldet sich unter /juhw mit Code an und behält den festen Absender',async t=>{
  const {fetch,sent}=setup(t);
  await fetch(root+'/juhw/login/code',{method:'POST',form:{email:'dispo@wue.test',return_to:'/login'}});
  assert.equal(sent.at(-1).to,'dispo@wue.test');
  assert.equal(sent.at(-1).from,'juh.fuhrpark@gmail.com');
  const login=await fetch(root+'/juhw/login/verify',{method:'POST',form:{email:'dispo@wue.test',code:codeFrom(sent.at(-1)),return_to:'/login'}});
  const cookie=cookieOf(login);
  const next=await fetch(root+'/juhw/login',{cookie});
  assert.equal(next.status,302);
  assert.equal(next.headers.get('Location'),root+'/juhw/verwaltung');

  // Meldekarte: der QR-Code führt mit Kürzel direkt zum Formular des Fahrzeugs.
  const vehicle='AK Wü 41/72/1', query='?fahrzeug='+encodeURIComponent(vehicle).replace(/%20/g,'+');
  const card=await (await fetch(root+'/juhw/verwaltung/meldekarte?fahrzeug='+encodeURIComponent(vehicle),{cookie})).text();
  assert.ok(card.includes(root+'/juhw/maengelmeldung?fahrzeug='),card.slice(0,300));
  // Früher gedruckte Karten ohne Kürzel finden die Organisation über das Fahrzeug.
  const old=await fetch(root+'/maengelmeldung'+query);
  assert.equal(old.status,302);
  assert.equal(old.headers.get('Location'),root+'/juhw/maengelmeldung'+query);
  assert.match(await (await fetch(root+'/maengelmeldung?fahrzeug=unbekannt')).text(),/Kürzel der Organisation/);
});

test('Früheres Kürzel WUE: Seiten ziehen nach /juhw um, App und Abos laufen weiter',async t=>{
  const {fetch}=setup(t);
  const page=await fetch(root+'/wue/maengelmeldung?fahrzeug=1');
  assert.equal(page.status,301);
  assert.equal(page.headers.get('Location'),root+'/juhw/maengelmeldung?fahrzeug=1');
  const api=await fetch(root+'/wue/api/vehicle-types');
  assert.equal(api.status,200);
  assert.ok(Array.isArray(await api.json()));
  assert.equal((await fetch(root+'/los?kuerzel=WUE&ziel=login')).status,404);
});

test('Fremde Seiten ohne Kürzel finden über den Referer zurück',async t=>{
  const {fetch}=setup(t);
  const response=await fetch(root+'/api/defect-photo/abc',{headers:{Referer:root+'/juhw/verwaltung'}});
  assert.equal(response.status,307);
  assert.equal(response.headers.get('Location'),'/juhw/api/defect-photo/abc');
  assert.equal((await fetch(root+'/api/irgendwas')).status,404);
});
