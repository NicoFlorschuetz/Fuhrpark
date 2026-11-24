import {mkdir, readFile, writeFile, copyFile} from 'node:fs/promises';
const html = await readFile('index.html', 'utf8');
const publicHtml = await readFile('request.html', 'utf8');
const fleet = await readFile('fleet.mjs', 'utf8');
const worker = await readFile('worker.mjs', 'utf8');
await mkdir('dist/server', {recursive:true});
await mkdir('dist/.openai', {recursive:true});
await writeFile('dist/server/index.js', 'const page = '+JSON.stringify(html)+';\nconst publicPage = '+JSON.stringify(publicHtml)+';\n'+fleet+'\n'+worker);
await copyFile('.openai/hosting.json','dist/.openai/hosting.json');
