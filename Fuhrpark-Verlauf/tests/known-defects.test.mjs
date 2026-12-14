import test from 'node:test';
import assert from 'node:assert/strict';
import {testDatabase} from './sqlite-db.mjs';
import worker from '../dist/server/index.js';

test('Bekannte Mängel: nur mit erkennbarem Titel auswählbar, Beschreibung bleibt intern',async t=>{
  const DB=testDatabase(t),origin='https://test.invalid';
  const call=(path,body)=>worker.fetch(new Request(origin+path,{method:body?'POST':'GET',body:body && JSON.stringify(body),
    headers:body?{Origin:origin,'X-CSRF-Token':'same-origin','Content-Type':'application/json'}:{}}),{DB,FUHRPARK_ADMIN_EMAIL:'fleet@test.invalid'});
  const vehicleId='AK Wü 41/71/70';
  const report=(key,description)=>call('/api/defect-report',{requestKey:key.repeat(32),area:'fleet',vehicleId,description,assessment:'Ja',contact:''});
  assert.equal((await report('a','Bremsen quietschen beim Anfahren')).status,201);
  assert.equal((await report('b','Herr Müller hat etwas bemerkt')).status,201);
  const rows=await (await call('/api/known-defects?vehicle='+encodeURIComponent(vehicleId))).json();
  assert.equal(rows.length,2);
  const named=rows.filter(row=>row.named);
  assert.equal(named.length,1);assert.match(named[0].title,/^Bremsanlage · gemeldet am/);
  assert.ok(!JSON.stringify(rows).includes('Müller'));
});
