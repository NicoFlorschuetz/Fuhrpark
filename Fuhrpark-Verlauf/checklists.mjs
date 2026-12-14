// Checklisten-Vorlagen (z. B. Monatscheck KTW): gespeichert als ein Eintrag in settings, je Vorlage mit
// eigener Revision, damit zwei Personen sich beim Bearbeiten nicht gegenseitig überschreiben.
import {checklistDrafts} from './checklist-drafts.mjs';

const settingName='checklistTemplates';
const intervals=['wöchentlich','monatlich','vierteljährlich','halbjährlich','jährlich','vor jeder Fahrt'];
const statuses=['entwurf','aktiv'];
const bagColors=['','rot','grün','lila','blau','schwarz','gelb','orange','magenta','grau','dunkelgrün'];
const maxItems=1500;

const text=(value,max,label,required=false)=>{
  const result=typeof value==='string'?value.replace(/\s+/g,' ').trim():'';
  if (result.length>max) throw Error(label+' ist zu lang (höchstens '+max+' Zeichen).');
  if (required && !result) throw Error(label+' fehlt.');
  return result;
};
const list=(value,max,label)=>{
  if (value===undefined) return [];
  if (!Array.isArray(value)) throw Error(label+' ist ungültig.');
  if (value.length>max) throw Error('Zu viele Einträge bei '+label+' (höchstens '+max+').');
  return value;
};

function cleanItem(item,nested,count) {
  if (!item || typeof item!=='object') throw Error('Ungültige Position.');
  if ('heading' in item) {
    if (nested) throw Error('Innerhalb einer Modultasche gibt es keine Zwischenüberschriften.');
    return {heading:text(item.heading,100,'Zwischenüberschrift',true)};
  }
  const color=typeof item.color==='string'?item.color:'';
  if (!bagColors.includes(color)) throw Error('Unbekannte Farbe der Modultasche.');
  const sub=list(item.items,80,'Unterpunkte');
  if (nested && sub.length) throw Error('Unterpunkte lassen sich nicht weiter verschachteln.');
  if (++count.items>maxItems) throw Error('Die Checkliste ist zu lang (höchstens '+maxItems+' Positionen).');
  return {qty:text(item.qty,20,'Menge'),text:text(item.text,200,'Bezeichnung',true),note:text(item.note,200,'Hinweis'),color,
    items:sub.map(child=>cleanItem(child,true,count))};
}

// Prüft und bereinigt eine Vorlage aus dem Browser; unbekannte Felder fallen weg.
function cleanTemplate(input) {
  if (!input || typeof input!=='object') throw Error('Ungültige Checkliste.');
  const count={items:0};
  const interval=intervals.includes(input.interval)?input.interval:'monatlich';
  const status=statuses.includes(input.status)?input.status:'entwurf';
  return {
    title:text(input.title,80,'Titel',true),interval,status,
    intro:text(input.intro,300,'Hinweis oben'),source:text(input.source,300,'Quelle'),
    types:[...new Set(list(input.types,20,'Fahrzeugtypen').map(type=>text(type,40,'Fahrzeugtyp')).filter(Boolean))],
    vehicles:[...new Set(list(input.vehicles,60,'Fahrzeuge').map(name=>text(name,100,'Fahrzeug')).filter(Boolean))],
    sections:list(input.sections,80,'Abschnitte').map(section=>({
      title:text(section?.title,100,'Abschnittstitel',true),note:text(section?.note,200,'Abschnittshinweis'),
      items:list(section?.items,250,'Positionen').map(item=>cleanItem(item,false,count))
    }))
  };
}

// Würzburg startet mit den abgetippten Papierlisten als Entwurf, die Demo mit denselben Listen aktiv
// (zum Ausprobieren über den QR-Code); andere Organisationen mit einer leeren Liste.
function startTemplates(env) {
  const slug=env.ORG?.slug || 'juhw';
  if (slug!=='juhw' && slug!=='demo') return [];
  return checklistDrafts.map(draft=>({...draft,status:slug==='demo'?'aktiv':'entwurf',revision:0,updatedAt:0,updatedBy:''}));
}
async function loadTemplates(db,env) {
  const row=await db.prepare('SELECT value FROM settings WHERE name=?').bind(settingName).first();
  return row?JSON.parse(row.value):startTemplates(env);
}
function store(db,templates) {
  return db.prepare('INSERT INTO settings(name,value) VALUES(?,?) ON CONFLICT(name) DO UPDATE SET value=excluded.value')
    .bind(settingName,JSON.stringify(templates)).run();
}
const newID=()=>[...crypto.getRandomValues(new Uint8Array(8))].map(b=>b.toString(16).padStart(2,'0')).join('');

async function listChecklists(db,env) {
  return {templates:await loadTemplates(db,env),intervals,colors:bagColors.filter(Boolean)};
}

async function saveChecklist(db,env,input,actor) {
  const templates=await loadTemplates(db,env);
  const clean=cleanTemplate(input?.template);
  const id=typeof input?.template?.id==='string'?input.template.id:'';
  const index=id?templates.findIndex(template=>template.id===id):-1;
  if (id && index<0) throw Error('Diese Checkliste gibt es nicht mehr. Bitte neu laden.');
  if (index>=0 && templates[index].revision!==input.revision)
    throw Error('Die Checkliste wurde inzwischen von jemand anderem geändert. Bitte neu laden und deine Änderung wiederholen.');
  if (templates.some((template,at)=>at!==index && template.title.toLowerCase()===clean.title.toLowerCase()))
    throw Error('Es gibt schon eine Checkliste mit diesem Titel.');
  if (index<0 && templates.length>=40) throw Error('Höchstens 40 Checklisten.');
  const saved={id:index>=0?id:newID(),...clean,revision:index>=0?templates[index].revision+1:1,updatedAt:Date.now(),updatedBy:actor || ''};
  if (index>=0) templates[index]=saved; else templates.push(saved);
  await store(db,templates);
  return {templates,saved:saved.id};
}

async function deleteChecklist(db,env,input) {
  const templates=await loadTemplates(db,env);
  const index=templates.findIndex(template=>template.id===input?.id);
  if (index<0) return {templates};
  if (templates[index].revision!==input.revision) throw Error('Die Checkliste wurde inzwischen geändert. Bitte neu laden.');
  templates.splice(index,1);
  await store(db,templates);
  return {templates};
}

export {listChecklists,saveChecklist,deleteChecklist,cleanTemplate,loadTemplates,intervals};
