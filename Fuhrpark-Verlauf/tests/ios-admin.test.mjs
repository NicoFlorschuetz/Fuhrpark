import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
import {testDatabase} from './sqlite-db.mjs';

test('iOS preserves the selected section through sign-in and shares the admin pages',async t=>{
  const DB=testDatabase(t), admin='admin@example.test';
  const get=(path,email)=>worker.fetch(new Request('https://test.invalid'+path,{
    headers:email?{'oai-authenticated-user-id':email,'oai-authenticated-user-email':email}:{}
  }),{DB,FUHRPARK_ADMIN_EMAIL:admin});
  const path='/ios/verwaltung?bereich=anfragen';
  assert.equal((await get(path)).headers.get('location'),'/signin-with-chatgpt?return_to='+encodeURIComponent(path));
  assert.equal((await get(path,'other@example.test')).status,403);
  assert.equal((await get(path,admin)).headers.get('location'),'/ios/verwaltung#anfragen');
  const app=await (await get('/ios/verwaltung',admin)).text();
  const web=await (await get('/verwaltung',admin)).text();
  assert.match(web,/Zum Anfrageformular/);
  assert.doesNotMatch(app,/Zum Anfrageformular|Meldeformular öffnen|<form id="materialRole"/);
  assert.match(app,/href="\/ios\/verwaltung\/buchen"/);
  assert.match(app,/href="\/ios\/verwaltung\/meldekarte/);
  assert.deepEqual([...app.matchAll(/data-page="(.*?)"/g)].map(x=>x[1]),[...web.matchAll(/data-page="(.*?)"/g)].map(x=>x[1]));
  const booking=await (await get('/ios/verwaltung/buchen',admin)).text();
  assert.match(booking,/href="\/ios\/verwaltung#anfragen"/);
  assert.match(booking,/Verbindlich buchen/);
});
