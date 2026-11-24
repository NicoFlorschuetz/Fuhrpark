import {mkdir, readFile, writeFile, copyFile} from 'node:fs/promises';
const theme = await readFile('theme.css','utf8');
async function readPage(name) {
  return (await readFile(name,'utf8')).replace('/* shared-theme */',()=>theme);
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
const html = await readPage('index.html');
const publicHtml = await readPage('request.html');
const fleet = await readFile('fleet.mjs', 'utf8');
const mail = await readFile('mail.mjs','utf8');
const worker = await readFile('worker.mjs', 'utf8');
await mkdir('dist/server', {recursive:true});
await mkdir('dist/.openai', {recursive:true});
await writeFile('dist/server/index.js', 'const page = '+JSON.stringify(html)+';\nconst publicPage = '+JSON.stringify(publicHtml)+';\n'+'const legalPages = '+JSON.stringify(legalPages)+';\n'+fleet+'\n'+mail+'\n'+worker);
await copyFile('.openai/hosting.json','dist/.openai/hosting.json');
