// Translation coverage check: every literal key passed to t('...') in src/ must exist in HI and MR.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const i18nPath = join(root, 'src', 'lib', 'i18n.tsx');
const source = readFileSync(i18nPath, 'utf8');

function keysBetween(startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  const block = source.slice(start, end);
  const keys = new Set();
  for (const line of block.split(/\r?\n/)) {
    const m = /^\s*(?:'([^']+)'|([A-Za-z_][\w ]*)):\s*'/.exec(line);
    if (m) keys.add(m[1] ?? m[2]);
  }
  return keys;
}

const hi = keysBetween('const HI: Dict = {', 'const MR: Dict = {');
const mr = keysBetween('const MR: Dict = {', 'const DICTS');

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (/\.(tsx?|jsx?)$/.test(name)) out.push(full);
  }
  return out;
}

const used = new Set();
for (const file of walk(join(root, 'src'))) {
  if (file.endsWith('i18n.tsx')) continue;
  const text = readFileSync(file, 'utf8');
  const re = /(?<![.\w])t\(\s*'([^']+)'/g;
  let m;
  while ((m = re.exec(text))) used.add(m[1]);
}

const missingHi = [...used].filter((k) => !hi.has(k)).sort();
const missingMr = [...used].filter((k) => !mr.has(k)).sort();
const parityHi = [...mr].filter((k) => !hi.has(k)).sort();
const parityMr = [...hi].filter((k) => !mr.has(k)).sort();

console.log(`Literal t() keys used: ${used.size}`);
console.log(`HI keys: ${hi.size}; MR keys: ${mr.size}`);
if (missingHi.length) console.log('Missing in HI:', missingHi.join(', '));
if (missingMr.length) console.log('Missing in MR:', missingMr.join(', '));
if (parityHi.length) console.log('In MR but not HI:', parityHi.join(', '));
if (parityMr.length) console.log('In HI but not MR:', parityMr.join(', '));
const failed = missingHi.length + missingMr.length + parityHi.length + parityMr.length > 0;
if (failed) process.exit(1);
console.log('i18n coverage OK');
