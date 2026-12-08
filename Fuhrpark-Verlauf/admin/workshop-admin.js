import {targetLabels} from './calendar-admin.js';
import {defects,editingDefect,openDefect} from './defect-admin.js';
import {$,berlinClock} from './dom.js';
import {applyState,badge,busy,calendarRange,calendarTime,call,connection,esc,setBusy,statusTone,toast,vehicles} from './main.js';
import {boardNow} from './operations.js';
import {bookingPeriodControls} from '../booking-period.js';
let visits=[],visitDraft=null,visitCheckNumber=0,visitSignature='',returnDraft=null;
let directory=new Map();
function workshopKey(name,kind) {
  const normalize=s=>s.trim().normalize('NFC').replace(/\s+/gu,' ').toLocaleLowerCase('de-DE');
  return JSON.stringify([normalize(name),normalize(kind)]);
}
function loadWorkshopDirectory(registered,appointments) {
  directory=new Map();
  for (const w of [...registered,...appointments.map(v=>({name:v.shop,kind:v.kind}))]) {
    const key=workshopKey(w.name,w.kind);
    if (!directory.has(key)) directory.set(key,w);
  }
  directory=new Map([...directory].sort(([,a],[,b])=>a.name.localeCompare(b.name,'de') || a.kind.localeCompare(b.kind,'de')));
  const list=$('workshopDirectoryList');
  list.replaceChildren();
  for (const w of directory.values()) {
    const li=document.createElement('li');
    li.textContent=w.name+' · '+w.kind;
    list.append(li);
  }
  if (!directory.size) {
    const li=document.createElement('li');li.textContent='Noch keine Werkstätten angelegt.';list.append(li);
  }
  fillWorkshopSelect($('visitDirectory').value);
}
function fillWorkshopSelect(key) {
  const select=$('visitDirectory');
  select.replaceChildren(new Option('Werkstatt auswählen',''));
  for (const [value,w] of directory) select.add(new Option(w.name+' · '+w.kind,value));
  select.value=directory.has(key)?key:'';
}
function openDirectoryForm() {
  $('directoryForm').reset();$('directoryError').textContent='';
  $('directoryDialog').showModal();
}
$('addWorkshop').onclick=$('visitAddWorkshop').onclick=openDirectoryForm;
$('directoryForm').onsubmit=async e=>{
  e.preventDefault();if (busy) return;
  const name=$('directoryName').value,kind=$('directoryKind').value;
  setBusy(true);$('directorySubmit').disabled=true;
  try {
    applyState(await call('/api/workshop/register',{name,kind}));
    if ($('visitDialog').open) fillWorkshopSelect(workshopKey(name,kind));
    $('directoryDialog').close();toast('Werkstatt im Verzeichnis gespeichert.');
  } catch(error){$('directoryError').textContent=error.message}
  finally {setBusy(false);$('directorySubmit').disabled=false}
};
const visitOpen=v=>v.status==='Geplant' || v.status==='In der Werkstatt';
const openDefectReport=r=>r.status!=='Behoben' && r.status!=='Wird gelöscht';
const visitForReport=id=>visits.find(v=>visitOpen(v) && v.defects.some(d=>d.id===id));
function lastWorkshopDay(v) {
  if (!v.finish) return '';
  const day=v.finish.slice(0,10);
  return v.all_day?new Date(Date.parse(day+'T00:00:00Z')-86400000).toISOString().slice(0,10):day;
}
const plannedStart=v=>v.all_day?v.start.slice(0,10):v.start;
const plannedFinish=v=>v.all_day?lastWorkshopDay(v):v.finish;
function missingWorkshopVisit(r) {
  return openDefectReport(r) && r.workshopDecision!=='waived' && !visitForReport(r.id);
}
function reportWorkshopLabel(r) {
  if (!openDefectReport(r)) return '';
  const visit=visitForReport(r.id);
  if (visit) return visit.status==='In der Werkstatt'?'In der Werkstatt · '+visit.shop:'Werkstatttermin am '+calendarTime(plannedStart(visit));
  if (r.workshopDecision==='waived') return 'Kein Werkstatttermin nötig';
  return 'Werkstatttermin fehlt'+(r.workshopRequired?'':' · Bedarf ungeklärt');
}
function reportWorkshopTone(report) {
  const visit=visitForReport(report.id);
  return visit?statusTone(visit.status):report.workshopDecision==='waived'?'muted':'pending';
}
function fleetStatusBadges(vehicle,readiness) {
  const appointments=visits.filter(v=>v.vehicle_id===vehicle.id && visitOpen(v))
    .sort((a,b)=>a.start.localeCompare(b.start));
  const labels=[];
  const control=(label,tone,target)=>'<button type="button" class="state-badge" data-tone="'+tone+'" '+target+'>'+esc(label)+'</button>';
  const vehicleTarget='data-vehicle-id="'+esc(vehicle.id)+'"';
  const reviewTarget=vehicleTarget+' data-readiness';
  if (vehicle.materialBlocked) labels.push(badge('Nicht einsatzklar · Material','error'));
  if (vehicle.defectBlocked) labels.push(control('Mängelsperre','error',reviewTarget));
  if (vehicle.workshop && !appointments.some(v=>v.status==='In der Werkstatt')) labels.push(control('Werkstatt','working',vehicleTarget));
  if (readiness==='limited') {
    const check=defects.some(r=>r.vehicleId===vehicle.id && openDefectReport(r) && (r.reviewedAssessment==='Unsicher' || (!r.reviewedAssessment && r.assessment!=='Ja')));
    labels.push(control(check?'Einsatzfähigkeit prüfen':'Bedingt einsetzbar','pending',reviewTarget));
  }
  if (readiness==='ready') labels.push(control('Einsatzbereit','success',reviewTarget));
  for (const visit of appointments) {
    const target='data-fleet-visit="'+esc(visit.id)+'"';
    if (visit.status==='Geplant') {
      labels.push(control('Werkstatt geplant · '+calendarTime(plannedStart(visit))+' · '+visit.shop,'planned',target));
    } else {
      const finish=visit.finish?'Rückgabe geplant für '+calendarTime(plannedFinish(visit)):'Rückgabe offen';
      labels.push(control('In der Werkstatt · '+visit.shop+' · '+finish,'working',target));
    }
  }
  return '<div class="fleet-status">'+labels.join('')+'</div>';
}
function workshopButton(action,id,label) {
  return '<button type="button" class="secondary" data-work-action="'+action+'" data-id="'+esc(id)+'">'+label+'</button>';
}
function workshopTaskRow(callsign, detail, action='') {
  return '<li'+(action?' data-tile="button"':'')+'><div><strong>'+esc(callsign)+'</strong><small>'+esc(detail)+'</small></div>'+action+'</li>';
}
function workshopTaskGroup(key,title,rows) {
  if (!rows.length) return '';
  const visible=rows.slice(0,2).join('');
  const tone={due:'error',missing:'pending',inside:'working',planned:'planned'}[key];
  return '<section><h3>'+badge(title+' ('+rows.length+')',tone)+'</h3><ul>'+visible+'</ul></section>';
}
function renderWorkshop() {
  const now=berlinClock.format(new Date()).replace(' ','T').slice(0,16);
  const current=visits.filter(v=>v.status==='In der Werkstatt').sort((a,b)=>(a.finish || '9999').localeCompare(b.finish || '9999'));
  const due=current.filter(v=>v.finish && v.finish<now);
  const inside=current.filter(v=>!v.finish || v.finish>=now);
  const missing=defects.filter(missingWorkshopVisit).sort((a,b)=>Number(b.workshopRequired || 0)-Number(a.workshopRequired || 0));
  const tasks=$('workshopTasks');
  const openVisits=visits.filter(visitOpen).sort((a,b)=>a.start.localeCompare(b.start));
  const missingRows=missing.map(r=>workshopTaskRow(r.callsign,(r.workshopRequired?'':'Bedarf ungeklärt · ')+r.description,workshopButton('review',r.id,'Mangel prüfen')+workshopButton('plan',r.id,'Termin planen')));
  $('allWorkshopTasks').textContent='Alle ansehen ('+(openVisits.length+missing.length)+')';
  $('visitCount').textContent=openVisits.length;
  $('missingVisitCount').textContent=missing.length;
  $('missingVisitTasks').hidden=!missing.length;
  $('missingVisitList').innerHTML=missingRows.join('');
  tasks.innerHTML=[
    workshopTaskGroup('due','Rückgabe überfällig',due.map(v=>workshopTaskRow(v.callsign,v.shop+' · Rückgabe war am '+calendarTime(plannedFinish(v))+' vorgesehen',workshopButton('return',v.id,'Rücknahme erfassen')))),
    workshopTaskGroup('missing','Werkstatttermin fehlt',missingRows),
    workshopTaskGroup('planned','Termin vereinbart',visits.filter(v=>v.status==='Geplant').sort((a,b)=>a.start.localeCompare(b.start)).map(v=>workshopTaskRow(v.callsign,[v.defects.map(d=>d.description).join(', '),calendarTime(plannedStart(v)),v.shop].filter(Boolean).join(' · '),workshopButton('edit',v.id,'Termin bearbeiten')))),
    workshopTaskGroup('inside','In der Werkstatt',inside.map(v=>workshopTaskRow(v.callsign,v.shop+' · '+(v.finish?'Rückgabe geplant für '+calendarTime(plannedFinish(v)):'Rückgabe offen'),workshopButton('details',v.id,'Termindetails'))))
  ].join('') || '<p>Keine offenen Werkstattaufgaben.</p>';
  $('planVisit').disabled=!vehicles.length;
  function card(v) {
    const actions=[];
    if (v.status==='Geplant') actions.push(workshopButton('drop',v.id,'Fahrzeug abgegeben'),workshopButton('cancel',v.id,'Termin absagen'));
    if (v.status==='In der Werkstatt') actions.push(workshopButton('return',v.id,'Fahrzeug zurücknehmen'));
    if (v.status!=='Geplant') actions.push(workshopButton('details',v.id,'Termindetails'));
    const syncPending=v.calendar_target!=='fleet' && v.synced!==v.version && (connection?.connected || v.sync_error);
    if (syncPending) actions.push(workshopButton('sync',v.id,'Kalenderabgleich wiederholen'));
    const repairs=v.defects.map(d=>'<li>'+esc(d.description)+(d.note?' · '+(d.fixed===true?'Behoben · ':d.fixed===false?'Weiter offen · ':'')+esc(d.note):'')+'</li>').join('');
    const returnLabel=v.returned?'Zurück seit '+calendarTime(v.returned):v.finish?'Rückgabe geplant für '+calendarTime(plannedFinish(v)):'Rückgabe offen';
    return `<article class="record-item"><div class="record-row" data-tile="button[data-work-action=edit]">
      <div class="record-identity"><h3>${esc(v.callsign)}</h3><small>Abgabe ${esc(calendarTime(v.dropped || plannedStart(v)))}</small></div>
      <div class="record-subject"><p class="record-title">${v.is_inspection?'TÜV · ':''}${esc(v.shop)}</p><small>${esc(returnLabel)}</small></div>
      <div class="record-status">${badge(v.status==='Geplant'?'Termin vereinbart':v.status,statusTone(v.status))}${syncPending?badge('Kalenderabgleich ausstehend','pending'):''}</div>
      ${workshopButton('edit',v.id,'Bearbeiten')}
    </div><details class="record-more"><summary>Details und Aktionen</summary><div class="visit-extra"><strong>${esc(v.shop)} · ${esc(v.kind)}</strong>${v.calendar_target?'<p>Zielkalender: '+esc(targetLabels[v.calendar_target])+'</p>':''}
      ${v.note?'<p class="defect-text"><b>Hinweis</b><br>'+esc(v.note)+'</p>':''}${repairs?'<ul>'+repairs+'</ul>':''}
      ${syncPending && v.sync_error?'<p role="status">'+esc(v.sync_error)+'</p>':''}<div class="toolbar">${actions.join('')}</div>
    </div></details></article>`;

  }
  $('workshopList').innerHTML=openVisits.map(card).join('') || '<p>Keine offenen Werkstatttermine.</p>';
  const history=visits.filter(v=>!visitOpen(v));
  $('workshopArchive').hidden=!history.length;
  $('workshopHistory').innerHTML=history.map(card).join('');
}
function visitFields() {
  const w=directory.get($('visitDirectory').value);
  return {...visitDraft,vehicleId:$('visitVehicle').value,isInspection:$('visitPurpose').value==='inspection',shop:w?.name || '',kind:w?.kind || '',note:$('visitNote').value,
    dropped:$('actualDrop').disabled?null:$('actualDrop').value,returned:$('actualReturn').disabled?null:$('actualReturn').value,
    allDay:$('visitStart').type==='date',start:$('visitStart').value,finish:$('visitOpenEnd').checked?'':$('visitFinish').value,defectIds:[...$('visitDefects').querySelectorAll('input:checked')].map(i=>i.value)};
}
function populateVisitDefects(selected) {
  const reports=defects.filter(r=>r.vehicleId===$('visitVehicle').value && openDefectReport(r) && (!visitForReport(r.id) || visitForReport(r.id).id===visitDraft.id));
  $('visitDefects').innerHTML=reports.map(r=>'<label class="block-toggle"><input type="checkbox" value="'+esc(r.id)+'" '+(selected.includes(r.id)?'checked':'')+'>'+esc(r.description)+'</label>').join('') || '<p>Keine offenen Mängel zur Auswahl.</p>';
}
function showVisitCheck(check) {
  visitSignature=check.signature;
  $('visitCheck').classList.add('feedback');
  $('visitCheck').dataset.tone=(check.hits.length || check.warning)?'pending':'success';
  $('visitAck').checked=false;
  const attention=Boolean(check.hits.length || check.warning);
  $('visitAckLabel').hidden=!attention;
  $('visitCheck').hidden=false;
  $('visitCheck').innerHTML=(check.hits.length?'<strong>Bestehende Belegungen prüfen</strong><ul>'+check.hits.map(h=>'<li>'+esc(h.source)+' · '+esc(h.title)+' · '+esc(h.end?calendarRange(h.start,h.end):calendarTime(h.start)+' · Rückgabe offen')+'</li>').join('')+'</ul>':'Keine Überschneidung in den geprüften Belegungen.')+(check.warning?'<p>'+esc(check.warning)+'</p>':'');
}
async function previewVisit() {
  const seq=++visitCheckNumber,input=visitFields();
  visitSignature='';$('visitAck').checked=false;$('visitAckLabel').hidden=true;$('visitCheck').hidden=true;
  const old=visits.find(v=>v.id===input.id);
  if (!input.vehicleId || !input.start || (old && !visitOpen(old))) return;
  if(old?.status==='In der Werkstatt'){
    if(!input.dropped)return;
    input.start=input.dropped;input.finish='';
  }
  $('visitCheck').dataset.tone='muted';$('visitCheck').hidden=false;$('visitCheck').textContent='Belegungen werden geprüft …';
  try {
    const result=await call('/api/workshop/check',input);
    if (seq===visitCheckNumber) showVisitCheck(result);
  } catch(error) {if (seq===visitCheckNumber) {$('visitCheck').dataset.tone='error';$('visitCheck').textContent=error.message}}
}
function inspectionVisitButton(vehicleId) {
  const visit=visits.find(v=>v.vehicle_id===vehicleId && v.is_inspection && visitOpen(v));
  const label=visit?'TÜV-Termin am '+calendarTime(plannedStart(visit))+' öffnen':'TÜV-Termin planen';
  return '<button type="button" class="link" data-inspection-vehicle="'+esc(vehicleId)+'" aria-haspopup="dialog">'+esc(label)+'</button>';
}
for (const list of ['inspectionList','vehicleRows']) $(list).addEventListener('click',event=>{
  const button=event.target.closest('button[data-inspection-vehicle]');
  if (!button || busy) return;
  const vehicleId=button.dataset.inspectionVehicle;
  const existing=visits.find(v=>v.vehicle_id===vehicleId && v.is_inspection && visitOpen(v));
  openVisit(existing,null,vehicleId);
});
function openVisit(v=null,r=null,inspectionVehicleId=null) {
  $('visitForm').reset();$('visitNote').value=v?.note || '';
  visitDraft={id:v?.id || crypto.randomUUID().replaceAll('-',''),version:v?.version || 0};
  $('deleteVisit').hidden=!v;
  const select=$('visitVehicle');
  select.replaceChildren(new Option('Funkrufnamen wählen',''));
  for (const car of vehicles) select.add(new Option(car.name,car.id));
  select.value=v?.vehicle_id || inspectionVehicleId || r?.vehicleId || '';
  $('visitPurpose').value=(v?v.is_inspection:inspectionVehicleId)?'inspection':'general';
  $('visitPurpose').disabled=Boolean(v && v.status!=='Geplant');
  select.disabled=Boolean(v || inspectionVehicleId);
  fillWorkshopSelect(v?workshopKey(v.shop,v.kind):'');
  bookingPeriodControls($('visitAllDay'),$('visitStart'),$('visitFinish'),{
    allDay:v?Boolean(v.all_day):true,start:v?.start,end:v?.finish
  });
  $('visitOpenEnd').checked=Boolean(v && !v.finish);
  $('visitFinish').disabled=$('visitOpenEnd').checked;
  $('visitHeading').textContent=v?'Werkstatttermin bearbeiten':inspectionVehicleId?'TÜV-Termin planen':'Werkstatttermin planen';
  $('visitError').textContent='';
  for(const [id,value,label] of [['actualDrop',v?.dropped,'actualDropLabel'],['actualReturn',v?.returned,'actualReturnLabel']]){
    $(label).hidden=!value;$(id).disabled=!value;$(id).required=Boolean(value);$(id).value=value || '';$(id).max=boardNow();
  }
  if(v && v.status!=='Geplant')$('visitDefects').textContent=v.defects.map(d=>d.description).join(' · ') || 'Keine Mängel zugeordnet.';
  else populateVisitDefects(v?v.defects.map(d=>d.id):r?[r.id]:[]);
  $('visitDialog').showModal();void previewVisit();
}
$('visitVehicle').onchange=()=>{populateVisitDefects([]);void previewVisit()};
$('actualDrop').onchange=$('visitStart').onchange=previewVisit;
$('visitOpenEnd').onchange=()=>{
  $('visitFinish').disabled=$('visitOpenEnd').checked;
  if (!$('visitFinish').value) $('visitFinish').value=$('visitStart').value;
  void previewVisit();
};
$('visitFinish').onchange=previewVisit;
$('planVisit').onclick=()=>openVisit();
$('visitFromDefect').onclick=()=>{
  const report=defects.find(r=>r.id===editingDefect.id),v=visitForReport(report.id);
  $('defectDialog').close();location.hash='werkstatt';
  openVisit(v,report);
};
$('visitForm').onsubmit=async e=>{
  e.preventDefault();if (busy) return;
  const input=visitFields();
  if ($('visitAck').checked) input.confirmed=visitSignature;
  ++visitCheckNumber;setBusy(true);$('visitSave').disabled=true;
  try {
    const state=await call('/api/workshop/save',input);
    if (state.review) {showVisitCheck(state.review);$('visitError').textContent='Bitte die Hinweise vor dem Speichern bestätigen.';return}
    applyState(state);$('visitDialog').close();location.hash='werkstatt';toast('Werkstatttermin gespeichert.');
  } catch(error){$('visitError').textContent=error.message}
  finally {setBusy(false);$('visitSave').disabled=false}
};
async function deleteVisit(draft,dialog) {
  if (busy) return;
  const visit=visits.find(v=>v.id===draft.id);
  if (!visit || !confirm('Werkstatttermin für '+visit.callsign+' bei '+visit.shop+' am '+calendarTime(plannedStart(visit))+' löschen?')) return;
  setBusy(true);
  try {
    applyState(await call('/api/workshop/action',{id:draft.id,version:draft.version,action:'delete'}));
    dialog.close();
    toast('Werkstatttermin gelöscht.');
  } catch(error){toast(error.message,'error')}
  finally {setBusy(false)}
}
$('deleteVisit').onclick=()=>deleteVisit(visitDraft,$('visitDialog'));
$('deleteReturnVisit').onclick=()=>deleteVisit(returnDraft,$('returnDialog'));
function openReturn(v) {
  returnDraft={id:v.id,version:v.version};
  $('returnInspectionField').hidden=!v.is_inspection;
  $('returnInspectionDate').value='';
  if (v.is_inspection) returnDraft.previousInspectionDate=vehicles.find(car=>car.id===v.vehicle_id)?.inspectionDate || null;
  $('returnCar').textContent=v.callsign+' · '+v.shop;
  const open=v.defects.map(d=>defects.find(r=>r.id===d.id)).filter(r=>r && openDefectReport(r));
  $('returnDefects').innerHTML=open.map(r=>'<fieldset data-result="'+esc(r.id)+'" data-version="'+r.version+'"><legend>'+esc(r.description)+'</legend><label>Ergebnis<select required><option value="">Bitte wählen</option><option value="yes">Behoben</option><option value="no">Weiter offen</option></select></label><label>Vermerk<textarea required maxlength="1000" rows="2"></textarea></label></fieldset>').join('') || '<p>Keine offenen Mängel für diesen Besuch.</p>';
  $('returnError').textContent='';$('returnDialog').showModal();
}
$('returnForm').onsubmit=async e=>{
  e.preventDefault();if (busy) return;
  const outcomes=[...$('returnDefects').querySelectorAll('[data-result]')].map(f=>({id:f.dataset.result,version:Number(f.dataset.version),fixed:f.querySelector('select').value==='yes',note:f.querySelector('textarea').value}));
  setBusy(true);
  try {
    applyState(await call('/api/workshop/action',{...returnDraft,action:'return',outcomes,nextInspectionDate:$('returnInspectionDate').value}));
    $('returnDialog').close();toast('Fahrzeug zurückgenommen.');
  } catch(error){$('returnError').textContent=error.message}
  finally {setBusy(false)}
};
for (const id of ['workshopList','workshopHistory','workshopAlerts','missingVisitList']) $(id).onclick=async e=>{
  const btn=e.target.closest('[data-work-action]');if (!btn || busy) return;
  const action=btn.dataset.workAction,id=btn.dataset.id;
  if (action==='review') {openDefect(id);return}
  if (action==='plan') {openVisit(null,defects.find(r=>r.id===id));return}
  const v=visits.find(x=>x.id===id);if (!v) return;
  if (action==='details') {
    if (v.status==='Geplant') {openVisit(v);return}
    $('visitDetailTitle').textContent=v.callsign+' · '+v.shop;
    $('visitDetailText').textContent=[v.kind,v.status,'Abgabe: '+calendarTime(v.dropped || plannedStart(v)),v.returned?'Rücknahme: '+calendarTime(v.returned):v.finish?'Geplante Rückgabe: '+calendarTime(plannedFinish(v)):'Rückgabe offen',...v.defects.map(d=>d.description),...(v.note?['Hinweis: '+v.note]:[])].join('\n');
    $('deleteVisitDetails').onclick=()=>deleteVisit(v,$('visitDetails'));
    $('editVisitDetails').onclick=()=>{$('visitDetails').close();openVisit(v)};
    $('visitDetails').showModal();return;
  }
  if (action==='edit') {openVisit(v);return}
  if (action==='return') {openReturn(v);return}
  if (action==='cancel' && !confirm('Werkstatttermin für '+v.callsign+' absagen?')) return;
  setBusy(true);
  try {applyState(await call('/api/workshop/action',{id,version:v.version,action}));toast('Werkstatttermin aktualisiert.')}
  catch(error){toast(error.message,'error')}
  finally{setBusy(false)}
};
for (const btn of document.querySelectorAll('[data-visit-close]')) btn.onclick=()=>{if(!busy) btn.closest('dialog').close()};
for (const id of ['visitDialog','returnDialog','directoryDialog']) $(id).oncancel=e=>{if(busy) e.preventDefault()};

function setVisits(value){visits=value}
export {visits,loadWorkshopDirectory,visitOpen,openDefectReport,visitForReport,plannedStart,plannedFinish,missingWorkshopVisit,reportWorkshopLabel,reportWorkshopTone,fleetStatusBadges,renderWorkshop,inspectionVisitButton,openVisit,openReturn,setVisits};
