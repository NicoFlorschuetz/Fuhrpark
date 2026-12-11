// Organisation der laufenden Anfrage. Mehrere Organisationen teilen sich einen Worker; Werte, die je
// Organisation verschieden sind (öffentliche Adresse, Google-Kalender, Absender), liegen deshalb nicht
// in Modulvariablen, sondern im AsyncLocalStorage der Anfrage.
import {AsyncLocalStorage} from 'node:async_hooks';

// Würzburg vor der Umstellung auf Organisationen: fester Google-Kalender und Absender.
const wuerzburgAccount='juh.fuhrpark@gmail.com';
const legacy={slug:'',name:'',base:'',calendarId:wuerzburgAccount,fixedAccount:wuerzburgAccount};
const storage=new AsyncLocalStorage();

function tenant() {
  return storage.getStore() || legacy;
}
function withTenant(value,callback) {
  return storage.run({...legacy,...value},callback);
}
// Feste Kalenderadresse (nur Würzburg) oder der primäre Kalender des verbundenen Google-Kontos.
function tenantFor(org,base) {
  const account=org.calendar_account || null;
  return {slug:org.slug,name:org.name,base,calendarId:account || 'primary',fixedAccount:account};
}

export {tenant,withTenant,tenantFor,wuerzburgAccount};
