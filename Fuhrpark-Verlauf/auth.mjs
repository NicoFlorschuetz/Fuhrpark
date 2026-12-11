// Anmeldung: Entweder über ChatGPT Sites (Header oai-authenticated-*) oder über Cloudflare Access.
// Cloudflare Access schützt nur den Pfad /anmelden. Dort prüft die App das signierte Access-JWT
// und legt eine eigene Sitzung (Cookie) an, die für alle übrigen Pfade gilt.
import {digest,random} from './worker.mjs';

const sessionCookie='fp_session';
const sessionHours=12;
const certCache=new Map();

function accessMode(env) {
  return Boolean(env?.ACCESS_TEAM_DOMAIN && env?.ACCESS_AUD) && !env?.CODE_LOGIN;
}
// Anmeldung per E-Mail-Code im Browser (Organisationen unter fuhrpark-planer.de/<kürzel>).
function codeMode(env) {
  return Boolean(env?.CODE_LOGIN);
}
function teamOrigin(env) {
  return 'https://'+String(env.ACCESS_TEAM_DOMAIN).replace(/^https?:\/\//,'').replace(/\/+$/,'');
}
function readCookie(request,name) {
  for (const part of (request.headers.get('Cookie') || '').split(';')) {
    const index=part.indexOf('=');
    if (index>0 && part.slice(0,index).trim()===name) return part.slice(index+1).trim();
  }
  return '';
}
function base64UrlBytes(text) {
  const padded=text.replace(/-/g,'+').replace(/_/g,'/')+'==='.slice((text.length+3)%4);
  return Uint8Array.from(atob(padded),char=>char.charCodeAt(0));
}
function base64UrlJson(text) {
  return JSON.parse(new TextDecoder().decode(base64UrlBytes(text)));
}
async function accessKeys(env,refresh=false) {
  const origin=teamOrigin(env);
  const cached=certCache.get(origin);
  if (cached && !refresh && cached.expires>Date.now()) return cached.keys;
  const response=await fetch(origin+'/cdn-cgi/access/certs');
  if (!response.ok) throw Error('Access-Schlüssel nicht abrufbar');
  const {keys}=await response.json();
  certCache.set(origin,{keys:keys || [],expires:Date.now()+3600000});
  return keys || [];
}
async function verifyAccessToken(token,env) {
  const parts=String(token || '').split('.');
  if (parts.length!==3) return null;
  let header,payload;
  try {
    header=base64UrlJson(parts[0]);
    payload=base64UrlJson(parts[1]);
  } catch {
    return null;
  }
  if (header.alg!=='RS256' || !header.kid) return null;
  let jwk=(await accessKeys(env)).find(key=>key.kid===header.kid);
  if (!jwk) jwk=(await accessKeys(env,true)).find(key=>key.kid===header.kid);
  if (!jwk) return null;
  const key=await crypto.subtle.importKey('jwk',jwk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
  const valid=await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,base64UrlBytes(parts[2]),new TextEncoder().encode(parts[0]+'.'+parts[1]));
  if (!valid) return null;
  const now=Date.now()/1000;
  const audiences=Array.isArray(payload.aud)?payload.aud:[payload.aud];
  if (!audiences.includes(env.ACCESS_AUD)) return null;
  if (payload.iss!==teamOrigin(env)) return null;
  if (typeof payload.exp!=='number' || payload.exp<now) return null;
  if (typeof payload.nbf==='number' && payload.nbf>now+60) return null;
  const email=String(payload.email || '').trim().toLowerCase();
  if (!payload.sub || !email) return null;
  return {user:String(payload.sub),email};
}
// Liefert {user,email} oder leere Werte, wenn niemand angemeldet ist.
async function identify(request,env) {
  if (!accessMode(env) && !codeMode(env)) {
    return {
      user:request.headers.get('oai-authenticated-user-id'),
      email:request.headers.get('oai-authenticated-user-email')?.trim().toLowerCase()
    };
  }
  const token=readCookie(request,sessionCookie);
  if (!/^[a-f0-9]{64}$/.test(token)) return {user:null,email:undefined};
  const row=await env.DB.prepare('SELECT owner,verifier FROM oauth_states WHERE id=? AND expires>?')
    .bind('web-session:'+await digest(token),Date.now()).first();
  return row?{user:row.owner,email:row.verifier}:{user:null,email:undefined};
}
function safeReturn(value) {
  const target=String(value || '/login');
  return target.startsWith('/') && !target.startsWith('//') && !target.startsWith('/\\')?target:'/login';
}
function signInUrl(env,returnTo) {
  if (codeMode(env)) return '/login?return_to='+encodeURIComponent(returnTo);
  return (accessMode(env)?'/anmelden':'/signin-with-chatgpt')+'?return_to='+encodeURIComponent(returnTo);
}
// Browser-Seiten leiten zuerst auf die eigene Login-Seite; erst deren Button führt zu Cloudflare.
function loginUrl(env,returnTo) {
  return accessMode(env) || codeMode(env)?'/login?return_to='+encodeURIComponent(returnTo):signInUrl(env,returnTo);
}
function signOutUrl(env,returnTo) {
  return (accessMode(env) || codeMode(env)?'/abmelden':'/signout-with-chatgpt')+'?return_to='+encodeURIComponent(returnTo);
}
function providerLabel(env) {
  return accessMode(env) || codeMode(env)?'E-Mail-Adresse':'ChatGPT-Konto';
}
// /anmelden ist in Cloudflare Access geschützt; Cloudflare setzt dort den Header Cf-Access-Jwt-Assertion.
async function accessSignIn(request,url,env,baseHeaders) {
  const identity=await verifyAccessToken(request.headers.get('Cf-Access-Jwt-Assertion'),env);
  if (!identity) return new Response('Anmeldung fehlgeschlagen. Bitte erneut versuchen.',{status:401,headers:{...baseHeaders,'Content-Type':'text/plain; charset=utf-8'}});
  const token=random()+random();
  const expires=Date.now()+sessionHours*3600000;
  await env.DB.batch([
    env.DB.prepare("DELETE FROM oauth_states WHERE id LIKE 'web-session:%' AND expires<=?").bind(Date.now()),
    env.DB.prepare('INSERT INTO oauth_states VALUES(?,?,?,?)').bind('web-session:'+await digest(token),identity.user,identity.email,expires)
  ]);
  return new Response(null,{status:302,headers:{...baseHeaders,
    Location:safeReturn(url.searchParams.get('return_to')),
    'Set-Cookie':`${sessionCookie}=${token}; Path=/; Max-Age=${sessionHours*3600}; HttpOnly; Secure; SameSite=Lax`}});
}
async function accessSignOut(request,url,env,baseHeaders) {
  const token=readCookie(request,sessionCookie);
  if (/^[a-f0-9]{64}$/.test(token)) await env.DB.prepare('DELETE FROM oauth_states WHERE id=?').bind('web-session:'+await digest(token)).run();
  // Auch die Access-Sitzung beenden, sonst meldet /anmelden ohne Rückfrage wieder an.
  return new Response(null,{status:302,headers:{...baseHeaders,
    Location:'/cdn-cgi/access/logout',
    'Set-Cookie':`${sessionCookie}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`}});
}

export {sessionCookie,sessionHours,readCookie,codeMode,accessMode,identify,verifyAccessToken,signInUrl,loginUrl,signOutUrl,providerLabel,accessSignIn,accessSignOut,safeReturn};
