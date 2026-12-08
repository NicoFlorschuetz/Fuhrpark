import {defectText,reportTable} from './defects.mjs';
import {headers,json} from './worker.mjs';
function validPost(request,url) {
  return request.headers.get('Origin')===url.origin && request.headers.get('X-CSRF-Token')==='same-origin';
}

async function reportPhoto(env,id,material) {
  const row=await env.DB.prepare(`SELECT photo_key FROM ${reportTable(material)} WHERE id=?`).bind(id).first();
  const photo=row?.photo_key && await env.BUCKET.get(row.photo_key);
  return photo?new Response(photo.body,{headers:{...headers,'Content-Type':'image/jpeg','Content-Security-Policy':"default-src 'none'"}}):json({error:'Foto nicht gefunden.'},404);
}

async function materialList(db) {
  const {results}=await db.prepare(`SELECT m.id,m.vehicle_id AS vehicleId,coalesce(v.name,m.callsign) AS callsign,m.item,m.issue,m.description,m.assessment,
    m.contact,m.photo_key IS NOT NULL AS hasPhoto,m.created_at AS createdAt,m.status,m.blocked,m.public_title AS publicTitle,m.history,m.version
    FROM material_reports m LEFT JOIN fleet_assets v ON v.id=m.vehicle_id
    ORDER BY m.blocked DESC,m.created_at DESC,m.id`).all();
  return results.map(r=>({...r,history:JSON.parse(r.history)}));
}

async function reviewMaterial(db,input) {
  const {id,version}=input;
  const changed=()=>json({error:'Die Meldung wurde inzwischen geändert. Bitte neu öffnen.'},409);
  if (input.action==='replacement') {
    const note=defectText(input.replacementItem,200,true);
    const entry={kind:'replacement',at:Date.now(),status:'In Bearbeitung',blocked:false,note};
    const result=await db.prepare(`UPDATE material_reports SET status='In Bearbeitung',blocked=0,version=version+1,
      history=json_insert(history,'$[#]',json(?)) WHERE id=? AND version=? AND status<>'Behoben'`)
      .bind(JSON.stringify(entry),id,version).run();
    return result.meta.changes?json({saved:true}):changed();
  }
  if (input.action!==undefined) throw Error('Unbekannte Materialaktion.');
  const {status,blocked}=input;
  if (!['Neu','In Bearbeitung','Behoben'].includes(status) || typeof blocked!=='boolean' || (status==='Behoben' && blocked)) throw Error('Bitte Status und Materialsperre prüfen.');
  const note=defectText(input.note ?? '',1500);
  const title=defectText(input.publicTitle ?? '',120);
  const old=await db.prepare('SELECT version,status,blocked,public_title FROM material_reports WHERE id=?').bind(id).first();
  if (!old || old.version!==version) return changed();
  if ((old.status!==status && status==='Behoben' || Boolean(old.blocked)!==blocked) && !note) throw Error('Bitte die Behebung oder Änderung der Materialsperre kurz begründen.');
  if (old.status===status && Boolean(old.blocked)===blocked && old.public_title===title && !note) throw Error('Bitte eine Änderung oder einen Vermerk eintragen.');
  const entry={at:Date.now(),status,blocked,note};
  const result=await db.prepare(`UPDATE material_reports SET status=?,blocked=?,public_title=?,version=version+1,
    history=json_insert(history,'$[#]',json(?)) WHERE id=? AND version=?`)
    .bind(status,Number(blocked),title,JSON.stringify(entry),id,version).run();
  return result.meta.changes?json({saved:true}):changed();
}
export {validPost,reportPhoto,materialList,reviewMaterial};
