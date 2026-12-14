// Prüft ein gebündeltes Skript auf Bezeichner, die nirgends deklariert sind.
// Ein vergessener Import fällt so beim Build auf statt erst als ReferenceError im Betrieb.
import {parse} from 'acorn';
import {analyze} from 'eslint-scope';
import {readFile} from 'node:fs/promises';

const platform = ['AbortController','AbortSignal','Array','ArrayBuffer','Blob','Boolean','Date','DOMException','Error','File',
  'FormData','Headers','Infinity','Intl','JSON','Map','Math','NaN','Number','Object','Promise','RangeError','Reflect','RegExp',
  'Request','Response','Set','String','Symbol','TextDecoder','TextEncoder','TypeError','URL','URLSearchParams','Uint8Array','Uint32Array',
  'WeakMap','atob','btoa','clearTimeout','console','crypto','decodeURIComponent','encodeURIComponent','fetch','globalThis',
  'isFinite','isNaN','parseFloat','parseInt','queueMicrotask','setTimeout','structuredClone','undefined'];
const browser = ['CSS','CustomEvent','DOMParser','Event','FileReader','HTMLElement','Image','IntersectionObserver','MutationObserver','Option','alert',
  'cancelAnimationFrame','clearInterval','confirm','createImageBitmap','document','getComputedStyle','history','innerHeight',
  'innerWidth','localStorage','location','matchMedia','navigator','open','print','requestAnimationFrame','scrollTo',
  'scrollY','sessionStorage','setInterval','window'];

export async function checkGlobals(file, {browser: inBrowser = false, sourceType = 'module', allow = []} = {}) {
  const source = await readFile(file, 'utf8');
  const ast = parse(source, {ecmaVersion: 'latest', sourceType, ranges: true});
  const scope = analyze(ast, {ecmaVersion: 2022, sourceType});
  const known = new Set([...platform, ...(inBrowser ? browser : []), ...allow]);
  const unknown = [...new Set(scope.globalScope.through.map(ref => ref.identifier.name))].filter(name => !known.has(name)).sort();
  if (unknown.length) throw new Error(file + ': nicht deklarierte Bezeichner: ' + unknown.join(', '));
}
