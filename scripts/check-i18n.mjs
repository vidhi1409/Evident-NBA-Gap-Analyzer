// Translation coverage check.
// 1. Fails when a literal key passed to t('...') is missing in HI or MR, or dictionaries differ.
// 2. Fails when a literal PageHead eyebrow/title is missing in HI or MR.
// 3. Detects untranslated interface text (PageHead descriptions, literal JSX text, aria-label/title/placeholder
//    attributes) and reports counts. Pass --strict to fail when any untranslated text remains.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const i18nPath = join(root, 'src', 'lib', 'i18n.tsx');
const source = readFileSync(i18nPath, 'utf8');
const strict = process.argv.includes('--strict');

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

const files = walk(join(root, 'src')).filter((f) => !f.endsWith('i18n.tsx'));
const used = new Set();
const pageHeadKeys = new Set();
const untranslatedPageDescriptions = new Set();
const untranslatedLiterals = new Set();

const clean = (s) => s.replace(/\s+/g, ' ').trim();
const isTranslatableText = (s) => {
  const v = clean(s);
  if (v.length < 2 || !/[A-Za-z]/.test(v)) return false;
  if (/^[\w.-]+$/.test(v) && !v.includes(' ')) return false; // identifiers, codes, single words in braces
  if (/^[A-Z0-9_-]+$/.test(v)) return false;
  return true;
};

for (const file of files) {
  const text = readFileSync(file, 'utf8');
  const rel = file.slice(root.length + 1).replaceAll('\\', '/');
  // Literal t('...') calls.
  const re = /(?<![.\w])t\(\s*'([^']+)'/g;
  let m;
  while ((m = re.exec(text))) used.add(m[1]);

  // PageHead literal props.
  const heads = text.match(/<PageHead[\s\S]*?\/>/g) ?? [];
  for (const head of heads) {
    for (const prop of ['eyebrow', 'title', 'description']) {
      const mm = new RegExp(`${prop}="([^"]+)"`).exec(head);
      if (!mm) continue;
      const value = mm[1];
      if (prop === 'description') {
        if (!hi.has(value) || !mr.has(value)) untranslatedPageDescriptions.add(`${rel}: ${value}`);
      } else {
        pageHeadKeys.add(value);
        if (!hi.has(value) || !mr.has(value)) pageHeadKeys.add(`__missing__:${value}`);
      }
    }
  }

  // Literal JSX text nodes and user-facing literal attributes.
  const textNodes = text.match(/>([^<>{}]+)</g) ?? [];
  for (const node of textNodes) {
    const value = clean(node.slice(1, -1));
    if (!isTranslatableText(value)) continue;
    if (!hi.has(value) || !mr.has(value)) untranslatedLiterals.add(value);
  }
  const attrRe = /\b(?:aria-label|title|placeholder|confirmLabel)="([^"]+)"/g;
  while ((m = attrRe.exec(text))) {
    const value = clean(m[1]);
    if (!isTranslatableText(value)) continue;
    if (!hi.has(value) || !mr.has(value)) untranslatedLiterals.add(value);
  }
}

const missingHi = [...used].filter((k) => !hi.has(k)).sort();
const missingMr = [...used].filter((k) => !mr.has(k)).sort();
const missingHeadHi = [...pageHeadKeys].filter((k) => k.startsWith('__missing__:') || !hi.has(k));
const missingHeadMr = [...pageHeadKeys].filter((k) => k.startsWith('__missing__:') || !mr.has(k));
const parityHi = [...mr].filter((k) => !hi.has(k)).sort();
const parityMr = [...hi].filter((k) => !mr.has(k)).sort();

console.log(`Literal t() keys used: ${used.size}`);
console.log(`PageHead eyebrow/title keys checked: ${[...pageHeadKeys].filter((k) => !k.startsWith('__missing__:')).length}`);
console.log(`HI keys: ${hi.size}; MR keys: ${mr.size}`);
if (missingHi.length) console.log('Missing in HI:', missingHi.join(', '));
if (missingMr.length) console.log('Missing in MR:', missingMr.join(', '));
if (missingHeadHi.length || missingHeadMr.length) {
  console.log('PageHead eyebrow/title keys missing:', [...new Set([...missingHeadHi, ...missingHeadMr])].map((k) => k.replace('__missing__:', '')).join(', '));
}
if (parityHi.length) console.log('In MR but not HI:', parityHi.join(', '));
if (parityMr.length) console.log('In HI but not MR:', parityMr.join(', '));
console.log(`Untranslated PageHead descriptions detected: ${untranslatedPageDescriptions.size}`);
console.log(`Untranslated literal JSX/interface strings detected: ${untranslatedLiterals.size}`);
if (strict && untranslatedLiterals.size) {
  console.log('Sample untranslated strings:', [...untranslatedLiterals].slice(0, 25).join(' | '));
}
const failed = missingHi.length + missingMr.length + parityHi.length + parityMr.length + missingHeadHi.length + missingHeadMr.length > 0
  || (strict && (untranslatedLiterals.size > 0 || untranslatedPageDescriptions.size > 0));
if (failed) process.exit(1);
console.log('i18n coverage OK (translation keys complete; untranslated UI text reported above)');
