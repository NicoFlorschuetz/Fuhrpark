import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {scriptSource} from './script-source.mjs';
import worker from '../dist/server/index.js';

test('An open defect warns about overlapping reservations, holds and busy calendar events',async t=>{
  const origin='https://test.invalid';
  const now=Date.parse('2026-11-30T09:00:00Z');
  t.mock.method(Date,'now',()=>now);
  const car={id:'a',name:'AK Wü 41/71/70',callsign:'AK Wü 41/71/70'};
  const report={id:'report',vehicleId:'a',callsign:car.name,description:'Tür prüfen',status:'Neu',blocked:false};
  const date='2026-12-01T10:00', end='2026-12-01T12:00';
  const local={id:'booked',vehicleId:car.id,status:'Freigegeben',purpose:'Sanitätsdienst',start:date,end};
  const event={id:'manual',summary:'Wache 41-71-70',start:{date:'2026-12-02'},end:{date:'2026-12-03'}};
  let connected=true;
  const db={prepare(sql){return {bind(){return this},first(){return connected?{value:JSON.stringify({access_token:'token',expiresAt:now+600000})}:null},
    all(){
      if (sql.includes('FROM vehicle_defects')) return {results:[car]};
      if (sql.includes('FROM edit_holds')) return {results:[{vehicle:'a',request_id:'other',start:date,end}]};
      throw Error(sql);
    }}}};
  t.mock.method(globalThis,'fetch',async url=>{
    const params=new URL(url).searchParams;
    assert.equal(Date.parse(params.get('timeMin')),now);
    assert.equal(Date.parse(params.get('timeMax')),now+14*86400000);
    if (!params.has('pageToken')) return Response.json({nextPageToken:'next',items:[
      {...event,status:'cancelled'},{...event,transparency:'transparent'},{...event,summary:'42/71/70'}]});
    return Response.json({items:[event,{id:'synced',summary:car.name,start:{dateTime:date+':00+01:00'},end:{dateTime:end+':00+01:00'},extendedProperties:{private:{fuhrparkRequest:'booked'}}}]});
  });
  const call=(path,admin=true)=>worker.fetch(new Request(origin+path,{headers:admin?{'oai-authenticated-user-id':'user','oai-authenticated-user-email':'a@test.invalid'}:{}}),{DB:db,FUHRPARK_ADMIN_EMAIL:'a@test.invalid'});
  assert.equal((await call('/api/defect-occupancy',false)).status,403);
  const extra=await (await call('/api/defect-occupancy')).json();
  assert.equal(extra.entries.length,3);
  assert.equal((await call('/verwaltung')).status,200);
  const dom=scriptSource('admin/dom.js'),main=scriptSource('admin/main.js'),defectAdmin=scriptSource('admin/defect-admin.js');
  const fields={};const field=id=>fields[id]??={};
  const rows=[local,{...local,id:'old',purpose:'abgelaufen',start:'2026-11-29T10:00',end:'2026-11-30T10:00'},
    {...local,id:'ongoing',purpose:'laufend',start:'2026-11-29T10:00',end:'2026-11-30T10:01'},
    {...local,id:'edge',purpose:'innerhalb',start:'2026-12-14T09:59',end:'2026-12-14T11:00'},
    {...local,id:'future',purpose:'zu spät',start:'2026-12-14T10:00',end:'2026-12-14T12:00'},
    {...local,id:'open',status:'Offen',purpose:'unbestätigt'},{...local,id:'wrong',vehicleId:'b',purpose:'anderes Fahrzeug'}];
  const ctx=vm.createContext({$:field,data:rows,vehicles:[car],esc:String,active:[report],extra,now});
  const between=(source,from,to)=>{const start=source.indexOf(from),stop=source.indexOf(to,start);assert.ok(start>=0 && stop>start,from);return source.slice(start,stop)};
  vm.runInContext(between(dom,'const berlinClock','function todayKey(')+between(main,'function calendarTime(','function nextDay(')+
    between(defectAdmin,'function renderDefectWarning(',"$('defectWarningRows').onclick"),ctx);
  vm.runInContext('renderDefectWarning(active,extra,now)',ctx);
  const view=field('defectWarningRows').innerHTML;
  assert.equal(field('defectWarning').hidden,false);
  for (const word of ['Tür prüfen','Sanitätsdienst','laufend','innerhalb','Wache','Ganztägig','Vorläufig reserviert']) assert.ok(view.includes(word),word);
  assert.equal((view.match(/<li>/g)||[]).length,5);
  for (const word of ['abgelaufen','zu spät','unbestätigt','anderes Fahrzeug']) assert.ok(!view.includes(word),word);
  connected=false;
  ctx.extra=await (await call('/api/defect-occupancy')).json();
  vm.runInContext('renderDefectWarning(active,extra,now)',ctx);
  assert.equal(field('defectWarningError').hidden,true);
  assert.match(field('defectWarningRows').innerHTML,/Sanitätsdienst/);
  vm.runInContext('renderDefectWarning([],{entries:[]},now)',ctx);
  assert.equal(field('defectWarning').hidden,true);
});
