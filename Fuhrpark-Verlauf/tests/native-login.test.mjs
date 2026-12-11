import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
import {testDatabase} from './sqlite-db.mjs';

const origin='https://test.invalid';

// Fängt die Gmail-Aufrufe ab und liest den Code aus der versendeten Nachricht.
function captureMail(t) {
  const sent=[];
  const realFetch=globalThis.fetch;
  globalThis.fetch=async(url,options)=>{
    if (String(url).startsWith('https://gmail.googleapis.com/')) {
      const raw=JSON.parse(options.body).raw.replaceAll('-','+').replaceAll('_','/');
      const mime=Buffer.from(raw,'base64').toString('utf8');
      const [head,body]=mime.split('\r\n\r\n');
      sent.push({to:/^To: (.*)$/m.exec(head)[1],text:Buffer.from(body.replace(/\r\n/g,''),'base64').toString('utf8')});
      return Response.json({id:'sent'});
    }
    throw Error('Unerwarteter Abruf: '+url);
  };
  t.after(()=>{globalThis.fetch=realFetch});
  return sent;
}
async function setup(t) {
  const DB=testDatabase(t);
  const tokens={access_token:'test',refresh_token:'test',expiresAt:Date.now()+3600000};
  await DB.batch([
    DB.prepare('INSERT INTO settings(name,value) VALUES(?,?)').bind('mailTokens',JSON.stringify(tokens)),
    DB.prepare('INSERT INTO settings(name,value) VALUES(?,?)').bind('materialManagerEmail',JSON.stringify('lager@example.test'))
  ]);
  const env={DB,FUHRPARK_ADMIN_EMAIL:'chef@example.test'};
  const post=(path,body,ip='203.0.113.7')=>worker.fetch(new Request(origin+path,{method:'POST',
    headers:{'Content-Type':'application/json','CF-Connecting-IP':ip},body:JSON.stringify(body)}),env);
  return {DB,env,post,sent:captureMail(t)};
}
const codeFrom=mail=>/\n(\d{6})\r?\n/.exec(mail.text)[1];

test('App-Anmeldung per E-Mail-Code liefert eine Gerätesitzung',async t=>{
  const {post,sent,env}=await setup(t);
  const asked=await post('/ios/code',{email:' Chef@Example.test '});
  assert.equal(asked.status,200);
  assert.deepEqual(await asked.json(),{sent:true});
  assert.equal(sent.length,1);
  assert.equal(sent[0].to,'chef@example.test');
  const code=codeFrom(sent[0]);

  const verified=await post('/ios/verify',{email:'chef@example.test',code});
  assert.equal(verified.status,200);
  const {token}=await verified.json();
  assert.match(token,/^[a-f0-9]{64}$/);

  const session=await worker.fetch(new Request(origin+'/api/session',{headers:{'X-Fuhrpark-Session':token}}),env);
  assert.equal(session.status,200);
  assert.deepEqual((await session.json()).roles,['fleet']);

  // Ein Code gilt nur einmal.
  assert.equal((await post('/ios/verify',{email:'chef@example.test',code})).status,401);
});

test('Materialwart erhält nur seinen Bereich',async t=>{
  const {post,sent,env}=await setup(t);
  await post('/ios/code',{email:'lager@example.test'});
  const {token}=await (await post('/ios/verify',{email:'lager@example.test',code:codeFrom(sent[0])})).json();
  const session=await worker.fetch(new Request(origin+'/api/session',{headers:{'X-Fuhrpark-Session':token}}),env);
  assert.deepEqual((await session.json()).roles,['material']);
});

test('Fremde Adressen bekommen dieselbe Antwort, aber keinen Code',async t=>{
  const {post,sent}=await setup(t);
  const asked=await post('/ios/code',{email:'fremd@example.test'});
  assert.equal(asked.status,200);
  assert.deepEqual(await asked.json(),{sent:true});
  assert.equal(sent.length,0);
  assert.equal((await post('/ios/verify',{email:'fremd@example.test',code:'123456'})).status,401);
  assert.equal((await post('/ios/code',{email:'kein-mail'})).status,400);
  assert.equal((await post('/ios/verify',{email:'chef@example.test',code:'12'})).status,400);
});

test('Nach fünf Fehlversuchen ist der Code verbraucht',async t=>{
  const {post,sent}=await setup(t);
  await post('/ios/code',{email:'chef@example.test'});
  const code=codeFrom(sent[0]);
  const wrong=code==='000000'?'111111':'000000';
  for (let attempt=1;attempt<5;attempt++) {
    const response=await post('/ios/verify',{email:'chef@example.test',code:wrong});
    assert.equal(response.status,401);
    assert.match((await response.json()).error,/stimmt nicht/);
  }
  assert.match((await (await post('/ios/verify',{email:'chef@example.test',code:wrong})).json()).error,/Zu viele/);
  assert.equal((await post('/ios/verify',{email:'chef@example.test',code})).status,401);
});

test('Abgelaufene Codes und entzogene Rollen geben keine Sitzung',async t=>{
  const {DB,post,sent}=await setup(t);
  await post('/ios/code',{email:'lager@example.test'});
  await DB.prepare("UPDATE oauth_states SET expires=? WHERE id LIKE 'device-otp:%'").bind(Date.now()-1).run();
  assert.match((await (await post('/ios/verify',{email:'lager@example.test',code:codeFrom(sent[0])})).json()).error,/abgelaufen/);

  await post('/ios/code',{email:'lager@example.test'});
  await DB.prepare('UPDATE settings SET value=? WHERE name=?').bind(JSON.stringify(''),'materialManagerEmail').run();
  assert.equal((await post('/ios/verify',{email:'lager@example.test',code:codeFrom(sent[1])})).status,403);
});

test('Code-Anforderungen sind je Adresse begrenzt',async t=>{
  const {post,sent}=await setup(t);
  for (let i=0;i<5;i++) assert.equal((await post('/ios/code',{email:'chef@example.test'},'198.51.100.'+i)).status,200);
  assert.equal((await post('/ios/code',{email:'chef@example.test'},'198.51.100.9')).status,429);
  assert.equal(sent.length,5);
});
