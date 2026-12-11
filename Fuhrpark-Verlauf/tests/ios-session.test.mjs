import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {testDatabase} from './sqlite-db.mjs';
import worker from '../dist/server/index.js';

test('device login binds the administrator and verifier, expires and revokes sessions',async t=>{
  const DB=testDatabase(t),origin='https://fleet.invalid',admin='admin@fleet.test';
  const env={DB,FUHRPARK_ADMIN_EMAIL:admin};
  const get=(path,init)=>worker.fetch(new Request(origin+path,init),env);
  const hash=s=>createHash('sha256').update(s).digest('hex');
  const verifier='4'.repeat(64),path='/ios/login?challenge='+hash(verifier)+'&state='+'6'.repeat(64);
  const headers={'oai-authenticated-user-id':'test-admin','oai-authenticated-user-email':admin,Origin:origin};
  assert.equal((await get(path)).status,302);
  assert.equal((await get(path,{headers:{...headers,'oai-authenticated-user-email':'other'}})).status,403);
  assert.equal((await get(path,{method:'POST',headers:{...headers,Origin:'https://else.invalid'}})).status,403);
  const confirmation=await get(path,{headers});
  assert.equal(confirmation.status,200);
  assert.equal(confirmation.headers.get('referrer-policy'),'same-origin');
  for (const originValue of [null,'null']) {
    const invalidHeaders=new Headers(headers);
    if (originValue===null) invalidHeaders.delete('Origin');
    else invalidHeaders.set('Origin',originValue);
    assert.equal((await get(path,{method:'POST',headers:invalidHeaders})).status,403);
  }
  const authorised=await get(path,{method:'POST',headers});
  const code=new URL(authorised.headers.get('location')).searchParams.get('code');
  const exchange=v=>get('/ios/exchange',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code,verifier:v})});
  assert.equal((await exchange('5'.repeat(64))).status,401);
  const {token}=await (await exchange(verifier)).json();
  assert.equal((await exchange(verifier)).status,401);
  const device={'X-Fuhrpark-Session':token};
  assert.equal((await get('/api/bootstrap',{headers:device})).status,200);
  env.FUHRPARK_ADMIN_EMAIL='other@fleet.test';
  assert.equal((await get('/api/bootstrap',{headers:device})).status,401);
  env.FUHRPARK_ADMIN_EMAIL=admin;
  assert.equal((await get('/api/device-logout',{method:'POST',headers:device})).status,200);
  assert.equal((await get('/api/bootstrap',{headers:device})).status,401);
});


test('material iOS sessions cannot access fleet administration and are revoked with the role', async t => {
  const DB=testDatabase(t),origin='https://fleet.invalid',admin='admin@fleet.test',manager='material@fleet.test';
  const env={DB,FUHRPARK_ADMIN_EMAIL:admin};
  const get=(path,init)=>worker.fetch(new Request(origin+path,init),env);
  const auth={'oai-authenticated-user-id':'admin','oai-authenticated-user-email':admin,Origin:origin,'X-CSRF-Token':'same-origin','Content-Type':'application/json'};
  const role=email=>email?get('/api/users/save',{method:'POST',headers:auth,body:JSON.stringify({email,roles:['material']})})
    :get('/api/users/delete',{method:'POST',headers:auth,body:JSON.stringify({email:manager})});
  assert.equal((await role(manager)).status,200);
  const verifier='7'.repeat(64),challenge=createHash('sha256').update(verifier).digest('hex');
  const response=await get('/ios/login?challenge='+challenge+'&state='+'8'.repeat(64),{method:'POST',headers:{...auth,'oai-authenticated-user-id':'material-user','oai-authenticated-user-email':manager}});
  assert.equal(response.status,303);
  const code=new URL(response.headers.get('location')).searchParams.get('code');
  const exchange=await get('/ios/exchange',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code,verifier})});
  assert.equal(exchange.status,200);
  const {token}=await exchange.json(),headers={'X-Fuhrpark-Session':token};
  assert.equal((await get('/api/material/list',{headers})).status,200);
  assert.equal((await get('/api/bootstrap',{headers})).status,403);
  assert.equal((await role('')).status,200);
  assert.equal((await get('/api/material/list',{headers})).status,401);
});
