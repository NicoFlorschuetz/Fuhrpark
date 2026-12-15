// Einstellungen: Unterreiter, Rechte der Rollen, Links in der Seitenleiste.
import {$} from './dom.js';
import {applyState,call,toast,vehicles} from './main.js';
import {matchSection} from '../meistertask-match.js';

const roleTitles={admin:'Verwaltung',dispatch:'Disposition',viewer:'Einsicht',material:'Materialwart'};
let rightsDraft=null, rightsInfo=null, dirty=false;

// ---------- Unterreiter ----------
function panels() {return [...document.querySelectorAll('[data-settings-panel]')]}
function showSettingsTab(name) {
  const available=panels().map(panel=>panel.dataset.settingsPanel);
  const tab=available.includes(name)?name:available[0];
  for (const panel of panels()) panel.hidden=panel.dataset.settingsPanel!==tab;
  for (const button of document.querySelectorAll('[data-settings-tab]')) {
    button.hidden=!available.includes(button.dataset.settingsTab);
    button.setAttribute('aria-selected',String(button.dataset.settingsTab===tab));
  }
  try {localStorage.setItem('settingsTab',tab)} catch {}
  // Nur beim Öffnen des Reiters laden, nicht bei jedem Hintergrund-Abgleich.
  if (tab==='meistertask' && openTab!=='meistertask') loadMeisterTask();
  openTab=tab;
}
let openTab='';
for (const button of document.querySelectorAll('[data-settings-tab]'))
  button.addEventListener('click',()=>showSettingsTab(button.dataset.settingsTab));
let initialTab='benutzer';
try {initialTab=localStorage.getItem('settingsTab') || initialTab} catch {}
showSettingsTab(initialTab);

// ---------- Rechte der Rollen ----------
function renderRights() {
  const body=$('roleRightsRows');
  if (!body || !rightsInfo) return;
  const rows=rightsInfo.catalog.map(right=>{
    const row=document.createElement('tr');
    const label=document.createElement('td');
    const title=document.createElement('strong');title.textContent=right.label;
    const detail=document.createElement('small');detail.textContent=right.detail;
    label.append(title,detail);row.append(label);
    for (const role of ['admin',...rightsInfo.roles]) {
      const cell=document.createElement('td');cell.className='rights-cell';
      const box=document.createElement('input');box.type='checkbox';
      box.setAttribute('aria-label',roleTitles[role]+': '+right.label);
      if (role==='admin') {box.checked=true;box.disabled=true;box.title='Die Verwaltung darf immer alles.'}
      else if (!right.roles.includes(role)) {
        const none=document.createElement('span');none.textContent='–';none.title=roleTitles[role]+' sieht diesen Bereich nicht.';
        cell.classList.add('rights-na');cell.append(none);row.append(cell);continue;
      }
      else {
        box.checked=rightsDraft[role].includes(right.id);
        box.onchange=()=>{
          rightsDraft[role]=rightsDraft[role].filter(id=>id!==right.id);
          if (box.checked) rightsDraft[role].push(right.id);
          dirty=true;$('roleRightsResult').textContent='Nicht gespeichert';
        };
      }
      cell.append(box);row.append(cell);
    }
    return row;
  });
  body.replaceChildren(...rows);
}
if ($('saveRoleRights')) {
  $('saveRoleRights').onclick=async()=>{
    const button=$('saveRoleRights');button.disabled=true;
    try {
      const state=await call('/api/role-rights',{rights:rightsDraft});
      dirty=false;applyState(state);$('roleRightsResult').textContent='';toast('Rechte der Rollen gespeichert.');
    } catch (error) {toast(error.message,'error')}
    finally {button.disabled=false}
  };
  $('resetRoleRights').onclick=()=>{
    if (!rightsInfo) return;
    rightsDraft=JSON.parse(JSON.stringify(rightsInfo.defaults));dirty=true;
    renderRights();$('roleRightsResult').textContent='Standard geladen – noch nicht gespeichert';
  };
}

document.addEventListener('admin-state',event=>{
  const state=event.detail;
  // MeisterTask richtet nur die Verwaltung ein.
  if (state.users===undefined) document.querySelector('[data-settings-panel="meistertask"]')?.remove();
  // Ungespeicherte Häkchen nicht durch einen Hintergrund-Abgleich überschreiben.
  if (state.roleRights && !dirty) {
    rightsInfo=state.roleRights;
    rightsDraft=JSON.parse(JSON.stringify(state.roleRights.config));
    renderRights();
  }
  const roles=state.me?.roles || [];
  if ($('materialLink')) $('materialLink').hidden=!roles.includes('material');
  if ($('platformLink')) {
    $('platformLink').hidden=!state.platformDashboard;
    // Absolute Adresse: das Dashboard liegt außerhalb des Organisationskürzels.
    $('platformLink').href=location.origin+'/plattform';
  }
  if ($('redirectHint') && state.redirect) $('redirectHint').textContent=state.redirect;
  // Hinweis zur Umstellung der Meldekarten auf QR-Codes mit Fahrzeugschlüssel.
  if ($('qrNotice') && state.qr?.transitionUntil) {
    const until=state.qr.transitionUntil, running=until>Date.now();
    const day=new Date(until).toLocaleDateString('de-DE',{day:'2-digit',month:'2-digit',year:'numeric'});
    $('qrNotice').hidden=!running;
    $('qrNotice').textContent='Neue QR-Meldekarten: Jede Karte enthält jetzt einen geheimen Schlüssel des Fahrzeugs. Ohne Anmeldung gehen Check und Auffüllen nur noch damit. Alte Karten funktionieren noch bis '+day+' – bitte bis dahin alle Meldekarten über „QR-Meldekarte“ neu drucken und austauschen.';
  }
  showSettingsTab(document.querySelector('[data-settings-tab][aria-selected="true"]')?.dataset.settingsTab || initialTab);
});

// ---------- MeisterTask ----------
let meisterLoading=null, meisterProjects=[], meisterDirty=false, meisterConfig=null;
const meisterAreas=[['Fleet','fleet'],['Material','material']];
function meisterMode(key) {return document.querySelector('input[name="meisterTask'+key+'Mode"]:checked')?.value || 'off'}
function sectionSelect(select,projects,current) {
  const groups=projects.map(project=>{
    const group=document.createElement('optgroup');group.label=project.name;
    group.append(...project.sections.map(section=>{
      const option=document.createElement('option');option.value=String(section.id);option.textContent=section.name;
      return option;
    }));
    return group;
  });
  const choose=document.createElement('option');choose.value='';choose.textContent='Bitte wählen …';
  select.replaceChildren(choose,...groups);
  select.value=current?String(current.sectionId):'';
  // Gespeicherte Spalte gibt es nicht mehr: sichtbar machen statt still etwas anderes zu wählen.
  if (current && select.value!==String(current.sectionId)) choose.textContent=current.projectName+' → '+current.sectionName+' (nicht mehr vorhanden)';
}
function renderMeisterTask(state) {
  const counts=state.counts || {};
  const linked=(counts.linked || 0)+(counts.done || 0), waiting=counts.pending || 0, failed=counts.failed || 0;
  const pill=$('meisterTaskPill');
  if (!state.available) {pill.textContent='Nicht eingerichtet';pill.className='pill'}
  else if (state.error) {pill.textContent='Nicht erreichbar';pill.className='pill no'}
  else {pill.textContent='Verbunden';pill.className='pill ok'}
  let text='';
  if (!state.available) text='Der Zugangsschlüssel fehlt. Er wird als Cloudflare-Geheimnis MEISTERTASK_TOKEN hinterlegt.';
  else if (state.error) text=state.error;
  else if (linked || waiting || failed) text=linked+' Mängel als Aufgabe angelegt'+(waiting?' · '+waiting+' warten auf Übertragung':'')+(failed?' · '+failed+' fehlgeschlagen':'')+(state.lastError && (waiting || failed)?' · Letzter Fehler: '+state.lastError:'');
  $('meisterTaskState').textContent=text;
  $('meisterTaskState').hidden=!text;
  $('meisterTaskForm').hidden=!state.available || !state.projects;
  $('retryMeisterTask').hidden=!failed;
  // Ungespeicherte Auswahl nicht überschreiben.
  if (!state.projects || meisterDirty) return;
  meisterProjects=state.projects;meisterConfig=state.config;
  for (const [key,area] of meisterAreas) {
    const current=state.config[area];
    sectionSelect($('meisterTask'+key),state.projects,current);
    const mode=!current?'off':current.perVehicle?'vehicle':'fixed';
    document.querySelector('input[name="meisterTask'+key+'Mode"][value="'+mode+'"]').checked=true;
    renderArea(key,current?.vehicles || {});
  }
  $('meisterTaskFleetImport').checked=Boolean(state.config.fleet?.importSince);
  $('meisterTaskSync').checked=state.config.sync;
}
// Je Fahrzeug: Tabelle Fahrzeug → Spalte im Board der gewählten Spalte, vorbelegt mit dem passenden Namen.
function renderArea(key,saved) {
  const mode=meisterMode(key), holder=$('meisterTask'+key+'Vehicles');
  $('meisterTask'+key+'Pick').hidden=mode==='off';
  $('meisterTask'+key+'Label').textContent=mode==='vehicle'?'Board und Ausweich-Spalte (für Fahrzeuge ohne eigene Spalte)':'Spalte';
  holder.hidden=mode!=='vehicle';
  if ($('meisterTask'+key+'ImportRow')) $('meisterTask'+key+'ImportRow').hidden=mode!=='vehicle';
  if (mode!=='vehicle') return;
  const sectionId=Number($('meisterTask'+key).value);
  const project=meisterProjects.find(p=>p.sections.some(s=>s.id===sectionId));
  if (!project) {holder.textContent='Wähle oben die Ausweich-Spalte – damit steht auch das Board fest.';return}
  const fallbackName=project.sections.find(s=>s.id===sectionId).name;
  const table=document.createElement('table');
  const head=document.createElement('tr');
  for (const text of ['Fahrzeug','Spalte']) {const th=document.createElement('th');th.textContent=text;head.append(th)}
  const thead=document.createElement('thead');thead.append(head);
  const body=document.createElement('tbody');
  for (const vehicle of [...vehicles].sort((a,b)=>a.name.localeCompare(b.name,'de'))) {
    const row=document.createElement('tr');
    const name=document.createElement('td');name.textContent=vehicle.name;
    const cell=document.createElement('td');
    const select=document.createElement('select');select.dataset.vehicle=vehicle.id;
    select.setAttribute('aria-label','Spalte für '+vehicle.name);
    const fallback=document.createElement('option');fallback.value='';fallback.textContent='Ausweich-Spalte · '+fallbackName;
    select.append(fallback,...project.sections.map(section=>{
      const option=document.createElement('option');option.value=String(section.id);option.textContent=section.name;return option;
    }));
    const match=matchSection(project.sections,vehicle.name);
    const kept=Object.hasOwn(saved,vehicle.id) && (saved[vehicle.id]===null || project.sections.some(s=>s.id===saved[vehicle.id]));
    const preset=kept?saved[vehicle.id]:match?.id;
    select.value=preset?String(preset):'';
    cell.append(select);
    if (!match) {const note=document.createElement('span');note.className='matched';note.textContent='Keine Spalte mit diesem Namen gefunden';cell.append(note)}
    row.append(name,cell);body.append(row);
  }
  table.append(thead,body);
  const intro=document.createElement('p');intro.className='meister-hint';
  intro.textContent='Vorgeschlagen nach dem Namen – bei Bedarf ändern. Neue Fahrzeuge werden beim ersten Mangel automatisch zugeordnet.';
  holder.replaceChildren(intro,table);
}
function vehicleColumns(key) {
  return Object.fromEntries([...$('meisterTask'+key+'Vehicles').querySelectorAll('select[data-vehicle]')]
    .map(select=>[select.dataset.vehicle,select.value?Number(select.value):null]));
}
function areaChoice(key,title) {
  const mode=meisterMode(key);
  if (mode==='off') return null;
  const section=$('meisterTask'+key).value;
  if (!section) throw Error(title+': Bitte eine Spalte wählen.');
  return {section,perVehicle:mode==='vehicle',vehicles:mode==='vehicle'?vehicleColumns(key):{},importTasks:mode==='vehicle' && Boolean($('meisterTask'+key+'Import')?.checked)};
}
for (const [key] of meisterAreas) {
  if (!$('meisterTask'+key)) continue;
  // Beim Umschalten die bisherige Auswahl der Tabelle behalten, soweit sie ins Board passt.
  const rerender=()=>renderArea(key,vehicleColumns(key));
  for (const radio of document.querySelectorAll('input[name="meisterTask'+key+'Mode"]')) radio.onchange=rerender;
  $('meisterTask'+key).onchange=rerender;
}
async function loadMeisterTask() {
  if (!$('meisterTask') || meisterLoading) return;
  meisterLoading=call('/api/meistertask').then(renderMeisterTask)
    .catch(error=>{$('meisterTaskPill').textContent='Nicht erreichbar';$('meisterTaskPill').className='pill no';$('meisterTaskState').hidden=false;$('meisterTaskState').textContent=error.message})
    .finally(()=>{meisterLoading=null});
}
if ($('meisterTaskForm')) {
  const save=async(path,body,message)=>{
    const buttons=[$('saveMeisterTask'),$('retryMeisterTask')];
    for (const button of buttons) button.disabled=true;
    try {const result=await call(path,typeof body==='function'?body():body);meisterDirty=false;renderMeisterTask(result);toast(message)}
    catch (error) {toast(error.message,'error')}
    finally {for (const button of buttons) button.disabled=false}
  };
  $('meisterTaskForm').onsubmit=event=>{
    event.preventDefault();
    save('/api/meistertask',()=>({fleet:areaChoice('Fleet','Fahrzeugmängel'),material:areaChoice('Material','Materialmängel'),sync:$('meisterTaskSync').checked}),'MeisterTask-Anbindung gespeichert.');
  };
  $('meisterTaskForm').addEventListener('change',()=>{meisterDirty=true});
  $('retryMeisterTask').onclick=()=>save('/api/meistertask/retry',{},'Fehlgeschlagene Mängel werden erneut gesendet.');
}
// Die Fahrzeugliste kommt mit dem Seitenabgleich, evtl. erst nach den MeisterTask-Daten: Tabelle nachziehen.
document.addEventListener('admin-state',()=>{
  if (!meisterConfig || meisterDirty || !$('meisterTask')) return;
  for (const [key,area] of meisterAreas) renderArea(key,meisterConfig[area]?.vehicles || {});
});
