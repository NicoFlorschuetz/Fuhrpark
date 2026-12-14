// Erzeugt erfundene Beispieldaten für die Demo-Datenbank des Apple-Prüfzugangs und für Screenshots.
// Alle Termine liegen relativ zum heutigen Tag, damit die Demo immer aktuell aussieht.
// Aufruf: node tools/demo-seed.mjs <prüf-adresse> > demo.sql
//         npx wrangler d1 execute fuhrpark-demo --remote --file demo.sql
const review=(process.argv[2] || '').trim().toLowerCase();
if (!/^[^\s@]+@[^\s@]+$/.test(review)) { console.error('Bitte die Prüf-Adresse angeben.'); process.exit(1); }
const q=value=>value==null?'NULL':typeof value==='number'?String(value):"'"+String(value).replaceAll("'","''")+"'";
// Nur Hex-Zeichen: Der Server akzeptiert bei Änderungen ausschließlich 32-stellige Hex-IDs.
const id=n=>'de00'+String(n).padStart(28,'0');
const day=(offset,time)=>{const d=new Date(Date.now()+offset*86400000);return d.toISOString().slice(0,10)+(time?'T'+time:'')};
const now=Date.now();
const out=['DELETE FROM requests;','DELETE FROM vehicle_defects;','DELETE FROM material_reports;','DELETE FROM workshop_visits;',
  'DELETE FROM vehicle_handovers;','DELETE FROM trailers;','DELETE FROM vehicles;','DELETE FROM users;','DELETE FROM audit_log;',
  "DELETE FROM oauth_states WHERE id NOT LIKE 'device-session:%';"];
const vehicles=[
  [1,'KTW 1','KTW','WÜ-FP 101',day(140),12480],[2,'KTW 2','KTW','WÜ-FP 102',day(25),48210],
  [3,'RTW 1','RTW','WÜ-FP 201',day(300),83150],[4,'MTW 1','MTW','WÜ-FP 301',day(80),22790],
  [5,'ELW 1','ELW','WÜ-FP 401',day(210),9640],[6,'GW-San','GW','WÜ-FP 501',day(-3),61020]];
for (const [n,name,type,plate,inspection,km] of vehicles)
  out.push(`INSERT INTO vehicles(id,name,type,license_plate,inspection_date,odometer,initial_odometer,workshop) VALUES(${[id(n),name,type,plate,inspection,km,km,n===6?1:0].map(q)});`);
out.push(`INSERT INTO trailers(id,name,license_plate,inspection_date,tow_ids,workshop) VALUES(${[id(7),'Anhänger Zelt','WÜ-FP 601',day(400),JSON.stringify([id(4),id(6)]),0].map(q)});`);
const requests=[
  [1,'Sanitätsdienst Stadtfest','Lena Berger','Marktplatz',0,'08:00',0,'18:00','Freigegeben'],
  [3,'Ausbildung Erste Hilfe','Jonas Keller','Ausbildungszentrum',1,'17:00',1,'21:30','Freigegeben'],
  [4,'Fahrt zur Jugendfreizeit','Mira Schulz','Jugendhaus Nord',2,'09:00',4,'16:00','Offen'],
  [2,'Sanitätsdienst Fußballspiel','Tim Wagner','Sportpark',3,'13:00',3,'19:00','Offen'],
  [5,'Übung Einsatzleitung','Sara Hoffmann','Feuerwache Süd',5,'18:00',5,'22:00','Freigegeben'],
  [1,'Blutspendetermin','Paul Richter','Gemeindehaus',6,'10:00',6,'17:00','Offen'],
  [4,'Materialtransport Lager','Anna Klein','Lager Ost',-2,'08:00',-2,'12:00','Freigegeben'],
  [2,'Konzert Sanitätsdienst','Felix Braun','Stadthalle',8,'17:00',8,'23:30','Abgelehnt']];
requests.forEach(([v,purpose,name,location,sd,st,ed,et,status],i)=>{
  const vehicle=vehicles.find(x=>x[0]===v);
  const data={vehicleId:id(v),vehicle:vehicle[1],purpose,name,location,start:day(sd,st),end:day(ed,et),notes:i===2?'Rückfahrt am Sonntag':'',
    admin:status==='Abgelehnt'?'Fahrzeug ist an diesem Abend bereits verplant.':'',requestedType:vehicle[2],quantity:1,position:1,
    id:id(100+i),eventKey:id(200+i),requestGroup:id(300+i),reference:'D-'+String(1040+i),status,syncState:'none'};
  out.push(`INSERT INTO requests(id,data,version) VALUES(${q(data.id)},${q(JSON.stringify(data))},1);`);
});
// Eine Sammelanfrage mit mehreren Terminen und Fahrzeugen.
[[1,10,'Freigegeben'],[2,10,'Freigegeben'],[1,11,'Offen'],[2,11,'Offen']].forEach(([v,offset,status],i)=>{
  const vehicle=vehicles.find(x=>x[0]===v);
  const data={vehicleId:id(v),vehicle:vehicle[1],purpose:'Sanitätsdienst Weihnachtsmarkt',name:'Lena Berger',location:'Marktplatz',
    start:day(offset,'14:00'),end:day(offset,'22:00'),notes:'',admin:'',requestedType:vehicle[2],quantity:2,position:i%2+1,
    id:id(120+i),eventKey:id(220+i),requestGroup:id(320),reference:'D-1050',status,syncState:'none'};
  out.push(`INSERT INTO requests(id,data,version) VALUES(${q(data.id)},${q(JSON.stringify(data))},1);`);
});
const history=(text)=>JSON.stringify([{at:now-86400000,action:text}]);
out.push(`INSERT INTO vehicle_defects(id,vehicle_id,callsign,description,assessment,contact,created_at,status,blocked,history,public_title,workshop_required) VALUES(${[id(400),id(2),'KTW 2','Linker Außenspiegel lässt sich nicht mehr einstellen.','Bedingt','Tim Wagner',now-2*3600000,'Neu',0,'[]','Außenspiegel links',0].map(q)});`);
out.push(`INSERT INTO vehicle_defects(id,vehicle_id,callsign,description,assessment,contact,created_at,status,blocked,history,public_title,workshop_required) VALUES(${[id(401),id(6),'GW-San','Bremsen quietschen stark beim Anfahren.','Nein','Anna Klein',now-3*86400000,'In Bearbeitung',1,history('Fahrzeug gesperrt'),'Bremsen',1].map(q)});`);
out.push(`INSERT INTO material_reports(id,vehicle_id,callsign,item,issue,description,assessment,contact,created_at,status,blocked,public_title,history) VALUES(${[id(500),id(1),'KTW 1','Absaugpumpe','Defekt','Akku lädt nicht mehr vollständig.','Bedingt','Lena Berger',now-5*3600000,'Neu',0,'Absaugpumpe','[]'].map(q)});`);
out.push(`INSERT INTO material_reports(id,vehicle_id,callsign,item,issue,description,assessment,contact,created_at,status,blocked,public_title,history) VALUES(${[id(501),id(3),'RTW 1','Sauerstoffflasche 2 l','Fehlt','Nach Einsatz nicht ersetzt.','Nein','Jonas Keller',now-26*3600000,'Neu',1,'Sauerstoff','[]'].map(q)});`);
out.push(`INSERT INTO workshop_visits(id,vehicle_id,callsign,shop,kind,start,finish,status,defects,version,synced) VALUES(${[id(600),id(6),'GW-San','Autohaus Muster','Reparatur',day(-1,'08:00'),day(2,'16:00'),'In der Werkstatt',JSON.stringify([id(401)]),1,1].map(q)});`);
out.push(`INSERT INTO workshop_visits(id,vehicle_id,callsign,shop,kind,start,finish,status,defects,version,synced) VALUES(${[id(601),id(2),'KTW 2','Prüfstelle Nord','HU/AU',day(20,'09:00'),day(20,'12:00'),'Geplant','[]',1,1].map(q)});`);
out.push(`INSERT INTO users(email,name,roles) VALUES(${q(review)},'App Review','["admin","material"]');`);
for (const [email,name,roles] of [['disposition@example.com','Maria Disposition','["dispatch"]'],['lager@example.com','Lukas Lager','["material"]'],['einsicht@example.com','Eva Einsicht','["viewer"]']])
  out.push(`INSERT INTO users(email,name,roles) VALUES(${[email,name,roles].map(q)});`);
console.log(out.join('\n'));
