// Fahrzeugchecks durchführen (öffentlich über den Fahrzeug-QR-Code, ohne Anmeldung) und auswerten (Verwaltung).
// Helfer schicken nur Abweichungen; Bezeichnungen und Mengen nimmt der Server aus der Vorlage, nicht aus dem Formular.
import {loadTemplates} from './checklists.mjs';

const problemKinds={fehlt:'fehlt',zuwenig:'zu wenig',abgelaufen:'abgelaufen / Verfall',defekt:'defekt / verschmutzt'};
// Tage bis ein Check wieder fällig ist; „vor jeder Fahrt“ hat keine Fälligkeit.
const intervalDays={'wöchentlich':7,'monatlich':31,'vierteljährlich':92,'halbjährlich':183,'jährlich':366};
const runColumns='id,template_id AS templateId,template_title AS templateTitle,vehicle_id AS vehicleId,vehicle_name AS vehicleName,'+
  'checker,submitted_at AS submittedAt,total,problem_count AS problemCount,problems,remark,resolved_at AS resolvedAt,resolved_by AS resolvedBy';

const text=(value,max)=>typeof value==='string'?value.replace(/\s+/g,' ').trim().slice(0,max):'';
const lower=value=>String(value || '').toLowerCase();

function applies(template,vehicle) {
  return template.types.includes(vehicle.type) || template.vehicles.some(name=>lower(name)===lower(vehicle.name));
}
// Abhakbare Positionen in fester Reihenfolge: Unterpunkte einzeln, die Modultasche selbst nicht.
function positions(template) {
  const list=[];
  template.sections.forEach((section,s)=>section.items.forEach((item,i)=>{
    if (item.heading!==undefined) return;
    if (item.items?.length) item.items.forEach((child,c)=>list.push({key:s+'.'+i+'.'+c,section:section.title,qty:child.qty,text:child.text,bag:item.text}));
    else list.push({key:s+'.'+i,section:section.title,qty:item.qty,text:item.text,bag:''});
  }));
  return list;
}

async function vehicleById(db,id) {
  if (typeof id!=='string' || !id || id.length>100) return null;
  return await db.prepare('SELECT id,name,type FROM fleet_assets AS vehicles WHERE id=?').bind(id).first();
}

// Für die Helferseite: aktive Checklisten des Fahrzeugs samt letztem Check.
async function checklistsForVehicle(db,env,vehicleId) {
  const vehicle=await vehicleById(db,vehicleId);
  if (!vehicle) return {vehicle:null,templates:[]};
  const templates=(await loadTemplates(db,env)).filter(t=>t.status==='aktiv' && applies(t,vehicle));
  const last=new Map();
  for (const t of templates) {
    const row=await db.prepare('SELECT submitted_at AS at FROM checklist_runs WHERE vehicle_id=? AND template_id=? ORDER BY submitted_at DESC LIMIT 1').bind(vehicle.id,t.id).first();
    if (row) last.set(t.id,row.at);
  }
  // Offene Abweichungen dieses Fahrzeugs: Wer später auffüllt, hakt sie über den QR-Code ab.
  // Ohne Namen der Prüfer – nur Position, Art und Hinweis.
  const {results:openRuns}=await db.prepare('SELECT id,template_title AS templateTitle,submitted_at AS submittedAt,problems FROM checklist_runs WHERE vehicle_id=? AND resolved_at IS NULL ORDER BY submitted_at')
    .bind(vehicle.id).all();
  const refill=openRuns.map(run=>({id:run.id,templateTitle:run.templateTitle,submittedAt:run.submittedAt,
    problems:JSON.parse(run.problems).filter(p=>!p.fixed).map(({key,section,bag,qty,text,kind,note})=>({key,section,bag,qty,text,kind,note}))})).filter(run=>run.problems.length);
  return {vehicle,problemKinds,refill,templates:templates.map(t=>({id:t.id,title:t.title,interval:t.interval,intro:t.intro,revision:t.revision,
    sections:t.sections,lastCheck:last.get(t.id) || null}))};
}

async function submitRun(db,env,input) {
  const runKey=typeof input?.runKey==='string'?input.runKey:'';
  if (!/^[a-f0-9]{32}$/.test(runKey)) throw Error('Bitte die Seite neu laden.');
  const vehicle=await vehicleById(db,input.vehicleId);
  if (!vehicle) throw Error('Dieses Fahrzeug ist nicht mehr angelegt.');
  const template=(await loadTemplates(db,env)).find(t=>t.id===input.templateId);
  if (!template || template.status!=='aktiv' || !applies(template,vehicle)) throw Error('Diese Checkliste ist für das Fahrzeug nicht (mehr) freigegeben.');
  if (template.revision!==input.revision) throw Error('Die Checkliste wurde während deines Checks geändert. Bitte die Seite neu laden; deine Häkchen bleiben erhalten, soweit die Positionen gleich sind.');
  const checker=text(input.checker,80);
  if (!checker) throw Error('Bitte deinen Namen eintragen.');
  const all=positions(template), byKey=new Map(all.map(p=>[p.key,p]));
  if (!Array.isArray(input.problems) || input.problems.length>all.length) throw Error('Ungültige Abweichungen.');
  const seen=new Set();
  const problems=input.problems.map(problem=>{
    const position=byKey.get(problem?.key);
    if (!position || seen.has(problem.key) || !problemKinds[problem.kind]) throw Error('Ungültige Abweichung. Bitte die Seite neu laden.');
    seen.add(problem.key);
    return {key:position.key,section:position.section,bag:position.bag,qty:position.qty,text:position.text,kind:problem.kind,note:text(problem.note,300)};
  });
  // Jede Position muss bestätigt oder als Abweichung gemeldet sein.
  if (!Number.isInteger(input.confirmed) || input.confirmed+problems.length!==all.length) throw Error('Bitte alle Abschnitte abschließen.');
  const saved=await db.prepare(`INSERT INTO checklist_runs(id,template_id,template_title,template_revision,vehicle_id,vehicle_name,checker,submitted_at,total,problem_count,problems,remark,resolved_at,resolved_by)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING`)
    .bind(runKey,template.id,template.title,template.revision,vehicle.id,vehicle.name,checker,Date.now(),all.length,problems.length,
      JSON.stringify(problems),text(input.remark,1000),problems.length?null:Date.now(),'').run();
  return {received:true,duplicate:!saved.meta.changes,problems:problems.length,total:all.length};
}

// Für die Verwaltung: Fälligkeit je Fahrzeug und Vorlage, offene Abweichungen, letzte Checks.
async function checklistOverview(db,env,now=Date.now()) {
  const templates=(await loadTemplates(db,env)).filter(t=>t.status==='aktiv');
  const {results:vehicles}=await db.prepare('SELECT id,name,type FROM fleet_assets AS vehicles ORDER BY name COLLATE NOCASE').all();
  const {results:latest}=await db.prepare(`SELECT vehicle_id AS vehicleId,template_id AS templateId,max(submitted_at) AS at FROM checklist_runs GROUP BY vehicle_id,template_id`).all();
  const lastAt=new Map(latest.map(row=>[row.vehicleId+'\n'+row.templateId,row.at]));
  const due=[];
  for (const vehicle of vehicles) for (const t of templates) {
    if (!applies(t,vehicle)) continue;
    const at=lastAt.get(vehicle.id+'\n'+t.id) || null, days=intervalDays[t.interval];
    const dueAt=days && at?at+days*86400000:null;
    due.push({vehicleId:vehicle.id,vehicleName:vehicle.name,templateId:t.id,templateTitle:t.title,interval:t.interval,lastCheck:at,dueAt,
      state:!days?'ohne':!at?'nie':dueAt<now?'faellig':dueAt-now<7*86400000?'bald':'ok'});
  }
  const parse=row=>({...row,problems:JSON.parse(row.problems)});
  const open=(await db.prepare('SELECT '+runColumns+' FROM checklist_runs WHERE resolved_at IS NULL ORDER BY submitted_at DESC LIMIT 100').all()).results.map(parse);
  const recent=(await db.prepare('SELECT '+runColumns+' FROM checklist_runs ORDER BY submitted_at DESC LIMIT 30').all()).results.map(parse);
  return {due,open,recent,problemKinds};
}

async function resolveRun(db,input,actor) {
  if (typeof input?.id!=='string') throw Error('Ungültiger Check.');
  const result=await db.prepare('UPDATE checklist_runs SET resolved_at=?,resolved_by=? WHERE id=? AND resolved_at IS NULL').bind(Date.now(),actor || '',input.id).run();
  if (!result.meta.changes) throw Error('Dieser Check ist schon erledigt oder nicht mehr vorhanden.');
}

// Auffüllen ohne Anmeldung: Wer nach dem Check Material nachlegt, hakt die Abweichung über den
// QR-Code des Fahrzeugs ab. Sind alle Abweichungen eines Checks aufgefüllt, gilt er als erledigt.
async function refillRun(db,input) {
  const id=typeof input?.id==='string'?input.id:'';
  const name=text(input?.name,80);
  if (!name) throw Error('Bitte deinen Namen eintragen.');
  if (!/^[a-f0-9]{32}$/.test(id) || !Array.isArray(input.keys) || !input.keys.length || input.keys.length>1000) throw Error('Ungültige Angabe. Bitte die Seite neu laden.');
  const row=await db.prepare('SELECT problems,resolved_at FROM checklist_runs WHERE id=?').bind(id).first();
  if (!row) throw Error('Dieser Check ist nicht mehr vorhanden. Bitte die Seite neu laden.');
  if (row.resolved_at) return {open:0};
  const keys=new Set(input.keys.filter(key=>typeof key==='string')), at=Date.now();
  const problems=JSON.parse(row.problems).map(p=>keys.has(p.key) && !p.fixed?{...p,fixed:true,fixedAt:at,fixedBy:name}:p);
  const open=problems.filter(p=>!p.fixed).length;
  await db.prepare('UPDATE checklist_runs SET problems=?,resolved_at=?,resolved_by=? WHERE id=? AND resolved_at IS NULL')
    .bind(JSON.stringify(problems),open?null:at,open?'':name+' (aufgefüllt)',id).run();
  return {open};
}
async function deleteRun(db,input) {
  if (typeof input?.id!=='string') throw Error('Ungültiger Check.');
  const result=await db.prepare('DELETE FROM checklist_runs WHERE id=?').bind(input.id).run();
  if (!result.meta.changes) throw Error('Dieser Check ist nicht mehr vorhanden.');
}

export {refillRun,deleteRun,checklistsForVehicle,submitRun,checklistOverview,resolveRun,positions,applies,problemKinds,intervalDays};
