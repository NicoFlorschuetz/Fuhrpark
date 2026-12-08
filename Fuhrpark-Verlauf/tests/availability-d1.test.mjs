import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
import {testDatabase} from './sqlite-db.mjs';

test('An all-day RTW request can be checked under the production compound SELECT limit',async t=>{
  const DB=testDatabase(t),origin='https://test.invalid',email='admin@test.invalid';
  const env={DB,FUHRPARK_ADMIN_EMAIL:email};
  const id='a'.repeat(32),start='2026-12-05T00:00',end='2026-12-07T00:00';
  const row={id,requestedType:'RTW',vehicle:'RTW angefragt',start,end,allDay:true,status:'Offen'};
  DB.prepare('INSERT INTO requests(id,data) VALUES(?,?)').bind(id,JSON.stringify(row)).run();
  DB.prepare('INSERT INTO settings(name,value) VALUES(?,?)').bind('tokens',JSON.stringify({access_token:'test',expiresAt:Date.now()+600000})).run();
  t.mock.method(globalThis,'fetch',async()=>Response.json({items:[]}));
  async function post(path,fields={}) {
    const req=new Request(origin+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-CSRF-Token':'same-origin','oai-authenticated-user-id':'test','oai-authenticated-user-email':email},
      body:JSON.stringify({requestId:id,start,end,...fields})});
    const response=await worker.fetch(req,env);
    const data=await response.json();assert.equal(response.status,200,data.error);return data;
  }
  const car='AK Wü 41/71/70';
  const options=await post('/api/vehicle-suggestions');
  assert.equal(options.find(v=>v.id===car).reason,'');
  const hold={token:'b'.repeat(32),vehicleId:car};
  assert.equal((await post('/api/edit-hold',hold)).held,true);
  DB.prepare("UPDATE vehicles SET workshop=1 WHERE id=?").bind(car).run();
  DB.prepare("INSERT INTO vehicle_defects(id,vehicle_id,callsign,description,assessment,contact,created_at,status,blocked) VALUES('d',?,?,'Test','Nein','',0,'Bekannt',1)").bind(car,car).run();
  DB.prepare("INSERT INTO material_reports(id,vehicle_id,callsign,item,issue,description,assessment,contact,created_at,blocked) VALUES('m',?,?,'Test','Defekt','Test','Nein','',0,1)").bind(car,car).run();
  const result=await post('/api/edit-hold',hold);
  assert.equal(result.held,false);
  assert.deepEqual(result.blocked.filter(v=>v.vehicle===car).map(v=>v.reason).sort(),['Fahrzeug in der Werkstatt','Materialsperre','Wegen Mangel gesperrt']);
});
