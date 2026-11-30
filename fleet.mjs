const vehicleTypes = ['KTW', 'RTW', 'MTW', 'ELW', 'GW', 'Kommandowagen'];

async function fleet(db, includeInspection = false) {
  const columns = includeInspection ? 'id, name, type, workshop, inspection_date AS inspectionDate, '+defectBlock+' AS defectBlocked' : 'id, name, type';
  const where = includeInspection ? '' : ' WHERE '+vehicleReady+" AND NOT EXISTS(SELECT 1 FROM workshop_visits WHERE vehicle_id=vehicles.id AND status='In der Werkstatt')";
  const {results} = await db.prepare('SELECT ' + columns + ' FROM vehicles' + where + ' ORDER BY name COLLATE NOCASE').all();
  return results;
}

async function vehicleFor(db, id, existing) {
  if (typeof id !== 'string' || !id || id.length > 100) throw Error('Bitte ein Fahrzeug auswählen.');
  const vehicle = await db.prepare('SELECT id,name FROM vehicles WHERE id=?').bind(id).first();
  if (vehicle) return vehicle;
  if (existing && id === (existing.vehicleId || existing.vehicle)) return {id, name: existing.vehicle};
  throw Error('Dieses Fahrzeug steht nicht zur Auswahl.');
}

async function saveVehicle(db, input) {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const {id, type, inspectionDate} = input;
  if (!name || name.length > 100 || !vehicleTypes.includes(type)) throw Error('Bitte Name und Fahrzeugtyp angeben.');
  if (inspectionDate !== '' && !validDate(inspectionDate)) throw Error('Bitte ein gültiges TÜV-Datum angeben.');
  if (id !== undefined && (typeof id !== 'string' || !id || id.length > 100)) throw Error('Ungültiges Fahrzeug.');
  const duplicate = await db.prepare('SELECT id FROM vehicles WHERE name=? COLLATE NOCASE AND id!=?').bind(name,id ?? '').first();
  if (duplicate) throw Error('Ein Fahrzeug mit diesem Namen ist bereits hinterlegt.');
  if (input.workshop !== undefined && !['0','1'].includes(input.workshop)) throw Error('Ungültiger Fahrzeugstatus.');
  const values = [name,type,inspectionDate || null,input.workshop ?? null,id ?? random()];
  const sql = id === undefined
    ? 'INSERT INTO vehicles(name,type,inspection_date,workshop,id) VALUES(?,?,?,coalesce(?,0),?)'
    : 'UPDATE vehicles SET name=?,type=?,inspection_date=?,workshop=coalesce(?,workshop) WHERE id=?';
  try {
    const result = await db.prepare(sql).bind(...values).run();
    if (!result.meta.changes) throw Error('Fahrzeug wurde nicht gefunden.');
  } catch (error) {
    if (error.message.includes('UNIQUE constraint failed')) throw Error('Ein Fahrzeug mit diesem Namen ist bereits hinterlegt.');
    throw error;
  }
}

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value+'T00:00:00Z');
  return Number.isFinite(+date) && date.toISOString().slice(0,10) === value;
}

async function calendarMonth(db, month) {
  const start = month+'-01';
  if (!validDate(start) || month < '1900-01' || month > '9998-12') throw Error('Bitte einen gültigen Monat auswählen.');
  const next = new Date(start+'T00:00:00Z');
  next.setUTCMonth(next.getUTCMonth()+1);
  const end = next.toISOString().slice(0,10);
  const {results} = await db.prepare(`SELECT data FROM requests
    WHERE json_extract(data,'$.status')='Freigegeben'
      AND json_extract(data,'$.start')<? AND json_extract(data,'$.end')>?
    ORDER BY json_extract(data,'$.start')`).bind(end+'T00:00',start+'T00:00').all();
  const reservations = results.map(({data})=>{
    const row = JSON.parse(data);
    return {id:row.id, googleEventId:row.googleEventId, title:row.vehicle+' · '+row.purpose,
      start:row.start, end:row.end, location:row.location, syncState:row.syncState};
  });
  const result = {reservations, events:[], googleError:''};
  try {
    const token = await access(db);
    const query = new URLSearchParams({
      timeMin:instant(start+'T00:00'), timeMax:instant(end+'T00:00'),
      singleEvents:'true', orderBy:'startTime', timeZone:'Europe/Berlin', maxResults:'250',
      fields:'nextPageToken,items(id,summary,start,end,location,extendedProperties(private(fuhrparkRequest,fuhrparkWorkshop)))'
    });
    const byRequest = new Map(reservations.map(row=>[row.id,row]));
    const byEvent = new Map(reservations.filter(row=>row.googleEventId).map(row=>[row.googleEventId,row]));
    do {
      const page = await eventAPI(token,'?'+query);
      for (const event of page.items || []) {
        if (event.extendedProperties?.private?.fuhrparkWorkshop) continue;
        const reservation = byRequest.get(event.extendedProperties?.private?.fuhrparkRequest) || byEvent.get(event.id);
        const start = event.start?.dateTime || event.start?.date;
        const end = event.end?.dateTime || event.end?.date;
        if (!start || !end) continue;
        const item = {title:event.summary || 'Google-Kalendertermin', start, end, location:event.location || ''};
        if (reservation) reservation.google = item;
        else result.events.push(item);
      }
      if (!page.nextPageToken) break;
      query.set('pageToken',page.nextPageToken);
    } while (true);
  } catch (error) {
    result.googleError = error.message;
  }
  return result;
}
