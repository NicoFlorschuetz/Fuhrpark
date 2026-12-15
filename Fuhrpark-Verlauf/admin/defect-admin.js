import {$,berlinClock} from './dom.js';
import {applyState,badge,busy,calendarRange,call,data,edit,esc,fmt,localStamp,setBusy,statusTone,toast,vehicles} from './main.js';
import {openDefectReport,reportWorkshopLabel,reportWorkshopTone,visitForReport} from './workshop-admin.js';
import {photoData} from '../defect-photo.js';
const assessmentText=value=>({Ja:'Einsatzbereit',Bedingt:'Bedingt einsetzbar',Nein:'Nicht einsetzbar',Unsicher:'Weitere Prüfung nötig'})[value] || 'Noch nicht beurteilt';
let defects=[],editingDefect=null;
const defectDate=ms=>new Date(ms).toLocaleString('de-DE',{timeZone:'Europe/Berlin',dateStyle:'short',timeStyle:'short'});
function affectedBookings(report) {
  const now=berlinClock.format(new Date()).replace(' ','T').slice(0,16);
  return data.filter(r=>r.status==='Freigegeben' && r.end>now && (r.towVehicleId===report.vehicleId || r.vehicleId===report.vehicleId || (!r.vehicleId && r.vehicle===report.callsign))).sort((a,b)=>a.start.localeCompare(b.start));
}
function bookingLinks(report) {
  const rows=affectedBookings(report);
  if (!rows.length) return '<p>Keine laufenden oder kommenden freigegebenen Buchungen.</p>';
  return '<ul>'+rows.map(r=>`<li><button class="link" type="button" data-booking="${esc(r.id)}">${esc(fmt(r.start))} bis ${esc(fmt(r.end))} · ${esc(r.purpose)}</button></li>`).join('')+'</ul>';
}
function resolveReportButton(report,label='Als behoben melden') {
  return '<button type="button" class="resolve-action" data-resolve-report="'+esc(report.id)+'" aria-haspopup="dialog">'+esc(label)+'</button>';
}
function renderOpenDefectPreview() {
  const priority=r=>r.blocked?0:(r.reviewedAssessment || r.assessment)==='Nein'?1:(r.reviewedAssessment || r.assessment)==='Bedingt'?2:3;
  const open=defects.filter(openDefectReport).sort((a,b)=>priority(a)-priority(b) || b.createdAt-a.createdAt || a.id.localeCompare(b.id));
  $('allOpenDefects').textContent='Alle ansehen ('+open.length+')';
  $('openDefectPreview').innerHTML=open.length?'<ul>'+open.slice(0,3).map(r=>
    '<li data-tile="button[data-report]"><button type="button" data-report="'+esc(r.id)+'">'+esc(r.callsign)+'</button><span class="defect-excerpt">'+esc(r.description)+'</span><small>'+
    badge(r.blocked?'Fahrzeug gesperrt':r.status,r.blocked?'error':statusTone(r.status))+' '+badge(reportWorkshopLabel(r),reportWorkshopTone(r))+'</small>'+resolveReportButton(r)+'</li>'
  ).join('')+'</ul>':'<p>Keine offenen Mängel.</p>';
}
for (const link of document.querySelectorAll('[data-all-open]')) {
  link.onclick=()=>{$('defectVehicle').value='';$('defectStatus').value='offen';renderDefects()};
}
function renderDefects() {
  $('createDefect').disabled=!vehicles.length;
  renderOpenDefectPreview();
  const filter=$('defectVehicle'),selected=filter.value;
  const names=new Map(defects.map(r=>[r.vehicleId,r.callsign]));
  for (const vehicle of vehicles) names.set(vehicle.id,vehicle.name);
  filter.replaceChildren(new Option('Alle Fahrzeuge',''));
  for (const [id,name] of [...names].sort((a,b)=>a[1].localeCompare(b[1]))) filter.add(new Option(name,id));
  if (names.has(selected)) filter.value=selected;
  const records=defects.filter(r=>(!filter.value || r.vehicleId===filter.value) && ($('defectStatus').value!=='offen' || openDefectReport(r)));
  $('defectCount').textContent=records.length;
  $('defectList').innerHTML=records.map(r=>{
    const open=openDefectReport(r);
    const observations=r.history.filter(h=>h.kind==='observation').length;
    const review=open && !r.reviewedAssessment && r.assessment!=='Ja';
    const readiness=r.blocked?badge('Fahrzeug gesperrt','error'):review?badge('Einsatzfähigkeit prüfen','pending'):
      open && r.reviewedAssessment && r.reviewedAssessment!=='Ja'?badge(assessmentText(r.reviewedAssessment),r.reviewedAssessment==='Nein'?'error':'pending'):'';
    return `<article class="record-item"><div class="record-row" data-tile="button[data-report]">
      <div class="record-identity"><h3>${esc(names.get(r.vehicleId) || r.callsign)}</h3><small>${esc(defectDate(r.createdAt))}</small></div>
      <div class="record-subject"><p class="record-title">${esc(r.description)}</p><div class="record-meta">${open?badge(reportWorkshopLabel(r),reportWorkshopTone(r)):''}${observations?'<small>'+observations+(observations===1?' Beobachtung':' Beobachtungen')+'</small>':''}</div></div>
      <div class="record-status">${badge(r.status,statusTone(r.status))}${readiness}${r.history.some(h=>h.kind==='offsite')?badge('Nicht am Fahrzeug bestätigt','pending'):''}</div>
      <div class="defect-actions">
        <button type="button" class="link" data-defect-history="${esc(r.id)}" aria-haspopup="dialog" aria-label="Verlauf für ${esc(r.callsign)} ansehen">Verlauf</button>
      <button type="button" class="link record-action" data-report="${esc(r.id)}" aria-label="Meldung für ${esc(r.callsign)} bearbeiten">Bearbeiten</button>
        ${open?resolveReportButton(r):''}
      </div>
    </div></article>`;
  }).join('') || '<p>Keine Meldungen für diese Auswahl.</p>';
  const blocked=vehicles.filter(v=>v.defectBlocked && (!filter.value || filter.value===v.id));
  $('replan').hidden=!blocked.length;
  $('replanList').innerHTML=blocked.map(v=>'<h3>'+esc(v.name)+'</h3>'+bookingLinks({vehicleId:v.id,callsign:v.name})).join('');
}
function defectHistory(history, {expanded=false}={}) {
  if (!history.length) return '<p>Noch keine Einträge.</p>';
  const items=history.slice().reverse().map(entry=>{
    const observation=entry.kind==='observation', offsite=entry.kind==='offsite';
    const title=observation?'Weitere Beobachtung':offsite?'Ohne QR-Code gemeldet':'Bearbeitungsvermerk';
    const status=observation || offsite?'':badge(entry.status,statusTone(entry.status));
    const details=[];
    if (observation && entry.contact) details.push('Rückfragen: '+entry.contact);
    if (!observation && !offsite) {
      if (Object.hasOwn(entry,'reviewedAssessment')) details.push(assessmentText(entry.reviewedAssessment));
      details.push(entry.blocked?'Sperre aktiv':'Keine Sperre durch diesen Mangel');
    }
    return `<li><div class="history-heading"><strong>${title}</strong><time>${esc(defectDate(entry.at))}</time></div>
      ${entry.note?`<p class="defect-text">${esc(entry.note)}</p>`:''}
      <div class="history-meta">${status}${details.map(detail=>`<span>${esc(detail)}</span>`).join('')}</div></li>`;
  });
  if (expanded) return '<ol class="defect-timeline">'+items.join('')+'</ol>';
  const latest='<ol class="defect-timeline">'+items[0]+'</ol>';
  if (items.length===1) return latest;
  const count=items.length-1;
  return latest+'<details class="history-older"><summary>'+count+(count===1?' älterer Eintrag':' ältere Einträge')+
    '</summary><ol class="defect-timeline">'+items.slice(1).join('')+'</ol></details>';
}
function openDefect(id,resolve=false) {
  const r=defects.find(report=>report.id===id);
  if (!r) return;
  editingDefect={id:r.id,version:r.version};
  $('publicDefectTitle').value=r.publicTitle || '';
  $('publicDefectTitle').disabled=r.status==='Wird gelöscht';
  $('defectHeading').textContent=r.callsign;
  $('defectInfo').textContent=defectDate(r.createdAt)+' · Einschätzung der meldenden Person: '+r.assessment+'\n'+r.description+(r.contact?'\nRückfragen: '+r.contact:'');
  $('defectWorkshopState').innerHTML=badge(reportWorkshopLabel(r),reportWorkshopTone(r));
  $('defectWorkshopState').hidden=!openDefectReport(r);
  $('defectPhoto').hidden=!r.hasPhoto;
  $('defectPhoto').href='/api/defect-photo/'+encodeURIComponent(r.id);
  $('workshopRequired').value=r.workshopDecision || (r.workshopRequired?'required':'undecided');
  $('workshopRequired').disabled=r.status==='Wird gelöscht';
  const planned=visitForReport(r.id);
  $('visitFromDefect').textContent=planned?'Werkstatttermin öffnen':'Werkstatttermin planen';
  $('visitFromDefect').hidden=['Behoben','Wird gelöscht'].includes(r.status);
  const deleting=r.status==='Wird gelöscht';
  $('defectSave').disabled=deleting;
  $('defectProgress').disabled=$('defectBlock').disabled=$('defectNote').disabled=deleting;
  $('defectProgress').value=r.status;
  $('defectDelete').textContent=deleting?'Löschung abschließen':'Meldung löschen';
  $('defectToMaterial').hidden=deleting || r.status==='Behoben';
  const assessment=$('reviewedAssessment');assessment.value=r.reviewedAssessment || '';assessment.disabled=deleting;
  const block=$('defectBlock');
  let draftBlock=Boolean(r.blocked);
  function syncBlock() {
    const resolved=$('defectProgress').value==='Behoben';
    block.checked=!resolved && (draftBlock || assessment.value==='Nein');
    block.disabled=deleting || resolved || assessment.value==='Nein';
    const closing=resolved && openDefectReport(r);
    $('resolveDefect').hidden=!openDefectReport(r) || resolved;
    $('defectNote').required=closing;
    $('defectNoteLabel').textContent=closing?'Wie wurde der Mangel behoben?':'Bearbeitungsvermerk';
    $('defectSave').textContent=closing?'Behebung speichern':'Änderungen speichern';
    $('defectReleaseHint').hidden=!resolved || !r.blocked;
  }
  function prepareResolution() {
    $('defectProgress').value='Behoben';
    syncBlock();
    $('defectNote').focus();
  }
  $('resolveDefect').onclick=prepareResolution;
  assessment.onchange=syncBlock;
  block.onchange=()=>{draftBlock=block.checked};
  $('defectProgress').onchange=syncBlock;
  syncBlock();
  $('defectNote').value='';$('defectResult').dataset.tone='pending';$('defectResult').textContent=deleting?'Die Löschung wurde begonnen. Du kannst sie hier abschließen.':'';
  $('defectLog').innerHTML=defectHistory(r.history);
  $('defectBookings').innerHTML=bookingLinks(r);
  $('defectDialog').showModal();
  if (resolve && openDefectReport(r)) prepareResolution();
}
$('defectVehicle').onchange=$('defectStatus').onchange=renderDefects;
function onDefectAction(event) {
  const button=event.target.closest('button');
  if (!button) return;
  if (button.dataset.report) return openDefect(button.dataset.report);
  if (!button.dataset.defectHistory) return;
  const report=defects.find(item=>item.id===button.dataset.defectHistory);
  if (!report) return;
  $('reportHistoryVehicle').textContent=report.callsign;
  $('reportHistoryDescription').textContent=report.description;
  $('reportHistoryEntries').innerHTML=defectHistory(report.history,{expanded:true});
  $('reportHistoryDialog').showModal();
}
$('openDefectPreview').onclick=$('defectList').onclick=onDefectAction;
document.addEventListener('click',event=>{
  const button=event.target.closest('button[data-resolve-report]');
  if (button && !busy) openDefect(button.dataset.resolveReport,true);
});
function inspectBooking(e) {
  const btn=e.target.closest('[data-booking]');
  if (!btn || !data.some(r=>r.id===btn.dataset.booking)) return;
  if ($('defectDialog').open) $('defectDialog').close();
  edit(btn.dataset.booking);
}
$('replanList').onclick=$('defectBookings').onclick=inspectBooking;
$('defectReview').onsubmit=async e=>{
  e.preventDefault();if (busy) return;
  setBusy(true);$('defectSave').disabled=true;
  try {
    const closing=$('defectNote').required;
    const result=await call('/api/defect-review',{...editingDefect,reviewedAssessment:$('reviewedAssessment').value || null,publicTitle:$('publicDefectTitle').value,status:$('defectProgress').value,blocked:$('defectBlock').checked,workshopDecision:$('workshopRequired').value,note:$('defectNote').value});
    applyState(result);$('defectDialog').close();toast(closing?'Mangel als behoben gemeldet.':'Meldung aktualisiert.');
  }catch(error){$('defectResult').dataset.tone='error';$('defectResult').textContent=error.message}
  finally{setBusy(false);$('defectSave').disabled=false}
};

$('defectDelete').onclick=async()=>{
  if (busy) return;
  const report=defects.find(r=>r.id===editingDefect?.id);
  if (!report) return;
  const warning=report.blocked?' Auch die Sperre durch diesen Mangel wird aufgehoben.':'';
  if (!confirm('Meldung für '+report.callsign+' einschließlich Verlauf und eventuell vorhandenem Foto endgültig löschen?'+warning)) return;
  setBusy(true);
  $('defectDelete').disabled=$('defectSave').disabled=true;
  try {
    const state=await call('/api/defect-delete',editingDefect);
    applyState(state);
    $('defectDialog').close();
    toast('Mängelmeldung gelöscht.');
  } catch(error) {
    $('defectResult').dataset.tone='error';$('defectResult').textContent=error.message;
  } finally {
    setBusy(false);
    $('defectDelete').disabled=false;
    $('defectSave').disabled=report.status==='Wird gelöscht';
  }
};

// Falsch angelegt: Mangel als Materialmeldung an den Materialwart weitergeben.
$('defectToMaterial').onclick=()=>{
  const report=defects.find(r=>r.id===editingDefect?.id);
  if (!report || busy) return;
  $('materialMoveForm').reset();
  $('materialMoveItem').value=(report.publicTitle || report.description).split('\n')[0].slice(0,120);
  $('materialMoveMessage').textContent='';
  $('materialMoveDialog').showModal();
  $('materialMoveItem').select();
};
$('materialMoveCancel').onclick=()=>$('materialMoveDialog').close();
$('materialMoveDialog').oncancel=e=>{if ($('materialMoveSave').disabled) e.preventDefault()};
$('materialMoveForm').onsubmit=async e=>{
  e.preventDefault();
  if (busy || !editingDefect) return;
  setBusy(true);
  $('materialMoveSave').disabled=$('materialMoveCancel').disabled=true;
  $('materialMoveMessage').dataset.tone='muted';$('materialMoveMessage').textContent='Wird übergeben …';
  try {
    applyState(await call('/api/defect-to-material',{...editingDefect,item:$('materialMoveItem').value,issue:$('materialMoveIssue').value,note:$('materialMoveNote').value}));
    $('materialMoveDialog').close();$('defectDialog').close();
    toast('An den Materialwart übergeben.');
  } catch(error) {
    $('materialMoveMessage').dataset.tone='error';$('materialMoveMessage').textContent=error.message;
  } finally {
    setBusy(false);
    $('materialMoveSave').disabled=$('materialMoveCancel').disabled=false;
  }
};

let occupancyCheck=0, extraOccupancy={entries:[]};
async function refreshDefectWarning() {
  const check=++occupancyCheck;
  const active=defects.filter(r=>r.status!=='Behoben' && r.status!=='Wird gelöscht');
  if (!active.length) extraOccupancy={entries:[]};
  renderDefectWarning(active,extraOccupancy);
  if (!active.length) return;
  let result;
  try {result=await call('/api/defect-occupancy')}
  catch {result={entries:[],error:'Kalenderbelegungen und vorläufige Reservierungen konnten nicht geprüft werden.'}}
  if (check!==occupancyCheck) return;
  extraOccupancy=result;
  renderDefectWarning(active,result);
}

function renderDefectWarning(active,{entries,error},now=Date.now()) {
  const stamp=ms=>berlinClock.format(new Date(ms)).replace(' ','T');
  const from=stamp(now),until=stamp(now+14*86400000);
  const overlaps=row=>localStamp(row.start)<until && localStamp(row.end)>from;
  const groups=new Map();
  for (const r of active) {
    if (!groups.has(r.vehicleId)) groups.set(r.vehicleId,[]);
    groups.get(r.vehicleId).push(r);
  }
  const sections=[];
  for (const [id,reports] of groups) {
    const name=vehicles.find(v=>v.id===id)?.name || reports[0].callsign;
    const matches=r=>r.towVehicleId===id || (r.vehicleId?r.vehicleId===id:r.vehicle===name || reports.some(d=>d.callsign===r.vehicle));
    const bookings=data.filter(r=>(r.status==='Freigegeben' || r.syncState==='pending') && matches(r) && overlaps(r));
    const slots=bookings.map(r=>({start:r.start,end:r.end,title:r.purpose,requestId:r.id}));
    for (const e of entries) {
      if (e.vehicleId!==id || !overlaps(e)) continue;
      const duplicate=bookings.some(r=>(r.id===e.requestId || (e.eventId && [r.googleEventId,r.eventKey].includes(e.eventId))) &&
        localStamp(r.start)===localStamp(e.start) && localStamp(r.end)===localStamp(e.end));
      if (!duplicate) slots.push(e);
    }
    if (!slots.length) continue;
    slots.sort((a,b)=>localStamp(a.start).localeCompare(localStamp(b.start)));
    const dates=slots.map(s=>'<li>'+esc(calendarRange(s.start,s.end))+' · '+esc(s.title)+'</li>').join('');
    const buttons=reports.map(r=>'<button type="button" class="link" data-report="'+esc(r.id)+'">'+esc(r.description)+'</button>').join(' · ');
    sections.push('<h3>'+esc(name)+'</h3><ul>'+dates+'</ul><p>Mangel prüfen · '+buttons+'</p>');
  }
  $('defectWarningRows').innerHTML=(sections.length?'<p>Belegungen in den nächsten 14 Tagen</p>':'')+sections.join('');
  $('defectWarningTitle').textContent=sections.length?'Fahrzeuge mit Mangel und Belegung':'Belegungsprüfung für offene Mängel';
  $('defectWarningError').textContent=error || '';
  $('defectWarningError').hidden=!error;
  $('defectWarning').hidden=!sections.length && !error;
}
$('defectWarningRows').onclick=e=>{
  const button=e.target.closest('[data-report]');
  if (button) openDefect(button.dataset.report);
};

let newDefectKey='';
$('createDefect').onclick=()=>{
  const form=$('newDefectForm'),select=$('newDefectVehicle');
  form.reset();
  select.replaceChildren(new Option('Funkrufnamen wählen',''));
  for (const v of vehicles) select.add(new Option(v.name+' · '+v.type,v.id));
  select.value=$('defectVehicle').value;
  newDefectKey=crypto.randomUUID().replaceAll('-','');
  $('newDefectMessage').textContent='';
  $('newDefectDialog').showModal();
};
$('newDefectCancel').onclick=()=>$('newDefectDialog').close();
$('newDefectDialog').oncancel=e=>{if ($('newDefectSave').disabled) e.preventDefault()};
$('newDefectForm').onsubmit=async e=>{
  e.preventDefault();
  if (busy) return;
  setBusy(true);
  $('newDefectCancel').disabled=$('newDefectSave').disabled=true;
  $('newDefectMessage').dataset.tone='muted';$('newDefectMessage').textContent='Mangel wird gespeichert …';
  try {
    const input={requestKey:newDefectKey,vehicleId:$('newDefectVehicle').value,description:$('newDefectDescription').value,
      assessment:$('newDefectAssessment').value,status:$('newDefectStatus').value,blocked:$('newDefectBlocked').checked,workshopDecision:$('newWorkshopRequired').value,
      photo:await photoData($('newDefectPhoto').files[0])};
    const state=await call('/api/defect-create',input);
    if ($('defectVehicle').value) $('defectVehicle').value=input.vehicleId;
    applyState(state);
    $('newDefectDialog').close();
    toast('Mangel angelegt.');
  } catch(error) {
    $('newDefectMessage').dataset.tone='error';$('newDefectMessage').textContent=error.message;
  } finally {
    setBusy(false);
    $('newDefectCancel').disabled=$('newDefectSave').disabled=false;
  }
};

function setDefects(value){defects=value}
export {defects,editingDefect,resolveReportButton,renderDefects,openDefect,refreshDefectWarning,setDefects};
