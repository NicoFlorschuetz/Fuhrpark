import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
import {testDatabase} from './sqlite-db.mjs';

test('Several open requests are checked in one call and a missing request fails only its own item',async t=>{
  const DB=testDatabase(t),origin='https://test.invalid',email='admin@test.invalid';
  const env={DB,FUHRPARK_ADMIN_EMAIL:email};
  const first='a'.repeat(32),second='b'.repeat(32),start='2026-12-05T08:00',end='2026-12-05T12:00';
  for (const id of [first,second]) {
    const row={id,requestedType:'RTW',vehicle:'RTW angefragt',start,end,allDay:false,status:'Offen'};
    DB.prepare('INSERT INTO requests(id,data) VALUES(?,?)').bind(id,JSON.stringify(row)).run();
  }
  t.mock.method(globalThis,'fetch',async()=>Response.json({items:[]}));
  async function post(path,body) {
    const req=new Request(origin+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-CSRF-Token':'same-origin','oai-authenticated-user-id':'test','oai-authenticated-user-email':email},
      body:JSON.stringify(body)});
    const response=await worker.fetch(req,env);
    return {status:response.status,data:await response.json()};
  }
  const items=[first,second,'missing',first].map(requestId=>({requestId,start,end}));
  const {status,data}=await post('/api/vehicle-suggestions/batch',{items});
  assert.equal(status,200,data.error);
  assert.deepEqual(Object.keys(data.results).sort(),[first,second,'missing'].sort());
  const single=await post('/api/vehicle-suggestions',{requestId:first,start,end});
  assert.deepEqual(data.results[first].options,single.data);
  assert.ok(data.results[second].options.length>0);
  assert.equal(data.results.missing.error,'Die Anfrage existiert nicht mehr.');

  const tooMany=await post('/api/vehicle-suggestions/batch',{items:Array.from({length:51},()=>({requestId:first,start,end}))});
  assert.equal(tooMany.status,400);
});
