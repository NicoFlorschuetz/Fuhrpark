import {access,adminAddress,assignedName,berlin,calendarAccount,encoder,google,headers,instant,json,periodLabel,setting} from './worker.mjs';
import {shiftVisitDay} from './workshop.mjs';
import {tenant} from './tenant.mjs';
const gmailScope = 'https://www.googleapis.com/auth/gmail.send';

function recipientAddress(value) {
  if (typeof value !== 'string' || value.length > 254 || !/^[A-Z0-9.!#$%&'*+\/=?^_`{|}~-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)+$/i.test(value) || /[\r\n]/.test(value)) {
    throw Error('Bitte eine gültige E-Mail-Adresse angeben.');
  }
  return value;
}

function base64Utf8(text) {
  const bytes=encoder.encode(text);
  let binary='';
  for (const byte of bytes) binary+=String.fromCharCode(byte);
  return btoa(binary);
}

const mailDefaults={adminRecipient:'',replyTo:'',new:true,revision:true,receipt:true,decision:true,cancel:true,
  adminCadence:'immediate',applicantCadence:'immediate',afterGroup:false};
const mailKinds=['new','revision','receipt','decision','cancel'];
let legacyMailOrigin='https://fuhrpark-wuerzburg.nifl01.chatgpt.site';
// Links in Mails zeigen auf die Adresse der Organisation, in der die Mail entsteht.
const linkOrigin=()=>tenant().base || legacyMailOrigin;
// Öffentliche Adresse für Links in Mails; auf eigenen Domains per PUBLIC_ORIGIN gesetzt.
function configureOrigin(env) {
  const origin=String(env?.PUBLIC_ORIGIN || '').trim().replace(/\/+$/,'');
  if (/^https:\/\/[a-z0-9.-]+$/i.test(origin)) legacyMailOrigin=origin;
}

async function mailPreferences(db) {
  return {...mailDefaults,...await setting(db,'mailPreferences')};
}

function validateMailPreferences(input) {
  const prefs={};
  for (const key of ['adminRecipient','replyTo']) {
    if (typeof input[key]!=='string') throw Error('Bitte die E-Mail-Adressen überprüfen.');
    prefs[key]=input[key].trim()?recipientAddress(input[key].trim()):'';
  }
  for (const key of [...mailKinds,'afterGroup']) {
    if (typeof input[key]!=='boolean') throw Error('Bitte die Benachrichtigungen prüfen.');
    prefs[key]=input[key];
  }
  for (const key of ['adminCadence','applicantCadence']) {
    if (!['immediate','hourly','daily'].includes(input[key])) throw Error('Ungültige Versandhäufigkeit.');
    prefs[key]=input[key];
  }
  return prefs;
}

async function publicMailOptions(db) {
  const prefs=await mailPreferences(db);
  const options={receipt:prefs.receipt,decision:prefs.decision,cancel:prefs.cancel};
  return {options,enabled:Object.values(options).some(Boolean) && !!await db.prepare("SELECT 1 FROM settings WHERE name='mailTokens'").first()};
}

async function describeJobs(db,jobs) {
  const ids=[...new Set(jobs.map(job=>job.request_id))];
  const groups=[...new Set(jobs.filter(job=>['new','receipt'].includes(job.kind)).map(job=>job.group_id))];
  const {results}=await db.prepare(`SELECT data FROM requests WHERE id IN (SELECT value FROM json_each(?))
    OR request_group IN (SELECT value FROM json_each(?)) ORDER BY req_start`)
    .bind(JSON.stringify(ids),JSON.stringify(groups)).all();
  const rows=results.map(r=>JSON.parse(r.data));
  const titles={new:'Neue Fahrzeuganfrage',revision:'Änderungswunsch eingegangen',receipt:'Fahrzeuganfrage eingegangen',decision:'Entscheidung zur Fahrzeuganfrage',cancel:'Stornierung einer Fahrzeugreservierung'};
  const sections=new Map();
  for (const job of jobs.slice().sort((a,b)=>a.created-b.created || a.id.localeCompare(b.id,'en',{numeric:true}))) {
    const admin=job.destination==='admin';
    const selected=rows.filter(row=>(admin || row.notifyEmail===job.destination) &&
      ((job.kind==='new' || job.kind==='receipt') && job.group_id ? row.requestGroup===job.group_id : row.id===job.request_id));
    for (const row of selected) {
      const event=job.event_data?JSON.parse(job.event_data):row;
      const switched=job.kind==='decision' && event.previousAssignment;
      const title=(switched?'Fahrzeugwechsel für deine Anfrage':titles[job.kind])+' · '+(row.reference || row.id.slice(0,10));
      if (!sections.has(title)) sections.set(title,{items:new Map(),link:admin?linkOrigin()+'/verwaltung':row.notifyStatusToken?linkOrigin()+'/status#'+row.notifyStatusToken:''});
      const detail=job.kind==='revision' && event.proposal?event.proposal:event;
      const info=admin?detail.name+' · '+detail.purpose:event.status+(event.changeDecision?' · '+event.changeDecision:'');
      const period=detail.allDay?periodLabel(detail.start.slice(0,10))+' bis '+periodLabel(shiftVisitDay(detail.end.slice(0,10),-1))+' · Ganztägig':periodLabel(detail.start)+' bis '+periodLabel(detail.end);
      if(switched){
        sections.get(title).items.set(job.id,[event.purpose,period,'Bisher: '+assignedName(event.previousAssignment),'Neu zugeteilt: '+assignedName(detail),info].filter(Boolean).join('\r\n'));
      }else sections.get(title).items.set(row.id,[assignedName(detail),period,info].join(' · '));
    }
  }
  return sections;
}

async function sendMail(db,destination,replyTo,subject,lines) {
  const encodedBody=base64Utf8(lines.join('\r\n')).match(/.{1,76}/g).join('\r\n');
  // Ohne festen Absender setzt Gmail die Adresse des verbundenen Kontos ein.
  const from=calendarAccount();
  const mime=[...(from?['From: '+from]:[]),'To: '+recipientAddress(destination),...(replyTo?['Reply-To: '+recipientAddress(replyTo)]:[]),'Subject: =?UTF-8?B?'+base64Utf8(subject)+'?=',
    'MIME-Version: 1.0','Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',encodedBody].join('\r\n');
  const raw=base64Utf8(mime).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
  await google('https://gmail.googleapis.com/gmail/v1/users/me/messages/send',{
    method:'POST',headers:{Authorization:'Bearer '+await access(db,'mailTokens'),'Content-Type':'application/json'},
    body:JSON.stringify({raw})
  });
}

// A digest becomes eligible at the next full hour or the next 08:00 in Würzburg.
function mailCutoffs(now=new Date()) {
  const local=berlin.format(now);
  const day=local.slice(11,13)>='08'?local.slice(0,10):new Date(Date.parse(local.slice(0,10)+'T12:00:00Z')-86400000).toISOString().slice(0,10);
  return {hour:Math.floor(now.getTime()/3600000)*3600,day:Date.parse(instant(day+'T08:00'))/1000};
}

async function claimMail(db,prefs) {
  const {hour,day}=mailCutoffs();
  // Claim a recipient's due messages in one statement so overlapping runs cannot claim the same batch.
  return (await db.prepare(`WITH candidates AS MATERIALIZED (
    SELECT q.*,q.rowid AS sequence,CASE WHEN kind='receipt' THEN 'immediate' WHEN destination='admin' THEN ? ELSE ? END AS cadence
    FROM mail_queue q WHERE ready<=unixepoch()
      AND (NOT ? OR kind NOT IN ('decision','cancel') OR NOT EXISTS (
        SELECT 1 FROM requests r WHERE r.request_group=q.group_id AND
        (r.req_status='Offen' OR json_type(r.data,'$.proposal')='object')))
  ), due AS MATERIALIZED (
    SELECT * FROM candidates WHERE cadence='immediate' OR created<CASE cadence WHEN 'hourly' THEN ? ELSE ? END
  ), head AS MATERIALIZED (SELECT * FROM due ORDER BY created,sequence LIMIT 1)
  UPDATE mail_queue SET ready=unixepoch()+600,attempts=attempts+1,last_error=NULL WHERE id IN (
    SELECT d.id FROM due d JOIN head h ON d.destination=h.destination AND d.cadence=h.cadence
    WHERE d.id=h.id OR d.cadence!='immediate' OR
      (? AND d.kind IN ('decision','cancel') AND h.kind IN ('decision','cancel') AND d.group_id=h.group_id)
    ORDER BY d.created,d.sequence LIMIT 100
  ) RETURNING *`).bind(prefs.adminCadence,prefs.applicantCadence,Number(prefs.afterGroup),hour,day,Number(prefs.afterGroup)).all()).results;
}

async function dispatchMail(db,env) {
  if (!await db.prepare("SELECT 1 FROM mail_queue WHERE ready<=unixepoch() LIMIT 1").first() || !await setting(db,'mailTokens')) return;
  const prefs=await mailPreferences(db);
  for (let i=0;i<6;i++) {
    const jobs=await claimMail(db,prefs);
    if (!jobs.length) return;
    const claims=JSON.stringify(jobs.map(({id,attempts})=>({id,attempts})));
    const claimed=`EXISTS(SELECT 1 FROM json_each(?) j WHERE json_extract(j.value,'$.id')=mail_queue.id
      AND json_extract(j.value,'$.attempts')=mail_queue.attempts)`;
    try {
      const sections=await describeJobs(db,jobs.filter(job=>prefs[job.kind]));
      if (sections.size) {
        const lines=[];
        for (const [title,section] of sections) {
          lines.push(title,...section.items.values());
          if (section.link) lines.push(section.link);
          lines.push('');
        }
        const destination=jobs[0].destination==='admin'?(prefs.adminRecipient || await adminAddress(db,env)):jobs[0].destination;
        await sendMail(db,destination,prefs.replyTo,sections.size===1?sections.keys().next().value:'Fuhrpark · Sammelbenachrichtigung',lines);
      }
      await db.prepare('DELETE FROM mail_queue WHERE '+claimed).bind(claims).run();
    } catch(error) {
      await db.prepare('UPDATE mail_queue SET ready=unixepoch()+?,last_error=? WHERE '+claimed)
        .bind(Math.min(3600,30*2**Math.min(jobs[0].attempts,7)),error.message,claims).run();
    }
  }
}

async function mailState(db,env) {
  const queue=await db.prepare('SELECT count(*) AS pending,max(last_error) AS error FROM mail_queue').first();
  return {enabled:!!await setting(db,'mailTokens'),...queue,preferences:await mailPreferences(db),adminAddress:await adminAddress(db,env)};
}
export {configureOrigin,gmailScope,recipientAddress,base64Utf8,mailDefaults,mailKinds,linkOrigin,mailPreferences,validateMailPreferences,publicMailOptions,describeJobs,sendMail,mailCutoffs,claimMail,dispatchMail,mailState};
