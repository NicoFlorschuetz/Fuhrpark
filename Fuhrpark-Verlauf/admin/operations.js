import {defects,openDefect,resolveReportButton} from './defect-admin.js';
import {$,berlinClock,todayKey} from './dom.js';
import {applyState,badge,busy,calendarTime,call,data,edit,esc,localStamp,nextDay,requestGroups,setBusy,toast,vehicleReadiness,vehicles,weekLink} from './main.js';
import {missingWorkshopVisit,openDefectReport,openReturn,openVisit,plannedFinish,plannedStart,visitOpen,visits} from './workshop-admin.js';
import {bookingPeriodLabel,moveBookingDay} from '../booking-period.js';
let boardType='',weekOf=mondayOf(todayKey()),markedRequest='',weekData=null,weekGeneration=0;
const taskNames=['Entscheidung nötig','Termin vereinbaren','Rückmeldung ausstehend','Eigene Aufgaben'];
let manualTasks=[];
const collapsedTasks=new Set();
function mondayOf(day) {
  const offset=(new Date(day+'T00:00:00Z').getUTCDay()+6)%7;
  return moveBookingDay(day,-offset);
}
function boardNow(){return berlinClock.format(new Date()).replace(' ','T').slice(0,16)}
function vehicleById(id){return vehicles.find(v=>v.id===id)}
function requestAssets(r) {
  return vehicles.filter(v=>v.id===r.vehicleId || v.id===r.towVehicleId || (!r.vehicleId && v.name===r.vehicle));
}
function requestedVehicles(r) {
  const p=r.proposal || r, type=p.requestedType || r.requestedType;
  return type?vehicles.filter(v=>v.type===type):requestAssets(p);
}
function viewVehicles(){return vehicles.filter(v=>!boardType || v.type===boardType)}
function inType(id){return !boardType || vehicleById(id)?.type===boardType}
function openRequests(){return data.filter(r=>(r.status==='Offen' || r.proposal) && (!boardType || requestedVehicles(r).some(v=>v.type===boardType)))}
function intervalLabel(r){return bookingPeriodLabel(r,calendarTime)}
function bookedRows(v){return data.filter(r=>r.status==='Freigegeben' && requestAssets(r).some(asset=>asset.id===v.id)).sort((a,b)=>a.start.localeCompare(b.start))}
function assetVisits(v){return visits.filter(w=>w.vehicle_id===v.id).sort((a,b)=>a.start.localeCompare(b.start))}
function visitText(w){return calendarTime(plannedStart(w))+' · '+w.shop}
function actionButton(action,id,label,style='op-action') {
  return '<button type="button" class="'+style+'" data-op="'+action+'" data-key="'+esc(id)+'">'+esc(label)+'</button>';
}
function readinessLabel(v,now){
  const state=vehicleReadiness(v,now);
  if(state==='ready')return badge('Einsatzbereit','success');
  if(state==='limited'){
    const check=defects.some(r=>r.vehicleId===v.id && openDefectReport(r) && (r.reviewedAssessment==='Unsicher' || (!r.reviewedAssessment && r.assessment!=='Ja')));
    return badge(check?'Einsatzfähigkeit prüfen':'Bedingt einsetzbar','pending');
  }
  if(v.materialBlocked)return badge('Nicht einsatzklar · Material','error');
  return v.defectBlocked?badge('Mängelsperre','error'):badge('Werkstatt','working');
}
function renderBoard(){
  const now=boardNow();
  $('vehicleBoard').innerHTML=viewVehicles().map(v=>{
    const next=bookedRows(v).find(r=>r.end>now);
    const appointments=assetVisits(v).filter(visitOpen);
    const workshop=appointments.find(w=>w.status==='In der Werkstatt') || appointments.find(w=>!w.finish || w.finish>now) || appointments[0];
    const open=defects.filter(r=>r.vehicleId===v.id && openDefectReport(r));
    return '<article class="card asset-card" data-tile="button"><div class="row"><small>'+esc(v.type)+'</small>'+readinessLabel(v,now)+'</div><h2>'+actionButton('record',v.id,v.name,'asset-name')+'</h2>'+
      '<dl><dt>Fahrzeugmängel</dt><dd>'+esc(open.length?(open[0].description+(open.length>1?' (+'+(open.length-1)+')':'')):'Keine')+'</dd>'+
      '<dt class="next-section">Nächste Buchung</dt><dd>'+esc(next?intervalLabel(next)+' · '+next.purpose:'Keine freigegebene Buchung')+'</dd>'+
      '<dt>Werkstatt</dt><dd>'+esc(workshop?visitText(workshop):'Kein Termin vereinbart')+'</dd></dl></article>';
  }).join('') || '<p>Keine Fahrzeuge in dieser Auswahl.</p>';
}
function taskQueue(){
  const groups=[[],[],[],[]],now=boardNow();
  for(const rows of requestGroups(openRequests())){
    const r=rows[0],change=rows.some(x=>x.proposal);
    groups[0].push({action:'group',id:r.requestGroup || r.id,when:(r.proposal || r).start,revision:rows.length+'-'+rows.reduce((sum,row)=>sum+(row.version || 0),0),
      label:change?'Änderung prüfen':rows.length>1?'Sammelanfrage prüfen':(r.requestedType || r.vehicle)+'-Anfrage prüfen',
      detail:r.purpose+' · '+calendarTime((r.proposal || r).start)+(rows.length>1?' · '+rows.length+' Positionen':'')});
  }
  for(const d of defects.filter(d=>openDefectReport(d) && inType(d.vehicleId))){
    const task={id:d.id,revision:String(d.version),detail:d.callsign+' · '+d.description,when:''};
    if(!d.reviewedAssessment && d.assessment!=='Ja')groups[0].push({...task,action:'defect',label:'Einsatzfähigkeit beurteilen'});
    if(missingWorkshopVisit(d)){
      if(d.workshopRequired)groups[1].push({...task,action:'plan',label:'Werkstatttermin vereinbaren'});
      else groups[0].push({...task,action:'defect',label:'Werkstattbedarf klären'});
    }
  }
  for(const w of visits.filter(w=>inType(w.vehicle_id) && visitOpen(w))){
    const task={id:w.id,revision:String(w.version),detail:w.callsign+' · '+visitText(w),when:w.start};
    if(w.status==='In der Werkstatt'){
      const due=w.finish && w.finish<=now;
      groups[due?0:2].push({...task,action:'return',label:due?'Rücknahme bestätigen':'Rückmeldung der Werkstatt'});
    }else if(w.start<=now)groups[0].push({...task,action:'visit',label:'Fahrzeugabgabe prüfen'});
    else groups[2].push({...task,action:'visit',label:'Werkstatttermin vereinbart'});
  }
  for(const t of manualTasks)groups[3].push({action:'manual',id:t.id,revision:'1',label:t.title,when:t.due || '9999',
    detail:[t.due?'Fällig '+dueLabel(t.due):'',t.note.replace(/\s+/g,' ').slice(0,120)].filter(Boolean).join(' · ') || 'Eigene Aufgabe'});
  groups.forEach(items=>items.sort((a,b)=>a.when.localeCompare(b.when) || a.detail.localeCompare(b.detail,'de')));
  return groups;
}
let taskChecks=new Map();
const savingChecks=new Set();
let completedExpanded=false;
function taskKey(t){return [t.id,t.action,t.label].join('/')}
function isChecked(t){return taskChecks.get(taskKey(t))===t.revision}
function taskRow(t){
  const key=taskKey(t), checked=isChecked(t);
  return '<div class="check-row"><label class="check-control"><input type="checkbox" data-task-check="'+esc(key)+'" data-revision="'+esc(t.revision)+'" aria-label="'+esc(t.label+' · '+t.detail)+'"'+(checked?' checked':'')+(savingChecks.has(key)?' disabled':'')+'></label>'+
    '<button class="task-row" type="button" data-op="'+t.action+'" data-key="'+esc(t.id)+'"><strong>'+esc(t.label)+'</strong><span>'+esc(t.detail)+'</span></button></div>';
}
function renderChecklist(){
  const groups=taskQueue(),all=groups.flat();
  const checked=all.filter(isChecked),open=groups.map(g=>g.filter(t=>!isChecked(t)));
  $('phoneCount').textContent=open.flat().length;
  $('taskProgress').textContent=all.length?checked.length+' von '+all.length+' abgehakt':'Keine Aufgaben in dieser Auswahl.';
  const sections=open.map((items,i)=>items.length?'<details class="card task-group" data-group-index="'+i+'"'+(collapsedTasks.has(i)?'':' open')+'><summary>'+taskNames[i]+' ('+items.length+')</summary>'+items.map(taskRow).join('')+'</details>':'');
  if(checked.length)sections.push('<details class="card task-group completed-tasks"'+(completedExpanded?' open':'')+'><summary>Abgehakt ('+checked.length+')</summary>'+checked.map(taskRow).join('')+'</details>');
  $('taskGroups').innerHTML=sections.join('');
}
document.addEventListener('change',async event=>{
  const box=event.target.closest('[data-task-check]');if(!box)return;
  const {taskCheck:key,revision}=box.dataset,checked=box.checked;
  if(savingChecks.has(key))return;
  savingChecks.add(key);
  for(const item of document.querySelectorAll('[data-task-check]'))if(item.dataset.taskCheck===key)item.disabled=true;
  const container=$('taskGroups');
  try{
    await call('/api/task-check',{key,revision,checked});
    if(checked)taskChecks.set(key,revision);else taskChecks.delete(key);
    $('checkNotice').textContent=checked?'Aufgabe abgehakt.':'Aufgabe wieder offen.';
  }catch(e){$('checkNotice').textContent='Checkliste konnte nicht gespeichert werden. '+e.message}
  finally{
    savingChecks.delete(key);renderChecklist();
    const next=[...container.querySelectorAll('details[open] input,input')].find(el=>el.offsetWidth && !el.disabled);
    (next || container.querySelector('summary') || $('taskProgress')).focus({preventScroll:true});
  }
});
function renderOperations(){
  const types=[...new Set(vehicles.map(v=>v.type))].sort((a,b)=>a.localeCompare(b,'de'));
  if(!types.includes(boardType))boardType='';
  $('typeBar').innerHTML=['',...types].map(type=>'<button type="button" class="secondary" data-board-type="'+esc(type)+'" aria-pressed="'+(type===boardType)+'">'+esc(type || 'Alle Typen')+'</button>').join('');
  renderBoard();
  const record=vehicleById($('recordDialog').dataset.vehicle);
  if(record && $('recordDialog').open)showRecord(record);
  renderChecklist();
  if(location.hash==='#woche')loadWeek();
}
$('taskGroups').addEventListener('toggle',event=>{
  const el=event.target;
  if(el.matches('.completed-tasks') && el.isConnected)completedExpanded=el.open;
  if(!el.matches('details[data-group-index]') || !el.isConnected)return;
  if(el.open)collapsedTasks.delete(Number(el.dataset.groupIndex));else collapsedTasks.add(Number(el.dataset.groupIndex));
},true);
$('typeBar').onclick=event=>{
  const btn=event.target.closest('[data-board-type]');if(!btn)return;
  boardType=btn.dataset.boardType;markedRequest='';renderOperations();
  [...$('typeBar').children].find(b=>b.dataset.boardType===boardType)?.focus({preventScroll:true});
};
function showOperations(page){
  $('typeBar').hidden=!['dashboard','aufgaben','woche'].includes(page);
  document.querySelectorAll('.phone-nav a').forEach(a=>a.setAttribute('aria-current',a.hash==='#'+page?'page':'false'));
  if(page==='woche')loadWeek();
}
function sheet(title,body){
  $('recordTitle').textContent=title;$('recordBody').innerHTML=body;
  if(!$('recordDialog').open)$('recordDialog').showModal();
}
function recordList(title,items,empty){
  return '<section><h3>'+title+'</h3>'+(items.length?'<ul>'+items.map(x=>'<li>'+x+'</li>').join('')+'</ul>':'<p>'+empty+'</p>')+'</section>';
}
function showRecord(v){
  $('recordDialog').dataset.vehicle=v.id;
  const reports=defects.filter(r=>r.vehicleId===v.id);
  const workshops=assetVisits(v), bookings=bookedRows(v),now=boardNow();
  const history=[];
  for(const d of reports){
    history.push({time:d.createdAt,text:'Mangel gemeldet · '+d.description});
    for(const h of d.history)history.push({time:h.at,text:(h.kind==='observation'?'Beobachtung':h.status || 'Bearbeitung')+' · '+(h.note || d.description)});
  }
  for(const w of workshops.filter(w=>!visitOpen(w)))history.push({date:w.returned || w.start,text:'Werkstatt · '+w.status+' · '+w.shop});
  for(const r of bookings.filter(r=>r.end<=now))history.push({date:r.end,text:'Buchung · '+r.purpose});
  const timeline=history.map(h=>({...h,date:h.date || berlinClock.format(new Date(h.time)).replace(' ','T').slice(0,16)})).sort((a,b)=>b.date.localeCompare(a.date));
  sheet(v.name,'<p>'+esc(v.type)+' · '+readinessLabel(v,now)+'</p>'+
    recordList('Offene Mängel',reports.filter(openDefectReport).map(d=>actionButton('defect',d.id,d.description+' · '+d.status)),'Keine offenen Mängel.')+
    recordList('Werkstatttermine',workshops.filter(visitOpen).map(w=>actionButton('visit',w.id,visitText(w)+' · '+w.status)),'Kein Termin vereinbart.')+
    recordList('Freigegebene Buchungen',bookings.filter(r=>r.end>now).map(r=>actionButton('edit',r.id,intervalLabel(r)+' · '+r.purpose)),'Keine laufenden oder kommenden Buchungen.')+
    recordList('Verlauf',timeline.map(h=>esc(calendarTime(h.date)+' · '+h.text)),'Keine Einträge im Verlauf.'));
}
function groupSheet(key){
  const rows=openRequests().filter(r=>(r.requestGroup || r.id)===key);
  if(rows.length===1){edit(rows[0].id);return}
  if(!rows.length)return;
  delete $('recordDialog').dataset.vehicle;
  sheet('Sammelanfrage · '+rows[0].purpose,rows.map(r=>'<p>'+actionButton('edit',r.id,(r.requestedType || r.vehicle)+' · '+intervalLabel(r.proposal || r)+' · Position '+(r.position || 1))+' '+weekLink(r)+'</p>').join(''));
}
function markWeek(id){
  const r=data.find(x=>x.id===id);if(!r)return;
  const p=r.proposal || r;
  weekOf=mondayOf(p.start.slice(0,10));markedRequest=id;
  const candidates=requestedVehicles(r);boardType=p.requestedType || r.requestedType || candidates[0]?.type || '';
  if($('recordDialog').open)$('recordDialog').close();
  if(location.hash==='#woche')renderOperations();else {renderOperations();location.hash='woche'}
}
document.addEventListener('click',event=>{
  const target=event.target.closest('[data-op],[data-week-request]');if(!target||busy)return;
  if(target.hasAttribute('data-week-request')){markWeek(target.dataset.weekRequest);return}
  const {op,key}=target.dataset;
  if(op==='record'){const v=vehicleById(key);if(v)showRecord(v)}
  if(op==='group')groupSheet(key);
  if(op==='edit' && data.some(r=>r.id===key))edit(key);
  if(op==='defect')openDefect(key);
  if(op==='plan'){const d=defects.find(r=>r.id===key);if(d)openVisit(null,d)}
  if(op==='visit' || op==='return'){const w=visits.find(v=>v.id===key);if(w){if(op==='return')openReturn(w);else openVisit(w)}}
  if(op==='clear-week'){markedRequest='';drawWeek()}
  if(op==='manual')openManualTask(key);
});
function weekEvents(){
  const localBookings=data.filter(r=>r.status==='Freigegeben');
  const list=localBookings.map(r=>{
    return {start:r.start,end:r.end,title:r.purpose,kind:'Buchung',tone:'planned',action:'edit',id:r.id,
      allDay:r.allDay,assets:requestAssets(r).map(v=>v.id)};
  });
  for(const w of visits.filter(w=>w.status!=='Abgesagt')){
    list.push({assets:[w.vehicle_id],...w.calendarRange,title:w.shop,kind:'Werkstatt',tone:'working',allDay:!!w.all_day,action:'visit',id:w.id});
  }
  for(const g of weekData?.events || [])list.push({assets:g.assetIds || [],start:g.start,end:g.end,title:g.title,kind:'Google Kalender',tone:'muted',allDay:g.start.length===10});
  for(const e of weekData?.externalEvents || [])list.push({assets:e.assetIds,start:e.start,end:e.end,title:e.title,kind:e.source,tone:'muted',color:e.color,allDay:e.start.length===10});
  for(const e of weekData?.entries || [])list.push({assets:[],start:e.start,end:e.end,title:e.title,kind:'Eigener Termin',tone:'planned',allDay:e.allDay});
  return list;
}
function wallMinute(value){
  const stamp=localStamp(value).slice(0,16);
  return Date.parse(stamp+'Z')/60000;
}
function weekRange(event){
  if(event.openEnd)return calendarTime(event.start)+' · Rückgabe offen';
  if(event.allDay)return bookingPeriodLabel({allDay:true,start:event.start,end:event.end},calendarTime);
  return calendarTime(event.start)+' – '+calendarTime(event.end);
}
function segment(start,end,begin){
  const length=7*24*60,left=Math.max(0,wallMinute(start)-begin),right=end?Math.min(length,wallMinute(end)-begin):length;
  if(right<=left)return null;
  return 'left:'+(100*left/length)+'%;width:'+(100*(right-left)/length)+'%';
}
let agendaDay='';
$('weekDayView').onclick=event=>{
  const btn=event.target.closest('[data-agenda-day]');if(!btn)return;
  agendaDay=btn.dataset.agendaDay;drawWeek();
  $('weekDayView').querySelector('[aria-pressed=true]').focus({preventScroll:true});
};
function drawWeek(){
  const start=weekOf+'T00:00',end=moveBookingDay(weekOf,7)+'T00:00',begin=wallMinute(start);
  $('weekDate').value=weekOf;
  $('weekTitle').textContent=calendarTime(weekOf)+' – '+calendarTime(moveBookingDay(weekOf,6));
  const pending=openRequests(),chosen=pending.find(r=>r.id===markedRequest);
  const selected=chosen && (chosen.proposal || chosen);
  const matching=new Set(chosen?requestedVehicles(chosen).map(v=>v.id):[]);
  $('weekSelection').innerHTML=chosen?'<div class="selected-period"><div><strong>Angefragter Zeitraum · '+esc(chosen.purpose)+'</strong><p>'+esc(intervalLabel(selected))+'</p></div>'+actionButton('edit',chosen.id,'Anfrage prüfen','secondary')+actionButton('clear-week','','Markierung aufheben','link')+'</div>':'';
  const display=weekEvents().map(x=>({...x,bar:segment(x.start,x.end,begin)})).filter(x=>x.bar).sort((a,b)=>wallMinute(a.start)-wallMinute(b.start));
  const days=Array.from({length:7},(_,i)=>moveBookingDay(weekOf,i));
  const dayName=(d,part)=>new Date(d+'T12:00Z').toLocaleDateString('de-DE',{...part,timeZone:'UTC'});
  const header=days.map(d=>'<span'+(d===todayKey()?' class="current-day"':'')+'>'+dayName(d,{weekday:'short'})+'<small>'+d.slice(8)+'.'+d.slice(5,7)+'.</small></span>').join('');
  const vehiclesShown=viewVehicles();
  function eventElement(e,body,style=''){
    const label=e.kind+' · '+e.title+' · '+weekRange(e),attrs=' class="week-item" data-tone="'+e.tone+'" title="'+esc(label)+'" aria-label="'+esc(label)+'" style="'+(e.color?'border-inline-start:4px solid '+e.color+';':'')+style+'"';
    return e.action?'<button type="button" data-op="'+e.action+'" data-key="'+esc(e.id)+'"'+attrs+'>'+body+'</button>':'<span'+attrs+' tabindex="0">'+body+'</span>';
  }
  const shortTime=e=>{
    if(e.openEnd)return 'Rückgabe offen';
    if(e.allDay)return 'Ganztägig';
    const a=localStamp(e.start),b=localStamp(e.end);
    return a.slice(11,16)+(a.slice(0,10)===b.slice(0,10)?'–'+b.slice(11,16):'');
  };
  const rows=vehiclesShown.map(v=>{
    const ends=[];
    const spans=display.filter(e=>e.assets.includes(v.id)).map(e=>{
      const left=Math.max(0,wallMinute(e.start)-begin),right=Math.min(10080,wallMinute(e.end)-begin);
      const first=Math.floor(left/1440),last=Math.ceil(right/1440);
      let lane=ends.findIndex(x=>x<=first);if(lane===-1)lane=ends.length;ends[lane]=last;
      return eventElement(e,'<b>'+esc(shortTime(e))+'</b><span>'+esc(e.title || e.kind)+'</span>','grid-column:'+(first+1)+'/'+(last+1)+';grid-row:'+(lane+1));
    }).join('');
    const mark=selected && matching.has(v.id)?segment(selected.start,selected.end,begin):null;
    return '<div class="week-row"><div class="week-vehicle">'+actionButton('record',v.id,v.name,'asset-name')+'<small>'+esc(v.type)+'</small></div><div class="week-lanes">'+(mark?'<div class="marked-range" style="'+mark+'" title="Angefragter Zeitraum"></div>':'')+spans+'</div></div>';
  }).join('');
  $('weekGrid').innerHTML='<div class="week-inner"><div class="week-row week-head"><strong>Fahrzeug</strong><div>'+header+'</div></div>'+rows+'</div>';
  if(!days.includes(agendaDay))agendaDay=days.includes(todayKey())?todayKey():weekOf;
  const agenda=vehiclesShown.map(v=>{
    const events=display.filter(e=>e.assets.includes(v.id) && localStamp(e.start)<nextDay(agendaDay)+'T00:00:00' && localStamp(e.end)>agendaDay+'T00:00:00');
    const matches=selected && matching.has(v.id) && selected.start<nextDay(agendaDay)+'T00:00' && selected.end>agendaDay+'T00:00';
    if(!events.length && !matches)return '';
    return '<section>'+actionButton('record',v.id,v.name,'asset-name')+(matches?'<p class="agenda-mark">Angefragter Zeitraum</p>':'')+events.map(e=>eventElement(e,'<strong>'+esc(e.title)+'</strong><span>'+esc(e.kind+' · '+weekRange(e))+'</span>')).join('')+'</section>';
  }).join('');
  $('weekDayView').innerHTML='<div class="agenda-days">'+days.map(d=>'<button type="button" data-agenda-day="'+d+'" aria-pressed="'+(agendaDay===d)+'">'+dayName(d,{weekday:'short'})+'<small>'+d.slice(8)+'.</small></button>').join('')+'</div><h3>'+esc(dayName(agendaDay,{weekday:'long',day:'numeric',month:'long'}))+'</h3>'+(agenda || '<p>Keine Einträge für diesen Tag.</p>');

  const other=display.filter(e=>!e.assets.length);
  $('weekOther').innerHTML=other.length?'<details><summary>Ohne Fahrzeugzuordnung ('+other.length+')</summary><ul>'+other.map(e=>'<li'+(e.color?' style="border-inline-start:4px solid '+esc(e.color)+';padding-inline-start:.5rem"':'')+'>'+esc(e.kind+' · '+e.title+' · '+weekRange(e))+'</li>').join('')+'</ul></details>':'';
  const relevant=pending.filter(r=>{const p=r.proposal || r;return p.start<end && p.end>start});
  $('weekRequests').innerHTML=requestGroups(relevant).map(rows=>{
    const positions=rows.map(r=>'<div class="week-position"><span>'+esc((r.requestedType || r.vehicle)+' · '+intervalLabel(r.proposal || r))+'</span>'+weekLink(r)+'</div>').join('');
    return rows.length===1?'<article><strong>'+esc(rows[0].purpose)+'</strong>'+positions+'</article>':'<details><summary>'+esc('Sammelanfrage · '+rows[0].purpose)+' ('+rows.length+')</summary>'+positions+'</details>';
  }).join('') || '<p>Keine offenen Anfragen in dieser Woche.</p>';
}
async function loadWeek(){
  const generation=++weekGeneration,day=weekOf;
  if(weekData?.day!==day)weekData=null;
  drawWeek();$('weekNotice').textContent='Kalendereinträge werden geladen …';
  try{
    const result=await call('/api/calendar?week='+encodeURIComponent(day));
    if(generation!==weekGeneration)return;
    weekData={...result,day};drawWeek();
    $('weekNotice').textContent=[result.googleError,...(result.sourceWarnings || []).map(w=>w.source+' · '+w.message)].filter(Boolean).join(' ');
  }catch(e){if(generation===weekGeneration)$('weekNotice').textContent='Kalendereinträge konnten nicht aktualisiert werden: '+e.message}
}
function switchWeek(day){if(!day)return;weekOf=mondayOf(day);loadWeek()}
$('weekDate').onchange=e=>switchWeek(e.target.value);
$('weekPrev').onclick=()=>switchWeek(moveBookingDay(weekOf,-7));
$('weekNext').onclick=()=>switchWeek(moveBookingDay(weekOf,7));
$('weekToday').onclick=()=>switchWeek(todayKey());

let replacementGeneration=0;
async function refreshReplacementAlerts(){
  const generation=++replacementGeneration;
  const panel=$('replacementWarning'),rows=$('replacementRows');
  try {
    const {alerts,error}=await call('/api/replacement-alerts');
    if(generation!==replacementGeneration)return;
    panel.hidden=!alerts.length && !error;
    $('replacementCount').textContent=alerts.length===1?'Ein gesperrtes Fahrzeug wird innerhalb der nächsten 7 Tage gebraucht.':
      alerts.length?alerts.length+' Überschneidungen mit Fahrzeugsperren in den nächsten 7 Tagen.':'';
    $('replacementError').hidden=!error;
    $('replacementError').textContent=error?error+' Externe Belegungen und Ersatzfahrzeuge können nur bei vollständigem Abgleich bestätigt werden.':'';
    rows.innerHTML=alerts.map(a=>{
      const options=error?'Verfügbarkeit noch ungeklärt':a.alternatives.length?a.alternatives.join(' · '):'Kein passendes Fahrzeug für den gesamten Zeitraum frei';
      const link=a.requestId && data.some(r=>r.id===a.requestId)?actionButton('edit',a.requestId,'Anfrage öffnen','link'):'';
      return '<article><div><strong>'+esc(a.vehicle)+'</strong> '+badge(a.reason,'pending')+'</div><p>'+esc(a.source+' · '+a.title)+'<br>'+esc(bookingPeriodLabel(a,calendarTime))+'</p><p><strong>Ersatz ('+esc(a.type)+')</strong> · '+esc(options)+'</p>'+link+'</article>';
    }).join('');
  }catch{
    if(generation!==replacementGeneration)return;
    panel.hidden=false;rows.replaceChildren();$('replacementCount').textContent='';
    $('replacementError').hidden=false;$('replacementError').textContent='Sperren und Ersatzfahrzeuge konnten nicht geprüft werden.';
  }
}

function renderMaintenanceBoard(){
  const open=defects.filter(openDefectReport).sort((a,b)=>Number(b.blocked)-Number(a.blocked) || b.createdAt-a.createdAt);
  const linked=new Set(visits.filter(visitOpen).flatMap(v=>v.defects.map(d=>d.id)));
  const unplanned=open.filter(r=>!linked.has(r.id));
  const needsDate=r=>r.workshopRequired && r.workshopDecision!=='waived';
  const workshop=visits.filter(visitOpen).sort((a,b)=>a.start.localeCompare(b.start));
  const entry=(action,id,name,detail,meta)=>'<button type="button" class="maintenance-entry" data-op="'+action+'" data-key="'+esc(id)+'"><strong>'+esc(name)+'</strong><span>'+esc(detail)+'</span><small>'+esc(meta)+'</small></button>';
  function reportEntry(r){
    const main=needsDate(r)?entry('plan',r.id,r.callsign,r.description,'Werkstatttermin planen'):
      entry('defect',r.id,r.callsign,r.description,r.blocked?'Fahrzeug gesperrt':r.status);
    return '<div class="maintenance-report">'+main+resolveReportButton(r)+'</div>';
  }
  function visitEntry(v){
    const reason=v.defects.map(d=>d.description).join(' · ');
    const date=v.status==='Geplant'?calendarTime(plannedStart(v)):v.finish?'Rückgabe am '+calendarTime(plannedFinish(v)):'Rückgabe offen';
    const reports=v.defects.map(d=>open.find(r=>r.id===d.id)).filter(Boolean);
    const visit=entry('visit',v.id,v.callsign,v.shop+(reason?' · '+reason:''),date);
    if (!reports.length) return visit;
    return '<div class="maintenance-report">'+visit+reports.map(r=>resolveReportButton(r,
      reports.length===1?'Als behoben melden':r.description+' – als behoben melden')).join('')+'</div>';
  }
  function lane(title,items,empty,tone){
    return '<section class="maintenance-lane" data-tone="'+tone+'"><h2>'+title+' <span>'+items.length+'</span></h2>'+(items.join('') || '<p>'+empty+'</p>')+'</section>';
  }
  $('maintenanceBoard').innerHTML=[
    lane('Mängel bearbeiten',unplanned.filter(r=>!needsDate(r)).map(reportEntry),'Keine offenen Mängel ohne Terminplanung.','muted'),
    lane('Termin vereinbaren',unplanned.filter(needsDate).map(reportEntry),'Kein Termin zu vereinbaren.','pending'),
    lane('Termin vereinbart',workshop.filter(v=>v.status==='Geplant').map(visitEntry),'Keine geplanten Werkstattbesuche.','planned'),
    lane('In der Werkstatt',workshop.filter(v=>v.status==='In der Werkstatt').map(visitEntry),'Aktuell kein Fahrzeug abgegeben.','working')
  ].join('');
}

function setTaskChecks(value){taskChecks=value}
export {boardNow,renderOperations,showOperations,refreshReplacementAlerts,renderMaintenanceBoard,setTaskChecks};

// Eigene Aufgaben: anlegen, ansehen, löschen. Abhaken läuft wie bei allen Aufgaben über /api/task-check.
function dueLabel(day){const [y,m,d]=day.split('-');return d+'.'+m+'.'+y}
document.addEventListener('admin-state',event=>{
  const state=event.detail;manualTasks=state.tasks || [];
  const roles=new Set(state.me?.roles || []);
  $('createTask').hidden=!(roles.has('admin') || (state.me?.rights || []).includes('aufgaben'));
});
let newTaskId='',openTaskId='';
$('createTask').onclick=()=>{
  $('newTaskForm').reset();
  newTaskId=crypto.randomUUID().replaceAll('-','');
  $('newTaskMessage').textContent='';
  $('newTaskDialog').showModal();
};
$('newTaskCancel').onclick=()=>$('newTaskDialog').close();
$('newTaskDialog').oncancel=e=>{if($('newTaskSave').disabled)e.preventDefault()};
$('newTaskForm').onsubmit=async e=>{
  e.preventDefault();
  if(busy)return;
  setBusy(true);
  $('newTaskCancel').disabled=$('newTaskSave').disabled=true;
  $('newTaskMessage').dataset.tone='muted';$('newTaskMessage').textContent='Aufgabe wird gespeichert …';
  try{
    applyState(await call('/api/tasks/create',{id:newTaskId,title:$('newTaskName').value,note:$('newTaskNote').value,due:$('newTaskDue').value}));
    $('newTaskDialog').close();
    toast('Aufgabe angelegt.');
  }catch(error){
    $('newTaskMessage').dataset.tone='error';$('newTaskMessage').textContent=error.message;
  }finally{
    setBusy(false);
    $('newTaskCancel').disabled=$('newTaskSave').disabled=false;
  }
};
function openManualTask(id){
  const t=manualTasks.find(x=>x.id===id);if(!t)return;
  openTaskId=id;
  $('manualTaskTitle').textContent=t.title;
  $('manualTaskMeta').textContent=[t.due?'Fällig am '+dueLabel(t.due):'Ohne Fälligkeit',t.created_by?'angelegt von '+t.created_by:''].filter(Boolean).join(' · ');
  $('manualTaskNote').textContent=t.note;
  $('manualTaskMessage').textContent='';
  $('manualTaskDelete').hidden=$('createTask').hidden;
  $('manualTaskDialog').showModal();
}
$('manualTaskDelete').onclick=async()=>{
  const t=manualTasks.find(x=>x.id===openTaskId);
  if(!t || busy || !confirm('Aufgabe „'+t.title+'“ löschen?'))return;
  setBusy(true);$('manualTaskDelete').disabled=true;
  try{
    applyState(await call('/api/tasks/delete',{id:t.id}));
    $('manualTaskDialog').close();
    toast('Aufgabe gelöscht.');
  }catch(error){
    $('manualTaskMessage').dataset.tone='error';$('manualTaskMessage').textContent=error.message;
  }finally{setBusy(false);$('manualTaskDelete').disabled=false}
};
