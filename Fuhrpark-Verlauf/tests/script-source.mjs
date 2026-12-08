import {readFileSync} from 'node:fs';

// Lädt Server-Module als Skripttext für vm-Tests, deren Abhängigkeiten der Test selbst bereitstellt.
export function scriptSource(...files) {
  return files.map(file=>readFileSync(new URL('../'+file,import.meta.url),'utf8')
    .replace(/^import .*;\n/gm,'').replace(/^export \{[^}]*\};\n?/gm,'')).join('\n');
}
