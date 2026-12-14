// Plattform mit mehreren Organisationen unter fuhrpark-planer.de.
//
//   fuhrpark-planer.de/               Startseite, Produktseiten, Rechtstexte (für alle gleich)
//   fuhrpark-planer.de/login          Kürzel eingeben → /<kürzel>/login
//   fuhrpark-planer.de/<kürzel>/…     Bereich einer Organisation (Login, Verwaltung, Formulare, API)
//   fuhrpark-planer.de/plattform      Dashboard für alle Organisationen (nur PLATFORM_ADMIN_EMAIL)
//   wuerzburg.fuhrpark-planer.de/…    alte Würzburger Adresse: API und App wie bisher, Seiten → /juhw/…
//   fuhrpark-planer.de/wue/…          früheres Kürzel von Würzburg: Seiten → /juhw/…, App und Abos direkt
//
// Das Verzeichnis der Organisationen liegt in der D1-Datenbank PLATFORM (plattform-migrations/).
// Würzburg und die Demo nutzen weiter ihre D1-Datenbanken (storage d1:DB, d1:DEMO_DB); neue
// Organisationen bekommen ein eigenes Durable Object (storage do, siehe org-db.mjs).
import {digest,headers,json,random} from './worker.mjs';
import {durableDatabase} from './org-db.mjs';
import {tenantFor,withTenant,wuerzburgAccount} from './tenant.mjs';
import {demoEnv} from './review-demo.mjs';
import {countAttempt,normalizedEmail} from './native-login.mjs';
import {readCookie} from './auth.mjs';
import {sendMail} from './mail.mjs';
import {escape} from './web-login.mjs';

const rootHost='fuhrpark-planer.de';
const legacyHost='wuerzburg.fuhrpark-planer.de';
const rootOrigin='https://'+rootHost;
const slugPattern=/^[a-z][a-z0-9]{1,11}$/;
// Würzburg (Johanniter-Unfall-Hilfe Würzburg); hängt an der D1 DB und lässt sich nicht sperren oder löschen.
const homeSlug='juhw';
// Frühere Kürzel → heutiges Kürzel. Gedruckte Karten, Kalender-Abos und ältere App-Sitzungen nutzen sie weiter.
// Umbenennen geht nur bei D1-Organisationen: Durable Objects und Fotos hängen am Kürzel.
const renamedOrgs={wue:homeSlug};
// Pfade der Startseite, die auch aus dem Bereich einer Organisation heraus auf die Hauptadresse zeigen.
const rootPaths=/^\/(?:$|#|\?|produkt\/|produktbilder\/|datenschutz|impressum|nutzungsbedingungen|support|logo\.png)/;
// Kürzel, die mit Pfaden der Plattform kollidieren würden.
const reserved=new Set(['plattform','produkt','produktbilder','login','los','api','ios','oauth','anfrage','status',
  'maengelmeldung','checkliste','verwaltung','materialverwaltung','datenschutz','impressum','nutzungsbedingungen','support',
  'kalender','admin','app','hilfe','www','anmelden','abmelden','static','assets',...Object.keys(renamedOrgs)]);
// Ziele, für die die Startseite erst nach dem Kürzel fragt.
const chooserTargets={login:'Anmelden',anfrage:'Fahrzeug anfragen',maengelmeldung:'Mangel melden',status:'Anfrage-Status',
  verwaltung:'Anmelden',materialverwaltung:'Anmelden'};

// ---------- Verzeichnis ----------
const cache=new Map();
const cacheTime=30000;
function forgetOrg(slug) {cache.delete(slug);}
async function findOrg(env,slug) {
  if (!slugPattern.test(slug) || reserved.has(slug)) return null;
  const hit=cache.get(slug);
  if (hit && hit.expires>Date.now()) return hit.org;
  const org=await env.PLATFORM.prepare('SELECT * FROM organizations WHERE slug=?').bind(slug).first();
  cache.set(slug,{org,expires:Date.now()+cacheTime});
  return org;
}
function orgDatabase(env,org) {
  if (org.storage==='d1:DB') return env.DB;
  if (org.storage==='d1:DEMO_DB') return env.DEMO_DB;
  return durableDatabase(env.ORG_DB.get(env.ORG_DB.idFromName(org.slug)));
}
// Fotos liegen im gemeinsamen Bucket unter einem Präfix je Organisation (Würzburg ohne Präfix).
function prefixedBucket(bucket,prefix) {
  if (!bucket || !prefix) return bucket;
  const key=name=>prefix+name;
  return {
    put:(name,...rest)=>bucket.put(key(name),...rest),
    get:(name,...rest)=>bucket.get(key(name),...rest),
    head:(name,...rest)=>bucket.head(key(name),...rest),
    delete:name=>bucket.delete(Array.isArray(name)?name.map(key):key(name)),
    list:(options={})=>bucket.list({...options,prefix:prefix+(options.prefix || '')})
  };
}
// Umgebung, in der die bestehende Fachlogik für eine Organisation läuft.
function orgEnv(env,org,codeLogin=true) {
  const base=rootOrigin+'/'+org.slug;
  if (org.storage==='d1:DEMO_DB') {
    return {...demoEnv(env),DEMO_DB:env.DEMO_DB,CODE_LOGIN:codeLogin,PUBLIC_ORIGIN:base,ORG:org};
  }
  return {...env,DB:orgDatabase(env,org),DEMO_DB:org.slug===homeSlug && !codeLogin?env.DEMO_DB:undefined,
    BUCKET:prefixedBucket(env.BUCKET,org.storage==='d1:DB'?'':'org/'+org.slug+'/'),
    FUHRPARK_ADMIN_EMAIL:org.storage==='d1:DB'?env.FUHRPARK_ADMIN_EMAIL:(org.admin_email || ''),
    CODE_LOGIN:codeLogin,PUBLIC_ORIGIN:base,ORG:org};
}
async function activeOrgs(env) {
  return (await env.PLATFORM.prepare("SELECT * FROM organizations WHERE status='aktiv' ORDER BY slug").all()).results;
}

// ---------- Antworten einer Organisation auf ihren Pfad umschreiben ----------
function scopedPath(value,slug) {
  const base='/'+slug;
  if (typeof value!=='string' || value[0]!=='/' || value[1]==='/' || value[1]==='\\') return value;
  if (value===base || value.startsWith(base+'/') || value.startsWith(base+'?') || value.startsWith(base+'#') || rootPaths.test(value)) return value;
  return base+value;
}
function scopedLocation(value,slug) {
  if (value.startsWith(rootOrigin+'/')) return rootOrigin+scopedPath(value.slice(rootOrigin.length),slug);
  return scopedPath(value,slug);
}
// Läuft vor allen anderen Skripten: Abrufe und nachträglich gesetzte Links bekommen das Kürzel.
function baseScript(slug) {
  return '<script>(()=>{const b='+JSON.stringify('/'+slug)+',r='+rootPaths.toString()+';'
    +'const fix=u=>typeof u==="string"&&u[0]==="/"&&u[1]!=="/"&&u!==b&&!u.startsWith(b+"/")&&!u.startsWith(b+"?")&&!r.test(u)?b+u:u;'
    +'const f=window.fetch.bind(window);window.fetch=(i,o)=>f(typeof i==="string"?fix(i):i,o);'
    +'const el=n=>{for(const a of ["href","src","action"]){const v=n.getAttribute&&n.getAttribute(a);if(v){const w=fix(v);if(w!==v)n.setAttribute(a,w)}}};'
    +'new MutationObserver(l=>{for(const m of l){if(m.type==="attributes")el(m.target);else for(const n of m.addedNodes)if(n.nodeType===1){el(n);n.querySelectorAll("[href],[src],[action]").forEach(el)}}})'
    +'.observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:["href","src","action"]});'
    +'window.fuhrparkBase=b;})()</script>';
}
async function scopeResponse(response,slug) {
  const result=new Headers(response.headers);
  const location=result.get('Location');
  if (location) result.set('Location',scopedLocation(location,slug));
  const cookies=typeof response.headers.getSetCookie==='function'?response.headers.getSetCookie():[];
  if (cookies.length) {
    result.delete('Set-Cookie');
    for (const cookie of cookies) result.append('Set-Cookie',cookie.replace(/;\s*Path=\/(?=;|$)/i,'; Path=/'+slug));
  }
  if (!(result.get('Content-Type') || '').startsWith('text/html')) {
    return new Response(response.body,{status:response.status,statusText:response.statusText,headers:result});
  }
  let html=await response.text();
  html=html.replace(/(\s(?:href|src|action)=)(["'])(\/[^"']*)\2/g,(all,attr,quote,value)=>attr+quote+scopedPath(value,slug)+quote);
  html=html.replace(/<head([^>]*)>/i,match=>match+baseScript(slug));
  // Gleiche Herkunft darf den Referer sehen, damit vergessene Pfade (siehe rootFallback) zurückfinden.
  result.set('Referrer-Policy','same-origin');
  result.delete('Content-Length');
  return new Response(html,{status:response.status,statusText:response.statusText,headers:result});
}
// Request ohne Kürzel im Pfad, damit die Fachlogik ihre gewohnten Pfade sieht.
function strippedRequest(request,url,slug) {
  const inner=new URL(url);
  inner.pathname=url.pathname.slice(slug.length+1) || '/';
  return new Request(inner,request);
}

// ---------- Seiten der Startseite ----------
function shell(title,body,status=200,extraHead='') {
  const page='<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+escape(title)+' · Fuhrpark</title>'
    +'<link rel="icon" href="/logo.png">'+extraHead+'</head><body class="login-page">'+body+'</body></html>';
  return new Response(page,{status,headers:{...headers,'Content-Type':'text/html; charset=utf-8'}});
}
function chooserPage(loginTemplate,target,message='',value='') {
  const label=chooserTargets[target] || 'Anmelden';
  const body='<h1>'+escape(label)+'</h1><p>Gib das Kürzel deiner Organisation ein. Du bekommst es von deiner Fuhrparkverwaltung.</p>'
    +(message?'<p class="form-error" role="alert">'+escape(message)+'</p>':'')
    +'<form class="login-form" method="get" action="/los"><input type="hidden" name="ziel" value="'+escape(target)+'">'
    +'<label>Kürzel der Organisation<input name="kuerzel" value="'+escape(value)+'" autocomplete="organization" autocapitalize="characters" spellcheck="false" maxlength="12" required autofocus></label>'
    +'<button class="button" type="submit">Weiter</button></form>';
  return new Response(loginTemplate.replace('<!-- zugang -->',body),{status:message?404:200,headers:{...headers,'Content-Type':'text/html; charset=utf-8'}});
}
function blockedPage(loginTemplate,title,text,status) {
  return new Response(loginTemplate.replace('<!-- zugang -->','<h1>'+escape(title)+'</h1><p>'+escape(text)+'</p><a class="button" href="/">Zur Startseite</a>'),
    {status,headers:{...headers,'Content-Type':'text/html; charset=utf-8'}});
}

// ---------- Plattform-Dashboard ----------
const platformCookie='fp_platform';
const platformHours=8;
// Betreiberadresse für das Dashboard; ohne eigenes Secret gilt die frühere Würzburger Startadresse.
const platformAdmin=env=>String(env.PLATFORM_ADMIN_EMAIL || env.FUHRPARK_ADMIN_EMAIL || '').trim().toLowerCase();
async function platformUser(request,env) {
  const token=readCookie(request,platformCookie);
  if (!/^[a-f0-9]{64}$/.test(token)) return '';
  const row=await env.PLATFORM.prepare('SELECT verifier FROM oauth_states WHERE id=? AND expires>?').bind('platform-session:'+await digest(token),Date.now()).first();
  return row && row.verifier===platformAdmin(env)?row.verifier:'';
}
// Absender für Codes der Plattform und neuer Organisationen: das hier verbundene Gmail-Konto.
// Solange keins verbunden ist, bekommt nur die Plattform-Adresse selbst ihren Code über Würzburg.
async function platformMail(env,to,subject,lines) {
  const own=await env.PLATFORM.prepare("SELECT 1 AS ok FROM settings WHERE name='mailTokens'").first();
  if (own) return withTenant({fixedAccount:null,calendarId:'primary'},()=>sendMail(env.PLATFORM,to,'',subject,lines));
  if (to!==platformAdmin(env)) throw Error('Kein Absender für Anmeldecodes verbunden.');
  return withTenant({},()=>sendMail(env.DB,to,'',subject,lines));
}
async function platformCode(request,env,ctx,email) {
  const now=Date.now(), db=env.PLATFORM;
  if (await countAttempt(db,'platform:'+email,now)>5) return json({error:'Zu viele Anmeldeversuche. Bitte später erneut versuchen.'},429);
  if (email===platformAdmin(env)) {
    const code=String(crypto.getRandomValues(new Uint32Array(1))[0]%1000000).padStart(6,'0');
    await db.prepare('INSERT INTO oauth_states VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET owner=excluded.owner,verifier=excluded.verifier,expires=excluded.expires')
      .bind('device-otp:'+await digest(email),JSON.stringify({hash:await digest(email+':'+code),attempts:0}),email,now+600000).run();
    const send=platformMail(env,email,'Fuhrpark-Plattform: Anmeldecode '+code,['Dein Anmeldecode für das Plattform-Dashboard:','',code,'','Der Code gilt 10 Minuten.'])
      .catch(()=>console.error('Plattform-Code konnte nicht versendet werden.'));
    if (ctx?.waitUntil) ctx.waitUntil(send); else await send;
  }
  return json({sent:true});
}
// Gleiche Regeln wie bei Organisationen: 10 Minuten, höchstens 5 Fehlversuche, nur einmal verwendbar.
async function checkPlatformCode(env,email,code) {
  const db=env.PLATFORM, id='device-otp:'+await digest(email), now=Date.now();
  if (email!==platformAdmin(env) || !/^\d{6}$/.test(code)) return {error:'Der Code stimmt nicht.',status:401};
  const row=await db.prepare('SELECT owner FROM oauth_states WHERE id=? AND verifier=? AND expires>?').bind(id,email,now).first();
  if (!row) return {error:'Der Code ist abgelaufen. Bitte einen neuen anfordern.',status:401};
  const stored=JSON.parse(row.owner);
  if (stored.hash!==await digest(email+':'+code)) {
    const attempts=(stored.attempts || 0)+1;
    if (attempts>=5) await db.prepare('DELETE FROM oauth_states WHERE id=?').bind(id).run();
    else await db.prepare('UPDATE oauth_states SET owner=? WHERE id=?').bind(JSON.stringify({...stored,attempts}),id).run();
    return {error:attempts>=5?'Zu viele falsche Eingaben. Bitte einen neuen Code anfordern.':'Der Code stimmt nicht.',status:401};
  }
  const claimed=await db.prepare('DELETE FROM oauth_states WHERE id=? AND owner=? RETURNING id').bind(id,row.owner).first();
  return claimed?{email}:{error:'Der Code wurde bereits verwendet.',status:401};
}
function validJsonPost(request,url) {
  return request.method==='POST' && request.headers.get('Origin')===url.origin && request.headers.get('Content-Type')?.startsWith('application/json');
}
async function orgStats(env,org) {
  try {
    const db=orgDatabase(env,org);
    const [users,vehicles,requests]=await Promise.all([
      db.prepare('SELECT count(*) AS n FROM users').first(),
      db.prepare('SELECT count(*) AS n FROM fleet_assets').first(),
      db.prepare('SELECT count(*) AS n FROM requests').first()]);
    return {users:users?.n ?? 0,vehicles:vehicles?.n ?? 0,requests:requests?.n ?? 0};
  } catch {
    return {users:null,vehicles:null,requests:null};
  }
}
async function deleteOrgPhotos(env,slug) {
  if (!env.BUCKET?.list) return;
  let cursor;
  do {
    const page=await env.BUCKET.list({prefix:'org/'+slug+'/',cursor});
    if (page.objects.length) await env.BUCKET.delete(page.objects.map(object=>object.key));
    cursor=page.truncated?page.cursor:undefined;
  } while (cursor);
}
const googleRedirect=rootOrigin+'/plattform/oauth/callback';
async function platformApi(request,url,env,ctx,platformPage) {
  const path=url.pathname, db=env.PLATFORM;
  if (path==='/plattform' || path==='/plattform/') return new Response(platformPage,{headers:{...headers,'Content-Type':'text/html; charset=utf-8'}});
  if (path==='/plattform/api/code' || path==='/plattform/api/verify') {
    if (!validJsonPost(request,url)) return json({error:'Seite bitte neu laden.'},403);
    const input=JSON.parse((await request.text()).slice(0,1000) || '{}');
    const email=normalizedEmail(input.email);
    if (!email) return json({error:'Bitte eine gültige E-Mail-Adresse eingeben.'},400);
    if (path==='/plattform/api/code') return platformCode(request,env,ctx,email);
    const result=await checkPlatformCode(env,email,String(input.code || '').replace(/\s/g,''));
    if (result.error) return json({error:result.error},result.status);
    const token=random()+random();
    await db.prepare('INSERT INTO oauth_states VALUES(?,?,?,?)').bind('platform-session:'+await digest(token),'platform',email,Date.now()+platformHours*3600000).run();
    return new Response(JSON.stringify({ok:true}),{headers:{...headers,'Content-Type':'application/json',
      'Set-Cookie':`${platformCookie}=${token}; Path=/plattform; Max-Age=${platformHours*3600}; HttpOnly; Secure; SameSite=Strict`}});
  }
  const admin=await platformUser(request,env);
  if (path==='/plattform/oauth/callback' && request.method==='GET') {
    if (!admin) return new Response(null,{status:302,headers:{...headers,Location:'/plattform'}});
    const state=url.searchParams.get('state') || '';
    const session=await db.prepare('DELETE FROM oauth_states WHERE id=? AND expires>? RETURNING verifier').bind('platform-google:'+state,Date.now()).first();
    if (!session || !url.searchParams.get('code')) return new Response('Google-Anmeldung abgelaufen. Bitte im Dashboard neu starten.',{status:400,headers});
    const client=JSON.parse((await db.prepare("SELECT value FROM settings WHERE name='client'").first()).value);
    const {exchange,google}=await import('./worker.mjs');
    const tokens=await exchange({...client,code:url.searchParams.get('code'),grant_type:'authorization_code',redirect_uri:googleRedirect,code_verifier:session.verifier});
    const profile=await google('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:'Bearer '+tokens.access_token}});
    if (!tokens.refresh_token || profile.email_verified!==true) return new Response('Google hat die Berechtigung nicht dauerhaft erteilt.',{status:400,headers});
    await db.batch([
      db.prepare("INSERT INTO settings(name,value) VALUES('mailTokens',?) ON CONFLICT(name) DO UPDATE SET value=excluded.value").bind(JSON.stringify({...tokens,expiresAt:Date.now()+tokens.expires_in*1000})),
      db.prepare("INSERT INTO settings(name,value) VALUES('googleAccount',?) ON CONFLICT(name) DO UPDATE SET value=excluded.value").bind(JSON.stringify(profile.email.toLowerCase()))
    ]);
    return new Response(null,{status:303,headers:{...headers,Location:'/plattform#absender'}});
  }
  if (!path.startsWith('/plattform/api/')) return json({error:'Nicht gefunden.'},404);
  if (!admin) return json({error:'Bitte anmelden.',login:true},401);
  if (request.method==='GET' && path==='/plattform/api/overview') {
    const orgs=(await db.prepare('SELECT * FROM organizations ORDER BY created_at').all()).results;
    const stats=await Promise.all(orgs.map(org=>orgStats(env,org)));
    const account=await db.prepare("SELECT value FROM settings WHERE name='googleAccount'").first();
    const connected=await db.prepare("SELECT 1 AS ok FROM settings WHERE name='mailTokens'").first();
    const client=await db.prepare("SELECT value FROM settings WHERE name='client'").first();
    const source=await db.prepare("SELECT value FROM settings WHERE name='clientSource'").first();
    const clientId=client?JSON.parse(client.value).client_id:'';
    return json({admin,origin:rootOrigin,redirect:googleRedirect,
      sender:{connected:Boolean(connected),account:account?JSON.parse(account.value):'',
        client:clientId?(source?JSON.parse(source.value):'wuerzburg'):'',clientId:clientId?clientId.slice(0,12)+'…':''},
      organizations:orgs.map((org,index)=>({slug:org.slug,name:org.name,status:org.status,storage:org.storage,
        adminEmail:org.admin_email || '',createdAt:org.created_at,...stats[index]}))});
  }
  if (!validJsonPost(request,url)) return json({error:'Seite bitte neu laden.'},403);
  const input=JSON.parse((await request.text()).slice(0,4000) || '{}');
  if (path==='/plattform/api/logout') {
    await db.prepare('DELETE FROM oauth_states WHERE id=?').bind('platform-session:'+await digest(readCookie(request,platformCookie))).run();
    return new Response('{}',{headers:{...headers,'Content-Type':'application/json','Set-Cookie':`${platformCookie}=; Path=/plattform; Max-Age=0; HttpOnly; Secure; SameSite=Strict`}});
  }
  // Eigener Google-Webclient für den Plattform-Absender (JSON-Datei aus der Google Cloud Console).
  if (path==='/plattform/api/client') {
    const client=input.web;
    if (!client?.client_id?.endsWith('.apps.googleusercontent.com') || !client.client_secret || !client.redirect_uris?.includes(googleRedirect))
      return json({error:'Bitte die JSON-Datei eines Google-Webclients mit der Weiterleitungs-URI '+googleRedirect+' hochladen.'},400);
    // Ein neuer Client braucht eine neue Verbindung; die alte gehört zum vorherigen Client.
    await db.batch([
      db.prepare("INSERT INTO settings(name,value) VALUES('client',?) ON CONFLICT(name) DO UPDATE SET value=excluded.value").bind(JSON.stringify({client_id:client.client_id,client_secret:client.client_secret})),
      db.prepare("INSERT INTO settings(name,value) VALUES('clientSource',?) ON CONFLICT(name) DO UPDATE SET value=excluded.value").bind(JSON.stringify('eigen')),
      db.prepare("DELETE FROM settings WHERE name IN ('mailTokens','googleAccount')")
    ]);
    return json({ok:true});
  }
  if (path==='/plattform/api/google') {
    let client=await db.prepare("SELECT value FROM settings WHERE name='client'").first();
    if (!client) {
      // Der Google-Client aus Würzburg wird übernommen; er braucht zusätzlich die Weiterleitungs-URI der Plattform.
      const wue=await env.DB.prepare("SELECT value FROM settings WHERE name='client'").first();
      if (!wue) return json({error:'Kein Google-Client vorhanden. Bitte zuerst in der Würzburger Verwaltung einen Google-Webclient importieren.'},400);
      await db.prepare("INSERT INTO settings(name,value) VALUES('client',?)").bind(wue.value).run();
      client=wue;
    }
    const credentials=JSON.parse(client.value);
    const state=random(), verifier=random()+random();
    const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier)));
    const challenge=btoa(String.fromCharCode(...hash)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
    await db.batch([db.prepare('DELETE FROM oauth_states WHERE expires<=?').bind(Date.now()),
      db.prepare('INSERT INTO oauth_states VALUES(?,?,?,?)').bind('platform-google:'+state,'platform',verifier,Date.now()+600000)]);
    return json({url:'https://accounts.google.com/o/oauth2/v2/auth?'+new URLSearchParams({client_id:credentials.client_id,redirect_uri:googleRedirect,
      response_type:'code',scope:'openid email https://www.googleapis.com/auth/gmail.send',access_type:'offline',prompt:'consent',state,
      code_challenge:challenge,code_challenge_method:'S256'})});
  }
  const slug=String(input.slug || '').trim().toLowerCase();
  if (path==='/plattform/api/create') {
    const name=String(input.name || '').trim().slice(0,80);
    const email=normalizedEmail(input.adminEmail);
    if (!name) return json({error:'Bitte einen Namen eingeben.'},400);
    if (!slugPattern.test(slug)) return json({error:'Das Kürzel besteht aus 2 bis 12 Buchstaben oder Ziffern und beginnt mit einem Buchstaben.'},400);
    if (reserved.has(slug)) return json({error:'Dieses Kürzel ist für die Plattform reserviert.'},400);
    if (!email) return json({error:'Bitte die E-Mail-Adresse der ersten Verwaltung eingeben.'},400);
    const created=await db.prepare("INSERT INTO organizations(slug,name,storage,admin_email,status,created_at) VALUES(?,?,'do',?,'aktiv',?) ON CONFLICT(slug) DO NOTHING")
      .bind(slug,name,email,Date.now()).run();
    if (!created.meta.changes) return json({error:'Dieses Kürzel ist bereits vergeben.'},409);
    forgetOrg(slug);
    // Legt die Datenbank an (Migrationen laufen beim ersten Zugriff) und trägt die erste Verwaltung ein.
    const org=await findOrg(env,slug);
    await orgDatabase(env,org).prepare(`INSERT INTO users(email,name,roles) VALUES(?,'','["admin"]') ON CONFLICT(email) DO UPDATE SET roles='["admin"]'`).bind(email).run();
    return json({ok:true});
  }
  const org=slugPattern.test(slug)?await db.prepare('SELECT * FROM organizations WHERE slug=?').bind(slug).first():null;
  if (!org) return json({error:'Organisation nicht gefunden.'},404);
  if (path==='/plattform/api/update') {
    const name=String(input.name ?? org.name).trim().slice(0,80);
    const status=input.status==='gesperrt'?'gesperrt':input.status==='aktiv'?'aktiv':org.status;
    const email=input.adminEmail===undefined?org.admin_email:normalizedEmail(input.adminEmail);
    if (!name) return json({error:'Bitte einen Namen eingeben.'},400);
    if (org.storage==='do' && !email) return json({error:'Bitte eine gültige E-Mail-Adresse eingeben.'},400);
    if (org.slug===homeSlug && status==='gesperrt') return json({error:'Würzburg lässt sich nicht sperren.'},400);
    await db.prepare('UPDATE organizations SET name=?,status=?,admin_email=? WHERE slug=?').bind(name,status,org.storage==='do'?email:org.admin_email,slug).run();
    if (org.storage==='do' && email && email!==org.admin_email) {
      await orgDatabase(env,org).prepare(`INSERT INTO users(email,name,roles) VALUES(?,'','["admin"]') ON CONFLICT(email) DO UPDATE SET roles=CASE WHEN roles LIKE '%"admin"%' THEN roles ELSE json_insert(roles,'$[#]','admin') END`).bind(email).run();
    }
    forgetOrg(slug);
    return json({ok:true});
  }
  if (path==='/plattform/api/delete') {
    if (org.storage!=='do') return json({error:'Würzburg und die Demo lassen sich hier nicht löschen.'},400);
    if (String(input.confirm || '').trim().toLowerCase()!==slug) return json({error:'Zur Bestätigung bitte das Kürzel eintippen.'},400);
    await orgDatabase(env,org).destroy();
    await deleteOrgPhotos(env,slug);
    await db.prepare('DELETE FROM organizations WHERE slug=?').bind(slug).run();
    forgetOrg(slug);
    return json({ok:true});
  }
  return json({error:'Nicht gefunden.'},404);
}

// ---------- Verteiler ----------
// handle(request,env,ctx) ist die bisherige Fachlogik (Würzburg-Instanz). pages enthält die
// Vorlagen für Anmeldeseite und Dashboard.
async function route(request,env,ctx,handle,pages) {
  const url=new URL(request.url);
  const host=url.hostname;
  if (host==='www.'+rootHost) return Response.redirect(rootOrigin+url.pathname+url.search,301);
  const platformReady=Boolean(env.PLATFORM);
  if (host===legacyHost) {
    const path=url.pathname;
    const keep=path.startsWith('/api/') || path.startsWith('/ios/') || path==='/oauth/callback' || path.startsWith('/kalender/abo/')
      || path==='/anmelden' || path==='/abmelden' || request.method!=='GET';
    if (!keep && platformReady) {
      if (path==='/' ) return Response.redirect(rootOrigin+'/'+url.search,302);
      if (rootPaths.test(path)) return Response.redirect(rootOrigin+path+url.search,301);
      return Response.redirect(rootOrigin+'/'+homeSlug+path+url.search,301);
    }
    // App-Versionen bis Build 4 und gedruckte Kalender-Abos sprechen weiter die alte Adresse an.
    if (!platformReady) return handle(request,env,ctx);
    const org=await findOrg(env,homeSlug);
    return withTenant(tenantFor(org,'https://'+legacyHost),()=>handle(request,orgEnv(env,org,false),ctx));
  }
  if (host!==rootHost || !platformReady) return handle(request,env,ctx);
  const path=url.pathname;
  if (rootPaths.test(path)) return withTenant({},()=>handle(request,{...env,CODE_LOGIN:true},ctx));
  if (path==='/plattform' || path.startsWith('/plattform/')) return platformApi(request,url,env,ctx,pages.platform);
  const target=path.replace(/^\/|\/$/g,'');
  if ((target==='maengelmeldung' || target==='checkliste') && url.searchParams.get('fahrzeug')) {
    // Meldekarten ohne Kürzel (Druckfehler bis Dezember 2026): Organisation über das Fahrzeug finden.
    const org=await orgOfVehicle(env,url.searchParams.get('fahrzeug'));
    if (org) return Response.redirect(rootOrigin+'/'+org.slug+'/'+target+url.search,302);
  }
  if (Object.hasOwn(chooserTargets,target)) return chooserPage(pages.login,target);
  if (path==='/los') {
    const slug=String(url.searchParams.get('kuerzel') || '').trim().toLowerCase();
    const goal=Object.hasOwn(chooserTargets,url.searchParams.get('ziel'))?url.searchParams.get('ziel'):'login';
    const org=await findOrg(env,slug);
    if (!org) return chooserPage(pages.login,goal,'Zu diesem Kürzel gibt es keine Organisation.',slug.toUpperCase());
    return Response.redirect(rootOrigin+'/'+org.slug+'/'+goal,302);
  }
  const match=/^\/([a-z][a-z0-9]{1,11})(\/.*)?$/.exec(path);
  // Die App fragt direkt /<kürzel>/ios/… und /<kürzel>/api/… ab und braucht eine lesbare Fehlermeldung.
  const appCall=/^\/[a-z0-9]+\/(?:api|ios)\//.test(path);
  if (match && Object.hasOwn(renamedOrgs,match[1])) {
    const rest=match[2] || '/', moved=rootOrigin+'/'+renamedOrgs[match[1]]+rest+url.search;
    // Seiten ziehen sichtbar um; App, Formular-Absendungen und Kalender-Abos laufen ohne Umleitung weiter.
    if (request.method==='GET' && !appCall && !rest.startsWith('/kalender/')) return Response.redirect(moved,301);
    return route(new Request(moved,request),env,ctx,handle,pages);
  }
  const org=match?await findOrg(env,match[1]):null;
  if (!org && appCall) return json({error:'Zu diesem Kürzel gibt es keine Organisation.'},404);
  if (!org) return rootFallback(request,url,env,pages);
  if (org.status!=='aktiv' && appCall) return json({error:'Diese Organisation ist derzeit gesperrt.'},403);
  if (org.status!=='aktiv') return blockedPage(pages.login,'Organisation gesperrt','Diese Organisation ist derzeit gesperrt. Bitte wende dich an deine Fuhrparkverwaltung.',403);
  if (!match[2] || match[2]==='/') return Response.redirect(rootOrigin+'/'+org.slug+'/login',302);
  const scoped=withTenant(tenantFor(org,rootOrigin+'/'+org.slug),()=>handle(strippedRequest(request,url,org.slug),orgEnv(env,org),ctx));
  return scopeResponse(await scoped,org.slug);
}
// Pfade ohne Kürzel, die aus einer Seite der Organisation kommen (z. B. ein Bild, dessen Adresse vor
// dem Umschreiben geladen wurde), finden über den Referer zurück.
async function orgOfVehicle(env,id) {
  // Ältere Würzburger Fahrzeuge heißen wie ihr Funkrufname („AK Wü 41/72/1“); die ID wird nur gebunden.
  if (!id || id.length>100) return null;
  for (const org of await activeOrgs(env)) {
    const db=orgDatabase(env,org);
    if (db && await db.prepare('SELECT 1 FROM fleet_assets WHERE id=?').bind(id).first().catch(()=>null)) return org;
  }
  return null;
}
async function rootFallback(request,url,env,pages) {
  const referer=request.headers.get('Referer') || '';
  const from=referer.startsWith(rootOrigin+'/')?/^\/([a-z][a-z0-9]{1,11})\//.exec(new URL(referer).pathname):null;
  const org=from?await findOrg(env,from[1]):null;
  if (org) return new Response(null,{status:307,headers:{...headers,Location:'/'+org.slug+url.pathname+url.search}});
  return blockedPage(pages.login,'Seite nicht gefunden','Diese Adresse gibt es nicht. Über die Startseite kommst du zu deiner Organisation.',404);
}

async function scheduledAll(env,run) {
  if (!env.PLATFORM) return run(env);
  for (const org of await activeOrgs(env)) {
    await withTenant(tenantFor(org,rootOrigin+'/'+org.slug),()=>run(orgEnv(env,org))).catch(()=>console.error('Zeitplan fehlgeschlagen: '+org.slug));
  }
}

export {homeSlug,renamedOrgs,route,scheduledAll,orgEnv,orgDatabase,findOrg,scopeResponse,scopedPath,prefixedBucket,rootPaths,slugPattern,reserved,wuerzburgAccount,shell};
