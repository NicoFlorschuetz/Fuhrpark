import {calendarConfig,drawOwnEntries,openCalendarItem,reloadCalendarConfig} from './calendar-admin.js';
import {defects,openDefect,refreshDefectWarning,renderDefects,setDefects} from './defect-admin.js';
import {$,berlinClock,todayKey} from './dom.js';
import {refreshReplacementAlerts,renderMaintenanceBoard,renderOperations,setTaskChecks,showOperations} from './operations.js';
import {fleetStatusBadges,inspectionVisitButton,loadWorkshopDirectory,openDefectReport,openVisit,renderWorkshop,setVisits,visits} from './workshop-admin.js';
import {bookingPeriodControls,bookingPeriodLabel,requestPeriodInput} from '../booking-period.js';
let vehicles=[], data=[];let connection=null;let current=null;const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));function statusTone(status) {
  return ({Geplant:'planned','In der Werkstatt':'working',Neu:'pending',Bekannt:'planned','In Prüfung':'working',Behoben:'success',Zurück:'success',Offen:'pending',Freigegeben:'success',Abgelehnt:'muted',Storniert:'muted',Abgesagt:'muted'})[status] || 'muted';
}
function badge(label,tone) {return '<span class="state-badge" data-tone="'+tone+'">'+esc(label)+'</span>'}
let toastTimer;
function toast(message,tone='success'){
  const output=$('toast');
  output.dataset.tone=tone;output.textContent=message;output.classList.remove('hidden');
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>output.classList.add('hidden'),4500);
}
const adminPages=['dashboard','aufgaben','woche','anfragen','calendar','fleet','instandhaltung','checklisten','mail','settings'];
function show(p){
  if(p==="settings")void reloadCalendarConfig();
  const maintenance=['instandhaltung','defects','werkstatt'].includes(p);
  const page=maintenance?'instandhaltung':p;
  for(const id of adminPages)$(id).classList.toggle('hidden',id!==page);
  $('maintenanceOverview').hidden=p!=='instandhaltung';
  for(const detail of ['defects','werkstatt'])$(detail).classList.toggle('hidden',p!==detail);
  document.querySelectorAll('.maintenance-nav a').forEach(a=>a.setAttribute('aria-current',a.hash==='#'+p?'page':'false'));
  document.querySelectorAll('nav button[data-page]').forEach(b=>b.classList.toggle('active',b.dataset.page===page));
  showOperations(p);if(p==='calendar')loadCalendar();
}
function routeAdmin(){
  const target=location.hash.slice(1);
  show([...adminPages,'defects','werkstatt'].includes(target)?target:'dashboard');
}
document.addEventListener('click',event=>{
  if (event.defaultPrevented || busy || event.target.closest('button,a,input,select,textarea,label,summary,form') || window.getSelection()?.toString()) return;
  const tile=event.target.closest('[data-tile]');
  if (!tile) return;
  const target=tile.querySelector(tile.dataset.tile);
  if (!target || target.disabled) return;
  if (target.matches('input,select')) target.focus();
  else target.click();
});
window.addEventListener('hashchange',routeAdmin);
document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>{location.hash=b.dataset.page});$('stats').addEventListener('click', event => {
  const fleetButton=event.target.closest('[data-fleet]');
  if (fleetButton) {
    $('fleetFilter').value=fleetButton.dataset.fleet;
    renderFleet();
    location.hash='fleet';
    requestAnimationFrame(()=>$('fleetFilter').focus());
    return;
  }
  const button = event.target.closest('[data-view]');
  if (!button) return;
  const view = button.dataset.view;
  if (view==='fleet' || view==='settings') {location.hash=view;return}
  $('search').value='';
  $('filter').value=view;
  render();
  location.hash='anfragen';
  requestAnimationFrame(()=>$('filter').focus());
});
function vehicleKey(row){return row.vehicleId||row.vehicle}
function fields(where,r){
  $(where).innerHTML=`<label>Fahrzeug<select name="vehicleId" disabled><option value="">Verfügbarkeit wird geprüft …</option></select></label><label>Anlass<input name="purpose" required maxlength="150" placeholder="z. B. Sanitätsdienst" value="${esc(r.purpose||'')}"></label><label>Beginn<input name="start" type="datetime-local" required value="${esc(r.start)}"></label><label>Ende<input name="end" type="datetime-local" required value="${esc(r.end)}"></label><label class="all-day-option"><input type="checkbox" class="all-day">Ganztägig</label><label>Name<input name="name" required maxlength="100" value="${esc(r.name||'')}"></label><label class="full">Einsatzort<input name="location" maxlength="200" value="${esc(r.location||'')}"></label><label class="full">Hinweise<textarea name="notes" rows="3" maxlength="2000">${esc(r.notes||'')}</textarea></label><label class="full">Interner Vermerk / Ablehnungsgrund<textarea name="admin" rows="2">${esc(r.admin||'')}</textarea></label>`;
  const root=$(where);
  bookingPeriodControls(root.querySelector('.all-day'),root.querySelector('[name=start]'),root.querySelector('[name=end]'),r);
}
let listSuggestions = new Map();

function openType(row) {
  return row.status === 'Offen' && (row.proposal?.requestedType || row.requestedType);
}

function listVehicle(row) {
  const type = openType(row);
  if (!type) return '<b>'+esc(row.vehicle+(row.towVehicle?' + '+row.towVehicle:''))+'</b>';
  const suggestion = listSuggestions.get(row.id) || 'Verfügbarkeit wird geprüft …';
  return '<b data-suggestion="'+esc(row.id)+'">'+esc(suggestion)+'</b><small>'+esc(type)+'</small>';
}

const expandedGroups=new Set();

function requestGroups(rows) {
  const groups=new Map();
  for (const row of rows) {
    const key=row.requestGroup || row.id;
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(row);
  }
  return [...groups.values()];
}

function requestPeriod(row) {
  return row.status==='Offen' && row.proposal ? row.proposal : row;
}

function groupDates(rows) {
  const dates=new Map();
  for (const row of rows) {
    const {start,end}=requestPeriod(row);
    const key=start+'|'+end;
    if (!dates.has(key)) dates.set(key,{start,end,rows:[]});
    dates.get(key).rows.push(row);
  }
  return [...dates.values()].sort((a,b)=>a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
}

function requestGroupLabel(rows) {
  return groupDates(rows).length>1?'Sammelanfrage':'Anfrage';
}

async function loadListSuggestions(rows,results) {
  const queue=requestGroups(rows).values();
  async function nextGroup() {
    for (const group of queue) {
      const proposed=[];
      // Check concrete requests first so a flexible type request can use another vehicle.
      const dates=groupDates(group).map(date=>({...date,open:date.rows.filter(r=>r.status==='Offen' && (openType(r) || group.length>1))
        .sort((a,b)=>Number(Boolean(openType(a)))-Number(Boolean(openType(b))) || (a.position||1)-(b.position||1))}));
      // Fetch the availability of the whole group at once, then assign vehicles in the order above.
      const checks=dates.flatMap(date=>date.open.map(row=>({requestId:row.id,start:date.start,end:date.end})));
      const answers={};
      for (let index=0;index<checks.length;index+=50) {
        try { Object.assign(answers,(await call('/api/vehicle-suggestions/batch',{items:checks.slice(index,index+50)})).results); }
        catch {}
      }
      for (const date of dates) {
        const {start,end,open}=date;
        for (const row of open) {
          if (results!==listSuggestions) return;
          let label;
          try {
            const answer=answers[row.id];
            if (!answer?.options) throw Error(answer?.error || 'Verfügbarkeit fehlt');
            const items=answer.options;
            const typed=openType(row);
            const vehicle=requestPeriod(row);
            const candidates=typed?items:items.filter(v=>v.id===vehicleKey(vehicle) || v.name===vehicle.vehicle);
            const free=candidates.filter(v=>!v.reason);
            const unused=id=>!proposed.some(p=>p.id===id && p.start<end && p.end>start);
            const match=free.find(v=>unused(v.id) && (!v.towOptions || v.towOptions.some(t=>unused(t.id))));
            if (match) {
              proposed.push({id:match.id,start,end});
              const tow=match.towOptions?.find(t=>unused(t.id));
              if (tow) proposed.push({id:tow.id,start,end});
              label=typed?'Vorschlag: '+match.name+(tow?' + '+tow.name:''):'Im Zeitraum verfügbar';
            } else if (free.length) label='Kein weiteres Fahrzeug für diese Anfrage frei';
            else label=typed==='Anhänger'?'Kein freies Gespann für diesen Zeitraum':typed?'Kein Fahrzeug dieses Typs frei':'Im Zeitraum nicht verfügbar';
          } catch {label='Verfügbarkeit konnte nicht geprüft werden'}
          if (results!==listSuggestions) return;
          results.set(row.id,label);
          const cell=$('requests').querySelector('[data-suggestion="'+CSS.escape(row.id)+'"]');
          if (cell) cell.textContent=label;
        }
      }
    }
  }
  await Promise.all([nextGroup(),nextGroup(),nextGroup()]);
}
const fmt=s=>new Date(s).toLocaleString('de-DE',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});function overlaps(r){return data.filter(x=>x.id!==r.id&&x.status==='Freigegeben'&&vehicleKey(x)===vehicleKey(r)&&r.start<x.end&&r.end>x.start)}function read(form){if(!form.reportValidity())return null;let r={...Object.fromEntries(new FormData(form)),...requestPeriodInput(form)};if(r.end<=r.start){dialogError('Das Ende muss nach dem Beginn liegen.');return null}return r}function render(){
  const groups=requestGroups(data);
  const open=groups.filter(rows=>rows.some(r=>r.status==='Offen')).length;
  $('openTotal').textContent=open;
  const now=berlinClock.format(new Date()).replace(' ','T').slice(0,16);
  const states=vehicles.map(v=>vehicleReadiness(v,now));
  $('readyTotal').textContent=states.filter(x=>x==='ready').length;
  $('blockedTotal').textContent=states.filter(x=>x==='blocked').length;
  $('dashboardDate').textContent=dayLabel.format(new Date(now.slice(0,10)+'T00:00:00Z'));
  $('dashboardCalendarState').textContent=connection?.calendarCheck?.status==='ok'?'Zugriff geprüft':connection?.calendarCheck?.status==='error'?'Zugriff fehlgeschlagen':connection?.connected?'Autorisiert, Prüfung ausstehend':connection?.configured?'Anmeldung ausstehend':'Einrichtung ausstehend';
  const q=$('search').value.trim().toLowerCase(),status=$('filter').value;
  const visible=groups.filter(group=>group.some(r=>(!status || r.status===status) &&
    [r.vehicle,openType(r),listSuggestions.get(r.id),r.purpose,r.name,r.reference,requestGroupLabel(group)].join(' ').toLowerCase().includes(q)));
  $('count').textContent=open+' offen';
  $('requests').innerHTML=visible.map(group=>group.length===1?singleRequest(group[0]):groupRequest(group)).join('') ||
    '<tr><td colspan="5">Keine Anfragen gefunden.</td></tr>';
}
function requestStatusLabel(r) {
  return `${badge(r.status,statusTone(r.status))}${r.cancelledInGoogle?'<small>Im Google-Kalender gelöscht</small>':''}${r.syncState==='pending'?'<small style="color:#b63046">Kalenderabgleich ausstehend</small>':r.syncState==='synced'?'<small>Mit Google synchronisiert</small>':''}${overlaps(r).length&&r.status!=='Abgelehnt'?'<small style="color:#b63046">Belegungskonflikt</small>':''}`;
}
function weekLink(r){return '<button type="button" class="link" data-week-request="'+esc(r.id)+'">Im Wochenplan prüfen</button>'}
function singleRequest(r) {
  return `<tr data-tile="button[data-id]"><td>${listVehicle(r)}${r.quantity>1?'<small>Position '+r.position+' von '+r.quantity+'</small>':''}<small>${esc(r.purpose)}</small>${r.reference ? '<small>Anfrage '+esc(r.reference)+'</small>' : ''}</td><td>${requestPeriod(r).allDay ? bookingPeriodLabel(requestPeriod(r),calendarTime) : fmt(requestPeriod(r).start)+'<small>bis '+fmt(requestPeriod(r).end)+'</small>'}</td><td>${esc(r.name)}<small>${esc(r.location)}</small></td><td>${requestStatusLabel(r)}</td><td><button class="link" data-id="${esc(r.id)}">Prüfen</button>${r.status==='Offen'||r.proposal?weekLink(r):''}</td></tr>`;
}
function groupRequest(group) {
  const row=group[0],key=row.requestGroup,dates=groupDates(group),label=requestGroupLabel(group);
  const expanded=expandedGroups.has(key);
  const counts=new Map();
  for (const r of group) counts.set(r.status,(counts.get(r.status)||0)+1);
  const status=[...counts].map(([label,n])=>n+' '+esc(label.toLowerCase())).join(' · ');
  const summary=`<tr data-tile="button[data-group]"><td><b>${label}</b><small>${esc(row.purpose)}</small><small>${esc(row.reference)}</small></td>
    <td>${dates.length} ${dates.length===1?'Termin':'Termine'} · ${group.length} Fahrzeugpositionen<small>Ab ${fmt(dates[0].start)}</small></td>
    <td>${esc(row.name)}</td><td>${status}</td><td><button type="button" class="link" data-group="${esc(key)}" aria-expanded="${expanded}">${expanded?'Details ausblenden':'Details anzeigen'}</button><button type="button" class="link" data-delete-group="${esc(key)}">${label} löschen</button></td></tr>`;
  if (!expanded) return summary;
  const sections=dates.map(({start,end,rows})=>`<section class="group-date"><h3>${rows.every(r=>requestPeriod(r).allDay)?bookingPeriodLabel({...requestPeriod(rows[0]),start,end},calendarTime):fmt(start)+' bis '+fmt(end)}</h3>
    ${[...rows].sort((a,b)=>String(a.requestedType||a.vehicle).localeCompare(String(b.requestedType||b.vehicle)) || (a.position||1)-(b.position||1)).map(r=>{
      const concrete=r.status==='Offen' && !openType(r);
      return `<div class="group-vehicle" data-tile="button[data-id]"><div>${listVehicle(r)}${concrete?'<small data-suggestion="'+esc(r.id)+'">'+esc(listSuggestions.get(r.id)||'Verfügbarkeit wird geprüft …')+'</small>':''}
        ${r.quantity>1?'<small>Position '+r.position+' von '+r.quantity+'</small>':''}</div><div>${requestStatusLabel(r)}${r.proposal?'<small>Änderung zur Prüfung</small>':''}</div>
        <button type="button" class="link" data-id="${esc(r.id)}">Prüfen</button>${r.status==='Offen'||r.proposal?weekLink(r):''}</div>`;
    }).join('')}</section>`).join('');
  return summary+'<tr><td colspan="5">'+sections+'</td></tr>';
}
$('requests').addEventListener('click',event=>{
  const button=event.target.closest('button');
  if (!button) return;
  if (busy) return;
  if (button.dataset.weekRequest) return;
  if (button.dataset.deleteGroup) {void removeGroup(button.dataset.deleteGroup);return}
  if (button.dataset.id) {edit(button.dataset.id);return}
  const key=button.dataset.group;
  if (expandedGroups.has(key)) expandedGroups.delete(key); else expandedGroups.add(key);
  render();
  $('requests').querySelector('[data-group="'+CSS.escape(key)+'"]')?.focus();
});
async function removeGroup(key) {
  const group=data.filter(row=>row.requestGroup===key);
  if (busy || !group.length) return;
  const dates=groupDates(group).length,label=requestGroupLabel(group);
  const description=dates+' '+(dates===1?'Termin':'Termine')+' und '+group.length+' Fahrzeugpositionen';
  if (!confirm(label+' '+(group[0].reference || '')+' mit '+description+' endgültig löschen? Zugehörige Google-Kalendertermine werden ebenfalls gelöscht.')) return;
  const positions=group.map(({id,version})=>({id,version}));
  busy=true;
  const message=$('groupDeleteStatus');
  let complete=false;
  try {
    let remaining=group.length;
    while (remaining>0) {
      message.textContent=label+' wird gelöscht. Noch '+remaining+' Position(en).';
      ({remaining}=await call('/api/requests/delete-group',{groupId:key,positions}));
    }
    complete=true;
    expandedGroups.delete(key);
    message.textContent=label+' gelöscht.';
  } catch(error) {
    message.textContent='Löschen unterbrochen. '+error.message+' Verbleibende Positionen können erneut gelöscht werden.';
  } finally {
    try {applyState(await call('/api/bootstrap'))}
    catch {message.textContent+=(complete?'':' Der aktuelle Stand ist unklar.')+' Bitte lade die Übersicht neu.'}
    busy=false;
  }
}
function edit(id){current=id;let r=data.find(x=>x.id===id);setupRevision(r);fields('editfields',{...r,...r.proposal});$('conflicts').textContent=overlaps(r).length?'Achtung: Für dieses Fahrzeug besteht eine Überschneidung mit einer freigegebenen Reservierung.':'Keine Überschneidung mit freigegebenen Reservierungen. Zeiten: Europe/Berlin.';$('calendarActions').classList.toggle('hidden',r.status!=='Freigegeben');$('syncDetail').textContent=r.syncState==='synced'?(r.calendarTarget==='google'?'Im Google Kalender gespeichert.':'Im Fuhrparkkalender und in Google gespeichert.'):r.syncState==='local'?'Im Fuhrparkkalender gespeichert.':r.syncState==='pending'?'Kalenderabgleich ausstehend: '+(r.syncError||'Bitte erneut speichern.'):'Noch kein Google-Abgleich. Demo-Export optional.';$('detail').showModal();startHold()}let backend=false, csrf='', busy=false;
// Lesende Abfragen, die als POST gesendet werden; mit der Rolle Einsicht erlaubt.
const readPosts=new Set(['/api/vehicle-suggestions','/api/vehicle-suggestions/batch','/api/workshop/check','/api/direct-booking/options']);
let readOnly=false;
async function call(path,body){if(readOnly && body!==undefined && !readPosts.has(path))throw Error('Mit der Rolle Einsicht kannst du nur ansehen, nicht ändern.');const res=await fetch(path,{method:body===undefined?'GET':'POST',headers:body===undefined?{}:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:body===undefined?undefined:JSON.stringify(body)});const result=await res.json();if(!res.ok)throw Error(result.error||'Serverfehler');return result}
// Benutzer und Rollen (nur für die Rolle Verwaltung sichtbar).
const roleLabels={admin:'Verwaltung',dispatch:'Disposition',material:'Materialwart',viewer:'Einsicht'};
function resetUserForm(){
  if(!$('userForm'))return;
  $('userForm').reset();$('userEmail').readOnly=false;delete $('userForm').dataset.editing;
  $('userFormTitle').textContent='Person hinzufügen';$('resetUser').hidden=true;
}
function renderUsers(users){
  if(!$('userRows'))return;
  const me=connection?.me?.email;
  $('userRows').replaceChildren(...users.map(user=>{
    const row=document.createElement('tr');
    const cells=[user.name || '–',user.email,user.roles.map(role=>roleLabels[role]).join(', ')];
    for(const text of cells){const cell=document.createElement('td');cell.textContent=text;row.append(cell)}
    const actions=document.createElement('td');actions.className='actions';
    const edit=document.createElement('button');edit.type='button';edit.className='secondary';edit.textContent='Bearbeiten';
    edit.onclick=()=>{
      $('userForm').dataset.editing=user.email;$('userFormTitle').textContent='Rollen von '+(user.name || user.email)+' ändern';
      $('userName').value=user.name;$('userEmail').value=user.email;$('userEmail').readOnly=true;$('resetUser').hidden=false;
      $('userRoles').querySelectorAll('input').forEach(box=>{box.checked=user.roles.includes(box.value)});
      $('userName').focus();
    };
    actions.append(edit);
    if(user.email!==me){
      const remove=document.createElement('button');remove.type='button';remove.className='secondary';remove.textContent='Entfernen';
      remove.onclick=async()=>{
        if(!confirm((user.name || user.email)+' entfernen? Die Person verliert sofort den Zugang, auch in der iOS-App.'))return;
        try{applyState(await call('/api/users/delete',{email:user.email}));$('userResult').textContent=user.email+' wurde entfernt.'}
        catch(error){$('userResult').textContent=error.message}
      };
      actions.append(' ',remove);
    }
    row.append(actions);return row;
  }));
}
if($('userForm')){
  $('resetUser').onclick=resetUserForm;
  $('userForm').onsubmit=async event=>{
    event.preventDefault();
    const roles=[...$('userRoles').querySelectorAll('input:checked')].map(box=>box.value);
    if(!roles.length){$('userResult').textContent='Bitte mindestens eine Rolle auswählen.';return}
    const email=$('userEmail').value.trim().toLowerCase();
    if(email===connection?.me?.email && !roles.includes('admin') && !confirm('Du nimmst dir selbst die Rolle Verwaltung. Danach kannst du Einstellungen und Benutzer nicht mehr ändern. Fortfahren?'))return;
    $('saveUser').disabled=true;
    try{
      applyState(await call('/api/users/save',{email,name:$('userName').value.trim(),roles}));
      $('userResult').textContent=email+' gespeichert: '+roles.map(role=>roleLabels[role]).join(', ')+'.';
      resetUserForm();
      if(email===connection?.me?.email && !roles.includes('admin'))location.reload();
    }catch(error){$('userResult').textContent=error.message}
    finally{$('saveUser').disabled=false}
  };
}
// Änderungsprotokoll (nur Verwaltung), seitenweise neueste zuerst.
let auditNext=null,auditLoading=0;
async function loadAudit(reset){
  if(!$('auditRows') || !connection?.users)return;
  const ticket=++auditLoading;
  const query=new URLSearchParams();
  if($('auditArea').value)query.set('area',$('auditArea').value);
  if(!reset && auditNext)query.set('before',auditNext);
  try{
    const page=await call('/api/audit?'+query);
    if(ticket!==auditLoading)return;
    const rows=page.entries.map(entry=>{
      const row=document.createElement('tr');
      const person=entry.actorName || entry.actor || 'Öffentliches Formular';
      const change=[entry.action,entry.target,entry.detail].filter(Boolean).join(' · ');
      for(const text of [fmt(entry.at),person,entry.area+': '+change]){const cell=document.createElement('td');cell.textContent=text;row.append(cell)}
      return row;
    });
    if(reset)$('auditRows').replaceChildren(...rows);else $('auditRows').append(...rows);
    auditNext=page.next;$('auditMore').hidden=!auditNext;
    $('auditResult').textContent=$('auditRows').children.length?'':'Noch keine Einträge.';
  }catch(error){$('auditResult').textContent=error.message}
}
if($('auditRows')){
  $('auditArea').onchange=()=>loadAudit(true);
  $('auditMore').onclick=()=>loadAudit(false);
  window.addEventListener('hashchange',()=>{if(location.hash==='#settings')loadAudit(true)});
}
// Oberfläche passend zu den eigenen Rollen: ohne Verwaltung keine Einstellungen, mit Einsicht nur lesen.
function applyRoles(me){
  const roles=new Set(me?.roles || []);
  const admin=roles.has('admin');
  // Nur lesen, wenn die Rollen kein einziges Recht zum Ändern im Fuhrparkbereich haben (Einstellungen → Rechte).
  const editRights=['anfragen','kalender','fahrzeuge','instandhaltung','aufgaben'];
  readOnly=!admin && !(me?.rights || []).some(right=>editRights.includes(right));
  for(const page of ['mail','settings'])document.querySelectorAll('nav button[data-page="'+page+'"]').forEach(button=>{button.hidden=!admin});
  document.querySelectorAll('a[href="#mail"],a[href="#settings"]').forEach(link=>{link.hidden=!admin});
  if(!admin && ['mail','settings'].includes(location.hash.slice(1)))location.hash='dashboard';
  if($('readOnlyNotice'))$('readOnlyNotice').hidden=!readOnly;
  document.body?.classList?.toggle('read-only',readOnly);
}
function applyState(state){
  connection=state;data=state.requests;vehicles=state.vehicles;csrf=state.csrf;
  applyRoles(state.me);
  document.dispatchEvent(new CustomEvent('admin-state',{detail:state}));
  if (state.users) {renderUsers(state.users);if(location.hash==='#settings')void loadAudit(true)}
  listSuggestions=new Map();
  setTaskChecks(new Map((state.checkmarks || []).map(x=>[x.task_key,x.revision])));setVisits(state.visits || []);loadWorkshopDirectory(state.directory || [],visits);setDefects(state.defects || []);renderWorkshop();renderMaintenanceBoard();render();renderFleet();renderInspectionNotice();renderRevisions();renderDefects();renderOperations();void refreshDefectWarning();void refreshReplacementAlerts();
  void loadListSuggestions(data,listSuggestions);
  const pending=state.migration;
  $('clientMigration').hidden=!pending;
  if (pending) {
    $('newCalendar').disabled=pending.calendarReady;
    $('newMail').disabled=pending.mailReady;
    $('activateClient').disabled=!(pending.calendarReady && pending.mailReady);
    $('migrationState').textContent='Kalender: '+(pending.calendarReady?'freigegeben':'Freigabe ausstehend')+' · Mailversand: '+(pending.mailReady?'freigegeben':'Freigabe ausstehend');
  }
  $('mailConnect').disabled=!state.configured || !!pending;
  $('mailConnect').textContent=state.mail.enabled?'Mailkonto erneut verbinden':'Mailversand mit Google verbinden';
  const mailStatus=state.mail.error?'Versandfehler':state.mail.enabled?'Versand aktiviert':'Google-Freigabe ausstehend';
  $('dashboardMailState').textContent=mailStatus;
  $('mailState').textContent=mailStatus+'. '+(state.mail.pending?'Wartende Nachrichten: '+state.mail.pending+'.':'Keine Nachrichten in der Warteschlange.')+(state.mail.error?' Letzter Fehler: '+state.mail.error:'');
  const prefsForm=$('mailPrefs');
  if (prefsForm.dataset.dirty!=='true') {
    for (const [key,value] of Object.entries(state.mail.preferences)) {
      const field=prefsForm.elements.namedItem(key);
      if (field.type==='checkbox') field.checked=value;
      else field.value=value;
    }
  }
  $('saveMailPrefs').disabled=false;
  $('mailTest').disabled=!state.mail.enabled;
  prefsForm.elements.adminRecipient.placeholder=state.mail.adminAddress;
  $('recipientDefault').textContent='Ohne Eintrag gehen Verwaltungsmails an '+state.mail.adminAddress+'.';
  $('mailTestHint').textContent='Die Testmail geht an dein Verwaltungskonto '+state.mail.adminAddress+'.';
  $('mailRetry').hidden=!state.mail.error;
  const check=state.calendarCheck||{status:'unchecked',message:'Kalenderzugriff noch nicht geprüft.'};
  $('googleState').textContent=check.status==='ok'?'Kalenderzugriff geprüft · '+state.calendar:check.status==='error'?'Kalenderzugriff fehlgeschlagen':state.connected?'Google autorisiert · Zugriff ungeprüft':state.configured?'OAuth eingerichtet · Anmeldung ausstehend':'Google-Einrichtung ausstehend';
  $('googleState').className='pill'+(check.status==='ok'?' ok':check.status==='error'?' no':'');
  $('connectionDetail').textContent=check.message+(check.checkedAt?' Letzte Prüfung: '+new Date(check.checkedAt*1000).toLocaleString('de-DE',{timeZone:'Europe/Berlin'})+'.':'');
  $('connectGoogle').disabled=!state.configured || !!pending;
  $('connectGoogle').textContent=state.connected?'Google erneut verbinden':'Mit Google verbinden';
  $('checkGoogle').disabled=!state.connected;
  $('configState').textContent='Zielkalender: '+state.calendar+' · Weiterleitungs-URI: '+state.redirect;
}
async function boot(){
  try{
    applyState(await call('/api/bootstrap'));backend=true;
    routeAdmin();
    await refreshFromGoogle();
  }catch(e){
    $('googleState').textContent='Server nicht erreichbar';
    $('connectionDetail').textContent='Bitte lade die Website erneut.';
    toast('Server nicht verfügbar: '+e.message,'error');
  }
}
function renderRevisions() {
  const list=$('revisionList');
  list.replaceChildren();
  const pending=requestGroups(data).filter(group=>group.some(r=>r.proposal));
  $('revisions').hidden=!pending.length;
  for (const group of pending) {
    const row=group[0],button=document.createElement('button');
    button.className='secondary';
    if (group.length===1) {
      button.textContent=row.proposal.vehicle+' · '+fmt(row.proposal.start)+' · '+row.proposal.name;
      button.onclick=()=>edit(row.id);
    } else {
      button.textContent=requestGroupLabel(group)+' '+row.reference+' · '+group.filter(r=>r.proposal).length+' Änderungen prüfen';
      button.onclick=()=>{
        expandedGroups.add(row.requestGroup);
        location.hash='anfragen';
        $('search').value=row.reference || '';
        $('filter').value='';
        render();
        $('requestList').scrollIntoView({block:'start'});
      };
    }
    list.append(button);
  }
}
function setupRevision(row) {
  $('issuedLink').hidden=true;
  $('revisionNote').hidden=!row.proposal;
  $('dismissRevision').hidden=!row.proposal;
  if (row.proposal) {
    $('revisionNote').textContent='Änderung zur Prüfung. Bisher: '+row.vehicle+' · '+bookingPeriodLabel(row,calendarTime)+' · '+row.name+' · '+row.purpose+' ('+row.status+'). Im Formular stehen die gewünschten Angaben.';
  }
}
$('dismissRevision').onclick=async()=>{
  if (busy) return;
  busy=true;
  try {
    applyState(await call('/api/requests/'+current,{version:editSession.version,dismissProposal:true}));
    $('detail').close();
    toast('Änderungswunsch abgelehnt.');
  } catch(error){dialogError(error.message)} finally {busy=false}
};
$('issueLink').onclick=async()=>{
  const id=current;
  try {
    const result=await call('/api/requests/edit-link',{id});
    if (current!==id || !$('detail').open) return;
    $('issuedLink').value=new URL(result.path,location.origin).href;
    $('issuedLink').hidden=false;
    $('issuedLink').select();
  } catch(error){dialogError(error.message)}
};
$('deleteRequest').onclick=async()=>{
  if (busy || !confirm('Diesen Fahrzeugtermin endgültig löschen? Ein zugehöriger Google-Kalendertermin wird ebenfalls entfernt.')) return;
  busy=true;
  try {
    applyState(await call('/api/requests/delete',{id:current,version:editSession.version}));
    $('detail').close();toast('Anfrage gelöscht.');
  } catch(error){dialogError(error.message)} finally {busy=false}
};

function requireBackend(){if(!backend){toast('Bitte lade die Website erneut.','error');return false}return true}
let editSession=null;
let holdQueue=Promise.resolve();
let holdTimer;
function dialogError(message) {
  $('dialogError').textContent=message;
  $('dialogError').hidden=!message;
}
function refreshHold() {
  const session=editSession;
  if (!session) return;
  const form=$('editform').elements;
  const input={token:session.token,requestId:current,vehicleId:session.selectedId,...requestPeriodInput($('editform'))};
  const revision=++session.revision;
  const valid=input.start && input.end && input.start<input.end;
  $('approve').disabled=true;
  const select=form.vehicleId;
  function resetSelect(label) {
    select.replaceChildren(new Option(label,''));
    select.disabled=true;
  }
  resetSelect(valid?'Verfügbarkeit wird geprüft …':'Bitte Zeitraum wählen');
  if (!$('suggestions').hidden) $('vehicleSuggestions').textContent=valid?'Verfügbarkeit wird geprüft …':'Bitte den Zeitraum prüfen.';
  $('conflicts').textContent=valid?'Verfügbarkeit wird geprüft …':'Bitte einen gültigen Zeitraum wählen.';
  holdQueue=holdQueue.then(async()=>{
    if (session!==editSession || revision!==session.revision) return;
    const result=await call('/api/edit-hold',valid && input.vehicleId?input:{token:session.token,release:true});
    if (session!==editSession || revision!==session.revision || !valid) return;
    const reasons=new Map((result.blocked || []).map(row=>[row.vehicle,row.reason]));
    const items=await call('/api/vehicle-suggestions',input);
    if (session!==editSession || revision!==session.revision) return;
    for (const item of items) {
      item.reason=item.reason || reasons.get(item.id) || '';
      if (item.id===input.vehicleId && !result.held && !item.reason) item.reason='Fahrzeug inzwischen nicht verfügbar';
    }
    const free=items.filter(item=>!item.reason);
    const selected=free.some(v=>v.id===input.vehicleId)?input.vehicleId:'';
    session.selectedId=selected;
    resetSelect(free.length?'Fahrzeug wählen':'Kein Fahrzeug im Zeitraum frei');
    for (const vehicle of free) select.add(new Option(vehicle.name,vehicle.id));
    const towChoices=free.find(v=>v.id===selected)?.towOptions;
    const tow=form.towVehicleId;
    $('towSelection').hidden=!towChoices;
    tow.disabled=!towChoices;
    tow.replaceChildren(new Option('Zugfahrzeug wählen',''));
    for (const v of towChoices || []) tow.add(new Option(v.name,v.id));
    session.towId=towChoices?.some(v=>v.id===session.towId)?session.towId:(towChoices?.length===1?towChoices[0].id:'');
    tow.value=session.towId;
    select.value=selected;
    select.disabled=!free.length;
    if (!$('suggestions').hidden) showSuggestions(items,input);
    if (!selected) {
      $('conflicts').textContent=free.length?'Wähle für die Freigabe ein verfügbares Fahrzeug.':'Für diesen Zeitraum ist kein passendes Fahrzeug frei.';
      $('conflicts').classList.toggle('collision',!free.length);
      if (input.vehicleId) await call('/api/edit-hold',{token:session.token,release:true});
      return;
    }
    $('conflicts').textContent='Für diese Bearbeitung geblockt.';
    $('conflicts').classList.remove('collision');
    $('approve').disabled=Boolean(towChoices && !session.towId);
    if (towChoices) $('conflicts').textContent=session.towId?'Gespann verfügbar. Beide Fahrzeuge werden bei Freigabe gemeinsam gebucht.':'Bitte ein passendes Zugfahrzeug auswählen.';
  }).catch(error=>{if (editSession===session && revision===session.revision) {
    resetSelect('Verfügbarkeit konnte nicht geprüft werden');
    $('conflicts').textContent='Verfügbarkeit konnte nicht geprüft werden.';
    if (!$('suggestions').hidden) $('vehicleSuggestions').textContent='';
    dialogError(error.message);
  }});
}
function showSuggestions(items,input) {
  const list=$('vehicleSuggestions');
  list.replaceChildren();
  const free=items.filter(v=>!v.reason);
  if (!free.length) list.append('Für diesen Zeitraum ist kein passendes Fahrzeug frei.');
  for (const v of free) {
    const button=document.createElement('button');
    button.type='button';button.className='secondary';button.textContent=v.name;
    button.setAttribute('aria-pressed',String(v.id===input.vehicleId));
    button.onclick=()=>{editSession.selectedId=v.id;dialogError('');refreshHold()};
    list.append(button);
  }
  for (const v of items.filter(v=>v.reason)) {
    const note=document.createElement('small');note.textContent=v.name+' · '+v.reason;list.append(note);
  }
}
function startHold() {
  const row=data.find(r=>r.id===current);
  const initial={...row,...row.proposal};
  $('towSelection').hidden=true;
  editSession={towId:row.towVehicleId || '',version:row.version,selectedId:initial.requestedType?(initial.vehicleId || ''):vehicleKey(initial),token:crypto.randomUUID().replaceAll('-',''),revision:0};
  const type=row.proposal?.requestedType || row.requestedType;
  $('suggestions').hidden=!type;
  $('demandTitle').textContent=type?'Angefragt: '+type+(row.quantity>1?' · Fahrzeug '+row.position+' von '+row.quantity:''):'';
  $('vehicleSuggestions').replaceChildren();
  dialogError('');
  refreshHold();
  holdTimer=setInterval(refreshHold,30000);
}
function endHold() {
  clearInterval(holdTimer);
  const session=editSession;
  editSession=null;
  if (session) holdQueue=holdQueue.then(()=>call('/api/edit-hold',{token:session.token,release:true})).catch(()=>{});
}
$('detail').addEventListener('close',endHold);
$('editform').addEventListener('input',event=>{
  if (event.target.name==='towVehicleId') {editSession.towId=event.target.value;refreshHold();return}
  if (['vehicleId','start','end'].includes(event.target.name)) {
    if (event.target.name==='vehicleId') editSession.selectedId=event.target.value;
    dialogError('');
    refreshHold();
  }
});

async function update(status){if(busy||!requireBackend())return false;let r=read($('editform'));if(!r)return false;let old=data.find(x=>x.id===current);const decision=status||old.status;
  if (decision==='Freigegeben' && $('approve').disabled) {dialogError('Bitte ein verfügbares Fahrzeug wählen.');return false}
  if (!r.vehicleId && ((!old.requestedType && !old.proposal?.requestedType) || ['Storniert','Abgelehnt'].includes(decision))) r.vehicleId=old.vehicleId || (old.requestedType?'':old.vehicle);
  let next={...r,editToken:editSession?.token,version:editSession.version,status:status||old.status};busy=true;try{applyState(await call('/api/requests/'+current,next));$('detail').close();let saved=data.find(x=>x.id===current);if(saved.syncState==='pending'){toast('Gespeichert, aber Kalenderabgleich ausstehend: '+saved.syncError,'pending')}else{toast('Gespeichert'+(saved.syncState==='synced'?' und mit Google synchronisiert.':'.'))}return true}catch(e){dialogError(e.message);refreshHold();return false}finally{busy=false}}
$('editform').onsubmit=e=>{e.preventDefault();update()};async function decide(status){await update(status)}
async function checkGoogle(){
  if(!requireBackend())return;
  $('checkGoogle').disabled=true;
  $('connectionDetail').textContent='Kalenderzugriff wird geprüft …';
  try{applyState(await call('/api/calendar/check',{}));await reloadCalendarConfig()}
  catch(e){$('connectionDetail').textContent=e.message;toast(e.message,'error')}
  finally{$('checkGoogle').disabled=!connection?.connected}
}
$('mailPrefs').oninput=()=>{$('mailPrefs').dataset.dirty='true';$('mailSaveResult').textContent='Ungespeicherte Änderungen.'};
$('mailPrefs').onsubmit=async event=>{
  event.preventDefault();
  const form=event.currentTarget;
  const prefs={};
  for (const field of form.elements) {
    if (field.name) prefs[field.name]=field.type==='checkbox'?field.checked:field.value.trim();
  }
  $('saveMailPrefs').disabled=true;
  try {
    const state=await call('/api/mail/preferences',prefs);
    form.dataset.dirty='false';
    applyState(state);
    $('mailSaveResult').textContent='E-Mail-Einstellungen gespeichert.';
  } catch(error){$('mailSaveResult').textContent=error.message}
  finally{$('saveMailPrefs').disabled=false}
};
$('mailTest').onclick=async()=>{
  $('mailTest').disabled=true;
  $('mailTestResult').textContent='Testmail wird versendet …';
  try{await call('/api/mail/test',{});$('mailTestResult').textContent='Google hat die Testmail zum Versand angenommen.'}
  catch(error){$('mailTestResult').textContent=error.message}
  finally{$('mailTest').disabled=!connection?.mail.enabled}
};
$('mailConnect').onclick=async()=>{
  try {location.href=(await call('/api/mail/connect',googleReturnView())).url} catch(error){toast(error.message,'error')}
};
$('mailRetry').onclick=async()=>{
  $('mailRetry').disabled=true;
  try {applyState(await call('/api/mail/retry',{}))} catch(error){toast(error.message,'error')} finally {$('mailRetry').disabled=false}
};
function googleReturnView(){return {ios:location.pathname.includes('/ios/')}}
async function connectGoogle(){if(!requireBackend())return;try{location.href=(await call('/api/connect',googleReturnView())).url}catch(e){toast(e.message,'error')}}
async function importClient(input){
  if(!requireBackend() || !input.files[0])return;
  try {
    const state=await call('/api/config',JSON.parse(await input.files[0].text()));
    applyState(state);
    if(state.migration) $('clientMigration').scrollIntoView({block:'center'});
    toast(state.migration?'Neue Zugangsdaten importiert. Bitte beide Freigaben abschließen.':'OAuth-Konfiguration gespeichert. Jetzt Google verbinden.');
  } catch(error){toast(error.message,'error')} finally {input.value=''}
}
async function authorizeMigration(service) {
  try {location.href=(await call('/api/migration/'+service,{id:connection.migration.id,...googleReturnView()})).url}
  catch(error){toast(error.message,'error')}
}
$('newCalendar').onclick=()=>authorizeMigration('calendar');
$('newMail').onclick=()=>authorizeMigration('mail');
$('activateClient').onclick=async()=>{
  try {applyState(await call('/api/migration/activate',{id:connection.migration.id}));toast('Der neue Google-Client ist aktiv.')}
  catch(error){toast(error.message,'error')}
};
function eventData(){return data.find(x=>x.id===current)}function utc(s){return new Date(s).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'')}function google(){let r=eventData(),p=new URLSearchParams({action:'TEMPLATE',text:r.vehicle+' · '+r.purpose,dates:r.allDay?[r.start,r.end].map(s=>s.slice(0,10).replaceAll('-','')).join('/'):utc(r.start)+'/'+utc(r.end),ctz:'Europe/Berlin',location:r.location,details:'Anfrage von '+r.name+'\n'+r.notes});window.open('https://calendar.google.com/calendar/render?'+p,'_blank','noopener,noreferrer')}function ics(){let r=eventData(),clean=s=>String(s).replace(/\\/g,'\\\\').replace(/\r?\n/g,'\\n').replace(/,/g,'\\,').replace(/;/g,'\\;');let contents=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Fuhrpark//DE','BEGIN:VEVENT','UID:'+r.id+'@fuhrpark-demo.local','DTSTAMP:'+utc(new Date().toISOString()),...(r.allDay?['DTSTART;VALUE=DATE:'+r.start.slice(0,10).replaceAll('-',''),'DTEND;VALUE=DATE:'+r.end.slice(0,10).replaceAll('-','')]:['DTSTART:'+utc(r.start),'DTEND:'+utc(r.end)]),'SUMMARY:'+clean(r.vehicle+' · '+r.purpose),'LOCATION:'+clean(r.location),'DESCRIPTION:'+clean('Anfrage von '+r.name+'\n'+r.notes),'END:VEVENT','END:VCALENDAR'].join('\r\n');let a=document.createElement('a'),url=URL.createObjectURL(new Blob([contents],{type:'text/calendar;charset=utf-8'}));a.href=url;a.download='Fahrzeugreservierung.ics';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}let editingVehicle;
const vehicleForm = $('vehicleForm');

function vehicleReadiness(vehicle,now) {
  const inWorkshop=visits.some(v=>v.vehicle_id===vehicle.id && (v.status==='In der Werkstatt' ||
    (v.status==='Geplant' && v.start<=now && (!v.finish || now<v.finish))));
  if (vehicle.materialBlocked || vehicle.defectBlocked || vehicle.workshop || inWorkshop) return 'blocked';
  if (defects.some(r=>r.vehicleId===vehicle.id && openDefectReport(r) && ['Bedingt','Nein','Unsicher'].includes(r.reviewedAssessment || r.assessment))) return 'limited';
  return 'ready';
}
$('fleetFilter').onchange=renderFleet;
function inspectionReminderDate(due) {
  const prior=new Date(due.slice(0,7)+'-01T12:00:00Z');
  prior.setUTCDate(0);
  const day=Math.min(Number(due.slice(8)),prior.getUTCDate());
  return prior.toISOString().slice(0,8)+String(day).padStart(2,'0');
}
function renderInspectionNotice(){
  const today=todayKey();
  const due=vehicles.filter(v=>v.inspectionDate && inspectionReminderDate(v.inspectionDate)<=today)
    .sort((a,b)=>a.inspectionDate.localeCompare(b.inspectionDate) || a.name.localeCompare(b.name,'de'));
  $('inspectionNotice').hidden=!due.length;
  $('inspectionList').innerHTML=due.map(v=>{
    const past=v.inspectionDate<today;
    return '<li><strong>'+esc(v.name)+'</strong>'+esc(v.licensePlate?' · '+v.licensePlate:'')+' · '+
      badge((past?'Überfällig seit ':v.inspectionDate===today?'Heute fällig · ':'Fällig am ')+calendarTime(v.inspectionDate),past?'error':'pending')+' '+inspectionVisitButton(v.id)+'</li>';
  }).join('');
}
function renderFleet() {
  const view=$('fleetFilter').value,now=berlinClock.format(new Date()).replace(' ','T').slice(0,16);
  $('vehicleRows').innerHTML = vehicles.filter(v=>!view || vehicleReadiness(v,now)===view).map(vehicle => {
    const readiness=vehicleReadiness(vehicle,now);
    const inspection = vehicle.inspectionDate?.split('-').reverse().join('.') || 'Offen';
    return `<tr data-tile="button[data-edit-vehicle]"><td class="fleet-name">${esc(vehicle.name)}</td><td data-label="Kennzeichen">${esc(vehicle.licensePlate || '–')}</td><td data-label="Typ">${esc(vehicle.type)}</td><td data-label="Status">${fleetStatusBadges(vehicle,readiness)}</td><td data-label="Nächster TÜV-Termin">${esc(inspection)}<br>${inspectionVisitButton(vehicle.id)}</td>
      <td class="fleet-actions"><button class="link" data-edit-vehicle data-vehicle-id="${esc(vehicle.id)}" aria-haspopup="dialog">Bearbeiten</button> <a href="/verwaltung/meldekarte?fahrzeug=${encodeURIComponent(vehicle.id)}" target="_blank" rel="noopener">QR-Meldekarte</a> <button class="link" data-qr-key data-vehicle-id="${esc(vehicle.id)}" data-vehicle-name="${esc(vehicle.name)}">Neuer QR-Schlüssel</button> ${defects.some(r=>r.vehicleId===vehicle.id && openDefectReport(r))?'<button class="link" data-readiness data-vehicle-id="'+esc(vehicle.id)+'">Einsatzfähigkeit bearbeiten</button>':''} <button class="link" data-vehicle-id="${esc(vehicle.id)}" data-history>Mängelhistorie</button> <button class="link" data-vehicle-id="${esc(vehicle.id)}" data-delete>Löschen</button></td></tr>`;
  }).join('') || '<tr><td colspan="6">Keine passenden Fahrzeuge.</td></tr>';
}

function vehicleExtras(vehicle) {
  const trailer=vehicleForm.elements.type.value==='Anhänger';
  $('towConfig').hidden=!trailer;
  $('towChecks').innerHTML=vehicles.filter(v=>v.type!=='Anhänger' && v.id!==editingVehicle).map(v=>
    '<label class="block-toggle"><input type="checkbox" name="tow" value="'+esc(v.id)+'"'+(vehicle?.towIds?.includes(v.id)?' checked':'')+'>'+esc(v.name)+'</label>').join('') || '<p>Zuerst ein Motorfahrzeug anlegen.</p>';
}
vehicleForm.addEventListener('change',event=>{if (event.target.name==='type') vehicleExtras(vehicles.find(v=>v.id===editingVehicle))});
function editVehicle(vehicle) {
  editingVehicle = vehicle?.id;
  vehicleForm.elements.name.value = vehicle?.name || '';
  vehicleForm.elements.licensePlate.value = vehicle?.licensePlate || '';
  vehicleForm.elements.type.value = vehicle?.type || '';
  vehicleForm.elements.workshop.value=String(vehicle?.workshop ?? 0);
  vehicleForm.elements.inspectionDate.value = vehicle?.inspectionDate || '';
  vehicleExtras(vehicle);
  $('saveVehicle').textContent = vehicle ? 'Änderungen speichern' : 'Fahrzeug anlegen';
  $('vehicleHeading').textContent=vehicle?'Fahrzeug bearbeiten':'Fahrzeug hinzufügen';
  $('vehicleSaveError').textContent='';
  $('vehicleDialog').showModal();
}

$('vehicleRows').addEventListener('click', async event => {
  const button = event.target.closest('button[data-vehicle-id]');
  const appointment=event.target.closest('button[data-fleet-visit]');
  if (appointment) {
    const visit=visits.find(v=>v.id===appointment.dataset.fleetVisit);
    if(visit)openVisit(visit);
    return;
  }
  if (!button) return;
  const vehicle = vehicles.find(row => row.id === button.dataset.vehicleId);
  if (!vehicle) return;
  if (button.hasAttribute('data-readiness')) {
    const reports=defects.filter(r=>r.vehicleId===vehicle.id && openDefectReport(r));
    if (reports.length===1) {openDefect(reports[0].id);$('reviewedAssessment').focus();return}
    if (reports.length) {location.hash='defects';$('defectVehicle').value=vehicle.id;$('defectStatus').value='offen';renderDefects();return}
  }
  if (button.hasAttribute('data-qr-key')) {
    if (!confirm('Neuen QR-Schlüssel für „'+vehicle.name+'“ erzeugen?\n\nDie bisherige Meldekarte im Fahrzeug gilt danach sofort nicht mehr für Check und Auffüllen. Drucke anschließend die neue QR-Meldekarte aus und tausche sie aus.')) return;
    button.disabled=true;
    try {
      applyState(await call('/api/vehicles/qr-key',{id:vehicle.id}));
      toast('Neuer QR-Schlüssel erzeugt. Bitte die Meldekarte neu drucken.');
      window.open('/verwaltung/meldekarte?fahrzeug='+encodeURIComponent(vehicle.id),'_blank','noopener');
    } catch (error) {toast(error.message,'error')}
    finally {button.disabled=false}
    return;
  }
  if (button.hasAttribute('data-history')) {location.hash='defects';$('defectVehicle').value=vehicle.id;$('defectStatus').value='alle';renderDefects();return}
  if (button.hasAttribute('data-delete')) {
    if (!confirm('„'+vehicle.name+'“ aus der Fahrzeugauswahl löschen? Bestehende Anfragen und Reservierungen bleiben erhalten.')) return;
    button.disabled = true;
    try {
      applyState(await call('/api/vehicles/delete',{id:vehicle.id}));

      toast('Fahrzeug gelöscht.');
    } catch (error) {
      toast(error.message,'error');
    } finally {
      button.disabled = false;
    }
    return;
  }
  editVehicle(vehicle);
  vehicleForm.elements.name.focus();
});
$('addVehicle').onclick=()=>editVehicle();
$('cancelVehicleEdit').onclick=()=>$('vehicleDialog').close();
$('vehicleDialog').oncancel=event=>{if($('saveVehicle').disabled)event.preventDefault()};
vehicleForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (!requireBackend() || $('saveVehicle').disabled) return;
  const input = Object.fromEntries(new FormData(vehicleForm));
  if (input.type==='Anhänger') input.towIds=new FormData(vehicleForm).getAll('tow');
  delete input.tow;
  if (editingVehicle) input.id = editingVehicle;
  $('cancelVehicleEdit').disabled=$('saveVehicle').disabled=true;
  $('vehicleSaveError').textContent='';
  try {
    applyState(await call('/api/vehicles',input));
    $('vehicleDialog').close();
    toast('Fahrzeug gespeichert.');
  } catch (error) {
    $('vehicleSaveError').textContent=error.message;
  } finally {
    $('cancelVehicleEdit').disabled=$('saveVehicle').disabled=false;
  }
});

const calendarMonth = $('calendarMonth');
const calendarDate = new Intl.DateTimeFormat('sv-SE',{
  timeZone:'Europe/Berlin',year:'numeric',month:'2-digit'
});
calendarMonth.value = calendarDate.format(new Date());
let calendarLoad = 0;
let loadedMonth='';
let lastMonthView='';
let lastManagedEntries='';

function moveMonth(offset) {
  const date = new Date(calendarMonth.value+'-01T00:00:00Z');
  if (!Number.isFinite(+date)) return;
  date.setUTCMonth(date.getUTCMonth()+offset);
  calendarMonth.value = date.toISOString().slice(0,7);
  loadCalendar();
}

function calendarTime(value) {
  if (value.length === 16 || value.length === 10) {
    const [day,time] = value.split('T');
    return day.split('-').reverse().join('.') + (time ? ' '+time : '');
  }
  return new Date(value).toLocaleString('de-DE',{timeZone:'Europe/Berlin',dateStyle:'short',timeStyle:'short'});
}

function calendarRange(start,end) {
  if (start.length === 10 && end.length === 10) {
    const last = new Date(Date.parse(end+'T00:00:00Z')-86400000).toISOString().slice(0,10);
    return calendarTime(start)+(last === start ? '' : ' – '+calendarTime(last))+' · Ganztägig';
  }
  return calendarTime(start)+' – '+calendarTime(end);
}


const dayLabel=new Intl.DateTimeFormat('de-DE',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
let selectedDay='';
let monthEntries=[];

function localStamp(value) {
  if (value.length===10) return value+'T00:00:00';
  if (value.length===16) return value+':00';
  return berlinClock.format(new Date(value)).replace(' ','T');
}

function nextDay(date) {return new Date(Date.parse(date+'T00:00:00Z')+86400000).toISOString().slice(0,10)}
function onDay(day) {
  const begin=day+'T00:00:00',end=nextDay(day)+'T00:00:00';
  return monthEntries.filter(event=>event.localStart<end && event.localEnd>begin);
}
function drawMonth() {
  const month=calendarMonth.value;
  const first=new Date(month+'-01T00:00:00Z');
  if (!Number.isFinite(+first)) return;
  const offset=(first.getUTCDay()+6)%7;
  const last=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0)).getUTCDate();
  const today=todayKey();
  if (!selectedDay.startsWith(month+'-')) selectedDay=today.startsWith(month+'-')?today:month+'-01';
  const view=JSON.stringify([month,today,selectedDay,monthEntries]);
  if(view===lastMonthView)return;
  const cells=['Mo','Di','Mi','Do','Fr','Sa','So'].map(day=>'<div class="weekday">'+day+'</div>');
  const blanks=count=>Array(count).fill('<div class="blank" aria-hidden="true"></div>');
  const agenda=[];
  cells.push(...blanks(offset));
  for (let n=1;n<=last;n++) {
    const date=month+'-'+String(n).padStart(2,'0'), entries=onDay(date);
    const label=dayLabel.format(new Date(date+'T00:00:00Z'))+', '+entries.length+(entries.length===1?' Termin':' Termine');
    if (entries.length) {
      const rows=entries.map(event=>{
        const start=event.localStart.slice(11,16),end=event.localEnd.slice(11,16);
        const first=event.localStart.startsWith(date),last=event.localEnd.startsWith(date);
        let time='Ganztägig';
        if (event.start.length>10) {
          if (first && last) time=start+'–'+end;
          else if (first) time='Ab '+start;
          else if (last) time='Bis '+end;
        }
        return '<li style="'+(event.external?'border-inline-start:4px solid '+event.color:'')+'"><time>'+esc(time)+'</time><div><strong>'+esc(event.title)+'</strong><small>'+esc(event.source)+'</small></div></li>';
      }).join('');
      agenda.push('<section data-tile="button[data-date]"><h2><button class="link" data-date="'+date+'" aria-haspopup="dialog">'+esc(dayLabel.format(new Date(date+'T00:00:00Z')))+'</button></h2><ul>'+rows+'</ul></section>');
    }
    const previews=entries.slice(0,2).map(event=>{
      const time=event.start.length>10 && event.localStart.startsWith(date)?event.localStart.slice(11,16)+' ':'';
      return `<span style="${event.external?'border-inline-start:4px solid '+event.color:''}" data-tone="${event.tone || ''}" title="${esc(event.source)}" class="chip ${event.source==='Google Kalender'?'google':''}">${time}${esc(event.title)}</span>`;
    }).join('');
    cells.push(`<button type="button" class="date-cell ${date===today?'today':''}" data-date="${date}" aria-label="${label}" aria-pressed="${date===selectedDay}">
      <span class="num">${n}</span>${previews}${entries.length>2?`<small class="more">+${entries.length-2} weitere</small>`:''}
      ${entries.length?`<span class="daycount">${entries.length}×</span>`:''}</button>`);
  }
  cells.push(...blanks((7-(offset+last)%7)%7));
  $('monthAgenda').innerHTML=agenda.join('') || '<p>Keine Termine in diesem Monat.</p>';
  $('monthGrid').innerHTML=cells.join('');
  $('dayTitle').textContent=dayLabel.format(new Date(selectedDay+'T00:00:00Z'));
  const entries=onDay(selectedDay);
  $('events').innerHTML=entries.map(event=>`<article class="event" style="${event.external?'border-inline-start:4px solid '+event.color:''}" data-tone="${event.tone || ''}">
    <small>${esc(event.source)}</small><br><b>${esc(event.title)}</b>
    <p>${esc(event.openEnd?calendarTime(event.start)+' · Rückgabe offen':calendarRange(event.start,event.end))}</p>
    ${event.location?`<small>${esc(event.location)}</small>`:''}
    </article>`).join('') || '<p>Keine Termine an diesem Tag.</p>';
  lastMonthView=view;
}
$('calendarMode').onclick=()=>{
  const grid=$('calendar').classList.toggle('mobile-grid');
  $('calendarMode').setAttribute('aria-pressed',String(grid));
  $('calendarMode').textContent=grid?'Terminliste anzeigen':'Monatsraster anzeigen';
};
function openCalendarDay(event){
  const button=event.target.closest('button[data-date]');
  if (!button) return;
  selectedDay=button.dataset.date;
  drawMonth();
  event.currentTarget.querySelector('[data-date="'+selectedDay+'"]')?.focus({preventScroll:true});
  openCalendarItem('entry',{},selectedDay);
}
$('monthGrid').addEventListener('click',openCalendarDay);
$('monthAgenda').addEventListener('click',openCalendarDay);
$('today').onclick=()=>{
  selectedDay=todayKey();
  calendarMonth.value=selectedDay.slice(0,7);
  loadCalendar();
};

async function loadCalendar() {
  const load = ++calendarLoad;
  const month=calendarMonth.value;
  if(!loadedMonth || loadedMonth!==month){
    if(loadedMonth){
      monthEntries=[];
      lastMonthView='';
      lastManagedEntries='';
      loadedMonth='';
      drawOwnEntries([]);
      for(const id of ['monthGrid','monthAgenda','dayTitle','events','displayCalendarSummary'])$(id).replaceChildren();
    }
    $('addCalendarEntry').disabled=true;
    $('calendarStatus').textContent='Kalender wird geladen …';
  }
  try {
    const result = await call('/api/calendar?view=display&month='+encodeURIComponent(month));
    if (load !== calendarLoad) return;
    const shown=result.displaySources.filter(s=>s.available && s.visible);
    const showFleet=shown.some(s=>s.id==='fleet');
    const summary=shown.length?'Angezeigt: '+shown.map(s=>s.name).join(' · '):'Kein Kalender eingeblendet.';
    if($('displayCalendarSummary').textContent!==summary)$('displayCalendarSummary').textContent=summary;
    calendarConfig.targetOptions=result.targetOptions;
    $('addCalendarEntry').disabled=false;
    monthEntries = [
      ...result.reservations.map(row => ({
        ...row,

        source: 'Eigener Fuhrparkkalender · Buchung'+(row.google?' · mit Google synchronisiert':'')
      })),
      ...visits.filter(v=>showFleet && v.calendar_target!=='google' && v.status!=='Abgesagt').map(v=>({title:v.callsign+' · '+v.shop,...v.calendarRange,
        source:'Eigener Fuhrparkkalender · Werkstatt · '+v.status+(v.calendarRange.openEnd?' · Rückgabe offen':''),tone:statusTone(v.status),location:v.kind})),
      ...result.events.map(event => ({...event,source:'Google Kalender'})),
      ...result.externalEvents.map(e=>({...e,external:true})),
      ...result.entries.map(e=>({...e,source:'Eigener Fuhrparkkalender · Planungstermin',start:e.allDay?e.start.slice(0,10):e.start,end:e.allDay?e.end.slice(0,10):e.end}))
    ].map(event=>({...event,localStart:localStamp(event.start),localEnd:localStamp(event.end)}))
      .sort((a,b)=>a.localStart.localeCompare(b.localStart));
    const managed=JSON.stringify(result.managedEntries);
    if(managed!==lastManagedEntries){
      drawOwnEntries(result.managedEntries);
      lastManagedEntries=managed;
    }
    const status=[result.googleError,...result.sourceWarnings.map(w=>w.source+' · '+w.message)].filter(Boolean).join(' ');
    if($('calendarStatus').textContent!==status)$('calendarStatus').textContent=status;
    drawMonth();
    loadedMonth=month;
  } catch (error) {
    if (load === calendarLoad) $('calendarStatus').textContent = error.message;
  }
}

let reconcileTask;
async function refreshFromGoogle() {
  if (!backend || busy || document.hidden) return;
  if (reconcileTask) return reconcileTask;
  reconcileTask=(async()=>{
    let cursor='';
    try {
      if (connection?.connected && !readOnly) do {
        const result=await call('/api/calendar/reconcile',{cursor});
        cursor=result.next;
      } while(cursor);
      $('reconcileError').hidden=true;
    } catch(error) {
      $('reconcileError').textContent='Google-Abgleich: '+error.message;
      $('reconcileError').hidden=false;
    }
    try {
      const fresh=await call('/api/bootstrap');
      if (!busy) applyState(fresh);
      if (editSession && !busy) refreshHold();
    } catch(error) {
      $('reconcileError').textContent='Verwaltung konnte nicht aktualisiert werden: '+error.message;
      $('reconcileError').hidden=false;
    }
    if (!$('calendar').classList.contains('hidden')) await loadCalendar();
  })();
  try {await reconcileTask} finally {reconcileTask=null}
}
setInterval(refreshFromGoogle,60000);
document.addEventListener('visibilitychange',()=>{if (!document.hidden) refreshFromGoogle()});
calendarMonth.onchange = loadCalendar;
$('prevMonth').onclick = () => moveMonth(-1);
$('nextMonth').onclick = () => moveMonth(1);

// Ehemalige Inline-Handler: Die Content-Security-Policy erlaubt keine on…-Attribute im HTML.
function wireStaticControls(){
  $('search').addEventListener('input',()=>render());
  $('filter').addEventListener('change',()=>render());
  $('clientImport').addEventListener('change',event=>importClient(event.target));
  $('connectGoogle').addEventListener('click',()=>connectGoogle());
  $('checkGoogle').addEventListener('click',()=>checkGoogle());
  $('googleExport').addEventListener('click',()=>google());
  $('icsExport').addEventListener('click',()=>ics());
  document.addEventListener('click',event=>{
    const close=event.target.closest('[data-close-dialog]');
    if(close)close.closest('dialog').close();
    const decision=event.target.closest('[data-decide]');
    if(decision)decide(decision.dataset.decide);
  });
}

function setBusy(value){busy=value}
function setSelectedDay(value){selectedDay=value}
export {boot,wireStaticControls,vehicles,data,connection,esc,statusTone,badge,toast,requestGroups,fmt,weekLink,edit,busy,call,applyState,vehicleReadiness,calendarMonth,calendarTime,calendarRange,selectedDay,localStamp,nextDay,loadCalendar,setBusy,setSelectedDay};

// Auf schmalen Bildschirmen werden Tabellen zu Karten; jede Zelle bekommt dafür ihre Spaltenüberschrift.
function labelTableCells(root=document) {
  for (const table of root.querySelectorAll('.tablewrap table')) {
    const heads=[...table.querySelectorAll('thead th')].map(th=>th.textContent.trim());
    if (!heads.length) continue;
    for (const row of table.querySelectorAll('tbody tr'))
      [...row.children].forEach((cell,index)=>{ if (heads[index] && cell.dataset.label!==heads[index]) cell.dataset.label=heads[index]; });
  }
}
labelTableCells();
if (typeof MutationObserver==='function') new MutationObserver(()=>labelTableCells()).observe(document.body,{childList:true,subtree:true});
