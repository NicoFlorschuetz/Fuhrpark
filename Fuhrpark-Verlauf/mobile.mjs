import {publicDefectTitle} from './defects.mjs';
import {fleet} from './fleet.mjs';
import {validPost} from './material.mjs';
import {access,digest,json} from './worker.mjs';
import {fleetLevel,permissions} from './users.mjs';
// Native session capabilities are always derived from current server configuration.
// Arbeitsbereiche der App: fleet (mit Stufe admin, dispatch oder viewer) und material.
async function mobileAccess(user,roles) {
  const can=permissions(roles),areas=[];
  if(user && can.fleetRead) areas.push('fleet');
  if(user && can.material) areas.push('material');
  return {accountId:await digest(JSON.stringify(['mobile-account',user])),roles:areas,fleetRole:fleetLevel(roles),userRoles:[...roles]};
}
async function handoverSnapshot(db,vehicleId,role) {
  const before=await db.prepare('SELECT revision FROM mobile_state WHERE id=1').first();
  const vehicle=await db.prepare('SELECT id,name,workshop FROM fleet_assets WHERE id=?').bind(vehicleId).first();
  if(!vehicle) return null;
  const defects=(await db.prepare("SELECT * FROM vehicle_defects WHERE vehicle_id=? AND status<>'Behoben' ORDER BY id").bind(vehicleId).all()).results;
  const material=(await db.prepare("SELECT * FROM material_reports WHERE vehicle_id=? AND status<>'Behoben' ORDER BY id").bind(vehicleId).all()).results;
  const visits=(await db.prepare("SELECT id,status,start,finish FROM workshop_visits WHERE vehicle_id=? AND status<>'Abgesagt' ORDER BY id").bind(vehicleId).all()).results;
  const requests=(await db.prepare("SELECT data FROM requests WHERE req_status='Freigegeben' ORDER BY id").all()).results.map(r=>JSON.parse(r.data));
  const now=Date.now();
  const next=requests.filter(r=>(r.vehicleId===vehicleId || r.towVehicleId===vehicleId || (!r.vehicleId && r.vehicle===vehicle.name)) && Date.parse(r.start)>=now)
    .sort((a,b)=>Date.parse(a.start)-Date.parse(b.start))[0];
  const blocks=[];
  if(vehicle.workshop || visits.some(v=>v.status==='In der Werkstatt' || (v.status==='Geplant' && Date.parse(v.start)<=now && (!v.finish || Date.parse(v.finish)>now)))) blocks.push('Werkstatt');
  if(defects.some(d=>d.blocked)) blocks.push('Fahrzeugmangel');
  if(material.some(d=>d.blocked)) blocks.push('Materialsperre');
  const after=await db.prepare('SELECT revision FROM mobile_state WHERE id=1').first();
  if(before.revision!==after.revision) throw Error('Übergabestand hat sich geändert. Bitte erneut laden.');
  const snapshot={vehicle:{id:vehicle.id,name:vehicle.name},role,revision:after.revision,blocks,
    defects: defects.map(d=>({id:d.id,area:'fleet',title:role==='fleet'?d.description:publicDefectTitle(d),blocked:Boolean(d.blocked)})),
    material: material.map(d=>({id:d.id,area:'material',title:role==='material'?d.item+' · '+d.description:(d.public_title || 'Offener Materialmangel'),blocked:Boolean(d.blocked)})),
    nextBooking:next?{id:next.id,title:next.purpose || 'Bestätigte Buchung',start:next.start,end:next.end}:null};
  return {...snapshot,snapshotKey:await digest(JSON.stringify(snapshot))};
}
// Die Rolle wurde für diese Anfrage bereits geprüft (mobileAccess); hier zählt nur, dass die Sitzung noch besteht.
async function mobileHandover(request,url,db,access,sessionKey) {
  const role=url.searchParams.get('role');
  if(!access.roles.includes(role)) return json({error:'Dieser Arbeitsbereich ist nicht freigeschaltet.'},403);
  if(request.method==='GET') {
    const snapshot=await handoverSnapshot(db,url.searchParams.get('vehicle'),role);
    return snapshot?json(snapshot):json({error:'Fahrzeug nicht mehr vorhanden.'},404);
  }
  if(request.method!=='POST' || !validPost(request,url)) return json({error:'Ungültige Übergabebestätigung.'},403);
  const raw=await request.text();
  if(raw.length>2048) return json({error:'Eingabe zu lang.'},413);
  const input=JSON.parse(raw);
  if(!/^[a-f0-9]{32}$/.test(input.requestKey || '') || typeof input.vehicleId!=='string' || !Number.isSafeInteger(input.revision)) return json({error:'Ungültige Übergabebestätigung.'},400);
  if(url.searchParams.has('vehicle') && input.vehicleId!==url.searchParams.get('vehicle')) return json({error:'Fahrzeug der Übergabe stimmt nicht überein.'},400);
  const id=access.accountId+':'+input.requestKey;
  const lookup=db.prepare('SELECT * FROM vehicle_handovers WHERE id=?').bind(id);
  function receipt(previous) {
    if(previous.vehicle_id!==input.vehicleId || previous.role!==role || previous.revision!==input.revision || JSON.parse(previous.snapshot).snapshotKey!==input.snapshotKey) return json({error:'Der Bestätigungsschlüssel wurde bereits verwendet.'},409);
    return json({confirmed:true,accountId:previous.account_id,role:previous.role,seenAt:previous.seen_at});
  }
  const previous=await lookup.first();
  if(previous) return receipt(previous);
  const snapshot=await handoverSnapshot(db,input.vehicleId,role);
  if(!snapshot) return json({error:'Fahrzeug nicht mehr vorhanden.'},404);
  if(snapshot.revision!==input.revision || snapshot.snapshotKey!==input.snapshotKey) return json({error:'Übergabestand wurde geändert. Bitte erneut ansehen.'},409);
  const seenAt=Date.now();
  const saved=await db.prepare(`INSERT OR IGNORE INTO vehicle_handovers(id,vehicle_id,account_id,role,revision,snapshot,seen_at)
    SELECT ?,?,?,?,?,?,? WHERE (SELECT revision FROM mobile_state WHERE id=1)=?
      AND EXISTS(SELECT 1 FROM oauth_states WHERE id=? AND expires>?)`)
    .bind(id,input.vehicleId,access.accountId,role,input.revision,JSON.stringify(snapshot),seenAt,input.revision,sessionKey,seenAt).run();
  if(!saved.meta.changes) {
    const concurrent=await lookup.first();
    return concurrent?receipt(concurrent):json({error:'Sitzung oder Übergabestand geändert. Bitte erneut prüfen.'},409);
  }
  return json({confirmed:true,accountId:access.accountId,role,seenAt});
}
export {mobileAccess,handoverSnapshot,mobileHandover};
