import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
import {testDatabase} from './sqlite-db.mjs';

test('HU planning, duplicate protection and atomic return with a new due date',async t=>{
  const DB=testDatabase(t),origin='https://fleet.test',email='admin@example.test';
  const env={DB,FUHRPARK_ADMIN_EMAIL:email};
  const post=async(path,data)=>worker.fetch(new Request(origin+'/api/workshop/'+path,{
    method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-CSRF-Token':'same-origin',
      'oai-authenticated-user-id':'test-admin','oai-authenticated-user-email':email},body:JSON.stringify(data)
  }),env);
  const vehicleId=DB.prepare('SELECT id FROM vehicles LIMIT 1').first().id;
  const id='1'.repeat(32),date='2026-12-12';
  const body={id,vehicleId,version:0,isInspection:true,shop:'Prüfstelle',kind:'Kfz-Werkstatt',note:'',
    start:date,finish:date,allDay:true,defectIds:[]};
  const row=()=>DB.prepare('SELECT * FROM workshop_visits WHERE id=?').bind(id).first();
  const due=()=>DB.prepare('SELECT inspection_date FROM vehicles WHERE id=?').bind(vehicleId).first().inspection_date;
  assert.equal((await post('save',body)).status,200);
  assert.equal(row().is_inspection,1);
  assert.equal(due(),null);
  assert.equal((await post('save',{...body,id:'2'.repeat(32)})).status,400);
  const edit={...body,version:row().version,note:'Abgabe am Empfang'};
  delete edit.isInspection; // Older clients omit the purpose when editing.
  assert.equal((await post('save',edit)).status,200);
  assert.equal(row().is_inspection,1);
  assert.equal((await post('action',{id,version:row().version,action:'drop'})).status,200);
  const finish={id,version:row().version,action:'return',outcomes:[],previousInspectionDate:null};
  assert.equal((await post('action',{...finish,nextInspectionDate:'2028-02-31'})).status,400);
  DB.prepare('UPDATE vehicles SET inspection_date=? WHERE id=?').bind(date,vehicleId).run();
  assert.equal((await post('action',{...finish,nextInspectionDate:'2028-12-31'})).status,400);
  assert.equal(row().status,'In der Werkstatt');
  assert.equal(due(),date);
  assert.equal((await post('action',{...finish,previousInspectionDate:date,nextInspectionDate:'2028-12-31'})).status,200);
  assert.equal(row().status,'Zurück');
  assert.equal(due(),'2028-12-31');
});
