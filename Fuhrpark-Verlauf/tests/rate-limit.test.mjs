import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
import {testDatabase} from './sqlite-db.mjs';

test('Public forms are limited per address and hour, the administration is not',async t=>{
  const DB=testDatabase(t),origin='https://limit.invalid',admin='admin@limit.invalid';
  const env={DB,FUHRPARK_ADMIN_EMAIL:admin};
  const post=(path,ip,asAdmin=false)=>worker.fetch(new Request(origin+path,{method:'POST',body:'{}',headers:{
    Origin:origin,'Content-Type':'application/json','X-CSRF-Token':'same-origin',...(ip?{'CF-Connecting-IP':ip}:{}),
    ...(asAdmin?{'oai-authenticated-user-id':'admin','oai-authenticated-user-email':admin}:{})}}),env);
  for (let i=0;i<10;i++) assert.notEqual((await post('/api/requests','198.51.100.7')).status,429);
  const blocked=await post('/api/requests','198.51.100.7');
  assert.equal(blocked.status,429);
  assert.ok(Number(blocked.headers.get('Retry-After'))>=60);
  assert.match((await blocked.json()).error,/später/);
  assert.notEqual((await post('/api/requests','198.51.100.8')).status,429,'other addresses keep their own budget');
  assert.notEqual((await post('/api/defect-report','198.51.100.7')).status,429,'each form has its own budget');
  const stored=DB.prepare('SELECT bucket FROM rate_limits').all().results.map(r=>r.bucket).join(' ');
  assert.doesNotMatch(stored,/198\.51/,'addresses are stored only as hashes');
  for (let i=0;i<12;i++) assert.notEqual((await post('/api/defect-review','198.51.100.7',true)).status,429);
});
