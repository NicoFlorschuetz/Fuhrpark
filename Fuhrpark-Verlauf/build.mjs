import {bereiche, produktNavigation} from './produktbereiche.mjs';
import {mkdir, readFile, writeFile, copyFile, readdir} from 'node:fs/promises';
const theme = await readFile('theme.css','utf8');
const bookingPeriod = await readFile('booking-period.js','utf8');
async function readPage(name) {
  return (await readFile(name,'utf8')).replace('/* shared-theme */',()=>theme).replace('/* booking-period */',()=>bookingPeriod);
}
const legalTemplate = await readPage('legal.html');
async function legalPage(title, filename) {
  const body = await readFile(filename, 'utf8');
  return legalTemplate.replaceAll('{{title}}', title).replace('{{body}}', () => body);
}
const legalPages = {
  '/datenschutz': await legalPage('Datenschutzerklärung', 'datenschutz.html'),
  '/nutzungsbedingungen': await legalPage('Nutzungsbedingungen', 'nutzungsbedingungen.html')
};
const productCSS = theme + '\n' + await readFile('produkt.css', 'utf8');
const productHeader = await readFile('produkt-kopf.html', 'utf8');
const productFooter = await readFile('produkt-fuss.html', 'utf8');
function productLayout(template, active) {
  const header = productHeader.replace('<!-- produkt-links -->', () => produktNavigation(active));
  return template.replace('/* produkt-design */', () => productCSS).replace('<!-- produkt-kopf -->', () => header)
    .replace('<!-- produkt-fuss -->', () => productFooter);
}
const productPages = {};
for (const name of ['willkommen', 'login']) {
  productPages[name] = productLayout(await readFile(name + '.html', 'utf8'));
}
const detailTemplate = await readFile('produkt-detail.html', 'utf8');
function productSections(sections) {
  return sections.map(([title, text]) => `<h3>${title}</h3><p>${text}</p>`).join('\n');
}
for (const page of bereiche) {
  const values = {
    ...page, ziel: page.aktion[1], aktion: page.aktion[0],
    funktionen: productSections(page.funktionen), ablauf: productSections(page.ablauf),
    weiterText: page.weiter[0], weiterZiel: page.weiter[1]
  };
  productPages['/produkt/' + page.slug] = productLayout(detailTemplate, page.slug)
    .replace(/{{(\w+)}}/g, (_, field) => values[field]);
}
const productImages = {};
for (const file of ['flottenhof.webp', 'mobil.webp', 'fahrzeuge.webp', 'ausstattung.webp', 'fuhrpark.webp']) {
  const path = 'produktbilder/' + file;
  productImages['/' + path] = (await readFile(path)).toString('base64');
}
const directBookingPage=await readPage('direct-booking.html');
const materialPage=await readPage('material.html');
const materialServer=await readFile('material.mjs','utf8');
const workshopAdmin=await readFile('workshop-admin.js','utf8');
const workshopServer=await readFile('workshop.mjs','utf8');
const replacementServer=await readFile('replacement-alerts.mjs','utf8');
const defectPhoto=await readFile('defect-photo.js','utf8');
const defectAdmin=await readFile('defect-admin.js','utf8');
const operations=await readFile('operations.js','utf8');
const operationsCss=await readFile('operations.css','utf8');
const html = (await readPage('index.html')).replace('/* defect-admin */',()=>defectPhoto+'\n'+defectAdmin+'\n'+workshopAdmin+'\n'+operations).replace('/* operations-css */',()=>operationsCss);
const publicHtml = await readPage('request.html');
const fleet = await readFile('fleet.mjs', 'utf8');
const mail = await readFile('mail.mjs','utf8');
const pushServer = await readFile('push.mjs','utf8');
const deviceSession = await readFile('ios-session.mjs','utf8');
const calendarAdmin=await readFile('calendar-admin.js','utf8');
const icalSource=await readFile('vendor/ical/ical.js','utf8');
const ical='const ICAL=(()=>{'+icalSource.replace('export { ICALmodule as default };','return ICALmodule;')+'})();';
const calendarService=await readFile('calendar-service.mjs','utf8');
const worker = (await readFile('mobile.mjs', 'utf8'))+'\n'+(await readFile('worker.mjs', 'utf8'));
const defectPage=(await readPage('defect.html')).replace('/* defect-photo */',()=>defectPhoto);
const defectServer=await readFile('defects.mjs','utf8');
const qrModules=[];
for (const file of (await readdir('vendor/qr')).filter(n=>n.endsWith('.js'))) {
  const source=await readFile('vendor/qr/'+file,'utf8');
  qrModules.push(JSON.stringify('./'+file.slice(0,-3))+':function(module,require){'+source+'\n}');
}
const qrLibrary="const QRCode=(()=>{const modules={"+qrModules.join(',')+"},cache={};function require(id){if (!cache[id]) {const mod={exports:{}};cache[id]=mod;modules[id](mod,require)}return cache[id].exports}return require('./index')})();";
await mkdir('dist/server', {recursive:true});
await mkdir('dist/.openai', {recursive:true});
await writeFile('dist/server/index.js', 'const productPages = '+JSON.stringify(productPages)+';\nconst productImages = '+JSON.stringify(productImages)+';\nconst directBookingPage = '+JSON.stringify(directBookingPage)+';\nconst materialPage = '+JSON.stringify(materialPage)+';\nconst page = '+JSON.stringify(html.replace('/* calendar-admin */',()=>calendarAdmin))+';\nconst publicPage = '+JSON.stringify(publicHtml)+';\n'+'const legalPages = '+JSON.stringify(legalPages)+';\n'+'const defectPage='+JSON.stringify(defectPage)+';\n'+ical+'\n'+calendarService+'\n'+qrLibrary+'\n'+replacementServer+'\n'+workshopServer+'\n'+defectServer+'\n'+materialServer+'\n'+fleet+'\n'+mail+'\n'+deviceSession+'\n'+pushServer+'\n'+worker);
await copyFile('.openai/hosting.json','dist/.openai/hosting.json');
