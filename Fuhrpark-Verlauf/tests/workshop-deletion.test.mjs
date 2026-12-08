import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {testDatabase} from './sqlite-db.mjs';

test('Workshop deletion on resolution, shared appointments, return and calendar retry',async t=>{
  const db=testDatabase(t),calendar=[];
  let offline=false;
  const source=['workshop.mjs','defects.mjs'].map(file=>readFileSync(new URL('../'+file,import.meta.url),'utf8')).join('\n');
  const api=vm.runInNewContext(source+'\n({reviewDefect,workshopAction,workshopVisits,repairWorkshopCalendar})',{
    setting:async() => ({access_token:'test'}),access:async()=>'test',eventAPI:async(token,path,method)=>{
      calendar.push([path,method]);
      if(offline)throw Error('offline');
    },instant:s=>s,berlin:{format:()=>'2026-12-04 10:00'},random:()=>'test-mutation'
  });
  const sql=(q,...args)=>db.prepare(q).bind(...args);
  function visit(id,ids,status='Geplant') {
    sql("INSERT INTO workshop_visits(id,vehicle_id,callsign,shop,kind,start,status,dropped,defects,all_day) VALUES(?,'v','RTW','Werkstatt','KFZ','2026-12-01T00:00',?,?,?,1)",
      id,status,status==='In der Werkstatt'?'2026-12-01T11:00':null,JSON.stringify(ids.map(id=>({id,description:id})))).run();
  }
  for(const id of ['a','b','c'])sql("INSERT INTO vehicle_defects(id,vehicle_id,callsign,description,assessment,contact,created_at,status,blocked) VALUES(?,'v','RTW',?,'Nein','',1,'Bekannt',1)",id,id).run();
  const resolve=id=>api.reviewDefect(db,{id,version:1,status:'Behoben',blocked:false,note:'Repariert'});
  const row=id=>sql('SELECT * FROM workshop_visits WHERE id=?',id).first();
  visit('shared',['a','b']);visit('independent',[]);visit('actual',['c'],'In der Werkstatt');
  await resolve('a');
  assert.deepEqual(JSON.parse(row('shared').defects).map(d=>d.id),['b']);
  assert.equal(row('shared').status,'Geplant');
  await resolve('b');
  assert.equal(row('shared'),null);
  assert.deepEqual(calendar.at(-1),['/ashared','DELETE']);
  assert.equal(row('independent').status,'Geplant');
  await api.workshopAction(db,{id:'actual',version:1,action:'return',outcomes:[{id:'c',version:1,fixed:true,note:'Behoben'}]});
  assert.equal(row('actual'),null);
  assert.equal(sql("SELECT status FROM vehicle_defects WHERE id='c'").first().status,'Behoben');

  visit('manual',['a']);
  await assert.rejects(api.workshopAction(db,{id:'manual',version:0,action:'delete'}));
  offline=true;
  await api.workshopAction(db,{id:'manual',version:1,action:'delete'});
  assert.equal(row('manual').delete_pending,1);
  assert.equal((await api.workshopVisits(db)).some(v=>v.id==='manual'),false);
  assert.ok(sql("SELECT 1 FROM vehicle_defects WHERE id='a'").first());
  offline=false;
  await api.repairWorkshopCalendar(db);
  assert.equal(row('manual'),null);
  assert.deepEqual(calendar.at(-1),['/amanual','DELETE']);
  await api.workshopAction(db,{id:'manual',version:1,action:'delete'});
});
