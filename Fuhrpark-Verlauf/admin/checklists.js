// Reiter „Checklisten“: Vorlagen für Fahrzeugchecks ansehen und (Rolle Verwaltung) bearbeiten.
// Gespeichert wird je Vorlage über /api/checklists/save; die Revision schützt vor gleichzeitigen Änderungen.
import {$} from './dom.js';
import {checklistEnv} from './checklist-env.js';
const call=(...args)=>checklistEnv.call(...args), toast=(...args)=>checklistEnv.toast(...args);

// Farben der Modultaschen wie auf den Papierlisten.
const bagColors={rot:'#d93a2b',grün:'#4fa95c',lila:'#6b3a98',blau:'#3a5a99',schwarz:'#1c1c1c',gelb:'#f2df3a',
  orange:'#e8732f',magenta:'#b8288f',grau:'#b9b9b9',dunkelgrün:'#3f5b2c'};
const fleetTypes=['KTW','RTW','MTW','ELW','GW','Kommandowagen','Anhänger'];
const statusLabels={entwurf:'Entwurf',aktiv:'Aktiv'};

let templates=[], intervals=['monatlich'], loaded=false, loading=null;
// Bearbeitung: Kopie der Vorlage, Revision beim Öffnen, offene Abschnitte, ungespeicherte Änderungen.
let editing=null;

// Vorlagen bearbeiten: Verwaltung und Materialwart. Abweichungen erledigen: zusätzlich Disposition.
// Die Rechte kommen vom Server (Einstellungen → Rechte der Rollen) mit jeder Antwort.
let may={templates:false,resolve:false,delete:false};
const isAdmin=()=>may.templates;
const canWrite=()=>may.resolve;
let overview=null;
// Aufgeklappte Abschnitte der Ansicht bleiben beim automatischen Aktualisieren offen.
const openViews=new Set();
const clone=value=>JSON.parse(JSON.stringify(value));
const plural=(count,one,many)=>count+' '+(count===1?one:many);

function el(tag,props={},...children) {
  const node=document.createElement(tag);
  for (const [key,value] of Object.entries(props)) {
    if (value===undefined || value===null || value===false) continue;
    if (key==='class') node.className=value;
    else if (key==='text') node.textContent=value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2),value);
    else if (key==='value') node.value=value;
    else node.setAttribute(key,value===true?'':value);
  }
  for (const child of children) if (child!==null && child!==undefined && child!==false) node.append(child);
  return node;
}

// Abzuhakende Positionen: Unterpunkte zählen einzeln, Zwischenüberschriften nicht.
function countItems(items) {
  return items.reduce((sum,item)=>sum+(item.heading!==undefined?0:item.items?.length?countItems(item.items):1),0);
}
const totalItems=template=>template.sections.reduce((sum,section)=>sum+countItems(section.items),0);

// ---------- Ansicht ----------
function itemList(items) {
  const list=el('ul',{class:'check-items'});
  for (const item of items) {
    if (item.heading!==undefined) {list.append(el('li',{class:'check-heading',text:item.heading}));continue}
    const title=el('span',{text:item.text});
    if (item.color) title.prepend(el('span',{class:'bag-color',title:'Modultasche '+item.color,style:'background:'+(bagColors[item.color] || '#999')}));
    list.append(el('li',{class:'check-item'},el('span',{class:'check-qty',text:item.qty}),
      el('div',{class:'check-text'},title,item.note?el('small',{text:item.note}):null,item.items?.length?itemList(item.items):null)));
  }
  return list;
}

function scopeText(template) {
  return [...template.types,...template.vehicles].join(', ') || 'noch keine Fahrzeuge zugeordnet';
}

function viewCard(template) {
  const total=totalItems(template);
  const sections=el('div',{class:'checklist-sections'});
  for (const section of template.sections) {
    const count=countItems(section.items);
    const openKey=template.id+'\n'+section.title;
    const details=el('details',{},el('summary',{},el('strong',{text:section.title}),
      el('span',{text:count?plural(count,'Position','Positionen'):(section.note || 'leer')})));
    if (section.note && count) details.append(el('p',{class:'checklist-note',text:section.note}));
    if (section.items.length) details.append(itemList(section.items));
    details.append(el('p',{class:'checklist-confirm',text:'Abschluss: „Geprüft und in Ordnung“'}));
    details.open=openViews.has(openKey);
    details.addEventListener('toggle',()=>{if(details.open)openViews.add(openKey);else openViews.delete(openKey)});
    sections.append(details);
  }
  const toggle=el('button',{type:'button',class:'link',text:'Alle Abschnitte aufklappen',onclick:()=>{
    const all=[...sections.querySelectorAll('details')], open=!all.every(d=>d.open);
    for (const d of all) d.open=open;
    toggle.textContent=open?'Alle Abschnitte zuklappen':'Alle Abschnitte aufklappen';
  }});
  const actions=isAdmin()?el('div',{class:'toolbar checklist-actions'},
    el('button',{type:'button',class:'secondary',text:'Bearbeiten',onclick:()=>startEdit(template)}),
    el('button',{type:'button',class:'secondary',text:'Kopieren',onclick:()=>startEdit({...clone(template),id:'',title:template.title+' (Kopie)',status:'entwurf',revision:0})}),
    el('button',{type:'button',class:'link danger',text:'Löschen',onclick:()=>removeTemplate(template)})):null;
  const changed=template.updatedAt?'Zuletzt geändert '+new Date(template.updatedAt).toLocaleString('de-DE',{dateStyle:'medium',timeStyle:'short'})+(template.updatedBy?' von '+template.updatedBy:''):'';
  return el('article',{class:'card checklist-draft'},
    el('div',{class:'row'},el('h2',{text:template.title}),el('span',{class:'pill'+(template.status==='aktiv'?' ok':''),text:statusLabels[template.status] || 'Entwurf'})),
    template.intro?el('p',{text:template.intro}):null,
    el('p',{class:'checklist-meta',text:'Rhythmus: '+template.interval+' · '+plural(total,'Position','Positionen')+' in '+plural(template.sections.length,'Abschnitt','Abschnitten')+' · gilt für '+scopeText(template)}),
    template.source?el('p',{class:'checklist-source',text:'Quelle: '+template.source}):null,
    changed?el('p',{class:'checklist-source',text:changed}):null,
    actions,toggle,sections);
}

// ---------- Bearbeiten ----------
function startEdit(template) {
  if (editing?.dirty && !confirm('Deine ungespeicherten Änderungen an „'+(editing.draft.title || 'der neuen Checkliste')+'“ gehen verloren. Trotzdem wechseln?')) return;
  editing={draft:clone(template),revision:template.revision ?? 0,open:new Set(),dirty:false};
  render();
  $('checklistDrafts').querySelector('.checklist-editor')?.scrollIntoView({block:'start'});
}
function cancelEdit() {
  if (editing?.dirty && !confirm('Änderungen verwerfen?')) return;
  editing=null;render();
}
const touch=()=>{if(editing)editing.dirty=true};

function input(value,onchange,props={}) {
  return el('input',{type:'text',value:value ?? '',oninput:event=>{onchange(event.target.value);touch()},...props});
}
function iconButton(label,title,action,props={}) {
  return el('button',{type:'button',class:'icon-button','aria-label':title,title,text:label,onclick:action,...props});
}
function move(list,index,delta) {
  const target=index+delta;
  if (target<0 || target>=list.length) return;
  [list[index],list[target]]=[list[target],list[index]];
  touch();render();
}
function removeAt(list,index,label) {
  if (label && !confirm(label+' wirklich entfernen?')) return;
  list.splice(index,1);touch();render();
}
const newItem=()=>({qty:'1x',text:'',note:'',color:'',items:[]});

function colorSelect(item) {
  const select=el('select',{'aria-label':'Farbe der Modultasche',onchange:event=>{item.color=event.target.value;touch()}},
    el('option',{value:'',text:'– keine Farbe –'}),...Object.keys(bagColors).map(name=>el('option',{value:name,text:name})));
  select.value=item.color || '';
  return select;
}

function itemEditor(list,index,nested) {
  const item=list[index];
  const controls=[iconButton('↑','Nach oben',()=>move(list,index,-1),{disabled:index===0}),
    iconButton('↓','Nach unten',()=>move(list,index,1),{disabled:index===list.length-1})];
  if (item.heading!==undefined) {
    return el('div',{class:'edit-row edit-heading'},
      input(item.heading,value=>{item.heading=value},{'aria-label':'Zwischenüberschrift',placeholder:'Zwischenüberschrift, z. B. Kleines Seitenfach oben'}),
      ...controls,iconButton('✕','Zwischenüberschrift entfernen',()=>removeAt(list,index)));
  }
  item.items=item.items || [];
  const row=el('div',{class:'edit-row'+(nested?' edit-sub':'')},
    input(item.qty,value=>{item.qty=value},{'aria-label':'Menge',class:'edit-qty',placeholder:'1x'}),
    input(item.text,value=>{item.text=value},{'aria-label':'Bezeichnung',class:'edit-text',placeholder:'Bezeichnung'}),
    input(item.note,value=>{item.note=value},{'aria-label':'Hinweis',class:'edit-note',placeholder:'Hinweis (optional)'}),
    nested?null:colorSelect(item),
    ...controls,
    nested?null:iconButton('⤷','Unterpunkt hinzufügen (z. B. Inhalt einer Modultasche)',()=>{item.items.push(newItem());touch();render()}),
    iconButton('✕','Position entfernen',()=>removeAt(list,index,item.items.length?'„'+(item.text || 'Position')+'“ mit '+plural(item.items.length,'Unterpunkt','Unterpunkten'):null)));
  if (nested || !item.items.length) return row;
  return el('div',{class:'edit-group'},row,...item.items.map((_,at)=>itemEditor(item.items,at,true)));
}

function sectionEditor(sections,index) {
  const section=sections[index];
  const details=el('details',{class:'edit-section'});
  details.open=editing.open.has(index);
  const count=countItems(section.items);
  details.append(el('summary',{},el('strong',{text:section.title || 'Neuer Abschnitt'}),el('span',{text:plural(count,'Position','Positionen')})));
  const fill=()=>{
    if (details.dataset.filled) return;
    details.dataset.filled='1';
    details.append(
      el('div',{class:'edit-row edit-section-head'},
        input(section.title,value=>{section.title=value;details.querySelector('summary strong').textContent=value || 'Neuer Abschnitt'},{'aria-label':'Abschnittstitel',placeholder:'Abschnitt, z. B. Fach 3'}),
        input(section.note,value=>{section.note=value},{'aria-label':'Abschnittshinweis',placeholder:'Hinweis (optional)'}),
        iconButton('↑','Abschnitt nach oben',()=>moveSection(index,-1),{disabled:index===0}),
        iconButton('↓','Abschnitt nach unten',()=>moveSection(index,1),{disabled:index===sections.length-1}),
        iconButton('✕','Abschnitt entfernen',()=>{
          if (!confirm('Abschnitt „'+(section.title || 'Neuer Abschnitt')+'“ mit '+plural(count,'Position','Positionen')+' wirklich entfernen?')) return;
          editing.open=new Set([...editing.open].filter(at=>at!==index).map(at=>at>index?at-1:at));
          sections.splice(index,1);touch();render();
        })),
      el('div',{class:'edit-items'},...section.items.map((_,at)=>itemEditor(section.items,at,false))),
      el('div',{class:'toolbar'},
        el('button',{type:'button',class:'secondary',text:'+ Position',onclick:()=>{section.items.push(newItem());touch();render()}}),
        el('button',{type:'button',class:'secondary',text:'+ Zwischenüberschrift',onclick:()=>{section.items.push({heading:''});touch();render()}})));
  };
  details.addEventListener('toggle',()=>{if(details.open){editing.open.add(index);fill()}else editing.open.delete(index)});
  if (details.open) fill();
  return details;
}
function moveSection(index,delta) {
  const target=index+delta, sections=editing.draft.sections;
  if (target<0 || target>=sections.length) return;
  const wasOpen=editing.open.has(index), otherOpen=editing.open.has(target);
  editing.open.delete(index);editing.open.delete(target);
  if (wasOpen) editing.open.add(target);
  if (otherOpen) editing.open.add(index);
  move(sections,index,delta);
}

function scopeEditor(draft) {
  const vehicles=checklistEnv.vehicles() || [];
  const known=new Set(vehicles.map(vehicle=>vehicle.name.toLowerCase()));
  const chosen=new Set(draft.vehicles.map(name=>name.toLowerCase()));
  const box=(label,checked,onchange,hint)=>el('label',{class:'check-choice'},
    el('input',{type:'checkbox',checked,onchange:event=>{onchange(event.target.checked);touch()}}),label,hint?el('small',{text:hint}):null);
  const toggleVehicle=(name,on)=>{
    draft.vehicles=draft.vehicles.filter(entry=>entry.toLowerCase()!==name.toLowerCase());
    if (on) draft.vehicles.push(name);
  };
  const unknown=draft.vehicles.filter(name=>!known.has(name.toLowerCase()));
  return el('fieldset',{class:'checklist-scope'},el('legend',{text:'Gilt für'}),
    el('p',{class:'checklist-source',text:'Fahrzeugtypen gelten für alle Fahrzeuge dieses Typs; einzelne Fahrzeuge zusätzlich.'}),
    el('div',{class:'choice-grid'},...fleetTypes.map(type=>box(type,draft.types.includes(type),on=>{
      draft.types=draft.types.filter(entry=>entry!==type);if(on)draft.types.push(type);
    }))),
    el('div',{class:'choice-grid'},
      ...vehicles.map(vehicle=>box(vehicle.name,chosen.has(vehicle.name.toLowerCase()),on=>toggleVehicle(vehicle.name,on),vehicle.type)),
      ...unknown.map(name=>box(name,true,on=>toggleVehicle(name,on),'nicht in der Fahrzeugliste'))));
}

function editorCard() {
  const draft=editing.draft;
  const field=(label,control)=>el('label',{class:'edit-field'},el('span',{text:label}),control);
  const intervalSelect=el('select',{onchange:event=>{draft.interval=event.target.value;touch()}},...intervals.map(value=>el('option',{value,text:value})));
  intervalSelect.value=draft.interval || 'monatlich';
  const statusSelect=el('select',{onchange:event=>{draft.status=event.target.value;touch()}},
    el('option',{value:'entwurf',text:'Entwurf (für Helfer noch nicht sichtbar)'}),el('option',{value:'aktiv',text:'Aktiv'}));
  statusSelect.value=draft.status || 'entwurf';
  const save=el('button',{type:'button',text:'Speichern',onclick:()=>saveEdit(save)});
  return el('article',{class:'card checklist-editor'},
    el('div',{class:'row'},el('h2',{text:draft.id?'Checkliste bearbeiten':'Neue Checkliste'}),el('span',{class:'pill',text:'Bearbeitung'})),
    el('div',{class:'edit-grid'},
      field('Titel',input(draft.title,value=>{draft.title=value},{required:true,maxlength:80})),
      field('Rhythmus',intervalSelect),
      field('Status',statusSelect),
      field('Hinweis oben',input(draft.intro,value=>{draft.intro=value},{maxlength:300,placeholder:'z. B. Auf Sauberkeit, Funktion, Vollständigkeit und Verfall prüfen.'})),
      field('Quelle / Stand',input(draft.source,value=>{draft.source=value},{maxlength:300}))),
    scopeEditor(draft),
    el('h3',{text:'Abschnitte'}),
    el('p',{class:'checklist-source',text:'Abschnitt aufklappen zum Bearbeiten. ⤷ fügt einer Position Unterpunkte hinzu, z. B. den Inhalt einer Modultasche.'}),
    el('div',{class:'checklist-sections'},...draft.sections.map((_,index)=>sectionEditor(draft.sections,index))),
    el('div',{class:'toolbar'},el('button',{type:'button',class:'secondary',text:'+ Abschnitt',onclick:()=>{
      draft.sections.push({title:'',note:'',items:[]});editing.open.add(draft.sections.length-1);touch();render();
    }})),
    el('div',{class:'toolbar edit-footer'},save,el('button',{type:'button',class:'secondary',text:'Abbrechen',onclick:cancelEdit})));
}

// Leere Zeilen (z. B. versehentlich angelegt) fallen beim Speichern weg, statt den Server abzuweisen.
function prune(draft) {
  const keep=item=>item.heading!==undefined?item.heading.trim():item.text.trim();
  return {...draft,sections:draft.sections.map(section=>({...section,items:section.items.filter(keep)
    .map(item=>item.heading!==undefined?item:{...item,items:(item.items || []).filter(keep)})}))};
}

async function saveEdit(button) {
  const draft=prune(editing.draft);
  if (!draft.title.trim()) {toast('Bitte einen Titel eintragen.','error');return}
  if (draft.sections.some(section=>!section.title.trim())) {toast('Jeder Abschnitt braucht einen Titel.','error');return}
  button.disabled=true;
  try {
    const result=await call('/api/checklists/save',{template:draft,revision:editing.revision});
    templates=result.templates;editing=null;render();void loadOverview();
    toast('Checkliste „'+draft.title.trim()+'“ gespeichert.');
  } catch (error) {
    toast(error.message,'error');button.disabled=false;
  }
}

async function removeTemplate(template) {
  if (!confirm('Checkliste „'+template.title+'“ löschen? Das lässt sich nicht rückgängig machen.')) return;
  try {
    templates=(await call('/api/checklists/delete',{id:template.id,revision:template.revision,title:template.title})).templates;
    render();toast('Checkliste gelöscht.');
  } catch (error) {toast(error.message,'error')}
}

// ---------- Durchgeführte Checks: Auffüllen, Fälligkeit, Verlauf ----------
const when=ms=>new Date(ms).toLocaleString('de-DE',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});
const dateOnly=ms=>new Date(ms).toLocaleDateString('de-DE',{day:'2-digit',month:'2-digit',year:'numeric'});
const dueLabels={nie:['noch nie geprüft','warn'],faellig:['überfällig','bad'],bald:['bald fällig','warn'],ok:['erledigt','ok'],ohne:['ohne Rhythmus','']};

function problemList(run) {
  // Über den QR-Code schon aufgefüllte Abweichungen stehen unten und durchgestrichen.
  const sorted=[...run.problems].sort((a,b)=>Number(!!a.fixed)-Number(!!b.fixed));
  return el('ul',{class:'run-problems'},...sorted.map(p=>el('li',{class:p.fixed?'run-fixed':''},
    el('strong',{text:(p.qty?p.qty+' ':'')+p.text}),' – '+(overview.problemKinds[p.kind] || p.kind)+(p.note?': '+p.note:''),
    p.fixed?el('span',{class:'pill ok',text:'aufgefüllt'+(p.fixedBy?' von '+p.fixedBy:'')+(p.fixedAt?' · '+when(p.fixedAt):'')}):null,
    el('small',{text:[p.section,p.bag].filter(Boolean).join(' · ')}))));
}

function runsCard() {
  if (!overview) return null;
  const write=canWrite();
  const openRuns=overview.open.map(run=>el('article',{class:'run-open'},
    el('div',{class:'row'},el('div',{},el('strong',{text:run.vehicleName}),' · '+run.templateTitle,
      el('p',{class:'checklist-source',text:when(run.submittedAt)+' · geprüft von '+run.checker+' · '+openCount(run)+' von '+run.total+' Positionen noch aufzufüllen'})),
      el('div',{class:'toolbar'},write?el('button',{type:'button',class:'secondary',text:'Aufgefüllt / erledigt',onclick:event=>resolve(run,event.target)}):null,deleteButton(run))),
    problemList(run),run.remark?el('p',{class:'checklist-note',text:'Bemerkung: '+run.remark}):null));
  const dueRows=overview.due.filter(d=>d.state!=='ohne').sort((a,b)=>['faellig','nie','bald','ok'].indexOf(a.state)-['faellig','nie','bald','ok'].indexOf(b.state) || a.vehicleName.localeCompare(b.vehicleName));
  const table=el('div',{class:'tablewrap'},el('table',{},el('thead',{},el('tr',{},...['Fahrzeug','Checkliste','Zuletzt','Nächster Check',''].map(t=>el('th',{text:t})))),
    el('tbody',{},...dueRows.map(d=>el('tr',{},el('td',{text:d.vehicleName}),el('td',{text:d.templateTitle}),el('td',{text:d.lastCheck?dateOnly(d.lastCheck):'–'}),
      el('td',{},el('span',{class:'pill '+dueLabels[d.state][1],text:d.dueAt?(d.state==='faellig'?'seit ':'')+dateOnly(d.dueAt):dueLabels[d.state][0]})),
      el('td',{},el('a',{href:'/checkliste?fahrzeug='+encodeURIComponent(d.vehicleId)+'&liste='+encodeURIComponent(d.templateId)+(d.key?'&k='+encodeURIComponent(d.key):''),target:'_blank',rel:'noopener',text:'Check öffnen'})))))));
  const recent=overview.recent.length?el('details',{class:'run-history'},el('summary',{text:'Letzte Checks ('+overview.recent.length+')'}),
    el('ul',{},...overview.recent.map(historyItem))):null;
  return el('section',{class:'card checklist-runs'},
    el('h2',{text:'Zum Auffüllen'}),
    openRuns.length?el('div',{class:'run-list'},...openRuns):el('p',{class:'checklist-source',text:'Keine offenen Abweichungen.'}),
    el('h2',{text:'Fälligkeit'}),
    dueRows.length?table:el('p',{class:'checklist-source',text:'Noch keine aktive Checkliste mit Rhythmus. Setze eine Vorlage unten auf „Aktiv“, damit Helfer sie über den QR-Code des Fahrzeugs abhaken können.'}),
    recent);
}

const openCount=run=>run.problems.filter(p=>!p.fixed).length;
// Verlauf: je Check, was gefehlt hat und wann es von wem aufgefüllt wurde (für Verwaltung und Materialwart gleich).
function historyItem(run) {
  const fixed=run.problems.filter(p=>p.fixed).length, open=run.problems.length-fixed;
  const status=!run.problemCount?'alles in Ordnung'
    :run.problemCount+' Abweichung'+(run.problemCount===1?'':'en')+(fixed?' · '+fixed+' aufgefüllt':'')+(run.resolvedAt?' · erledigt':open?' · '+open+' offen':'');
  const head=[el('strong',{text:run.vehicleName}),' · '+run.templateTitle+' · '+when(run.submittedAt)+' · '+run.checker+' · ',
    el('span',{class:'pill '+(run.problemCount?(run.resolvedAt?'':'warn'):'ok'),text:status}),' ',deleteButton(run,true)];
  if (!run.problemCount) return el('li',{},...head);
  const closing=run.resolvedAt && open?el('p',{class:'checklist-source',text:'Als erledigt markiert '+when(run.resolvedAt)+(run.resolvedBy?' von '+run.resolvedBy:'')}):null;
  return el('li',{},el('details',{},el('summary',{},...head),problemList(run),closing));
}
function deleteButton(run,small) {
  if (!may.delete) return null;
  return el('button',{type:'button',class:'secondary'+(small?' run-delete':''),text:'Löschen',
    'aria-label':'Check löschen: '+run.vehicleName+', '+when(run.submittedAt),onclick:event=>removeRun(run,event.target)});
}
async function removeRun(run,button) {
  const label=run.vehicleName+' · '+run.templateTitle+' vom '+when(run.submittedAt)+' (geprüft von '+run.checker+')';
  if (!confirm('Diesen Check endgültig löschen?\n\n'+label+'\n\nEr verschwindet aus „Zum Auffüllen“, dem Verlauf und zählt nicht mehr für die Fälligkeit. Das lässt sich nicht rückgängig machen; im Änderungsprotokoll bleibt ein Eintrag.')) return;
  button.disabled=true;
  try {
    overview=await call('/api/checklist-runs/delete',{id:run.id});
    may=overview.may || may;renderRuns();toast('Check gelöscht: '+run.vehicleName+'.');
  } catch (error) {toast(error.message,'error');button.disabled=false}
}
async function resolve(run,button) {
  button.disabled=true;
  try {
    overview=await call('/api/checklist-runs/resolve',{id:run.id});
    renderRuns();toast('Als erledigt markiert: '+run.vehicleName+'.');
  } catch (error) {toast(error.message,'error');button.disabled=false}
}
function renderRuns() {
  const target=$('checklistRuns');
  if (target) target.replaceChildren(...[runsCard()].filter(Boolean));
}
async function loadOverview() {
  try {
    const next=await call('/api/checklist-overview');
    may=next.may || may;
    if (overview && JSON.stringify(next)===JSON.stringify(overview)) return;
    overview=next;renderRuns();
  } catch (error) {if(!overview)toast('Checks konnten nicht geladen werden: '+error.message,'error')}
}

// ---------- Laden und Anzeigen ----------
function render() {
  const target=$('checklistDrafts');
  if (!target) return;
  const top=isAdmin() && !editing?el('div',{class:'toolbar'},el('button',{type:'button',text:'+ Neue Checkliste',onclick:()=>startEdit({
    id:'',title:'',interval:'monatlich',status:'entwurf',intro:'',source:'',types:[],vehicles:[],sections:[{title:'',note:'',items:[]}],revision:0})})):null;
  const cards=templates.map(template=>editing && template.id && editing.draft.id===template.id?editorCard():viewCard(template));
  if (editing && !editing.draft.id) cards.unshift(editorCard());
  if (!cards.length) cards.push(el('p',{class:'notice',text:loaded?'Noch keine Checklisten angelegt.':'Checklisten werden geladen …'}));
  target.replaceChildren(...[top,...cards].filter(Boolean));
}

// Gleicher Stand für alle Rollen: beim Öffnen, beim Zurückkehren auf die Seite und jede Minute neu laden.
// Während der Bearbeitung bleibt die eigene Fassung stehen; eine fremde Änderung wird angekündigt.
let warnedRevision=null;
async function loadChecklists(force=false) {
  void loadOverview();
  if (loading) return loading;
  if (loaded && !force) {render();return}
  loading=(async()=>{
    try {
      const result=await call('/api/checklists');
      intervals=result.intervals || intervals;loaded=true;
      const before=JSON.stringify(may);may=result.may || may;
      if (before!==JSON.stringify(may) && !editing) {templates=result.templates;render();return}
      if (editing) {
        const theirs=result.templates.find(t=>t.id===editing.draft.id);
        if (editing.draft.id && theirs && theirs.revision!==editing.revision && warnedRevision!==theirs.revision) {
          warnedRevision=theirs.revision;
          toast('„'+theirs.title+'“ wurde inzwischen'+(theirs.updatedBy?' von '+theirs.updatedBy:'')+' geändert. Speichern ist erst nach „Abbrechen“ und erneutem Bearbeiten möglich.','error');
        }
        templates=result.templates;
        return;
      }
      if (JSON.stringify(result.templates)===JSON.stringify(templates)) return;
      templates=result.templates;render();
    } catch (error) {
      if (force!=='quiet') toast('Checklisten konnten nicht geladen werden: '+error.message,'error');
    } finally {loading=null;if(!loaded)render()}
  })();
  return loading;
}

const visible=()=>checklistEnv.isActive() && document.visibilityState==='visible' && checklistEnv.ready();
window.addEventListener('hashchange',()=>{if(checklistEnv.isActive() && checklistEnv.ready())void loadChecklists(true)});
document.addEventListener('visibilitychange',()=>{if(visible())void loadChecklists('quiet')});
setInterval(()=>{if(visible())void loadChecklists('quiet')},60000);
window.addEventListener('beforeunload',event=>{if(editing?.dirty){event.preventDefault();event.returnValue=''}});
// Rollen kennt die Seite erst nach dem ersten Zustand; bis dahin nicht laden.
const waitForState=setInterval(()=>{if(checklistEnv.ready()){clearInterval(waitForState);if(checklistEnv.isActive())void loadChecklists()}},200);

export {loadChecklists};
