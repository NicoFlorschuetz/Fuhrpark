// Reiter „Checklisten“ in der Materialverwaltung: dasselbe Modul wie in der Webverwaltung.
import {configureChecklists} from './checklist-env.js';
import {loadChecklists} from './checklists.js';

let vehicles=[], toastTimer=0;
async function call(path,body) {
  const response=await fetch(path,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':'same-origin'},body:JSON.stringify(body)});
  const result=await response.json().catch(()=>({}));
  if (!response.ok) throw Error(result.error || 'Serverfehler');
  return result;
}
function toast(message,tone) {
  const box=document.getElementById('checklistToast');
  box.textContent=message;
  if (tone) box.dataset.tone=tone; else delete box.dataset.tone;
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>{box.textContent=''},tone==='error'?9000:4000);
}
configureChecklists({call,toast,roles:()=>['material'],vehicles:()=>vehicles});

// Reiter umschalten; #checklisten ist direkt verlinkbar.
function showTab() {
  const checklists=location.hash==='#checklisten';
  document.getElementById('tabMeldungen').hidden=checklists;
  document.getElementById('tabChecklisten').hidden=!checklists;
  document.getElementById('refresh').hidden=checklists;
  for (const button of document.querySelectorAll('.material-tabs button'))
    button.setAttribute('aria-selected',String(button.dataset.tab===(checklists?'checklisten':'meldungen')));
}
for (const button of document.querySelectorAll('.material-tabs button'))
  button.addEventListener('click',()=>{history.replaceState(null,'',button.dataset.tab==='checklisten'?'#checklisten':location.pathname+location.search);showTab();if(button.dataset.tab==='checklisten')void loadChecklists(true)});
window.addEventListener('hashchange',showTab);
showTab();
fetch('/api/defect-vehicles').then(r=>r.ok?r.json():[]).then(list=>{vehicles=list}).catch(()=>{});
