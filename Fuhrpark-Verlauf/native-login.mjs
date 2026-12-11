// Anmeldung der iOS-App ohne Browser: Die App schickt eine E-Mail-Adresse, der Server mailt einen
// sechsstelligen Code an freigeschaltete Adressen, und die App tauscht den Code gegen eine Gerätesitzung.
// Die Antwort auf die Code-Anforderung ist immer gleich, damit sich nicht ausprobieren lässt,
// welche Adressen freigeschaltet sind.
import {digest,json,random,setting} from './worker.mjs';
import {tenant,withTenant} from './tenant.mjs';
import {rolesFor} from './users.mjs';
import {sendMail} from './mail.mjs';
import {clientAddress} from './rate-limit.mjs';
import {isReviewEmail,reviewCodeMatches} from './review-demo.mjs';

const minute=60000, hour=60*minute;
const codeLifetime=10*minute;
const maxAttempts=5;
const sessionDays=30;
// Höchstzahl an Code-Anforderungen je Stunde: je Adresse und je Absender-IP.
const perAddress=5, perClient=20;
const emailPattern=/^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;

async function readJson(request) {
  if (request.method!=='POST' || !request.headers.get('Content-Type')?.startsWith('application/json')) return null;
  const raw=await request.text();
  if (raw.length>512) return null;
  try { return JSON.parse(raw); } catch { return null; }
}
function normalizedEmail(value) {
  const email=String(value || '').trim().toLowerCase();
  return email.length<=254 && emailPattern.test(email) ? email : '';
}
async function allowedEmail(db,env,email) {
  return Boolean(email) && (await rolesFor(db,env,email)).size>0;
}
function sixDigits() {
  // Verwirft Werte oberhalb des letzten vollen Millionenblocks, damit alle Codes gleich wahrscheinlich sind.
  const limit=Math.floor(0x100000000/1000000)*1000000;
  const value=new Uint32Array(1);
  do crypto.getRandomValues(value); while (value[0]>=limit);
  return String(value[0]%1000000).padStart(6,'0');
}
async function countAttempt(db,key,now) {
  const window=Math.floor(now/hour);
  const bucket=await digest('ios-code:'+key+':'+window);
  const [,counted]=await db.batch([
    db.prepare('DELETE FROM rate_limits WHERE expires<?').bind(now),
    db.prepare('INSERT INTO rate_limits(bucket,count,expires) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=count+1 RETURNING count')
      .bind(bucket,(window+2)*hour)
  ]);
  return counted.results[0].count;
}
function tooMany() {
  return json({error:'Zu viele Anmeldeversuche. Bitte warte etwas und versuche es dann erneut.'},429);
}
const codeId=async email=>'device-otp:'+await digest(email);

// Anmeldecodes gehen über das Gmail-Konto der Organisation. Hat sie noch keins verbunden, verschickt
// das Absenderkonto der Plattform den Code.
async function sendLoginMail(db,env,email,subject,lines) {
  if (!env.PLATFORM || await setting(db,'mailTokens')) return sendMail(db,email,'',subject,lines);
  return withTenant({...tenant(),fixedAccount:null,calendarId:'primary'},()=>sendMail(env.PLATFORM,email,'',subject,lines));
}
// Prüft die Grenzen und verschickt bei freigeschalteter Adresse einen Code. Liefert eine Fehlerantwort oder null.
async function issueCode(request,db,env,ctx,email,now=Date.now()) {
  if (await countAttempt(db,'client:'+(clientAddress(request) || 'shared'),now)>perClient) return tooMany();
  if (await countAttempt(db,'email:'+email,now)>perAddress) return tooMany();
  // Der Prüfzugang hat einen festen Code; es wird nichts verschickt.
  if (isReviewEmail(env,email)) return null;
  if (await allowedEmail(db,env,email)) {
    const code=sixDigits();
    await db.batch([
      db.prepare('DELETE FROM oauth_states WHERE id LIKE ? AND expires<=?').bind('device-otp:%',now),
      db.prepare('INSERT INTO oauth_states VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET owner=excluded.owner,verifier=excluded.verifier,expires=excluded.expires')
        .bind(await codeId(email),JSON.stringify({hash:await digest(email+':'+code),attempts:0}),email,now+codeLifetime)
    ]);
    // Versand im Hintergrund, damit die Antwortzeit nicht verrät, ob die Adresse freigeschaltet ist.
    const name=tenant().name;
    const send=sendLoginMail(db,env,email,'Dein Fuhrpark-Anmeldecode: '+code,[
      'Dein Anmeldecode für Fuhrpark'+(name?' · '+name:'')+':','',code,'',
      'Der Code gilt 10 Minuten und nur für eine Anmeldung.',
      'Wenn du dich nicht angemeldet hast, kannst du diese E-Mail ignorieren.'
    ]).catch(()=>console.error('Anmeldecode konnte nicht versendet werden.'));
    if (ctx?.waitUntil) ctx.waitUntil(send); else await send;
  }
  return null;
}
async function requestCode(request,db,env,ctx,now=Date.now()) {
  const input=await readJson(request);
  const email=normalizedEmail(input?.email);
  if (!email) return json({error:'Bitte eine gültige E-Mail-Adresse eingeben.'},400);
  return await issueCode(request,db,env,ctx,email,now) || json({sent:true});
}

// Prüft einen Code. Liefert {email} oder {error,status}; der Prüfzugang liefert zusätzlich review:true.
async function consumeCode(db,env,email,code,now=Date.now()) {
  const fail=(error,status=401)=>({error,status});
  if (!email || !/^\d{6}$/.test(code)) return fail('Bitte den sechsstelligen Code eingeben.',400);
  if (isReviewEmail(env,email)) {
    if (await countAttempt(db,'review:'+email,now)>30) return fail('Zu viele Anmeldeversuche. Bitte warte etwas und versuche es dann erneut.',429);
    if (!await reviewCodeMatches(env,code)) return fail('Der Code stimmt nicht.');
    return {email,review:true};
  }
  const id=await codeId(email);
  const row=await db.prepare('SELECT owner FROM oauth_states WHERE id=? AND verifier=? AND expires>?').bind(id,email,now).first();
  if (!row) return fail('Der Code ist abgelaufen. Bitte einen neuen anfordern.');
  const stored=JSON.parse(row.owner);
  if (stored.hash!==await digest(email+':'+code)) {
    const attempts=(stored.attempts || 0)+1;
    if (attempts>=maxAttempts) {
      await db.prepare('DELETE FROM oauth_states WHERE id=?').bind(id).run();
      return fail('Zu viele falsche Eingaben. Bitte einen neuen Code anfordern.');
    }
    await db.prepare('UPDATE oauth_states SET owner=? WHERE id=?').bind(JSON.stringify({...stored,attempts}),id).run();
    return fail('Der Code stimmt nicht.');
  }
  // Einmal verwendbar: Nur wer die Zeile tatsächlich löscht, erhält die Sitzung.
  const claimed=await db.prepare('DELETE FROM oauth_states WHERE id=? AND owner=? RETURNING id').bind(id,row.owner).first();
  if (!claimed) return fail('Der Code wurde bereits verwendet.');
  if (!await allowedEmail(db,env,email)) return fail('Für diese Adresse ist kein Verwaltungszugang freigeschaltet.',403);
  return {email};
}
async function verifyCode(request,db,env,now=Date.now()) {
  const input=await readJson(request);
  const email=normalizedEmail(input?.email);
  const code=String(input?.code || '').replace(/\s/g,'');
  const result=await consumeCode(db,env,email,code,now);
  if (result.error) return json({error:result.error},result.status);
  const token=random()+random();
  // Der Prüfzugang arbeitet in der Demo-Datenbank.
  const target=result.review?env.DEMO_DB:db;
  await target.prepare('INSERT INTO oauth_states VALUES(?,?,?,?)')
    .bind('device-session:'+await digest(token),'email:'+email,email,now+sessionDays*86400000).run();
  return json({token});
}
export {issueCode,consumeCode,normalizedEmail,countAttempt,requestCode,verifyCode,sixDigits,codeLifetime,maxAttempts,perAddress,perClient};
