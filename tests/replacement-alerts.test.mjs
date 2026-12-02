import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';

test('A replacement must stay free through the end of the booking, beyond the seven-day warning window',async t=>{
  const now=Date.parse('2026-12-02T09:00:00Z');
  t.mock.method(Date,'now',()=>now);
  const vehicles=['A','B','C','D'].map(id=>({id,name:'GW '+id,type:'GW',defectBlocked:id==='A'}));
  const row={id:'need',vehicleId:'A',status:'Freigegeben',purpose:'Dienst',start:'2026-12-08T10:00',end:'2026-12-11T21:00'};
  const future={...row,id:'outside',start:'2026-12-09T10:00'};
  const external={id:'overlap',summary:'GW B',start:{dateTime:'2026-12-11T18:00:00+01:00'},end:{dateTime:'2026-12-11T22:00:00+01:00'}};
  const DB={prepare(sql){return {
    bind(){return this},
    first(){return {value:JSON.stringify({access_token:'test',expiresAt:now+600000})}},
    all(){
      if(sql.includes('ORDER BY name COLLATE NOCASE'))return {results:vehicles};
      if(sql.includes('FROM workshop_visits'))return {results:[{vehicle_id:'D',status:'Geplant',start:'2026-12-11T20:00',finish:'2026-12-11T22:00',shop:'Prüfung'}]};
      if(sql.includes('FROM requests'))return {results:[row,future].map(r=>({data:JSON.stringify(r)}))};
      if(sql.includes('FROM edit_holds'))return {results:[]};
      throw Error(sql);
    }
  }}};
  let offline=false;
  t.mock.method(globalThis,'fetch',async url=>{
    if(offline)throw Error('offline');
    const end=new URL(url).searchParams.get('timeMax');
    return Response.json({items:Date.parse(end)>Date.parse(external.start.dateTime)?[external]:[]});
  });
  const fetchAlerts=async()=>await (await worker.fetch(new Request('https://test.invalid/api/replacement-alerts',{
    headers:{'oai-authenticated-user-id':'admin','oai-authenticated-user-email':'a@test.invalid'}
  }),{DB,FUHRPARK_ADMIN_EMAIL:'a@test.invalid'})).json();
  const result=await fetchAlerts();
  assert.equal(result.alerts.length,1);
  assert.deepEqual(result.alerts[0].alternatives,['GW C']);
  offline=true;
  const partial=await fetchAlerts();
  assert.equal(partial.alerts.length,1);
  assert.deepEqual(partial.alerts[0].alternatives,[]);
  assert.ok(partial.error);
});
