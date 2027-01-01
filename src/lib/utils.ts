import type { CriterionId, EvidenceFileType, Gap, GapStatus, Priority, Role } from '../types';

export function cn(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(' ');
}

/* ------------------------------------------------------------------ */
/* Locale-aware formatting (presentation only)                          */
/* ------------------------------------------------------------------ */

export type FmtLang = 'en' | 'hi' | 'mr';

let fmtLang: FmtLang = 'en';

export const LOCALE_BY_LANG: Record<FmtLang, string> = {
  en: 'en-IN-u-nu-latn',
  hi: 'hi-IN-u-nu-deva',
  mr: 'mr-IN-u-nu-deva',
};

export function setFormatLanguage(lang: FmtLang) {
  fmtLang = lang;
}

export function getFormatLanguage(): FmtLang {
  return fmtLang;
}

const DEVANAGARI_DIGITS = ['०', '१', '२', '३', '४', '५', '६', '७', '८', '९'];
const DEVANAGARI_TO_LATIN: Record<string, string> = Object.fromEntries(
  DEVANAGARI_DIGITS.map((d, i) => [d, String(i)]),
);

/** Convert Devanagari (or Arabic-Indic) digits typed by a user to canonical ASCII digits. */
export function normalizeDigits(input: string) {
  return input
    .replace(/[०-९]/g, (ch) => DEVANAGARI_TO_LATIN[ch] ?? ch)
    .replace(/[٠-٩]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0));
}

/** Parse a user numeric input that may use localized digits. Returns NaN when not numeric. */
export function parseLocalizedNumber(input: string): number {
  const clean = normalizeDigits(String(input)).replace(/[,٬\s]/g, '').replace(/[٫]/g, '.');
  if (!clean) return NaN;
  return Number(clean);
}

export function toLocalizedDigits(input: string, lang: FmtLang = fmtLang) {
  if (lang === 'en') return input;
  return input.replace(/[0-9]/g, (d) => DEVANAGARI_DIGITS[Number(d)]);
}

/**
 * Presentation-layer digit localization. Identifiers, filenames, URLs, emails and
 * criterion codes keep their canonical form; dates, counts, marks and percentages
 * use the selected language's numeral script.
 */
export function localizeDigitsInText(text: string, lang: FmtLang = fmtLang) {
  if (lang === 'en' || !/[0-9]/.test(text)) return text;
  const protect =
    /(?:https?:\/\/[^\s]+|www\.[^\s]+|[\w.+-]+@[\w-]+\.[\w.-]+|[\w-]+\.(?:pdf|docx?|xlsx?|csv|png|jpe?g|webp|pptx?|zip|json|txt)|\bC\d+(?:\.\d+)*\b|\b[A-Z]{1,5}-[A-Z0-9][\w-]*\b|\b[a-z]+-[a-z0-9-]+\b|\bv\d+(?:\.\d+)*\b)/g;
  let out = '';
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = protect.exec(text))) {
    out += toLocalizedDigits(text.slice(last, m.index), lang);
    out += m[0];
    last = m.index + m[0].length;
  }
  out += toLocalizedDigits(text.slice(last), lang);
  return out;
}

function parseDate(iso: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  return new Date(iso);
}

export function fmtDate(iso: string, opts?: Intl.DateTimeFormatOptions, lang: FmtLang = fmtLang) {
  const d = parseDate(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat(LOCALE_BY_LANG[lang], opts ?? { day: 'numeric', month: 'short', year: 'numeric' }).format(d);
  } catch {
    return d.toLocaleDateString(LOCALE_BY_LANG[lang]);
  }
}

export function fmtDateTime(iso: string) {
  const d = parseDate(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat(LOCALE_BY_LANG[fmtLang], {
      day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit',
    }).format(d);
  } catch {
    return d.toLocaleString(LOCALE_BY_LANG[fmtLang]);
  }
}

export function fmtRelative(iso: string, now: Date = new Date()) {
  const d = new Date(iso);
  const diff = now.getTime() - d.getTime();
  const mins = Math.floor(diff / 60000);
  if (fmtLang !== 'en') {
    const rtf = new Intl.RelativeTimeFormat(LOCALE_BY_LANG[fmtLang], { numeric: 'auto' });
    if (mins < 1) return rtf.format(0, 'second');
    if (mins < 60) return rtf.format(-mins, 'minute');
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return rtf.format(-hrs, 'hour');
    const days = Math.floor(hrs / 24);
    if (days < 7) return rtf.format(-days, 'day');
    return fmtDate(iso);
  }
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return fmtDate(iso);
}

export function fmtFileSize(sizeKb: number) {
  const locale = LOCALE_BY_LANG[fmtLang];
  if (sizeKb >= 1024) {
    const v = new Intl.NumberFormat(locale, { maximumFractionDigits: sizeKb >= 10240 ? 0 : 1, minimumFractionDigits: sizeKb >= 10240 ? 0 : 1 }).format(sizeKb / 1024);
    return `${v} MB`;
  }
  return `${new Intl.NumberFormat(locale).format(sizeKb)} KB`;
}

export function fmtBytes(bytes: number) {
  const locale = LOCALE_BY_LANG[fmtLang];
  if (!Number.isFinite(bytes) || bytes <= 0) return `${new Intl.NumberFormat(locale).format(0)} KB`;
  if (bytes >= 1024 * 1024) {
    const v = new Intl.NumberFormat(locale, { maximumFractionDigits: bytes >= 10 * 1024 * 1024 ? 0 : 1, minimumFractionDigits: bytes >= 10 * 1024 * 1024 ? 0 : 1 }).format(bytes / (1024 * 1024));
    return `${v} MB`;
  }
  return `${new Intl.NumberFormat(locale).format(Math.max(1, Math.round(bytes / 1024)))} KB`;
}

export function nowIso() {
  return new Date().toISOString();
}

export function localDateIso(date = new Date()) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

let idCounter = 100;
export function uid(prefix: string) {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}${idCounter.toString(36)}`;
}

export function fileTypeFromName(name: string): EvidenceFileType | null {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'pdf') return 'pdf';
  if (['xlsx', 'xls', 'csv'].includes(ext)) return ext === 'csv' ? 'csv' : 'xlsx';
  if (['docx', 'doc'].includes(ext)) return 'docx';
  if (['png', 'jpg', 'jpeg', 'webp', 'heic'].includes(ext)) return 'image';
  return null;
}

export function fileTypeLabel(t: EvidenceFileType) {
  return { pdf: 'PDF', xlsx: 'Spreadsheet', docx: 'Document', image: 'Image', csv: 'CSV' }[t];
}

export function criterionShort(id: CriterionId) {
  return id;
}

export function roleLabel(role: Role) {
  return { coordinator: 'Accreditation Coordinator', hod: 'Department Head', admin: 'Administrator', faculty: 'Faculty' }[role] ?? role;
}

export const PRIORITY_ORDER: Record<Priority, number> = { critical: 0, high: 1, medium: 2, low: 3 };

export function priorityLabel(p: Priority) {
  return { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low' }[p];
}

export function gapStatusLabel(s: GapStatus) {
  return { open: 'Open', in_progress: 'In progress', resolved: 'Resolved' }[s];
}

export function categoryLabel(c: Gap['category']) {
  return {
    missing: 'Missing evidence',
    outdated: 'Outdated',
    inconsistent: 'Inconsistent calculation',
    incomplete: 'Incomplete evidence',
    duplicate: 'Duplicate evidence',
    unverified: 'Unverified evidence',
    format: 'Format issue',
    conflict: 'Version conflict',
  }[c];
}

export function initialsOf(name: string) {
  return name
    .replace(/Prof\.|Dr\.|Mr\.|Ms\./g, '')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

export function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

export function pct(n: number, total: number) {
  if (!total) return 0;
  return Math.round((n / total) * 100);
}

export function scoreTone(pctValue: number) {
  if (pctValue >= 75) return 'strong';
  if (pctValue >= 65) return 'good';
  if (pctValue >= 55) return 'watch';
  if (pctValue >= 45) return 'risk';
  return 'low';
}

export function downloadBlob(filename: string, content: BlobPart, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Deterministic demo classification: title/category/filename cues -> criterion + sub-item + similarity. */
export function simulateClassification(fileName: string, category?: string, title?: string) {
  const s = `${fileName} ${category ?? ''} ${title ?? ''}`.toLowerCase();
  const rules: { test: RegExp; criterionId: CriterionId; subItem: string; similarity: number; rationale: string }[] = [
    { test: /attain|co[_ -]?po|outcome/, criterionId: 'C3', subItem: 'C3.2 · CO attainment calculations', similarity: 0.91, rationale: 'The file name and extracted headings refer to course outcome attainment, outcome-wise percentages and a CO–PO mapping table.' },
    { test: /attendance/, criterionId: 'C4', subItem: 'C4.2 · Academic performance and progression', similarity: 0.9, rationale: 'The extracted table contains student-wise attendance and progression columns for a semester.' },
    { test: /placement|internship|training/, criterionId: 'C4', subItem: 'C4.3 · Placement, internship and achievement records', similarity: 0.89, rationale: 'The document lists employers, internship roles and student-wise placement outcomes.' },
    { test: /faculty|fdp|qualification/, criterionId: 'C5', subItem: 'C5.2 · Faculty development and contribution matrix', similarity: 0.87, rationale: 'The extracted content centres on faculty development activity, contribution entries and supporting certificates.' },
    { test: /lab.*(inventory|manual)|inventory|equipment/, criterionId: 'C6', subItem: 'C6.1 · Laboratory inventory and utilisation', similarity: 0.86, rationale: 'The table lists laboratory equipment, quantities, asset references and utilisation notes.' },
    { test: /feedback/, criterionId: 'C8', subItem: 'C8.1 · Student feedback and action taken', similarity: 0.79, rationale: 'The document refers to student feedback, response counts and follow-up action.' },
    { test: /lesson|curriculum|manual|teaching/, criterionId: 'C2', subItem: 'C2.2 · Teaching and lesson plans', similarity: 0.83, rationale: 'The content describes course delivery, lesson planning and teaching–learning practice.' },
    { test: /newsletter|improvement|best practice/, criterionId: 'C7', subItem: 'C7.2 · Implementation evidence', similarity: 0.64, rationale: 'The document describes departmental activities that may support continuous improvement, but it has no clear baseline or outcome measure.' },
    { test: /vision|mission|peo/, criterionId: 'C1', subItem: 'C1.1 · Approved vision and mission statements', similarity: 0.88, rationale: 'Extracted headings match vision, mission and program educational objective statements.' },
    { test: /governance|audit|budget|iqac|minutes/, criterionId: 'C9', subItem: 'C9.1 · Governance and leadership records', similarity: 0.82, rationale: 'The document contains governance, planning or financial-management records.' },
  ];
  for (const r of rules) {
    if (r.test.test(s)) {
      const corrected = /correct|revis|updated|replacement/.test(s);
      return {
        criterionId: r.criterionId,
        subItem: r.subItem,
        confidence: Math.round((r.similarity + (corrected ? 0.04 : 0)) * 100),
        rationale: r.rationale,
      };
    }
  }
  return {
    criterionId: 'C7' as CriterionId,
    subItem: 'C7.2 · Implementation evidence',
    confidence: 52,
    rationale: 'No strong cue matched an approved checklist item. This is a low-similarity demonstration result and must be classified manually.',
  };
}
