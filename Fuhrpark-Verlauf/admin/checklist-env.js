// Verbindung des Checklisten-Moduls zur jeweiligen Seite: Webverwaltung (admin/index.js) oder
// Materialverwaltung (admin/material-checklists.js). Beide setzen hier Abruf, Meldungen, Rollen und Fahrzeuge.
const checklistEnv={
  call:async()=>{throw Error('Nicht verbunden.')},
  toast:message=>console.warn(message),
  roles:()=>[],
  vehicles:()=>[],
  ready:()=>true,
  isActive:()=>location.hash==='#checklisten'
};
function configureChecklists(options) {Object.assign(checklistEnv,options)}
export {checklistEnv,configureChecklists};
