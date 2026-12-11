// Prüfzugang für Apple (App Review): Eine feste Adresse meldet sich mit einem festen Code an
// und arbeitet danach ausschließlich in einer getrennten Demo-Datenbank mit erfundenen Daten.
// In der Demo gibt es keinen Mail-, Kalender- oder Push-Versand: Die Google-Zugänge liegen nur
// in der echten Datenbank, und die APNs-Schlüssel werden für Demo-Anfragen entfernt.
// Benötigt: D1-Bindung DEMO_DB, Variable REVIEW_EMAIL und Secret REVIEW_LOGIN_CODE.
import {digest} from './worker.mjs';

const reviewEmail=env=>String(env.REVIEW_EMAIL || '').trim().toLowerCase();
const demoReady=env=>Boolean(env.DEMO_DB && reviewEmail(env) && String(env.REVIEW_LOGIN_CODE || '').length>=6);
const isReviewEmail=(env,email)=>demoReady(env) && email===reviewEmail(env);

async function reviewCodeMatches(env,code) {
  // Vergleich über Hashes, damit die Laufzeit nichts über den Code verrät.
  return await digest('review:'+code)===await digest('review:'+String(env.REVIEW_LOGIN_CODE).trim());
}

// Fotos der Demo landen unter einem eigenen Präfix im Bucket.
function demoBucket(bucket) {
  const key=name=>'demo/'+name;
  return bucket && {
    put:(name,...rest)=>bucket.put(key(name),...rest),
    get:(name,...rest)=>bucket.get(key(name),...rest),
    head:(name,...rest)=>bucket.head(key(name),...rest),
    delete:name=>bucket.delete(key(name))
  };
}
function demoEnv(env) {
  return {...env,DB:env.DEMO_DB,DEMO_DB:undefined,BUCKET:demoBucket(env.BUCKET),
    APNS_TEAM_ID:'',APNS_KEY_ID:'',APNS_PRIVATE_KEY:'',APNS_TOPIC:'',
    FUHRPARK_ADMIN_EMAIL:reviewEmail(env),REVIEW_DEMO:true};
}
// Gehört die App-Sitzung dieser Anfrage zur Demo? Dann läuft die ganze Anfrage gegen die Demo-Datenbank.
async function demoRequest(request,env) {
  if (!demoReady(env)) return false;
  const token=request.headers.get('X-Fuhrpark-Session') || '';
  if (!/^[a-f0-9]{64}$/.test(token)) return false;
  const row=await env.DEMO_DB.prepare('SELECT 1 AS ok FROM oauth_states WHERE id=? AND expires>?')
    .bind('device-session:'+await digest(token),Date.now()).first();
  return Boolean(row);
}

export {demoEnv,demoReady,demoRequest,isReviewEmail,reviewCodeMatches,reviewEmail};
