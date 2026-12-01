let boardType='',weekOf=mondayOf(todayKey()),markedRequest='',weekData=null,weekGeneration=0;
const taskNames=['Entscheidung nötig','Termin vereinbaren','Rückmeldung ausstehend'];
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
      '<dl><dt>Offene Mängel</dt><dd>'+esc(open.length?(open[0].description+(open.length>1?' (+'+(open.length-1)+')':'')):'Keine')+'</dd>'+
      '<dt class="next-section">Nächste Buchung</dt><dd>'+esc(next?intervalLabel(next)+' · '+next.purpose:'Keine freigegebene Buchung')+'</dd>'+
      '<dt>Werkstatt</dt><dd>'+esc(workshop?visitText(workshop):'Kein Termin vereinbart')+'</dd></dl></article>';
  }).join('') || '<p>Keine Fahrzeuge in dieser Auswahl.</p>';
}
function taskQueue(){
  const groups=[[],[],[]],now=boardNow();
  for(const rows of requestGroups(openRequests())){
    const r=rows[0],change=rows.some(x=>x.proposal);
    groups[0].push({action:'group',id:r.requestGroup || r.id,when:(r.proposal || r).start,
      label:change?'Änderung prüfen':rows.length>1?'Sammelanfrage prüfen':(r.requestedType || r.vehicle)+'-Anfrage prüfen',
      detail:r.purpose+' · '+calendarTime((r.proposal || r).start)+(rows.length>1?' · '+rows.length+' Positionen':'')});
  }
  for(const d of defects.filter(d=>openDefectReport(d) && inType(d.vehicleId))){
    const task={id:d.id,detail:d.callsign+' · '+d.description,when:''};
    if(!d.reviewedAssessment && d.assessment!=='Ja')groups[0].push({...task,action:'defect',label:'Einsatzfähigkeit beurteilen'});
    if(missingWorkshopVisit(d)){
      if(d.workshopRequired)groups[1].push({...task,action:'plan',label:'Werkstatttermin vereinbaren'});
      else groups[0].push({...task,action:'defect',label:'Werkstattbedarf klären'});
    }
  }
  for(const w of visits.filter(w=>inType(w.vehicle_id) && visitOpen(w))){
    const task={id:w.id,detail:w.callsign+' · '+visitText(w),when:w.start};
    if(w.status==='In der Werkstatt'){
      const due=w.finish && w.finish<=now;
      groups[due?0:2].push({...task,action:'return',label:due?'Rücknahme bestätigen':'Rückmeldung der Werkstatt'});
    }else if(w.start<=now)groups[0].push({...task,action:'visit',label:'Fahrzeugabgabe prüfen'});
    else groups[2].push({...task,action:'visit',label:'Werkstatttermin vereinbart'});
  }
  groups.forEach(items=>items.sort((a,b)=>a.when.localeCompare(b.when) || a.detail.localeCompare(b.detail,'de')));
  return groups;
}
function taskRow(t){
  return '<button class="task-row" type="button" data-op="'+t.action+'" data-key="'+esc(t.id)+'"><strong>'+esc(t.label)+'</strong><span>'+esc(t.detail)+'</span></button>';
}
function renderOperations(){
  const types=[...new Set(vehicles.map(v=>v.type))].sort((a,b)=>a.localeCompare(b,'de'));
  if(!types.includes(boardType))boardType='';
  $('typeBar').innerHTML=['',...types].map(type=>'<button type="button" class="secondary" data-board-type="'+esc(type)+'" aria-pressed="'+(type===boardType)+'">'+esc(type || 'Alle Typen')+'</button>').join('');
  renderBoard();
  const record=vehicleById($('recordDialog').dataset.vehicle);
  if(record && $('recordDialog').open)showRecord(record);
  const groups=taskQueue();
  $('phoneCount').textContent=groups[0].length;
  $('taskPreview').innerHTML=groups.flat().slice(0,3).map(taskRow).join('') || '<p>Keine offenen Aufgaben.</p>';
  $('taskGroups').innerHTML=groups.map((items,i)=>'<details class="card task-group" data-group-index="'+i+'"'+(collapsedTasks.has(i)?'':' open')+'><summary>'+taskNames[i]+' ('+items.length+')</summary>'+(items.map(taskRow).join('') || '<p>Keine offenen Aufgaben.</p>')+'</details>').join('');
  if(location.hash==='#woche')loadWeek();
}
$('taskGroups').addEventListener('toggle',event=>{
  const el=event.target;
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
function openWorkshopCard(w){
  if(w.status==='Geplant'){openVisit(w);return}
  const btn=$('workshopList').querySelector('[data-work-action="details"][data-id="'+CSS.escape(w.id)+'"]');
  btn?.click();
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
  if(op==='visit' || op==='return'){const w=visits.find(v=>v.id===key);if(w){if(op==='return')openReturn(w);else openWorkshopCard(w)}}
  if(op==='clear-week'){markedRequest='';drawWeek()}
});
function weekEvents(){
  const localBookings=data.filter(r=>r.status==='Freigegeben');
  const synced=new Map((weekData?.reservations || []).map(r=>[r.id,r.google]));
  const list=localBookings.map(r=>{
    const g=synced.get(r.id);
    return {start:g?.start || r.start,end:g?.end || r.end,title:r.purpose,kind:'Buchung',tone:'planned',action:'edit',id:r.id,
      allDay:g?g.start.length===10:r.allDay,assets:requestAssets(r).map(v=>v.id)};
  });
  for(const w of visits.filter(w=>w.status!=='Abgesagt')){
    let start=w.dropped || w.start,end=w.returned || (w.status==='In der Werkstatt'?null:w.finish);
    if(w.all_day){start=start.slice(0,10);end=end?(w.returned?nextDay(end.slice(0,10)):end.slice(0,10)):null}
    list.push({assets:[w.vehicle_id],start,end,title:w.shop,kind:'Werkstatt',tone:'working',allDay:!!w.all_day,action:visitOpen(w)?'visit':'record',id:visitOpen(w)?w.id:w.vehicle_id});
  }
  for(const g of weekData?.events || [])list.push({assets:g.assetIds || [],start:g.start,end:g.end,title:g.title,kind:'Google Kalender',tone:'muted',allDay:g.start.length===10});
  return list;
}
function wallMinute(value){
  const stamp=localStamp(value).slice(0,16);
  return Date.parse(stamp+'Z')/60000;
}
function weekRange(event){
  if(!event.end)return calendarTime(event.start)+' · Ende offen';
  if(event.allDay)return bookingPeriodLabel({allDay:true,start:event.start,end:event.end},calendarTime);
  return calendarTime(event.start)+' – '+calendarTime(event.end);
}
function segment(start,end,begin){
  const length=7*24*60,left=Math.max(0,wallMinute(start)-begin),right=end?Math.min(length,wallMinute(end)-begin):length;
  if(right<=left)return null;
  return 'left:'+(100*left/length)+'%;width:'+(100*(right-left)/length)+'%';
}
function drawWeek(){
  const start=weekOf+'T00:00',end=moveBookingDay(weekOf,7)+'T00:00',begin=wallMinute(start);
  $('weekDate').value=weekOf;
  $('weekTitle').textContent=calendarTime(weekOf)+' – '+calendarTime(moveBookingDay(weekOf,6));
  const pending=openRequests(),chosen=pending.find(r=>r.id===markedRequest);
  const selected=chosen && (chosen.proposal || chosen);
  const matching=new Set(chosen?requestedVehicles(chosen).map(v=>v.id):[]);
  $('weekSelection').innerHTML=chosen?'<div class="selected-period"><div><strong>Angefragter Zeitraum · '+esc(chosen.purpose)+'</strong><p>'+esc(intervalLabel(selected))+'</p></div>'+actionButton('edit',chosen.id,'Anfrage prüfen','secondary')+actionButton('clear-week','','Markierung aufheben','link')+'</div>':'';
  const display=weekEvents().map(x=>({...x,bar:segment(x.start,x.end,begin)})).filter(x=>x.bar).sort((a,b)=>wallMinute(a.start)-wallMinute(b.start));
  const days=Array.from({length:7},(_,i)=>new Date(moveBookingDay(weekOf,i)+'T12:00:00Z').toLocaleDateString('de-DE',{weekday:'short',day:'2-digit',month:'2-digit',timeZone:'UTC'}));
  const rows=viewVehicles().map(v=>{
    const events=display.filter(e=>e.assets.includes(v.id));
    const mark=selected && matching.has(v.id)?segment(selected.start,selected.end,begin):null;
    const tracks=events.map(e=>{
      const text=e.kind+' · '+e.title+' · '+weekRange(e);
      return '<div class="week-track"><span class="time-bar" data-tone="'+e.tone+'" style="'+e.bar+'"></span></div><div class="bar-label">'+(e.action?actionButton(e.action,e.id,text,'link'):esc(text))+'</div>';
    }).join('');
    return '<div class="week-row"><div class="week-vehicle">'+actionButton('record',v.id,v.name,'asset-name')+'<small>'+esc(v.type)+'</small></div><div class="week-lanes">'+(mark?'<div class="marked-range" style="'+mark+'" title="Angefragter Zeitraum"></div>':'')+(tracks || '<span class="week-empty">Keine Einträge</span>')+'</div></div>';
  }).join('');
  $('weekGrid').innerHTML='<div class="week-inner"><div class="week-row week-head"><strong>Fahrzeug</strong><div>'+days.map(d=>'<span>'+esc(d)+'</span>').join('')+'</div></div>'+rows+'</div>';
  const other=display.filter(e=>!e.assets.length);
  $('weekOther').innerHTML=other.length?'<details><summary>Ohne Fahrzeugzuordnung ('+other.length+')</summary><ul>'+other.map(e=>'<li>'+esc(e.title+' · '+weekRange(e))+'</li>').join('')+'</ul></details>':'';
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
    $('weekNotice').textContent=result.googleError?'Google-Kalender nicht vollständig geladen: '+result.googleError:'';
  }catch(e){if(generation===weekGeneration)$('weekNotice').textContent='Kalendereinträge konnten nicht aktualisiert werden: '+e.message}
}
function switchWeek(day){if(!day)return;weekOf=mondayOf(day);loadWeek()}
$('weekDate').onchange=e=>switchWeek(e.target.value);
$('weekPrev').onclick=()=>switchWeek(moveBookingDay(weekOf,-7));
$('weekNext').onclick=()=>switchWeek(moveBookingDay(weekOf,7));
$('weekToday').onclick=()=>switchWeek(todayKey());
