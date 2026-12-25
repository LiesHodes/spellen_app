// Schrijft docs/js/version.js: een kenmerk van alle bestanden in docs. Zo merkt de app dat er een nieuwe versie is.
// Gebruik: npm run version (na elke wijziging in docs; npm test controleert het).
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const DOCS = fileURLToPath(new URL('../docs/', import.meta.url));
const FILE = 'js/version.js';

export function currentVersion() {
  const hash = createHash('sha256');
  const files = readdirSync(DOCS, { recursive: true, withFileTypes: true }).filter((f) => f.isFile())
    .map((f) => `${f.parentPath}/${f.name}`.replaceAll('\\', '/').replaceAll('//', '/').slice(DOCS.length)).filter((f) => f !== FILE).sort();
  for (const f of files) hash.update(f).update('\0').update(readFileSync(DOCS + f)).update('\0');
  return hash.digest('hex').slice(0, 12);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const v = currentVersion();
  writeFileSync(DOCS + FILE, `// Gemaakt door npm run version; niet met de hand aanpassen.\nexport const VERSION = '${v}';\n`);
  console.log(`Versie ${v}`);
}
