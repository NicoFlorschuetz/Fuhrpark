import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
import {testDatabase} from './sqlite-db.mjs';

test('Verwaltungsadresse lässt sich in der App übertragen',async t=>{
  const DB=testDatabase(t), origin='https://test.invalid', env={DB,FUHRPARK_ADMIN_EMAIL:'Alt@Example.test'};
  const as=email=>({'oai-authenticated-user-id':email,'oai-authenticated-user-email':email});
  const page=email=>worker.fetch(new Request(origin+'/verwaltung',{headers:as(email)}),env);
  const post=(email,body)=>worker.fetch(new Request(origin+'/api/admin-email',{method:'POST',
    headers:{...as(email),Origin:origin,'Content-Type':'application/json','X-CSRF-Token':'same-origin'},body:JSON.stringify(body)}),env);

  assert.equal((await page('alt@example.test')).status,200);
  assert.match(await (await page('alt@example.test')).text(),/id="adminEmail"/);
  assert.equal((await post('fremd@example.test',{email:'fremd@example.test'})).status,403);
  assert.equal((await post('alt@example.test',{email:'kein-mail',confirm:'kein-mail'})).status,400);
  assert.equal((await post('alt@example.test',{email:'neu@example.test',confirm:'nue@example.test'})).status,400);
  assert.equal((await post('alt@example.test',{email:'neu@example.test'})).status,400);
  assert.equal((await page('alt@example.test')).status,200);

  const moved=await post('alt@example.test',{email:'Neu@Example.test',confirm:'neu@example.test '});
  assert.equal(moved.status,200);
  assert.deepEqual(await moved.json(),{email:'neu@example.test',changed:true});
  assert.equal((await page('alt@example.test')).status,403);
  assert.equal((await page('neu@example.test')).status,200);
});
