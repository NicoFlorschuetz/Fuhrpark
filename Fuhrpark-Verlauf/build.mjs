import {bereiche, produktNavigation} from './produktbereiche.mjs';
import {mkdir, readFile, writeFile, copyFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {checkGlobals} from './tools/check-globals.mjs';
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
const workshopAdmin=await readFile('workshop-admin.js','utf8');
const defectPhoto=await readFile('defect-photo.js','utf8');
const defectAdmin=await readFile('defect-admin.js','utf8');
const operations=await readFile('operations.js','utf8');
const operationsCss=await readFile('operations.css','utf8');
const calendarAdmin=await readFile('calendar-admin.js','utf8');
const html = (await readPage('index.html')).replace('/* defect-admin */',()=>defectPhoto+'\n'+defectAdmin+'\n'+workshopAdmin+'\n'+operations).replace('/* operations-css */',()=>operationsCss);
const publicHtml = await readPage('request.html');
const defectPage=(await readPage('defect.html')).replace('/* defect-photo */',()=>defectPhoto);

// Generierte Seiten als echtes Modul; die Server-Logik importiert sie wie jede andere Datei.
const pages={productPages,productImages,directBookingPage,materialPage,page:html.replace('/* calendar-admin */',()=>calendarAdmin),publicPage:publicHtml,legalPages,defectPage};
await mkdir('generated',{recursive:true});
await writeFile('generated/pages.mjs',Object.entries(pages).map(([name,value])=>'export const '+name+' = '+JSON.stringify(value)+';').join('\n')+'\n');

// esbuild löst alle Imports auf und bricht bei fehlenden Exporten oder doppelten Namen ab.
await mkdir('dist/.openai', {recursive:true});
await build({entryPoints:['worker.mjs'],outfile:'dist/server/index.js',bundle:true,format:'esm',platform:'neutral',target:'es2022',
  legalComments:'none',logLevel:'warning'});
await checkGlobals('dist/server/index.js');
await copyFile('.openai/hosting.json','dist/.openai/hosting.json');
