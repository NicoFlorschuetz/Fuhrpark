import {materialBlock} from './defects.mjs';
import {validPost} from './material.mjs';
import {digest,json,random} from './worker.mjs';
import {pushKinds,pushAudiences} from './users.mjs';
// Device subscriptions remain bound to an active, authorized iOS session.
function pushConfigured(env) {
  return Boolean(env.APNS_PRIVATE_KEY && env.APNS_KEY_ID && env.APNS_TEAM_ID && env.APNS_TOPIC);
}
async function registerPush(request,url,db,env,sessionKey,roles) {
  if(request.method!=='POST' || !validPost(request,url)) return json({error:'Ungültige Push-Anmeldung.'},403);
  const raw=await request.text();
  if(raw.length>2048) return json({error:'Eingabe zu lang.'},413);
  const input=JSON.parse(raw);
  if(!/^[a-f0-9]{64,200}$/.test(input.token || '') || input.token.length%2 || !['development','production'].includes(input.environment)
    || typeof input.enabled!=='boolean' || typeof input.sound!=='boolean') return json({error:'Ungültige Push-Einstellungen.'},400);
  if(['defects','materialBlocks','materialReports'].some(key=>input[key]!==undefined && typeof input[key]!=='boolean')) return json({error:'Ungültige Push-Einstellungen.'},400);
  // Nur Mitteilungen, die zur Rolle passen; der Rest bleibt aus.
  const enabled=input.enabled && pushKinds.request(roles),defects=input.defects===true && pushKinds.defect(roles);
  const materialBlocks=input.materialBlocks===true && pushKinds.materialBlock(roles);
  const materialReports=input.materialReports===true && pushKinds.materialReport(roles);
  const id=input.environment+':'+input.token;
  // Old queued messages must not cross an account/session change or opt-out.
  await db.batch([
    db.prepare(`DELETE FROM push_jobs WHERE device_id=? AND (session_key<>? OR (kind='request' AND ?=0) OR (kind='defect' AND ?=0) OR (kind='materialBlock' AND ?=0) OR (kind='materialReport' AND ?=0))`).bind(id,sessionKey,Number(enabled),Number(defects),Number(materialBlocks),Number(materialReports)),
    db.prepare(`INSERT INTO push_devices(id,token,environment,session_key,enabled,sound,defects_enabled,material_blocks_enabled,material_reports_enabled) VALUES(?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET session_key=excluded.session_key,enabled=excluded.enabled,sound=excluded.sound,defects_enabled=excluded.defects_enabled,material_blocks_enabled=excluded.material_blocks_enabled,material_reports_enabled=excluded.material_reports_enabled`)
      .bind(id,input.token,input.environment,sessionKey,Number(enabled),Number(input.sound),Number(defects),Number(materialBlocks),Number(materialReports))
  ]);
  return json({configured:pushConfigured(env),enabled,defects,materialBlocks,materialReports,defectsSupported:true,materialBlocksSupported:true,materialReportsSupported:true});
}
function pushBase64(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
}
let pushJwtCache;
async function pushJWT(env) {
  const now=Math.floor(Date.now()/1000);
  if(pushJwtCache && pushJwtCache.key===env.APNS_PRIVATE_KEY && pushJwtCache.kid===env.APNS_KEY_ID && pushJwtCache.team===env.APNS_TEAM_ID && now-pushJwtCache.at<3000) return pushJwtCache.jwt;
  const enc=new TextEncoder();
  const header=pushBase64(enc.encode(JSON.stringify({alg:'ES256',kid:env.APNS_KEY_ID})));
  const payload=pushBase64(enc.encode(JSON.stringify({iss:env.APNS_TEAM_ID,iat:now})));
  const pem=env.APNS_PRIVATE_KEY.replace(/-----[^-]+-----/g,'').replace(/\s/g,'');
  const key=await crypto.subtle.importKey('pkcs8',Uint8Array.from(atob(pem),c=>c.charCodeAt(0)),{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
  const signature=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,enc.encode(header+'.'+payload));
  const jwt=header+'.'+payload+'.'+pushBase64(new Uint8Array(signature));
  pushJwtCache={key:env.APNS_PRIVATE_KEY,kid:env.APNS_KEY_ID,team:env.APNS_TEAM_ID,at:now,jwt};
  return jwt;
}
async function dispatchPush(db,env) {
  if(!pushConfigured(env)) return;
  const now=Date.now(),audience=await pushAudiences(db,env);
  // Jobs ohne passende Rolle, Einstellung oder gültige Sitzung verfallen.
  await db.prepare(`DELETE FROM push_jobs WHERE created_at<? OR NOT EXISTS (
    SELECT 1 FROM push_devices d JOIN oauth_states s ON s.id=d.session_key
    WHERE d.id=push_jobs.device_id AND d.session_key=push_jobs.session_key AND s.expires>? AND (
      (push_jobs.kind='request' AND d.enabled=1 AND s.verifier IN (SELECT value FROM json_each(?)))
      OR (push_jobs.kind='defect' AND d.defects_enabled=1 AND s.verifier IN (SELECT value FROM json_each(?)))
      OR (push_jobs.kind='materialBlock' AND d.material_blocks_enabled=1 AND s.verifier IN (SELECT value FROM json_each(?)))
      OR (push_jobs.kind='materialReport' AND d.material_reports_enabled=1 AND s.verifier IN (SELECT value FROM json_each(?)))))`)
    .bind(now-86400000,now,JSON.stringify(audience.request),JSON.stringify(audience.defect),JSON.stringify(audience.materialBlock),JSON.stringify(audience.materialReport)).run();
  const {results}=await db.prepare(`SELECT j.*,d.token,d.environment,d.sound FROM push_jobs j
    JOIN push_devices d ON d.id=j.device_id WHERE j.done=0 AND j.attempts<8 AND j.next_at<=? ORDER BY j.created_at LIMIT 30`).bind(now).all();
  if(!results.length) return;
  const jwt=await pushJWT(env);
  for(const job of results) {
    const lease=random();
    const claimed=await db.prepare(`UPDATE push_jobs SET lease=?,next_at=?,attempts=attempts+1 WHERE id=? AND done=0 AND attempts<8 AND next_at<=?`)
      .bind(lease,now+60000,job.id,now).run();
    if(!claimed.meta.changes) continue;
    try {
      const defect=job.kind==='defect',materialBlock=job.kind==='materialBlock',materialReport=job.kind==='materialReport';
      const material=materialBlock || materialReport;
      const aps={alert: materialBlock
        ? {title:'Fahrzeug durch Materialwart gesperrt',body:'Eine neue Materialsperre liegt vor. Bitte die Fahrzeugakte prüfen.'}
        : materialReport ? {title:'Neue Materialmeldung',body:'Eine neue Materialmeldung wartet auf Bearbeitung.'}
        : defect ? {title:'Neuer Fahrzeugmangel',body:'Eine neue Mängelmeldung wartet auf deine Bearbeitung.'}
        : {title:'Neue Fahrzeuganfrage',body:'Eine neue Anfrage wartet auf deine Bearbeitung.'},'thread-id':materialBlock?'material-blocks':materialReport?'material-reports':defect?'defects':'requests'};
      if(job.sound) aps.sound='default';
      const host=job.environment==='production'?'api.push.apple.com':'api.sandbox.push.apple.com';
      const response=await fetch('https://'+host+'/3/device/'+job.token,{method:'POST',headers:{
        authorization:'bearer '+jwt,'apns-topic':env.APNS_TOPIC,'apns-push-type':'alert','apns-priority':'10',
        'apns-expiration':String(Math.floor((job.created_at+86400000)/1000)),
        'apns-collapse-id':(await digest(job.event_key)).slice(0,64)
      },body:JSON.stringify({aps,kind:job.kind,...(material?{materialId:job.request_id,vehicleId:job.vehicle_id}:defect?{defectId:job.request_id,vehicleId:job.vehicle_id}:{requestId:job.request_id})}),signal:AbortSignal.timeout(15000)});
      const body=await response.json().catch(()=>({}));
      if(response.ok) {
        await db.prepare('UPDATE push_jobs SET done=1 WHERE id=? AND lease=?').bind(job.id,lease).run();
      } else if(response.status===410 || ['BadDeviceToken','DeviceTokenNotForTopic','Unregistered'].includes(body.reason)) {
        await db.batch([db.prepare('DELETE FROM push_jobs WHERE device_id=?').bind(job.device_id),db.prepare('DELETE FROM push_devices WHERE id=?').bind(job.device_id)]);
      } else {
        await db.prepare('UPDATE push_jobs SET next_at=?,last_error=? WHERE id=? AND lease=?')
          .bind(now+Math.min(3600000,60000*2**job.attempts),String(body.reason || response.status).slice(0,100),job.id,lease).run();
      }
    } catch {
      await db.prepare('UPDATE push_jobs SET next_at=?,last_error=? WHERE id=? AND lease=?')
        .bind(now+Math.min(3600000,60000*2**job.attempts),'TransportError',job.id,lease).run();
    }
  }
}
export {pushConfigured,registerPush,pushBase64,pushJwtCache,pushJWT,dispatchPush};
