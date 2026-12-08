import {$,todayKey} from './dom.js';
import {calendarMonth,calendarTime,call,loadCalendar,selectedDay,setSelectedDay,toast,vehicles} from './main.js';
import {bookingPeriodControls,bookingPeriodLabel,moveBookingDay} from '../booking-period.js';
const calendarEndpoints={source:'/api/calendar/sources',link:'/api/calendar/links',entry:'/api/calendar/entries'};
let calendarConfig={sources:[],links:[]};
function calendarCars(select,empty,value=''){
  select.replaceChildren(new Option(empty,''));
  for(const car of vehicles)select.add(new Option(car.name,car.id));
  select.value=value;
}
function calendarButton(text,action){
  const button=document.createElement('button');button.type='button';button.className='secondary';button.textContent=text;button.onclick=action;return button;
}
function calendarRow(container,title,actions,color){
  const row=document.createElement('li'),label=document.createElement('span');
  label.textContent=title;if(color)label.style.borderInlineStart='5px solid '+color;
  row.append(label,...actions);container.append(row);
}
async function reloadCalendarConfig(){
  try{
    calendarConfig=await call('/api/calendar/settings');
    drawCalendarChoices(calendarConfig.displaySources);
    drawTargetSettings(calendarConfig.targetOptions);
    const cars=new Map(vehicles.map(v=>[v.id,v.name]));
    for(const [kind,rows] of [['source',calendarConfig.sources],['link',calendarConfig.links]]){
      const list=$(kind+'CalendarList');list.replaceChildren();
      for(const row of rows){
        const actions=[];
        if(kind==='source')actions.push(calendarButton('Bearbeiten',()=>openCalendarItem(kind,row)));
        actions.push(calendarButton(kind==='link'?'Widerrufen':'Entfernen',()=>deleteCalendarItem(kind,row)));
        const scope=row.vehicleId?(cars.get(row.vehicleId) || row.vehicleId):(kind==='link'?'Gesamter Fuhrpark':'Nur anzeigen');
        calendarRow(list,row.name+' · '+scope,actions,row.color);
      }
    }
  }catch(e){$('calendarConfigNotice').textContent=e.message}
}
function drawCalendarChoices(sources){
  const list=$('displayCalendarChoices');
  list.replaceChildren();
  for(const source of sources){
    const label=document.createElement('label');
    label.className='mailToggle';
    const box=document.createElement('input');
    box.type='checkbox';box.value=source.id;box.checked=source.available && source.visible;box.disabled=!source.available;
    label.append(box,source.name+(source.available?'':' (nicht verbunden)'));
    list.append(label);
  }
  $('displayCalendarSettings').disabled=false;
}
$('displayCalendarChoices').onchange=async event=>{
  const box=event.target;
  const visible=box.checked;
  $('displayCalendarSettings').disabled=true;
  $('displayCalendarNotice').textContent='Auswahl wird gespeichert …';
  try{
    await call('/api/calendar/display',{sourceId:box.value,visible});
    $('displayCalendarNotice').textContent='Kalenderauswahl gespeichert.';
    if(!$('calendar').classList.contains('hidden'))await loadCalendar();
  }catch(e){
    box.checked=!visible;
    $('displayCalendarNotice').textContent=e.message;
  }finally{$('displayCalendarSettings').disabled=false}
};
const targetLabels={fleet:'Eigener Fuhrparkkalender',google:'Google Kalender',both:'Beide Kalender'};
function fillTargetSelect(select,value,googleWritable){
  select.replaceChildren();
  for(const [key,label] of Object.entries(targetLabels)){
    const option=new Option(label,key);
    option.disabled=key!=='fleet' && !googleWritable;
    select.add(option);
  }
  select.value=value;
}
function drawTargetSettings(options){
  const list=$('targetSelects');
  list.replaceChildren();
  for(const [kind,title] of Object.entries({booking:'Fahrzeugbuchungen und freigegebene Anfragen',workshop:'Werkstatttermine',entry:'Planungstermine'})){
    const select=document.createElement('select'),label=document.createElement('label');
    label.append(title,select);list.append(label);
    fillTargetSelect(select,options.defaults[kind],options.googleWritable);
    select.onchange=async()=>{
      $('calendarTargets').disabled=true;
      try{
        const saved=await call('/api/calendar/targets',{kind,target:select.value});
        calendarConfig.targetOptions=saved;drawTargetSettings(saved);
        $('targetNotice').textContent='Zielkalender gespeichert.';
      }catch(e){select.value=options.defaults[kind];$('targetNotice').textContent=e.message}
      finally{$('calendarTargets').disabled=false}
    };
  }
  $('calendarTargets').disabled=false;
  $('targetNotice').textContent=options.googleWritable?'':'Für Google-Ziele die Verbindung und das Schreibrecht prüfen.';
}
function openCalendarItem(kind,row={},day=null){
  const form=$('calendarItemForm');form.reset();form.dataset.kind=kind;form.dataset.id=row.id || '';form.dataset.version=row.version || '';
  const isEntry=kind==='entry',isSource=kind==='source';
  $('calendarItemHeading').textContent=(isEntry?'Eigener Termin':isSource?'Externer Kalender':'Kalender-Abo')+(row.id?' bearbeiten':' anlegen');
  $('calendarItemName').value=row.title || row.name || '';
  $('calendarDayDetails').hidden=!day;
  if(isEntry){
    const options=calendarConfig.targetOptions;
    form.dataset.requestKey=crypto.randomUUID().replaceAll('-','');
    fillTargetSelect($('entryTarget'),row.id?(row.calendarTarget || 'fleet'):options.defaults.entry,options.googleWritable);
    $('entryTarget').disabled=Boolean(row.id);
    if(!row.id && !options.googleWritable)$('entryTarget').value='fleet';
  }
  $('calendarSourceFields').hidden=!isSource;$('calendarPeriodFields').hidden=!isEntry;$('calendarScope').hidden=isEntry;
  $('calendarSourceURL').required=isSource && !row.id;
  $('calendarSourceURL').placeholder=row.id?'Leer lassen, um den Link beizubehalten':'https://…';
  $('calendarSourceColor').value=row.color || '#526fba';
  calendarCars($('calendarScopeSelect'),isSource?'Nur anzeigen':'Gesamter Fuhrpark',row.vehicleId);
  $('calendarScopeLabel').textContent=isSource?'Fahrzeug durch belegte Termine sperren':'Umfang des Abos';
  bookingPeriodControls($('calendarAllDay'),$('calendarItemStart'),$('calendarItemEnd'),{
    allDay:row.allDay ?? false,start:row.start || (day || todayKey())+'T08:00',end:row.end || (day || todayKey())+'T09:00'});
  $('calendarItemError').textContent='';$('calendarItemDialog').showModal();
}
async function deleteCalendarItem(kind,row){
  const name=row.name || row.title;
  if(!confirm(name+(kind==='link'?' – diesen Abo-Link widerrufen?':' entfernen?')))return;
  try{
    const result=await call(calendarEndpoints[kind],{id:row.id,version:row.version,action:'delete'});
    if(kind==='link')$('newCalendarLink').hidden=true;
    if(kind==='entry')await loadCalendar();else await reloadCalendarConfig();
    toast(result.syncError || 'Kalendereintrag entfernt.',result.syncError?'error':'success');
  }catch(e){toast(e.message,'error')}
}
function drawOwnEntries(rows){
  const list=$('ownCalendarList');list.replaceChildren();
  $('ownCalendarGroup').hidden=!rows.length;
  for(const row of rows){
    const actions=[];
    if(!row.deletePending)actions.push(calendarButton('Bearbeiten',()=>openCalendarItem('entry',row)));
    if(row.syncState==='pending')actions.push(calendarButton('Abgleich wiederholen',async()=>{
      try{const result=await call(calendarEndpoints.entry,{id:row.id,version:row.version,action:'retry'});await loadCalendar();toast(result.syncError || 'Kalender aktualisiert.',result.syncError?'error':'success')}
      catch(e){toast(e.message,'error')}
    }));
    if(!row.deletePending)actions.push(calendarButton('Löschen',()=>deleteCalendarItem('entry',row)));
    const status=row.deletePending?'Löschung ausstehend':row.syncState==='pending'?'Google-Abgleich ausstehend':targetLabels[row.calendarTarget || 'fleet'];
    calendarRow(list,row.title+' · '+bookingPeriodLabel(row,calendarTime)+' · '+status,actions);
  }
}
$('calendarItemForm').onsubmit=async e=>{
  e.preventDefault();
  const form=e.currentTarget,kind=form.dataset.kind,input={};
  if(form.dataset.id){input.id=form.dataset.id;input.version=Number(form.dataset.version)}
  if(kind==='entry'){
    const a=$('calendarItemStart').value,b=$('calendarItemEnd').value,allDay=$('calendarAllDay').checked;
    if(!input.id)Object.assign(input,{requestKey:form.dataset.requestKey,calendarTarget:$('entryTarget').value});
    Object.assign(input,{title:$('calendarItemName').value,allDay,start:allDay?a+'T00:00':a,end:allDay?moveBookingDay(b,1)+'T00:00':b});
  }else{
    Object.assign(input,{name:$('calendarItemName').value,vehicleId:$('calendarScopeSelect').value});
    if(kind==='source')Object.assign(input,{url:$('calendarSourceURL').value,color:$('calendarSourceColor').value});
  }
  $('saveCalendarItem').disabled=true;
  try{
    const result=await call(calendarEndpoints[kind],input);
    $('calendarItemDialog').close();
    if(kind==='entry'){
      setSelectedDay(input.start.slice(0,10));calendarMonth.value=selectedDay.slice(0,7);await loadCalendar();
      toast(result.syncError?'Google-Abgleich ausstehend: '+result.syncError:'Gespeichert · '+targetLabels[result.calendarTarget],result.syncError?'error':'success');
    }
    else{
      if(kind==='link'){$('newCalendarLink').hidden=false;$('newCalendarLinkURL').value=result.url;$('newCalendarLinkURL').select()}
      await reloadCalendarConfig();
    }
  }catch(error){$('calendarItemError').textContent=error.message}
  finally{$('saveCalendarItem').disabled=false}
};
$('calendarItemClose').onclick=()=>$('calendarItemDialog').close();
$('addCalendarLink').onclick=()=>openCalendarItem('link');
$('addCalendarSource').onclick=()=>openCalendarItem('source');
$('addCalendarEntry').onclick=()=>openCalendarItem('entry',{},selectedDay || todayKey());
$('copyCalendarLink').onclick=async()=>{try{await navigator.clipboard.writeText($('newCalendarLinkURL').value);toast('Abo-Link kopiert.')}catch{$('newCalendarLinkURL').select()}};
export {calendarConfig,reloadCalendarConfig,targetLabels,openCalendarItem,drawOwnEntries};
