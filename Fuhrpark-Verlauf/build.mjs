import {bereiche, produktNavigation} from './produktbereiche.mjs';
import {mkdir, readFile, readdir, writeFile, copyFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {existsSync} from 'node:fs';
import {checkGlobals} from './tools/check-globals.mjs';
const theme = await readFile('theme.css','utf8');
// Geteilte Browser-Module, für Seiten ohne eigenen Bundle-Schritt als einfaches Skript eingesetzt.
const asScript = source => source.replace(/^export \{[^}]*\};\n?/gm, '');
const bookingPeriod = asScript(await readFile('booking-period.js','utf8'));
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
  '/nutzungsbedingungen': await legalPage('Nutzungsbedingungen', 'nutzungsbedingungen.html'),
  '/impressum': await legalPage('Impressum', 'impressum.html'),
  '/support': await legalPage('Hilfe und Support', 'support.html')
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
for (const file of (await readdir('produktbilder')).filter(name => name.endsWith('.webp')).sort()) {
  const path = 'produktbilder/' + file;
  productImages['/' + path] = (await readFile(path)).toString('base64');
}
// Logo für fremde Seiten (z. B. die Cloudflare-Anmeldeseite), aus dem App-Icon erzeugt.
productImages['/logo.png'] = (await readFile('logo.png')).toString('base64');
const directBookingPage=await readPage('direct-booking.html');
const platformPage=productLayout(await readFile('plattform.html','utf8'));
// Migrationen für die Datenbanken neuer Organisationen (Durable Objects, siehe org-db.mjs).
const migrationFiles=(await readdir('drizzle')).filter(name=>/^\d{4}_.*\.sql$/.test(name)).sort();
const migrations=await Promise.all(migrationFiles.map(async name=>[name,await readFile('drizzle/'+name,'utf8')]));
const materialPage=await readPage('material.html');
// Verwaltungsoberfläche: Module unter admin/ werden zu einem Skript gebündelt und in die Seite eingesetzt.
await mkdir('generated',{recursive:true});
await build({entryPoints:['admin/index.js'],outfile:'generated/admin.js',bundle:true,format:'iife',platform:'browser',target:'es2020',
  legalComments:'none',logLevel:'warning'});
await checkGlobals('generated/admin.js',{browser:true,sourceType:'script'});
const adminScript=(await readFile('generated/admin.js','utf8')).replaceAll('</script','<\\/script');
const checklistCss=await readFile('admin/checklists.css','utf8');
const adminCss=await readFile('admin/admin.css','utf8')+'\n'+await readFile('admin/operations.css','utf8')+'\n'+checklistCss;
// Materialverwaltung: eigener kleiner Bundle mit dem Checklisten-Reiter.
await build({entryPoints:['admin/material-checklists.js'],outfile:'generated/material-checklists.js',bundle:true,format:'iife',platform:'browser',target:'es2020',legalComments:'none',logLevel:'warning'});
await checkGlobals('generated/material-checklists.js',{browser:true,sourceType:'script'});
const materialChecklists=(await readFile('generated/material-checklists.js','utf8')).replaceAll('</script','<\\/script');
const materialPageFull=materialPage.replace('/* checklists-css */',()=>checklistCss).replace('/* checklists-js */',()=>materialChecklists);
const html = (await readPage('index.html')).replace('/* admin-css */',()=>adminCss).replace('/* admin-js */',()=>adminScript);
const defectPhoto=asScript(await readFile('defect-photo.js','utf8'));
const publicHtml = await readPage('request.html');
const defectPage=(await readPage('defect.html')).replace('/* defect-photo */',()=>defectPhoto);
const checklistPage=await readPage('checkliste.html');

// Generierte Seiten als echtes Modul; die Server-Logik importiert sie wie jede andere Datei.
const pages={platformPage,productPages,productImages,directBookingPage,materialPage:materialPageFull,page:html,publicPage:publicHtml,legalPages,defectPage,checklistPage};
await mkdir('generated',{recursive:true});
await writeFile('generated/migrations.mjs','export const migrations = '+JSON.stringify(migrations)+';\n');
await writeFile('generated/pages.mjs',Object.entries(pages).map(([name,value])=>'export const '+name+' = '+JSON.stringify(value)+';').join('\n')+'\n');

// esbuild löst alle Imports auf und bricht bei fehlenden Exporten oder doppelten Namen ab.
await mkdir('dist/.openai', {recursive:true});
// Nur den Default-Export ausliefern: Cloudflare wertet jeden benannten Export als eigenen Einstiegspunkt.
await build({stdin:{contents:"export {default} from './worker.mjs';\nexport {OrgDatabase} from './org-db.mjs';",resolveDir:'.',sourcefile:'server-entry.mjs',loader:'js'},outfile:'dist/server/index.js',bundle:true,format:'esm',platform:'neutral',target:'es2022',external:['node:async_hooks'],
  legalComments:'none',logLevel:'warning'});
await checkGlobals('dist/server/index.js');
// hosting.json enthält die Sites-Projektzuordnung und liegt nicht im Repository.
if (existsSync('.openai/hosting.json')) await copyFile('.openai/hosting.json','dist/.openai/hosting.json');
else console.warn('Hinweis: .openai/hosting.json fehlt – Build nur für Tests, nicht zum Veröffentlichen.');
