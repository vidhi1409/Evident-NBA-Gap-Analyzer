// Translation coverage check.
// 1. Verifies literal t('...') keys, PageHead eyebrow/title/description keys, literal JSX text,
//    user-facing literal attributes and common UI object labels in HI and MR.
// 2. Verifies curated dictionary parity between HI and MR.
// 3. Verifies runtime template-literal toast/interpolated messages against the pattern
//    dictionary in src/lib/i18n-patterns.json, using a rendered sample per template.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { extractStrings } from './extract-ui-strings.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(join(root, 'src', 'lib', 'i18n.tsx'), 'utf8');
const strict = process.argv.includes('--strict');

function curatedKeys(startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  const block = source.slice(start, end);
  const keys = new Set();
  for (const line of block.split(/\r?\n/)) {
    const m = /^\s*(?:'((?:[^'\\]|\\.)+)'|([A-Za-z_][\w ]*)):\s*(?:'|")/.exec(line);
    if (m) keys.add((m[1] ?? m[2]).replace(/\\'/g, "'"));
  }
  return keys;
}

const hi = curatedKeys('const HI: Dict = {', 'const MR: Dict = {');
const mr = curatedKeys('const MR: Dict = {', 'const EXTRA_HI');

const generated = JSON.parse(readFileSync(join(root, 'scripts', 'ui-translations-cache.json'), 'utf8'));
const generatedKeys = new Set(Object.keys(generated).filter((k) => generated[k]?.hi && generated[k]?.mr));
const hasHi = (k) => hi.has(k) || generatedKeys.has(k);
const hasMr = (k) => mr.has(k) || generatedKeys.has(k);

const extracted = extractStrings();
const missing = extracted.filter((s) => !hasHi(s) || !hasMr(s));

const patterns = JSON.parse(readFileSync(join(root, 'src', 'lib', 'i18n-patterns.json'), 'utf8')).map((p) => ({
  ...p,
  re: new RegExp(p.en),
}));

// Runtime-interpolated template literals and toast messages are checked against the pattern
// dictionary. For each template we build a sample message: dynamic expressions become "X"
// (conditional expressions become empty, like their shorter branch).
function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (/\.(tsx?|jsx?)$/.test(name)) out.push(full);
  }
  return out;
}
const dynamic = new Map();
for (const file of walk(join(root, 'src')).filter((f) => !f.endsWith('i18n.tsx'))) {
  const text = readFileSync(file, 'utf8');
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const visit = (node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'toast') {
      const arg = node.arguments[0];
      if (arg && ts.isTemplateExpression(arg)) {
        let sample = arg.head.text;
        for (const span of arg.templateSpans) {
          sample += ts.isConditionalExpression(span.expression) ? '' : 'X';
          sample += span.literal.text;
        }
        dynamic.set(arg.getText(sf), sample.replace(/\s+/g, ' ').trim());
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
}

const uncovered = [];
for (const [raw, sample] of dynamic) {
  const rule = patterns.find((p) => p.re.test(sample));
  if (!rule) {
    uncovered.push(`${raw}  ->  sample: ${sample}`);
    continue;
  }
  const hiOut = sample.replace(rule.re, rule.hi);
  const mrOut = sample.replace(rule.re, rule.mr);
  if (hiOut === sample || mrOut === sample || /\$\d/.test(hiOut) || /\$\d/.test(mrOut)) {
    uncovered.push(`${raw}  ->  pattern output check failed`);
  }
}

const missingHiCurated = [...hi].filter((k) => !mr.has(k)).sort();
const missingMrCurated = [...mr].filter((k) => !hi.has(k)).sort();

console.log(`Static UI strings checked: ${extracted.length}`);
console.log(`Curated HI keys: ${hi.size}; curated MR keys: ${mr.size}; generated bilingual entries: ${generatedKeys.size}`);
console.log(`Dynamic toast templates checked: ${dynamic.size}; pattern rules: ${patterns.length}; uncovered: ${uncovered.length}`);
if (uncovered.length && (strict || process.argv.includes('--list-dynamic'))) {
  console.log('Uncovered dynamic messages:');
  for (const u of uncovered) console.log('  ' + u);
}
if (missing.length) {
  console.log(`Missing static translations: ${missing.length}`);
  console.log('Sample:', missing.slice(0, 25).join(' | '));
}
if (missingHiCurated.length) console.log('Curated in MR but missing in HI:', missingHiCurated.join(', '));
if (missingMrCurated.length) console.log('Curated in HI but missing in MR:', missingMrCurated.join(', '));

const failed = missing.length > 0 || missingHiCurated.length > 0 || missingMrCurated.length > 0 || (strict && uncovered.length > 0);
if (failed) process.exit(1);
console.log(`i18n coverage OK (${extracted.length}/${extracted.length} static strings, ${dynamic.size - uncovered.length}/${dynamic.size} dynamic templates)`);
