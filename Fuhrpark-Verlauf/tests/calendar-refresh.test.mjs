import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

test('month refresh preserves the displayed days and draft, skips identical renders and rejects stale responses',async()=>{
  const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  const js=html.split('<script>')[1].split('</script>')[0].replace(/boot\(\);\s*$/,'');
  const elements=new Map(),pending=[];
  const document={querySelectorAll(){return []},addEventListener(){},getElementById(id){
    if(!elements.has(id))elements.set(id,{value:'',writes:0,addEventListener(){},
      set innerHTML(value){this.html=value;this.writes++},replaceChildren(){this.innerHTML=''}});
    return elements.get(id);
  }};
  const ctx=vm.createContext({document,window:{addEventListener(){}},setInterval(){},calendarConfig:{},
    visits:[],drawOwnEntries(){},fetchData:()=>new Promise((resolve,reject)=>pending.push({resolve,reject}))});
  vm.runInContext(js,ctx);
  vm.runInContext("call=fetchData;calendarMonth.value='2026-12'",ctx);
  const refresh=()=>vm.runInContext('loadCalendar()',ctx);
  const response={displaySources:[{id:'fleet',name:'Fuhrpark',available:true,visible:true}],targetOptions:{},reservations:[],events:[],externalEvents:[],entries:[],managedEntries:[],sourceWarnings:[]};
  const item={id:'1',start:'2026-12-12T18:00',end:'2026-12-12T20:00',title:'Ausbildung'};
  const initial=refresh();pending.shift().resolve({...response,entries:[item]});await initial;
  const grid=elements.get('monthGrid'),before=grid.writes;
  const draft=document.getElementById('calendarItemName');draft.value='Ungesicherter Entwurf';
  const again=refresh();assert.match(grid.html,/Ausbildung/);assert.equal(elements.get('calendarStatus').textContent,'');
  pending.shift().resolve({...response,entries:[{...item}]});await again;
  assert.equal(grid.writes,before);
  const failed=refresh();pending.shift().reject(Error('Kalender offline'));await failed;
  assert.equal(grid.writes,before);assert.equal(elements.get('calendarStatus').textContent,'Kalender offline');
  const stale=refresh(),fresh=refresh();
  const old=pending.shift();pending.shift().resolve({...response,entries:[{...item,title:'Neuer Titel'}]});await fresh;
  old.resolve(response);await stale;
  assert.match(grid.html,/Neuer Titel/);assert.equal(grid.writes,before+1);
  assert.equal(draft.value,'Ungesicherter Entwurf');
  vm.runInContext("calendarMonth.value='2027-01'",ctx);
  const january=refresh();assert.doesNotMatch(grid.html,/Neuer Titel/);
  pending.shift().resolve(response);await january;assert.match(grid.html,/2027-01-01/);
});
