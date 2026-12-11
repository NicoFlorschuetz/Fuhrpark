import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
import {testDatabase} from './sqlite-db.mjs';

const team='fuhrpark-test.cloudflareaccess.com', aud='aud-fuhrpark-test';
const b64url=data=>Buffer.from(data).toString('base64url');

async function signer() {
  const pair=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
  const jwk={...await crypto.subtle.exportKey('jwk',pair.publicKey),kid:'k1'};
  const sign=async(claims,key=pair.privateKey)=>{
    const head=b64url(JSON.stringify({alg:'RS256',kid:'k1',typ:'JWT'}));
    const body=b64url(JSON.stringify(claims));
    const signature=await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,new TextEncoder().encode(head+'.'+body));
    return head+'.'+body+'.'+b64url(new Uint8Array(signature));
  };
  return {jwk,sign};
}

test('Cloudflare Access: signierte Anmeldung erzeugt eine Sitzung, gefälschte nicht',async t=>{
  const DB=testDatabase(t), admin='admin@example.test';
  const env={DB,FUHRPARK_ADMIN_EMAIL:admin,ACCESS_TEAM_DOMAIN:team,ACCESS_AUD:aud,PUBLIC_ORIGIN:'https://wuerzburg.example.test'};
  const {jwk,sign}=await signer();
  const other=await signer();
  const realFetch=globalThis.fetch;
  globalThis.fetch=async input=>{
    if (String(input)==='https://'+team+'/cdn-cgi/access/certs') return Response.json({keys:[jwk]});
    return realFetch(input);
  };
  t.after(()=>{globalThis.fetch=realFetch});
  const origin='https://wuerzburg.example.test';
  const get=(path,extra={})=>worker.fetch(new Request(origin+path,{headers:extra}),env);
  const now=Math.floor(Date.now()/1000);
  const claims={aud:[aud],iss:'https://'+team,sub:'user-1',email:'Admin@Example.test',exp:now+600,iat:now};

  assert.equal((await get('/verwaltung')).headers.get('location'),'/login?return_to=%2Fverwaltung');
  assert.match(await (await get('/login?return_to=%2Fverwaltung')).text(),/href="\/anmelden\?return_to=%2Fverwaltung"/);
  assert.match(await (await get('/login?return_to=%2F%2Fevil.example')).text(),/href="\/anmelden\?return_to=%2Flogin"/);
  // Ohne Cookie zählen ChatGPT-Header im Access-Modus nicht.
  assert.equal((await get('/verwaltung',{'oai-authenticated-user-id':'x','oai-authenticated-user-email':admin})).status,302);

  for (const bad of [
    await sign({...claims,aud:['fremd']}),
    await sign({...claims,iss:'https://fremd.cloudflareaccess.com'}),
    await sign({...claims,exp:now-10}),
    await other.sign(claims),
    'kein.jwt.token'
  ]) assert.equal((await get('/anmelden?return_to=%2Fverwaltung',{'Cf-Access-Jwt-Assertion':bad})).status,401);
  assert.equal((await get('/anmelden')).status,401);

  const login=await get('/anmelden?return_to=%2Fverwaltung',{'Cf-Access-Jwt-Assertion':await sign(claims)});
  assert.equal(login.status,302);
  assert.equal(login.headers.get('location'),'/verwaltung');
  const cookie=login.headers.get('set-cookie');
  assert.match(cookie,/^fp_session=[a-f0-9]{64}; Path=\/; Max-Age=43200; HttpOnly; Secure; SameSite=Lax$/);
  const session=cookie.split(';')[0];

  const page=await get('/verwaltung',{Cookie:session});
  assert.equal(page.status,200);
  const html=await page.text();
  assert.match(html,/href="\/abmelden\?return_to=%2F"/);
  assert.doesNotMatch(html,/chatgpt/i);

  // Offene Weiterleitungen sind ausgeschlossen.
  const evil=await get('/anmelden?return_to=%2F%2Fevil.example',{'Cf-Access-Jwt-Assertion':await sign(claims)});
  assert.equal(evil.headers.get('location'),'/login');

  const logout=await get('/abmelden',{Cookie:session});
  assert.equal(logout.headers.get('location'),'/cdn-cgi/access/logout');
  assert.match(logout.headers.get('set-cookie'),/Max-Age=0/);
  assert.equal((await get('/verwaltung',{Cookie:session})).status,302);

  const loginPage=await (await get('/login')).text();
  assert.match(loginPage,/Mit E-Mail anmelden/);
});
