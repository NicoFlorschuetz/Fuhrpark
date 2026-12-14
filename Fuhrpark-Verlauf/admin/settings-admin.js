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
