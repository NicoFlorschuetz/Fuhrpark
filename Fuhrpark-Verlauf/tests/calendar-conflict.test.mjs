import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';

test('Calendar conflicts across suggestions, editor and approval', async t => {
  const start='2026-11-30T10:00', end='2026-11-30T21:00';
  const id='a'.repeat(32), origin='https://test.invalid';
  const first={id:'rtw-a',name:'AK Wü 41/71/70'}, second={id:'rtw-b',name:'AK Wü 42/71/70'};
  const row={id,eventKey:'own-event',requestedType:'RTW',vehicleId:'',status:'Offen',purpose:'Test',name:'Test',start,end};
  const event={id:'manual',summary:'Sanitätsdienst',description:'<b>Fahrzeug:</b> 41–71–70',start:{dateTime:'2026-11-30T18:00:00+01:00'},end:{dateTime:'2026-11-30T22:00:00+01:00'}};
  let calendarEvent=event, connected=true;
  t.mock.method(globalThis,'fetch',async url=>{
    const query=new URL(url).searchParams;
    assert.equal(query.get('singleEvents'),'true');
    assert.match(query.get('fields'),/description/);
    const overlaps=Date.parse(calendarEvent.start.dateTime)<Date.parse(query.get('timeMax')) &&
      Date.parse(calendarEvent.end.dateTime)>Date.parse(query.get('timeMin'));
    return Response.json({items:overlaps?[calendarEvent]:[]});
  });
  const db={
    prepare(sql) {
      return {bind(...args){this.args=args;return this},
        first() {
          if (sql.includes('FROM users')) return sql.includes('count(*)')?{total:0}:null;
          if (sql.includes('FROM settings')) return connected?{value:JSON.stringify({access_token:'test',expiresAt:Date.now()+600000})}:null;
          if (sql.includes('FROM requests')) return {data:JSON.stringify(row),version:1};
          if (sql.includes('FROM fleet_assets')) return first;
          throw Error(sql);
        },
        all() {
          if (sql.includes('FROM fleet_assets AS vehicles') && !sql.includes('FROM edit_holds')) return {results:[first,second].map(v=>({...v,type:'RTW'}))};
          if (sql.includes('FROM edit_holds')) return {results:[]};
          throw Error(sql);
        }
      };
    },
    batch(){return [{},{meta:{changes:1}},{results:[]}]}
  };
  async function call(path,body) {
    const request=new Request(origin+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-CSRF-Token':'same-origin','oai-authenticated-user-id':'fixture','oai-authenticated-user-email':'admin@test.invalid'},body:JSON.stringify(body)});
    return worker.fetch(request,{DB:db,FUHRPARK_ADMIN_EMAIL:'admin@test.invalid'});
  }
  async function free(from=start,to=end) {
    const res=await call('/api/vehicle-suggestions',{requestId:id,start:from,end:to});
    assert.equal(res.status,200);
    return (await res.json()).filter(v=>!v.reason).map(v=>v.id);
  }
  assert.deepEqual(await free(),[second.id]);
  const hold=await call('/api/edit-hold',{requestId:id,vehicleId:first.id,token:'b'.repeat(32),start,end});
  assert.equal((await hold.json()).held,false);
  const approval=await call('/api/requests/'+id,{...row,version:1,vehicleId:first.id,status:'Freigegeben'});
  assert.equal(approval.status,400);
  assert.match((await approval.json()).error,/Google-Kalendertermin/);
  const day='2026-11-30T';
  assert.deepEqual(await free(start,day+'18:00'),[first.id,second.id]);
  assert.deepEqual(await free(day+'22:00',day+'23:00'),[first.id,second.id]);
  assert.deepEqual(await free(day+'21:59',day+'23:00'),[second.id]);
  assert.deepEqual(await free(day+'18:30',day+'19:00'),[second.id]);
  for(const summary of ['41/71/70 geblockt','AK WÜ 41 / 71 / 70','RTW 41-71-70','41/71/70 - 18:00 bis 22:00']) {
    calendarEvent={...event,summary,description:''};
    assert.deepEqual(await free(),[second.id]);
  }
  calendarEvent={...event,description:'',location:'AK Wü 42/71/70'};
  assert.deepEqual(await free(),[first.id]);
  calendarEvent={...event,description:'',summary:'Fahrzeug 141/71/70 und 41/71/701'};
  assert.deepEqual(await free(),[first.id,second.id]);
  calendarEvent={...event,status:'cancelled'};
  assert.deepEqual(await free(),[first.id,second.id]);
  calendarEvent={...event,transparency:'transparent'};
  assert.deepEqual(await free(),[first.id,second.id]);
  connected=false;
  const unavailable=await call('/api/vehicle-suggestions',{requestId:id,start,end});
  assert.equal(unavailable.status,200);
  assert.deepEqual((await unavailable.json()).filter(v=>!v.reason).map(v=>v.id),[first.id,second.id]);
});
