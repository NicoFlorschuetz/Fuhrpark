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

async function deliverMail(db,job,env,origin) {
  const destination=recipientAddress(job.destination==='admin'?env.FUHRPARK_ADMIN_EMAIL:job.destination);
  const summaryJob=job.kind==='receipt' || job.kind==='new' || job.kind==='decision';
  const {results}=await db.prepare(summaryJob && job.group_id
    ? "SELECT data FROM requests WHERE json_extract(data,'$.requestGroup')=? ORDER BY json_extract(data,'$.start')"
    : 'SELECT data FROM requests WHERE id=?').bind(summaryJob && job.group_id?job.group_id:job.request_id).all();
  if (!results.length) return;
  const rows=results.map(row=>JSON.parse(row.data));
  if (job.kind==='decision' && !rows.some(row=>row.id===job.request_id)) return;
  const first=rows[0],admin=job.destination==='admin';
  const titles={new:'Neue Fahrzeuganfrage',revision:'Änderungswunsch eingegangen',receipt:'Fahrzeuganfrage eingegangen',decision:'Entscheidung zur Fahrzeuganfrage'};
  const subject=titles[job.kind]+' · '+(first.reference || first.id.slice(0,10));
  const lines=[subject,''];
  for (const row of rows) {
    const detail=job.kind==='revision' && row.proposal?row.proposal:row;
    lines.push(detail.vehicle,'  '+periodLabel(detail.start)+' bis '+periodLabel(detail.end));
    if (admin) lines.push('  '+detail.name+' · '+detail.purpose);
    else lines.push('  '+row.status+(row.changeDecision?' · '+row.changeDecision:''));
  }
  if (admin) lines.push('','Zur Verwaltung: '+origin+'/verwaltung');
  else if (first.notifyStatusToken) lines.push('','Aktueller Status: '+origin+'/status#'+first.notifyStatusToken);
  const encodedBody=base64Utf8(lines.join('\r\n')).match(/.{1,76}/g).join('\r\n');
  const mime=['From: '+calendar,'To: '+destination,'Subject: =?UTF-8?B?'+base64Utf8(subject)+'?=',
    'MIME-Version: 1.0','Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',encodedBody].join('\r\n');
  const raw=base64Utf8(mime).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
  await google('https://gmail.googleapis.com/gmail/v1/users/me/messages/send',{
    method:'POST',headers:{Authorization:'Bearer '+await access(db,'mailTokens'),'Content-Type':'application/json'},
    body:JSON.stringify({raw})
  });
}

async function dispatchMail(db,env,origin) {
  if (!await setting(db,'mailTokens')) return;
  for (let i=0;i<6;i++) {
    const job=await db.prepare(`UPDATE mail_queue SET ready=unixepoch()+180,attempts=attempts+1,last_error=NULL
      WHERE id=(SELECT id FROM mail_queue WHERE ready<=unixepoch() ORDER BY created,id LIMIT 1)
      RETURNING *`).first();
    if (!job) return;
    try {
      await deliverMail(db,job,env,origin);
      await db.prepare('DELETE FROM mail_queue WHERE id=? AND attempts=?').bind(job.id,job.attempts).run();
    } catch(error) {
      await db.prepare('UPDATE mail_queue SET ready=unixepoch()+?,last_error=? WHERE id=? AND attempts=?')
        .bind(Math.min(3600,30*2**Math.min(job.attempts,7)),error.message,job.id,job.attempts).run();
      return;
    }
  }
}

async function mailState(db) {
  const queue=await db.prepare('SELECT count(*) AS pending,max(last_error) AS error FROM mail_queue').first();
  return {enabled:!!await setting(db,'mailTokens'),...queue};
}
