// Reiter „Checklisten“: zeigt die Entwürfe aus checklist-drafts.js zum Abgleichen mit den Papierlisten.
import {$} from './dom.js';
import {checklistDrafts,countItems} from './checklist-drafts.js';

// Farben der Modultaschen wie auf den Papierlisten.
const bagColors={rot:'#d93a2b',grün:'#4fa95c',lila:'#6b3a98',blau:'#3a5a99',schwarz:'#1c1c1c',gelb:'#f2df3a',
  orange:'#e8732f',magenta:'#b8288f',grau:'#b9b9b9',dunkelgrün:'#3f5b2c'};

function el(tag,props={},...children) {
  const node=document.createElement(tag);
  for (const [key,value] of Object.entries(props)) {
    if (key==='class') node.className=value; else if (key==='text') node.textContent=value; else node.setAttribute(key,value);
  }
  for (const child of children) if (child) node.append(child);
  return node;
}

function itemList(items) {
  const list=el('ul',{class:'check-items'});
  for (const item of items) {
    if (item.heading) {list.append(el('li',{class:'check-heading',text:item.heading}));continue}
    const row=el('li',{class:'check-item'});
    row.append(el('span',{class:'check-qty',text:item.qty}));
    const body=el('div',{class:'check-text'});
    const title=el('span',{text:item.text});
    if (item.color) title.prepend(el('span',{class:'bag-color',title:'Modultasche '+item.color,style:'background:'+(bagColors[item.color] || '#999')}));
    body.append(title);
    if (item.note) body.append(el('small',{text:item.note}));
    if (item.items.length) body.append(itemList(item.items));
    row.append(body);
    list.append(row);
  }
  return list;
}

function draftCard(draft) {
  const total=draft.sections.reduce((sum,section)=>sum+countItems(section.items),0);
  const card=el('article',{class:'card checklist-draft'});
  const head=el('div',{class:'row'},el('h2',{text:draft.title}),el('span',{class:'pill',text:'Entwurf'}));
  const scope=[...draft.types,...draft.vehicles].join(', ') || 'noch keine Fahrzeuge zugeordnet';
  const meta=el('p',{class:'checklist-meta',text:'Rhythmus: '+draft.interval+' · '+total+' Positionen in '+draft.sections.length+' Abschnitten · gilt für '+scope});
  const toggle=el('button',{type:'button',class:'link',text:'Alle Abschnitte aufklappen'});
  const sections=el('div',{class:'checklist-sections'});
  for (const section of draft.sections) {
    const count=countItems(section.items);
    const details=el('details',{},el('summary',{},el('strong',{text:section.title}),el('span',{text:count?count+(count===1?' Position':' Positionen'):(section.note || 'leer')})));
    if (section.note && count) details.append(el('p',{class:'checklist-note',text:section.note}));
    if (section.items.length) details.append(itemList(section.items));
    details.append(el('p',{class:'checklist-confirm',text:'Abschluss: „Geprüft und in Ordnung“'}));
    sections.append(details);
  }
  toggle.addEventListener('click',()=>{
    const all=[...sections.querySelectorAll('details')], open=!all.every(d=>d.open);
    for (const d of all) d.open=open;
    toggle.textContent=open?'Alle Abschnitte zuklappen':'Alle Abschnitte aufklappen';
  });
  card.append(head,el('p',{text:draft.intro}),meta,el('p',{class:'checklist-source',text:'Quelle: '+draft.source}),toggle,sections);
  return card;
}

function renderChecklists() {
  const target=$('checklistDrafts');
  if (!target) return;
  target.replaceChildren(...checklistDrafts.map(draftCard));
}
renderChecklists();

export {renderChecklists};
