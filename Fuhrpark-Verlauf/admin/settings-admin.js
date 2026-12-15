// Einstellungen: Unterreiter, Rechte der Rollen, Links in der Seitenleiste.
import {$} from './dom.js';
import {applyState,call,toast} from './main.js';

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
  if (tab==='meistertask') loadMeisterTask();
}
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
let meisterLoading=null;
function sectionSelect(select,projects,current) {
  const off=document.createElement('option');off.value='';off.textContent='Aus – nicht übertragen';
  const groups=projects.map(project=>{
    const group=document.createElement('optgroup');group.label=project.name;
    group.append(...project.sections.map(section=>{
      const option=document.createElement('option');option.value=String(section.id);option.textContent=project.name+' → '+section.name;
      return option;
    }));
    return group;
  });
  select.replaceChildren(off,...groups);
  select.value=current?String(current.sectionId):'';
  // Gespeicherte Spalte gibt es nicht mehr: sichtbar machen statt still auf „Aus“ zu springen.
  if (current && select.value!==String(current.sectionId)) {
    const gone=document.createElement('option');gone.value='';gone.textContent=current.projectName+' → '+current.sectionName+' (nicht mehr vorhanden)';
    select.prepend(gone);select.value='';
  }
}
function renderMeisterTask(state) {
  const counts=state.counts || {};
  const linked=(counts.linked || 0)+(counts.done || 0), waiting=counts.pending || 0, failed=counts.failed || 0;
  let text;
  if (!state.available) text='MeisterTask ist für diese Organisation nicht eingerichtet. Der Zugangsschlüssel wird als Cloudflare-Geheimnis MEISTERTASK_TOKEN hinterlegt.';
  else if (state.error) text=state.error;
  else text='Verbunden. '+linked+' Mängel als Aufgabe angelegt'+(waiting?', '+waiting+' warten auf Übertragung':'')+(failed?', '+failed+' fehlgeschlagen':'')+'.'+(state.lastError && (waiting || failed)?' Letzter Fehler: '+state.lastError:'');
  $('meisterTaskState').textContent=text;
  $('meisterTaskForm').hidden=!state.available || !state.projects;
  $('retryMeisterTask').hidden=!failed;
  if (!state.projects) return;
  sectionSelect($('meisterTaskFleet'),state.projects,state.config.fleet);
  sectionSelect($('meisterTaskMaterial'),state.projects,state.config.material);
  $('meisterTaskSync').checked=state.config.sync;
}
async function loadMeisterTask() {
  if (!$('meisterTask') || meisterLoading) return;
  meisterLoading=call('/api/meistertask').then(renderMeisterTask)
    .catch(error=>{$('meisterTaskState').textContent=error.message})
    .finally(()=>{meisterLoading=null});
}
if ($('meisterTaskForm')) {
  const save=async(path,body,message)=>{
    const buttons=[$('saveMeisterTask'),$('retryMeisterTask')];
    for (const button of buttons) button.disabled=true;
    try {renderMeisterTask(await call(path,body));toast(message)}
    catch (error) {toast(error.message,'error')}
    finally {for (const button of buttons) button.disabled=false}
  };
  $('meisterTaskForm').onsubmit=event=>{
    event.preventDefault();
    save('/api/meistertask',{fleet:$('meisterTaskFleet').value || null,material:$('meisterTaskMaterial').value || null,sync:$('meisterTaskSync').checked},'MeisterTask-Anbindung gespeichert.');
  };
  $('retryMeisterTask').onclick=()=>save('/api/meistertask/retry',{},'Fehlgeschlagene Mängel werden erneut gesendet.');
}
