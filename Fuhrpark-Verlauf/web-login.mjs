// Browser-Anmeldung der Organisationen unter fuhrpark-planer.de/<kürzel>: E-Mail-Adresse eingeben,
// sechsstelligen Code aus der Mail eintragen, fertig. Dieselben Regeln wie in der App (native-login.mjs):
// Codes gelten 10 Minuten, nur einmal und nur für freigeschaltete Adressen. Die Sitzung ist ein
// HttpOnly-Cookie, dessen Pfad der Verteiler auf /<kürzel> begrenzt.
import {digest,headers,random} from './worker.mjs';
import {consumeCode,issueCode,normalizedEmail} from './native-login.mjs';
import {readCookie,safeReturn,sessionCookie,sessionHours} from './auth.mjs';
import {tenant} from './tenant.mjs';

const escape=value=>String(value ?? '').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);

function organisationLine(rootOrigin) {
  const {slug,name}=tenant();
  if (!slug) return '';
  return '<p class="hint">Organisation <strong>'+escape(name)+'</strong> ('+escape(slug.toUpperCase())+') · <a href="'+escape(rootOrigin)+'/login">Andere Organisation</a></p>';
}
function emailForm(rootOrigin,returnTo,email='',message='') {
  return '<h1>Anmelden</h1>'+organisationLine(rootOrigin)
    +'<p>Du bekommst einen Anmeldecode an deine freigeschaltete E-Mail-Adresse.</p>'
    +(message?'<p class="form-error" role="alert">'+escape(message)+'</p>':'')
    +'<form class="login-form" method="post" action="/login/code">'
    +'<input type="hidden" name="return_to" value="'+escape(returnTo)+'">'
    +'<label>E-Mail-Adresse<input type="email" name="email" value="'+escape(email)+'" autocomplete="email" required autofocus></label>'
    +'<button class="button" type="submit">Code anfordern</button></form>';
}
function codeForm(rootOrigin,returnTo,email,message='') {
  return '<h1>Code eingeben</h1>'+organisationLine(rootOrigin)
    +'<p>Wenn <strong>'+escape(email)+'</strong> freigeschaltet ist, kommt der Code gleich per E-Mail. Er gilt 10 Minuten.</p>'
    +(message?'<p class="form-error" role="alert">'+escape(message)+'</p>':'')
    +'<form class="login-form" method="post" action="/login/verify">'
    +'<input type="hidden" name="return_to" value="'+escape(returnTo)+'">'
    +'<input type="hidden" name="email" value="'+escape(email)+'">'
    +'<label>Anmeldecode<input name="code" inputmode="numeric" pattern="[0-9 ]{6,7}" maxlength="7" autocomplete="one-time-code" required autofocus></label>'
    +'<button class="button" type="submit">Anmelden</button></form>'
    +'<p class="hint"><a href="/login?return_to='+encodeURIComponent(returnTo)+'">Andere Adresse oder neuen Code anfordern</a></p>';
}
async function formInput(request) {
  if (!request.headers.get('Content-Type')?.startsWith('application/x-www-form-urlencoded')) return null;
  const raw=await request.text();
  return raw.length>2000?null:new URLSearchParams(raw);
}
// Liefert eine Antwort für /login/code, /login/verify und /abmelden oder null für andere Pfade.
// render(html,status) setzt das Formular in die Anmeldeseite ein.
async function webLogin(request,url,env,ctx,render) {
  const path=url.pathname, db=env.DB;
  if (path==='/abmelden' && request.method==='GET') {
    const token=readCookie(request,sessionCookie);
    if (/^[a-f0-9]{64}$/.test(token)) await db.prepare('DELETE FROM oauth_states WHERE id=?').bind('web-session:'+await digest(token)).run();
    return new Response(null,{status:302,headers:{...headers,Location:'/login',
      'Set-Cookie':`${sessionCookie}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`}});
  }
  if (path!=='/login/code' && path!=='/login/verify') return null;
  if (request.method!=='POST') return new Response(null,{status:302,headers:{...headers,Location:'/login'}});
  if (request.headers.get('Origin')!==url.origin) return render(emailForm(url.origin,'/login','','Bitte die Seite neu laden.'),403);
  const input=await formInput(request);
  const returnTo=safeReturn(input?.get('return_to'));
  const email=normalizedEmail(input?.get('email'));
  if (path==='/login/code') {
    if (!email) return render(emailForm(url.origin,returnTo,input?.get('email') || '','Bitte eine gültige E-Mail-Adresse eingeben.'),400);
    const limited=await issueCode(request,db,env,ctx,email);
    if (limited) return render(emailForm(url.origin,returnTo,email,'Zu viele Anmeldeversuche. Bitte warte etwas und versuche es dann erneut.'),429);
    return render(codeForm(url.origin,returnTo,email));
  }
  const code=String(input?.get('code') || '').replace(/\s/g,'');
  const result=await consumeCode(db,env,email,code);
  if (result.error) {
    // Abgelaufene oder verbrauchte Codes führen zurück zur Adresseingabe.
    const restart=/abgelaufen|neuen Code|bereits verwendet|nicht freigeschaltet/.test(result.error);
    return render(restart?emailForm(url.origin,returnTo,email,result.error):codeForm(url.origin,returnTo,email,result.error),result.status);
  }
  const token=random()+random(), now=Date.now();
  const target=result.review && env.DEMO_DB?env.DEMO_DB:db;
  await target.batch([
    target.prepare("DELETE FROM oauth_states WHERE id LIKE 'web-session:%' AND expires<=?").bind(now),
    target.prepare('INSERT INTO oauth_states VALUES(?,?,?,?)').bind('web-session:'+await digest(token),'email:'+email,email,now+sessionHours*3600000)
  ]);
  return new Response(null,{status:303,headers:{...headers,Location:returnTo,
    'Set-Cookie':`${sessionCookie}=${token}; Path=/; Max-Age=${sessionHours*3600}; HttpOnly; Secure; SameSite=Lax`}});
}

export {webLogin,emailForm,escape};
