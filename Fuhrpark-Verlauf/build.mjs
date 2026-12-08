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
const worker = await readFile('worker.mjs', 'utf8');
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
await writeFile('dist/server/index.js', 'const materialPage = '+JSON.stringify(materialPage)+';\nconst page = '+JSON.stringify(html)+';\nconst publicPage = '+JSON.stringify(publicHtml)+';\n'+'const legalPages = '+JSON.stringify(legalPages)+';\n'+'const defectPage='+JSON.stringify(defectPage)+';\n'+qrLibrary+'\n'+replacementServer+'\n'+workshopServer+'\n'+defectServer+'\n'+materialServer+'\n'+fleet+'\n'+mail+'\n'+worker);
await copyFile('.openai/hosting.json','dist/.openai/hosting.json');
