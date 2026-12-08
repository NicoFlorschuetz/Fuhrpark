// Grundfunktionen ohne weitere Abhängigkeiten. Sie werden schon beim Laden der Fachmodule gebraucht
// und müssen deshalb vor allen anderen Modulen ausgewertet werden.
const $=id=>document.getElementById(id);
const berlinClock=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
function todayKey() {return berlinClock.format(new Date()).slice(0,10)}
export {$,berlinClock,todayKey};
