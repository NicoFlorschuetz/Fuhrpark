// Anbindung an MeisterTask: Jeder neue Mangel wird eine Aufgabe in der eingestellten Spalte; erledigte
// Aufgaben setzen den Mangel auf „Behoben“ und umgekehrt. Der Zugangsschlüssel liegt als Cloudflare-
// Geheimnis MEISTERTASK_TOKEN vor und gehört zu einem Meister-Konto der Johanniter Würzburg – deshalb
// steht die Anbindung nur dieser Organisation offen (MEISTERTASK_ORG, Standard juhw), nie der Demo.
import {reviewDefect} from './defects.mjs';
import {reviewMaterial} from './material.mjs';
import {matchSection} from './meistertask-match.js';
import {tenant} from './tenant.mjs';
import {digest,put,setting} from './worker.mjs';

const api='https://www.meistertask.com/api';
const areas=['fleet','material'];
const maxAttempts=8;
// Der Zeitplan läuft minütlich; etwas unter einer Minute, damit jede Aufgabe auch wirklich jede Minute drankommt.
const pollEvery=50000;
const stamp=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});

function meisterTaskEnabled(env) {
  const org=String(env?.MEISTERTASK_ORG || 'juhw');
  return Boolean(env?.MEISTERTASK_TOKEN) && !env.REVIEW_DEMO && (tenant().slug || 'juhw')===org;
}

async function meister(env,path,{method='GET',body,form}={}) {
  const headers={Authorization:'Bearer '+env.MEISTERTASK_TOKEN,Accept:'application/json'};
  if (body!==undefined) headers['Content-Type']='application/json';
  const response=await fetch(api+path,{method,headers,body:form || (body===undefined?undefined:JSON.stringify(body))});
  if (!response.ok) {
    const error=Error(response.status===401?'MeisterTask lehnt den Zugangsschlüssel ab.':'MeisterTask antwortet mit Fehler '+response.status+'.');
    error.status=response.status;
    throw error;
  }
  return response.status===204?null:response.json();
}

// Alle Seiten einer Liste (MeisterTask liefert höchstens 500 Einträge je Seite).
async function everything(env,path) {
  const all=[];
  for (let page=1;page<=10;page++) {
    const batch=await meister(env,path+(path.includes('?')?'&':'?')+'items=500&page='+page);
    if (!Array.isArray(batch)) break;
    all.push(...batch);
    if (batch.length<500) break;
  }
  return all;
}

async function meisterTaskConfig(db) {
  const value=await setting(db,'meistertask');
  return {fleet:value?.fleet || null,material:value?.material || null,sync:value?.sync!==false};
}

// Projekte mit ihren Spalten für die Auswahl in den Einstellungen.
async function meisterTaskBoards(env) {
  const [projects,sections]=await Promise.all([everything(env,'/projects?status=active'),everything(env,'/sections?status=active')]);
  return projects.map(project=>({id:project.id,token:project.token,name:project.name,
    sections:sections.filter(section=>section.project_id===project.id)
      .sort((a,b)=>(a.sequence ?? 0)-(b.sequence ?? 0)).map(section=>({id:section.id,name:section.name}))}))
    .filter(project=>project.sections.length)
    .sort((a,b)=>a.name.localeCompare(b.name,'de'));
}

async function meisterTaskState(db,env) {
  const available=meisterTaskEnabled(env);
  const config=await meisterTaskConfig(db);
  const counts=Object.fromEntries((await db.prepare('SELECT state,count(*) AS n FROM meistertask_tasks GROUP BY state').all()).results.map(r=>[r.state,r.n]));
  const failure=await db.prepare("SELECT error FROM meistertask_tasks WHERE error<>'' AND state IN ('pending','failed') ORDER BY retry_at DESC LIMIT 1").first();
  const result={available,config,counts,lastError:failure?.error || ''};
  if (!available) return result;
  try {result.projects=await meisterTaskBoards(env)}
  catch (error) {result.error=error.message || 'MeisterTask ist gerade nicht erreichbar.'}
  return result;
}

async function saveMeisterTask(db,env,input) {
  if (!meisterTaskEnabled(env)) throw Error('MeisterTask ist für diese Organisation nicht eingerichtet.');
  const boards=await meisterTaskBoards(env);
  // value: {section, perVehicle, vehicles:{Fahrzeug-ID: Spalten-ID}}; section ist die feste Spalte bzw.
  // bei „je Fahrzeug“ die Spalte für Fahrzeuge ohne eigene. Alle Spalten müssen im selben Projekt liegen.
  const target=value=>{
    if (value===null || value===undefined || value==='') return null;
    const choice=typeof value==='object'?value:{section:value};
    const id=Number(choice.section);
    const project=boards.find(p=>p.sections.some(s=>s.id===id));
    if (!project) throw Error('Diese Spalte gibt es in MeisterTask nicht mehr. Bitte neu auswählen.');
    const section=project.sections.find(s=>s.id===id);
    const result={projectId:project.id,projectName:project.name,projectToken:project.token,sectionId:section.id,sectionName:section.name,perVehicle:choice.perVehicle===true,vehicles:{},importSince:null};
    if (result.perVehicle) {
      if (typeof choice.vehicles!=='object' || choice.vehicles===null || Array.isArray(choice.vehicles)) throw Error('Bitte die Spalten der Fahrzeuge prüfen.');
      for (const [vehicle,column] of Object.entries(choice.vehicles)) {
        // null: bewusst die Ausweich-Spalte, auch wenn eine Spalte mit passendem Namen existiert.
        if (column===null || column==='') {result.vehicles[vehicle]=null;continue}
        if (typeof vehicle!=='string' || vehicle.length>100 || !project.sections.some(s=>s.id===Number(column)))
          throw Error('Die Spalten der Fahrzeuge müssen im Projekt „'+project.name+'“ liegen.');
        result.vehicles[vehicle]=Number(column);
      }
    }
    return result;
  };
  if (typeof input?.sync!=='boolean') throw Error('Bitte den Abgleich prüfen.');
  const previous=await meisterTaskConfig(db);
  const config={fleet:target(input.fleet),material:target(input.material),sync:input.sync};
  // Rückrichtung nur bei „je Fahrzeug“: neue Aufgaben in Fahrzeug-Spalten werden Mängel. Stichtag ist das
  // erste Einschalten, damit der Bestand des Boards nicht auf einmal als Mangel auftaucht.
  if (config.fleet?.perVehicle && input.fleet?.importTasks===true)
    config.fleet.importSince=previous.fleet?.importSince && previous.fleet.projectId===config.fleet.projectId?previous.fleet.importSince:Date.now();
  await put(db,'meistertask',config);
  // Ausgeschaltete Bereiche: wartende Meldungen nicht mehr senden.
  for (const area of areas) if (!config[area])
    await db.prepare("UPDATE meistertask_tasks SET state='skipped' WHERE area=? AND state='pending'").bind(area).run();
  return config;
}

// Neue Meldung vormerken. Das Senden selbst erledigt sendPending (gleich nach der Anfrage und minütlich).
async function queueMeisterTask(db,env,reportId,area) {
  if (!meisterTaskEnabled(env)) return;
  const config=await meisterTaskConfig(db);
  if (!config[area]) return;
  await db.prepare('INSERT OR IGNORE INTO meistertask_tasks(report_id,area,created_at) VALUES(?,?,?)').bind(reportId,area,Date.now()).run();
}

async function reportRow(db,id,area) {
  if (area==='material') return db.prepare(`SELECT m.id,m.vehicle_id,coalesce(v.name,m.callsign) AS callsign,m.item,m.issue,m.description,m.assessment,m.contact,
    m.photo_key,m.created_at,m.history,m.status,m.version,m.public_title FROM material_reports m LEFT JOIN fleet_assets v ON v.id=m.vehicle_id WHERE m.id=?`).bind(id).first();
  return db.prepare(`SELECT d.id,d.vehicle_id,coalesce(v.name,d.callsign) AS callsign,d.description,d.assessment,d.contact,d.photo_key,d.created_at,d.history,
    d.status,d.version,d.public_title FROM vehicle_defects d LEFT JOIN fleet_assets v ON v.id=d.vehicle_id WHERE d.id=?`).bind(id).first();
}

function firstLine(text,max) {
  const line=String(text || '').split('\n').map(s=>s.trim()).find(Boolean) || '';
  return line.length>max?line.slice(0,max-1).trimEnd()+'…':line;
}

function taskContent(row,area) {
  const material=area==='material';
  const name=row.callsign+' – '+(material?row.item+' ('+row.issue+')':firstLine(row.public_title || row.description,80));
  const history=JSON.parse(row.history || '[]');
  const base=(tenant().base || '').replace(/\/$/,'');
  const lines=[
    '**Fahrzeug:** '+row.callsign,
    ...(material?['**Material:** '+row.item+' · '+row.issue]:[]),
    '**Weiter einsetzbar:** '+row.assessment,
    '**Gemeldet:** '+stamp.format(row.created_at)+(row.contact?' · '+row.contact:''),
    ...(history.some(h=>h.kind==='offsite')?['','⚠️ Ohne QR-Code des Fahrzeugs gemeldet – nicht am Fahrzeug bestätigt.']:[]),
    '',
    row.description,
    ...(base?['','['+(material?'In der Materialverwaltung öffnen':'Im Fuhrparkplaner öffnen')+']('+base+(material?'/materialverwaltung':'/verwaltung#defects')+')']:[])
  ];
  return {name:name.slice(0,250),notes:lines.join('\n')};
}

async function attachPhoto(env,taskId,row) {
  const photo=row.photo_key && await env.BUCKET.get(row.photo_key);
  if (!photo) return;
  const form=new FormData();
  form.append('name','Foto.jpg');
  form.append('local',new Blob([await photo.arrayBuffer()],{type:'image/jpeg'}),'Foto.jpg');
  await meister(env,'/tasks/'+taskId+'/attachments',{method:'POST',form});
}

// Zielspalte: fest, oder je Fahrzeug (Zuordnung aus den Einstellungen, sonst passender Spaltenname,
// sonst die Ausweich-Spalte).
async function sectionFor(env,target,row) {
  if (!target.perVehicle) return target.sectionId;
  const mapping=target.vehicles || {};
  if (Object.hasOwn(mapping,row.vehicle_id)) return mapping[row.vehicle_id] || target.sectionId;
  const sections=(await everything(env,'/sections?status=active')).filter(s=>s.project_id===target.projectId);
  return matchSection(sections,row.callsign)?.id || target.sectionId;
}

// Vorgemerkte Meldungen als Aufgabe anlegen. Ein Eintrag wird vor dem Senden für zwei Minuten
// beansprucht, damit parallele Läufe (Anfrage und Zeitplan) keine doppelte Aufgabe anlegen.
async function sendPending(db,env) {
  if (!meisterTaskEnabled(env)) return;
  const now=Date.now();
  const {results}=await db.prepare("SELECT report_id,area,attempts FROM meistertask_tasks WHERE state='pending' AND retry_at<=? ORDER BY created_at LIMIT 10").bind(now).all();
  if (!results.length) return;
  const config=await meisterTaskConfig(db);
  for (const job of results) {
    const target=config[job.area];
    const key=[job.report_id,job.area];
    if (!target) {await db.prepare("UPDATE meistertask_tasks SET state='skipped' WHERE report_id=? AND area=?").bind(...key).run();continue}
    const row=await reportRow(db,job.report_id,job.area);
    if (!row) {await db.prepare('DELETE FROM meistertask_tasks WHERE report_id=? AND area=?').bind(...key).run();continue}
    // Schon behoben, bevor die Aufgabe angelegt war: keine offene Aufgabe mehr erzeugen.
    if (['Behoben','Wird gelöscht'].includes(row.status)) {await db.prepare("UPDATE meistertask_tasks SET state='skipped' WHERE report_id=? AND area=?").bind(...key).run();continue}
    const claimed=await db.prepare("UPDATE meistertask_tasks SET retry_at=?,attempts=attempts+1 WHERE report_id=? AND area=? AND state='pending' AND retry_at<=?")
      .bind(now+120000,...key,now).run();
    if (!claimed.meta.changes) continue;
    let task;
    try {
      task=await meister(env,'/sections/'+await sectionFor(env,target,row)+'/tasks',{method:'POST',body:taskContent(row,job.area)});
    } catch (error) {
      const attempts=job.attempts+1;
      const permanent=error.status===404 || error.status===422 || attempts>=maxAttempts;
      await db.prepare('UPDATE meistertask_tasks SET state=?,retry_at=?,error=? WHERE report_id=? AND area=?')
        .bind(permanent?'failed':'pending',now+Math.min(2**attempts,240)*60000,
          (error.status===404?'Die Spalte gibt es in MeisterTask nicht mehr. ':'')+(error.message || 'Senden fehlgeschlagen.'),...key).run();
      continue;
    }
    await db.prepare("UPDATE meistertask_tasks SET state='linked',task_id=?,task_token=?,error='',checked_at=? WHERE report_id=? AND area=?")
      .bind(task.id,String(task.token || ''),Date.now(),...key).run();
    await attachPhoto(env,task.id,row).catch(()=>console.error('MeisterTask: Foto nicht angehängt'));
  }
}

// Im Fuhrparkplaner behoben → Aufgabe in MeisterTask erledigen. Billig genug für jede Anfrage.
async function closeResolved(db,env,config) {
  const {results}=await db.prepare(`SELECT t.report_id,t.area,t.task_id,coalesce(d.status,m.status) AS status FROM meistertask_tasks t
    LEFT JOIN vehicle_defects d ON t.area='fleet' AND d.id=t.report_id
    LEFT JOIN material_reports m ON t.area='material' AND m.id=t.report_id
    WHERE t.state='linked' AND (coalesce(d.status,m.status) IS NULL OR coalesce(d.status,m.status) IN ('Behoben','Wird gelöscht')) LIMIT 20`).all();
  for (const row of results) {
    // Gelöschte Meldungen: Aufgabe nicht anfassen, nur nicht mehr abgleichen.
    if (row.status==='Behoben' && config.sync) {
      try {await meister(env,'/tasks/'+row.task_id,{method:'PUT',body:{status:2}})}
      catch (error) {if (error.status!==404) continue}
    }
    await db.prepare("UPDATE meistertask_tasks SET state='done' WHERE report_id=? AND area=?").bind(row.report_id,row.area).run();
  }
}

// In MeisterTask erledigt → Mangel behoben. Fragt jede offene Aufgabe etwa einmal pro Minute ab.
async function pollTasks(db,env) {
  const now=Date.now();
  const {results}=await db.prepare("SELECT report_id,area,task_id FROM meistertask_tasks WHERE state='linked' AND checked_at<=? ORDER BY checked_at LIMIT 60").bind(now-pollEvery).all();
  const audits=[];
  for (const link of results) {
    const key=[link.report_id,link.area];
    let task;
    try {task=await meister(env,'/tasks/'+link.task_id)}
    catch (error) {
      if (error.status===404) await db.prepare("UPDATE meistertask_tasks SET state='done' WHERE report_id=? AND area=?").bind(...key).run();
      else await db.prepare('UPDATE meistertask_tasks SET checked_at=? WHERE report_id=? AND area=?').bind(now,...key).run();
      continue;
    }
    if (task.status===8) {
      // Im Papierkorb: der Mangel bleibt, wie er ist.
      await db.prepare("UPDATE meistertask_tasks SET state='done' WHERE report_id=? AND area=?").bind(...key).run();
      continue;
    }
    if (task.status===2 || task.status===18) {
      const row=await reportRow(db,link.report_id,link.area);
      if (row && !['Behoben','Wird gelöscht'].includes(row.status)) {
        const note='In MeisterTask als erledigt markiert.';
        try {
          if (link.area==='material') {
            const response=await reviewMaterial(db,{id:row.id,version:row.version,status:'Behoben',blocked:false,note,publicTitle:row.public_title || ''});
            if (!response.ok) throw Error('geändert');
          } else await reviewDefect(db,{id:row.id,version:row.version,status:'Behoben',blocked:false,note});
          audits.push({area:link.area==='material'?'Material':'Instandhaltung',action:'In MeisterTask erledigt',
            target:row.callsign+' · '+(link.area==='material'?row.item:firstLine(row.public_title || row.description,60)),detail:'Status: Behoben',public:true});
        } catch {
          // Gleichzeitig bearbeitet: beim nächsten Durchlauf erneut versuchen.
          await db.prepare('UPDATE meistertask_tasks SET checked_at=? WHERE report_id=? AND area=?').bind(now,...key).run();
          continue;
        }
      }
      await db.prepare("UPDATE meistertask_tasks SET state='done' WHERE report_id=? AND area=?").bind(...key).run();
      continue;
    }
    await db.prepare('UPDATE meistertask_tasks SET checked_at=? WHERE report_id=? AND area=?').bind(now,...key).run();
  }
  return audits;
}

// Spalte → Fahrzeug für die Rückrichtung. Ausweich-Spalte und Spalten mit mehreren Fahrzeugen sind nicht eindeutig.
async function vehicleColumns(db,env,target) {
  const sections=(await everything(env,'/sections?status=active')).filter(s=>s.project_id===target.projectId);
  const {results}=await db.prepare('SELECT id,name FROM fleet_assets').all();
  const mapping=target.vehicles || {}, bySection=new Map(), clash=new Set();
  for (const vehicle of results) {
    const column=Object.hasOwn(mapping,vehicle.id)?mapping[vehicle.id]:matchSection(sections,vehicle.name)?.id;
    if (!column || column===target.sectionId) continue;
    if (bySection.has(column)) clash.add(column);
    bySection.set(column,vehicle);
  }
  for (const column of clash) bySection.delete(column);
  return bySection;
}

// Neue Aufgaben in Fahrzeug-Spalten als Mangel übernehmen (etwa einmal pro Minute). Aufgaben, die der
// Fuhrparkplaner selbst angelegt hat, sind verknüpft und bleiben außen vor; ganz frische Aufgaben (unter zwei
// Minuten) kommen erst bei einem späteren Lauf dran, damit eine gerade angelegte eigene Aufgabe schon verknüpft ist.
async function importTasks(db,env) {
  const target=(await meisterTaskConfig(db)).fleet;
  if (!target?.perVehicle || !target.importSince) return [];
  const now=Date.now();
  const last=await setting(db,'meistertaskImportAt');
  if (last && now-last<pollEvery) return [];
  await put(db,'meistertaskImportAt',now);
  const columns=await vehicleColumns(db,env,target);
  const audits=[];
  for (let page=1;page<=5;page++) {
    const tasks=await meister(env,'/tasks?status=open&sort=-id&items=100&page='+page);
    if (!Array.isArray(tasks) || !tasks.length) break;
    for (const task of tasks) {
      const created=Date.parse(task.created_at);
      const vehicle=columns.get(task.section_id);
      if (task.project_id!==target.projectId || !vehicle || !(created>=target.importSince) || now-created<120000) continue;
      if (await db.prepare('SELECT 1 FROM meistertask_tasks WHERE task_id=?').bind(task.id).first()) continue;
      const id=await digest('meistertask:'+task.id);
      const description=[String(task.name || '').trim(),String(task.notes || '').trim()].filter(Boolean).join('\n\n').slice(0,2000) || 'Aus MeisterTask übernommen';
      const history=[{at:now,kind:'meistertask',note:'In MeisterTask angelegt (Spalte „'+(task.section_name || vehicle.name)+'“) und übernommen.'}];
      const saved=await db.batch([
        db.prepare(`INSERT OR IGNORE INTO vehicle_defects(id,vehicle_id,callsign,description,assessment,contact,photo_key,created_at,status,blocked,history,workshop_required)
          VALUES(?,?,?,?,'Unsicher','',NULL,?,'Neu',0,?,0)`).bind(id,vehicle.id,vehicle.name,description,created,JSON.stringify(history)),
        db.prepare(`INSERT OR IGNORE INTO meistertask_tasks(report_id,area,task_id,task_token,state,checked_at,created_at) VALUES(?,'fleet',?,?,'linked',?,?)`)
          .bind(id,task.id,String(task.token || ''),now,now)
      ]);
      if (saved[0].meta.changes) audits.push({area:'Instandhaltung',action:'Mangel aus MeisterTask übernommen',target:vehicle.name,detail:String(task.name || '').slice(0,80),public:true});
    }
    // Absteigend nach ID: Sobald Aufgaben vor dem Stichtag kommen, ist alles Neue gesehen.
    if (tasks.length<100 || Date.parse(tasks.at(-1).created_at)<target.importSince) break;
  }
  return audits;
}

// Nach jeder ändernden Anfrage: Neues senden, Behobenes schließen.
async function flushMeisterTask(db,env) {
  if (!meisterTaskEnabled(env)) return;
  await sendPending(db,env);
  await closeResolved(db,env,await meisterTaskConfig(db));
}

// Minütlicher Zeitplan: zusätzlich Erledigtes aus MeisterTask übernehmen.
async function scheduledMeisterTask(db,env,record) {
  if (!meisterTaskEnabled(env)) return;
  await flushMeisterTask(db,env);
  const config=await meisterTaskConfig(db);
  if (config.sync) for (const entry of await pollTasks(db,env)) await record(db,entry,'');
  for (const entry of await importTasks(db,env).catch(()=>{console.error('MeisterTask import failed');return []})) await record(db,entry,'');
}

async function retryMeisterTask(db) {
  await db.prepare("UPDATE meistertask_tasks SET state='pending',attempts=0,retry_at=0,error='' WHERE state='failed'").run();
}

export {meisterTaskEnabled,meisterTaskState,saveMeisterTask,queueMeisterTask,flushMeisterTask,scheduledMeisterTask,retryMeisterTask,taskContent};
