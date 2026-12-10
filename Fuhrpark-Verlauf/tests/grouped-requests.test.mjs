import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {scriptSource} from './script-source.mjs';

test('A group expands into dates with independent vehicle checks and decisions',async()=>{
  const script=scriptSource('booking-period.js','admin/dom.js','admin/main.js');
  const cells=new Map(),doc={getElementById(id){
    if (!cells.has(id)) cells.set(id,{value:'',classList:{toggle(){}},addEventListener(type,fn){this[type]=fn},querySelector(){return null}});
    return cells.get(id);
  },querySelectorAll(){return []},addEventListener(){}};
  const ctx=vm.createContext({document:doc,window:{addEventListener(){}},location:{hash:''},CSS:{escape:String},setInterval(){},console});
  vm.runInContext(script.replace(/boot\(\);\s*$/,''),ctx);
  const base={name:'Test',purpose:'Sanitätsdienst',reference:'REF',status:'Offen',requestedType:'RTW',vehicle:'RTW angefragt',start:'2026-12-01T10:00',end:'2026-12-01T21:00',requestGroup:'group'};
  ctx.rows=[
    {...base,id:'a',quantity:2,position:1},
    {...base,id:'b',quantity:2,position:2},
    {...base,id:'c',start:'2026-12-02T10:00',end:'2026-12-02T21:00'},
    {...base,id:'d',requestedType:'GW',vehicle:'GW angefragt',start:'2026-12-02T10:00',end:'2026-12-02T21:00'},
    {...base,id:'e',requestGroup:undefined}
  ];
  ctx.rows.forEach(r=>r.version=1);
  assert.equal(vm.runInContext('requestGroupLabel(rows.slice(0,1))',ctx),'Anfrage');
  assert.equal(vm.runInContext('requestGroupLabel(rows.slice(0,2))',ctx),'Anfrage');
  assert.equal(vm.runInContext('requestGroupLabel(rows.slice(0,4))',ctx),'Sammelanfrage');
  const oneDate=vm.runInContext('groupRequest(rows.slice(0,2))',ctx);
  assert.doesNotMatch(oneDate,/Sammelanfrage/);
  assert.match(oneDate,/1 Termin · 2 Fahrzeugpositionen/);
  assert.match(oneDate,/>Anfrage löschen/);

  const calls=[],batches=[];
  const options=({requestId,start,end})=>{
    calls.push({requestId,start,end});
    if (requestId==='d') return [{id:'gw',name:'GW 1',reason:'Werkstatt'}];
    return [{id:'rtw1',name:'RTW 1',reason:''},{id:'rtw2',name:'RTW 2',reason:start.includes('12-02')?'Kalendertermin':''}];
  };
  ctx.lookup=async(path,input)=>{
    assert.equal(path,'/api/vehicle-suggestions/batch');
    batches.push(input.items.length);
    return {results:Object.fromEntries(input.items.map(item=>[item.requestId,{options:options(item)}]))};
  };
  vm.runInContext('data=rows;call=lookup;render()',ctx);
  const view=doc.getElementById('requests');
  assert.equal((view.innerHTML.match(/<tr\b/g)||[]).length,2);
  assert.equal(doc.getElementById('count').textContent,'2 offen');
  assert.match(view.innerHTML,/2 Termine · 4 Fahrzeugpositionen/);
  await vm.runInContext('loadListSuggestions(data,listSuggestions)',ctx);
  view.click({target:{closest:()=>({dataset:{group:'group'}})}});
  assert.match(view.innerHTML,/aria-expanded="true"/);
  assert.equal((view.innerHTML.match(/class="group-date"/g)||[]).length,2);
  assert.match(view.innerHTML,/data-suggestion="a">Vorschlag: RTW 1/);
  assert.match(view.innerHTML,/data-suggestion="b">Vorschlag: RTW 2/);
  assert.match(view.innerHTML,/data-suggestion="c">Vorschlag: RTW 1/);
  assert.match(view.innerHTML,/data-suggestion="d">Kein Fahrzeug dieses Typs frei/);
  assert.equal(calls.length,5);
  // One request per group instead of one per vehicle position.
  assert.deepEqual(batches.sort(),[1,4]);
  for(const r of ctx.rows) assert.ok(calls.some(c=>c.requestId===r.id && c.start===r.start && c.end===r.end));
  vm.runInContext('edit=id=>{chosen=id}',ctx);
  view.click({target:{closest:()=>({dataset:{id:'c'}})}});
  assert.equal(ctx.chosen,'c');
  ctx.rows[0].status='Freigegeben';
  doc.getElementById('filter').value='Freigegeben';
  vm.runInContext('render()',ctx);
  assert.match(view.innerHTML,/1 freigegeben/);
  assert.match(view.innerHTML,/3 offen/);
  assert.doesNotMatch(view.innerHTML,/data-id="e"/);
  assert.match(view.innerHTML,/data-delete-group="group">Sammelanfrage löschen/);
  const deletions=[];
  ctx.confirm=message=>{assert.match(message,/2 Termine und 4 Fahrzeugpositionen/);return false};
  ctx.remove=async(path,input)=>{
    if (path==='/api/bootstrap') return {};
    assert.equal(path,'/api/requests/delete-group');
    assert.equal(input.groupId,'group');
    assert.equal([...input.positions].map(p=>p.id).join(','),'a,b,c,d');
    deletions.push(input);
    return {remaining:deletions.length===1?1:0};
  };
  vm.runInContext('call=remove;applyState=()=>{}',ctx);
  await vm.runInContext('removeGroup("group")',ctx);
  assert.equal(deletions.length,0);
  ctx.confirm=()=>true;
  await vm.runInContext('removeGroup("group")',ctx);
  assert.equal(deletions.length,2);
  assert.equal(doc.getElementById('groupDeleteStatus').textContent,'Sammelanfrage gelöscht.');
});
