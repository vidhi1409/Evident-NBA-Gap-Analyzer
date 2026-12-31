// Extracts user-facing static UI strings from src/**/*.{ts,tsx} using the TypeScript AST.
// Covers JSX text nodes, literal user-facing attributes, PageHead descriptions and
// common object properties used for labels/descriptions/tooltips.
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const PROP_NAMES = new Set([
  'label', 'title', 'sub', 'description', 'hint', 'placeholder', 'meta', 'tip', 'tooltip', 'text',
  'message', 'eyebrow', 'action', 'help', 'confirmLabel', 'note', 'labelText',
  'name', 'short', 'full', 'desc', 'detail', 'sublabel', 'shortLabel', 'caption', 'impact', 'benefit', 'outcome',
]);

export function cleanText(value) {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isTranslatable(value) {
  const v = cleanText(value);
  if (v.length < 2 || !/[A-Za-z]/.test(v)) return false;
  if (/^[\w.-]+$/.test(v) && !v.includes(' ')) {
    // Allow single capitalised words (labels such as Readiness); skip identifiers and codes.
    if (!/^[A-Z][a-z]+$/.test(v)) return false;
  }
  if (/^[A-Z0-9_-]+$/.test(v)) return false;
  if (/^https?:\/\//.test(v)) return false;
  if (/^[/#?]/.test(v)) return false; // routes and query strings
  if (/^[·•\-\s]+[a-z0-9_-]+$/.test(v)) return false; // status tokens and identifiers
  if (/^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+$/.test(v)) return false; // email addresses
  // Skip likely person names and CSS class lists.
  if (/^[A-Z][a-z]+ [A-Z][a-z]+$/.test(v)) return false;
  if (/(^|\s)(flex|grid|text-|bg-|border|rounded|px-|py-|mt-|mb-|gap-|w-|h-|inline|block|absolute|relative)(\s|$)/.test(v)) return false;
  const utility = /^(?:[a-z]+:)?(?:flex|grid|block|inline|hidden|relative|absolute|fixed|sticky|uppercase|truncate|italic|underline|[a-z]+(?:-[a-z0-9./\[\]%]+)+)$/;
  if (v.split(/\s+/).every((tok) => utility.test(tok))) return false;
  return true;
}

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (/\.(tsx?|jsx?)$/.test(name)) out.push(full);
  }
  return out;
}

export function extractStrings() {
  const files = walk(join(root, 'src')).filter((f) => !f.endsWith('i18n.tsx'));
  const strings = new Set();
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const visit = (node) => {
      if (ts.isJsxText(node)) {
        const value = cleanText(node.getText(sf));
        if (isTranslatable(value)) strings.add(value);
      }
      // String literals inside JSX expressions, for example {cond ? 'Label A' : 'Label B'}
      // or short display arrays such as ['Readiness gained', '+14 pts'].
      if (ts.isJsxExpression(node) && node.expression) {
        const collect = (sub) => {
          if (ts.isStringLiteral(sub) || ts.isNoSubstitutionTemplateLiteral(sub)) {
            const value = cleanText(sub.text);
            if (isTranslatable(value)) strings.add(value);
            return;
          }
          if (ts.isJsxElement(sub) || ts.isJsxSelfClosingElement(sub) || ts.isJsxFragment(sub)) return;
          ts.forEachChild(sub, collect);
        };
        collect(node.expression);
      }
      if (ts.isJsxAttribute(node) && node.name && node.name.getText(sf) === 'aria-label' && node.initializer && ts.isJsxExpression(node.initializer) && node.initializer.expression) {
        const collectAttr = (sub) => {
          if (ts.isStringLiteral(sub) || ts.isNoSubstitutionTemplateLiteral(sub)) {
            const value = cleanText(sub.text);
            if (isTranslatable(value)) strings.add(value);
            return;
          }
          if (ts.isJsxElement(sub) || ts.isJsxSelfClosingElement(sub) || ts.isJsxFragment(sub)) return;
          ts.forEachChild(sub, collectAttr);
        };
        collectAttr(node.initializer.expression);
      }
      if (ts.isJsxAttribute(node) && node.initializer && ts.isStringLiteral(node.initializer)) {
        const name = node.name.getText(sf);
        if (PROP_NAMES.has(name) || name === 'aria-label') {
          const value = cleanText(node.initializer.text);
          if (isTranslatable(value)) strings.add(value);
        }
      }
      if (ts.isPropertyAssignment(node) && (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name))) {
        const name = node.name.getText(sf).replace(/^['"]|['"]$/g, '');
        const init = node.initializer;
        if (PROP_NAMES.has(name) && (ts.isStringLiteral(init) || ts.isNoSubstitutionTemplateLiteral(init))) {
          const value = cleanText(init.text);
          if (isTranslatable(value)) strings.add(value);
        }
      }
      // Component-local label constants (const sub = 'Weighted across nine criteria') and
      // string branches inside conditional expressions.
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && (ts.isStringLiteral(node.initializer) || ts.isNoSubstitutionTemplateLiteral(node.initializer))) {
        const value = cleanText(node.initializer.text);
        if (isTranslatable(value)) strings.add(value);
      }
      if (ts.isConditionalExpression(node)) {
        for (const branch of [node.whenTrue, node.whenFalse]) {
          if (ts.isStringLiteral(branch) || ts.isNoSubstitutionTemplateLiteral(branch)) {
            const value = cleanText(branch.text);
            if (isTranslatable(value)) strings.add(value);
          }
        }
      }
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && (node.expression.text === 't' || node.expression.text === 'toast')) {
        const first = node.arguments[0];
        if (first && ts.isStringLiteral(first)) {
          const value = cleanText(first.text);
          if (isTranslatable(value)) strings.add(ts.isCallExpression(node) && node.expression.text === 't' ? first.text : value);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return [...strings].sort((a, b) => a.localeCompare(b));
}

if (process.argv[1] && join(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const strings = extractStrings();
  const out = join(root, 'scripts', 'ui-strings.json');
  writeFileSync(out, JSON.stringify(strings, null, 1), 'utf8');
  console.log(`Extracted ${strings.length} unique UI strings to ${out}`);
}
