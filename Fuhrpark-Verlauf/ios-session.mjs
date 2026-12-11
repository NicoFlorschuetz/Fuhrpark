import {digest,headers,json,random,setting} from './worker.mjs';
import {signInUrl} from './auth.mjs';
// Device credentials and one-time codes use separate key namespaces in the expiring state store.
const deviceHex=/^[a-f0-9]{64}$/;
async function deviceLogin(request,url,db,admin,user,adminEmail,email,env) {
  const challenge=url.searchParams.get('challenge'), state=url.searchParams.get('state');
  if (!deviceHex.test(challenge || '') || !deviceHex.test(state || '')) return json({error:'Ungültige Anmeldung.'},400);
  if (!user && request.method==='GET') return Response.redirect(url.origin+signInUrl(env,url.pathname+url.search),302);
  if (!admin && (!email || email!==await setting(db,'materialManagerEmail'))) return json({error:'Dieses Konto hat keinen Verwaltungszugang.'},403);
  if (request.method==='GET') {
    // Keep Origin on the same-origin form POST; no-referrer can turn it into null.
    return new Response('<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Fuhrpark anmelden</title><style>body{font:18px system-ui;color:#183748;max-width:28rem;margin:12vh auto;padding:1rem}button{background:#183748;color:white;border:0;border-radius:.7rem;padding:.9rem;font:inherit}</style><h1>Fuhrpark Würzburg</h1><p>Dieses iPhone für 30 Tage mit deinem Verwaltungskonto verbinden?</p><form method="post"><button>App verbinden</button></form></html>',{headers:{...headers,'Referrer-Policy':'same-origin','Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" }});
  }
  if (request.method!=='POST' || request.headers.get('Origin')!==url.origin) return json({error:'Anmeldung erneut öffnen.'},403);
  const code=random()+random();
  await db.batch([db.prepare('DELETE FROM oauth_states WHERE expires<=?').bind(Date.now()),db.prepare('INSERT INTO oauth_states VALUES(?,?,?,?)').bind('device-code:'+await digest(code),JSON.stringify([user,email || adminEmail]),challenge,Date.now()+120000)]);
  return new Response(null,{status:303,headers:{...headers,Location:'juhfuhrpark://login?code='+code+'&state='+state}});
}
async function deviceExchange(request,db,adminEmail) {
  if (request.method!=='POST' || !request.headers.get('Content-Type')?.startsWith('application/json')) return json({error:'Ungültige Anmeldung.'},400);
  const raw=await request.text();
  if(raw.length>512) return json({error:'Ungültige Anmeldung.'},400);
  const {code,verifier}=JSON.parse(raw);
  if(!deviceHex.test(code || '') || !deviceHex.test(verifier || '')) return json({error:'Ungültige Anmeldung.'},400);
  const row=await db.prepare('DELETE FROM oauth_states WHERE id=? AND verifier=? AND expires>? RETURNING owner')
    .bind('device-code:'+await digest(code),await digest(verifier),Date.now()).first();
  if(!row) return json({error:'Anmeldung abgelaufen.'},401);
  const [user,email]=JSON.parse(row.owner);
  if(!email || (email!==adminEmail && email!==await setting(db,'materialManagerEmail'))) return json({error:'Verwaltungszugang entzogen.'},403);
  const token=random()+random();
  await db.prepare('INSERT INTO oauth_states VALUES(?,?,?,?)').bind('device-session:'+await digest(token),user,email,Date.now()+30*86400000).run();
  return json({token});
}
export {deviceHex,deviceLogin,deviceExchange};
