import { jsPDF } from 'jspdf';
import type { AppState, DerivedMetrics, EvidenceDoc, Gap, User } from '../types';
import { CRITERION_MAP } from '../data/seed';
import { reportTitle, type ReportConfig, type ReportSectionKey } from './report';
import { PRIORITY_ORDER, priorityLabel } from './utils';

const PW = 210;
const PH = 297;
const M = 16;
const W = PW - M * 2;
const BOTTOM = 278;

const OLIVE = [65, 79, 43] as const;
const OLIVE_DEEP = [47, 59, 32] as const;
const OLIVE_LIGHT = [107, 128, 65] as const;
const CREAM = [245, 241, 231] as const;
const IVORY = [253, 251, 245] as const;
const LINEN = [233, 227, 211] as const;
const GOLD = [186, 150, 85] as const;
const GOLD_LIGHT = [234, 217, 184] as const;
const CHARCOAL = [48, 56, 44] as const;
const MUTED = [109, 116, 101] as const;
const STONE = [218, 220, 205] as const;
const BURGUNDY = [163, 75, 75] as const;
const TERRACOTTA = [183, 107, 81] as const;
const FOREST = [53, 100, 73] as const;
const SAGE = [214, 223, 198] as const;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function ascii(input: string) {
  return input
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/[\u2192]/g, '->')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2022\u00B7\u25AA]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x00-\xFF]/g, '');
}

function pdfDate(value: string) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return ascii(value);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function pdfDateTime(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return ascii(iso);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${hh}:${mm}`;
}

function deptName(state: AppState, id: string) {
  if (id === 'INST') return 'Institution-wide';
  return state.departments.find((d) => d.id === id)?.name ?? id;
}

function safeFile(s: string) {
  return s.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

export interface PdfResult {
  fileName: string;
  pages: number;
}

export function generateReadinessPdf(state: AppState, metrics: DerivedMetrics, config: ReportConfig, user: User): PdfResult {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const title = ascii(reportTitle(config.type));
  const framework = state.frameworkVersions.find((f) => f.id === config.frameworkId) ?? state.frameworkVersions[0] ?? null;
  const scopeDeptId = config.departmentId !== 'all' ? config.departmentId : config.programId !== 'all' ? state.programs.find((p) => p.id === config.programId)?.departmentId ?? 'all' : 'all';
  const scopeLabel = scopeDeptId === 'all' ? 'All departments | institution-wide readiness' : scopeDeptId === 'INST' ? 'Institution-wide criteria' : `${deptName(state, scopeDeptId)} (${scopeDeptId})`;
  const openGapsAll = state.gaps.filter((g) => g.status !== 'resolved');
  const scopeOpenGaps = openGapsAll.filter((g) => scopeDeptId === 'all' || g.departmentId === scopeDeptId);
  const scopeGapsSorted = [...scopeOpenGaps].sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || b.marksPotential - a.marksPotential);
  const scopeDocs = state.docs.filter((d) => d.status !== 'archived' && d.status !== 'rejected' && (scopeDeptId === 'all' || d.departmentId === scopeDeptId || (scopeDeptId !== 'INST' && d.departmentId === 'INST')));
  const scopeVerified = scopeDocs.filter((d) => d.status === 'verified');
  let y = 0;

  /* ---------------------------------------------------------------- */
  /* Drawing helpers                                                   */
  /* ---------------------------------------------------------------- */

  const setFill = (c: readonly number[]) => doc.setFillColor(c[0], c[1], c[2]);
  const setText = (c: readonly number[]) => doc.setTextColor(c[0], c[1], c[2]);
  const setDraw = (c: readonly number[]) => doc.setDrawColor(c[0], c[1], c[2]);

  const drawMark = (x: number, top: number, size: number) => {
    setFill(IVORY);
    doc.roundedRect(x, top, size, size, size * 0.28, size * 0.28, 'F');
    setFill([85, 107, 47]);
    doc.roundedRect(x + size * 0.2, top + size * 0.17, size * 0.5, size * 0.63, size * 0.12, size * 0.12, 'F');
    doc.setDrawColor(253, 251, 245);
    doc.setLineWidth(size * 0.055);
    doc.setLineCap('round');
    doc.line(x + size * 0.3, top + size * 0.33, x + size * 0.59, top + size * 0.33);
    doc.line(x + size * 0.3, top + size * 0.45, x + size * 0.5, top + size * 0.45);
    setFill(GOLD);
    doc.circle(x + size * 0.68, top + size * 0.68, size * 0.16, 'F');
    setDraw(OLIVE_DEEP);
    doc.setLineWidth(size * 0.045);
    doc.line(x + size * 0.61, top + size * 0.68, x + size * 0.66, top + size * 0.73);
    doc.line(x + size * 0.66, top + size * 0.73, x + size * 0.75, top + size * 0.63);
  };

  /* ---------------------------------------------------------------- */
  /* Cover                                                             */
  /* ---------------------------------------------------------------- */

  setFill(CREAM);
  doc.rect(0, 0, PW, PH, 'F');
  setFill(OLIVE);
  doc.rect(0, 0, PW, 178, 'F');
  setFill(OLIVE_DEEP);
  doc.rect(0, 0, 82, 178, 'F');
  setFill([56, 71, 38]);
  doc.rect(82, 0, 64, 178, 'F');
  setFill(GOLD);
  doc.rect(0, 0, PW, 3.2, 'F');
  doc.setDrawColor(92, 108, 63);
  doc.setLineWidth(0.45);
  doc.circle(178, 56, 38, 'S');
  doc.circle(178, 56, 55, 'S');
  doc.circle(178, 56, 72, 'S');

  drawMark(16, 16, 12);
  setText(IVORY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(19);
  doc.text('Evident', 31.5, 23.2);
  setText(GOLD_LIGHT);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.4);
  doc.text('NBA ACCREDITATION INTELLIGENCE', 31.6, 27.2);

  setText(GOLD_LIGHT);
  doc.setFontSize(7.2);
  doc.text('INTERNAL READINESS ASSESSMENT  |  SYNTHETIC DEMONSTRATION DATA', M, 47);

  setText(IVORY);
  doc.setFont('times', 'bold');
  doc.setFontSize(29);
  const titleLines = doc.splitTextToSize(title, 154) as string[];
  y = 63;
  titleLines.forEach((line) => {
    doc.text(line, M, y);
    y += 11.2;
  });
  y += 3.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.text('Demo Polytechnic', M, y);
  y += 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.6);
  setText([226, 228, 215]);
  doc.text(ascii(`Academic year ${config.academicYear.replace('-', '-')}  |  Reporting date ${pdfDate(config.reportingDate)}  |  ${scopeLabel}`), M, y);
  y += 6;
  doc.text(ascii(`Framework: ${framework?.label ?? 'Not configured'}  |  Status: ${framework?.status ?? 'not configured'}`), M, y);

  // Cover headline metrics
  const cardY = 132;
  const cardW = (W - 3 * 3.5) / 4;
  const coverStats: [string, string][] = [
    [`${metrics.readiness}%`, 'Evidence readiness'],
    [`${metrics.marks}/${metrics.maxMarks}`, 'Illustrative marks'],
    [`${metrics.openGaps}`, 'Open gaps'],
    [`${metrics.verifiedDocs}/${metrics.totalDocs}`, 'Verified evidence'],
  ];
  coverStats.forEach(([value, label], i) => {
    const x = M + i * (cardW + 3.5);
    setFill([75, 91, 49]);
    doc.roundedRect(x, cardY, cardW, 27, 3, 3, 'F');
    doc.setDrawColor(106, 123, 79);
    doc.setLineWidth(0.25);
    doc.roundedRect(x, cardY, cardW, 27, 3, 3, 'S');
    setText(IVORY);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(value.length > 6 ? 15 : 19);
    doc.text(value, x + 3.5, cardY + 12.2);
    setText([212, 219, 197]);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.text(ascii(label), x + 3.5, cardY + 19.2);
  });

  // Cover details
  setText(CHARCOAL);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('REPORT DETAILS', M, 192);
  setDraw(STONE);
  doc.setLineWidth(0.3);
  doc.line(M, 195, M + W, 195);
  const details: [string, string][] = [
    ['Institution', 'Demo Polytechnic (fictional demonstration institution)'],
    ['Scope', scopeLabel],
    ['Academic year / program', `${config.academicYear}  |  ${config.programId === 'all' ? 'All programs' : state.programs.find((p) => p.id === config.programId)?.name ?? 'Selected program'}`],
    ['Framework version', `${framework?.label ?? 'Not configured'} (${framework?.status ?? 'not configured'})`],
    ['Prepared by', `${user.name} - ${user.title}`],
    ['Reporting date', pdfDate(config.reportingDate)],
  ];
  let dy = 201.5;
  details.forEach(([label, value]) => {
    setText(MUTED);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text(label, M, dy);
    setText(CHARCOAL);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text(ascii(value), M + 42, dy, { maxWidth: W - 42 });
    dy += 7;
  });

  setFill(GOLD_LIGHT);
  doc.roundedRect(M, 248, W, 27, 3, 3, 'F');
  setFill(GOLD);
  doc.roundedRect(M, 248, 2, 27, 1, 1, 'F');
  setText([95, 71, 29]);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.6);
  doc.text('PROVISIONAL CONFIGURATION - NOT AN OFFICIAL NBA SUBMISSION', M + 6, 255.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  const noteLines = doc.splitTextToSize(
    ascii('This document is an internal accreditation readiness assessment generated from a synthetic demonstration dataset. It uses a provisional reference framework. Simulated marks are illustrative estimates, eligibility is not confirmed, and this report must not be submitted as an official Self-Assessment Report or treated as an NBA decision.'),
    W - 12,
  ) as string[];
  noteLines.forEach((line, i) => doc.text(line, M + 6, 261.2 + i * 4.1));

  setText(MUTED);
  doc.setFontSize(7);
  doc.text(ascii('Evident - NBA Accreditation Intelligence  |  XMEGA Internship Program - Team B'), M, 286);
  doc.text(ascii('Internal readiness assessment'), M + W, 286, { align: 'right' });

  /* ---------------------------------------------------------------- */
  /* Content helpers                                                   */
  /* ---------------------------------------------------------------- */

  const drawContentHeader = () => {
    drawMark(M, 11.5, 7.5);
    setText(OLIVE);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text('Evident', M + 10, 16.8);
    setText(MUTED);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.text(ascii(title), M + W, 16.8, { align: 'right', maxWidth: 110 });
    setDraw(STONE);
    doc.setLineWidth(0.3);
    doc.line(M, 22.5, M + W, 22.5);
    setFill(GOLD);
    doc.rect(M, 22.2, 26, 0.7, 'F');
  };

  const newPage = () => {
    doc.addPage();
    y = 30;
    drawContentHeader();
  };

  const ensure = (needed: number) => {
    if (y + needed > BOTTOM) newPage();
  };

  const heading = (index: number, label: string) => {
    ensure(15);
    setFill(GOLD);
    doc.roundedRect(M, y - 0.5, 2.2, 6, 1, 1, 'F');
    setText(OLIVE);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12.6);
    doc.text(ascii(`${index}. ${label}`), M + 5, y + 4.3);
    y += 10.2;
  };

  const subheading = (label: string) => {
    ensure(9);
    setText(OLIVE);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.7);
    doc.text(ascii(label.toUpperCase()), M, y);
    y += 4.6;
  };

  const paragraph = (text: string, opts?: { size?: number; color?: readonly number[]; bold?: boolean }) => {
    const size = opts?.size ?? 9;
    doc.setFont('helvetica', opts?.bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    setText(opts?.color ?? CHARCOAL);
    const lines = doc.splitTextToSize(ascii(text), W) as string[];
    const lh = size * 0.48 + 0.5;
    ensure(lines.length * lh + 2.5);
    lines.forEach((line) => {
      doc.text(line, M, y);
      y += lh;
    });
    y += 2.5;
  };

  const bullets = (items: string[], opts?: { color?: readonly number[]; size?: number }) => {
    const size = opts?.size ?? 8.8;
    const lh = size * 0.48 + 0.45;
    items.forEach((item) => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(size);
      const lines = doc.splitTextToSize(ascii(item), W - 6) as string[];
      ensure(lines.length * lh + 1.6);
      setFill(GOLD);
      doc.circle(M + 1.5, y - 1.05, 0.75, 'F');
      setText(opts?.color ?? CHARCOAL);
      lines.forEach((line, i) => {
        doc.text(line, M + 5, y + i * lh);
      });
      y += lines.length * lh + 1.5;
    });
    y += 1.2;
  };

  const kpiGrid = (items: { label: string; value: string; sub?: string; tone: 'olive' | 'sage' | 'gold' | 'ivory' }[]) => {
    const cols = 4;
    const gap = 3;
    const cw = (W - gap * (cols - 1)) / cols;
    const ch = 22;
    const rows = Math.ceil(items.length / cols);
    ensure(rows * (ch + gap) + 2);
    items.forEach((it, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = M + col * (cw + gap);
      const top = y + row * (ch + gap);
      const fills: Record<string, readonly number[]> = { olive: OLIVE, sage: SAGE, gold: GOLD_LIGHT, ivory: IVORY };
      const isDark = it.tone === 'olive';
      setFill(fills[it.tone]);
      doc.roundedRect(x, top, cw, ch, 2.6, 2.6, 'F');
      setDraw(it.tone === 'ivory' ? STONE : fills[it.tone]);
      doc.setLineWidth(0.25);
      doc.roundedRect(x, top, cw, ch, 2.6, 2.6, 'S');
      setText(isDark ? IVORY : CHARCOAL);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(16);
      doc.text(ascii(it.value), x + 3.5, top + 11.2);
      setText(isDark ? [222, 228, 210] : MUTED);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.text(ascii(it.label), x + 3.5, top + 16.3);
      if (it.sub) {
        doc.setFontSize(6);
        doc.text(ascii(it.sub), x + 3.5, top + 19.8, { maxWidth: cw - 6 });
      }
    });
    y += rows * (ch + gap) + 3;
  };

  type Align = 'L' | 'R' | 'C';
  const table = (headers: string[], rows: string[][], widths: number[], aligns: Align[] = []) => {
    const totalW = widths.reduce((a, b) => a + b, 0);
    const scale = W / totalW;
    const ws = widths.map((w) => w * scale);

    const drawHead = () => {
      setFill(LINEN);
      doc.rect(M, y, W, 7.4, 'F');
      setText(OLIVE);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.9);
      let x = M;
      headers.forEach((h, i) => {
        const align = aligns[i] ?? 'L';
        const tx = align === 'R' ? x + ws[i] - 2 : align === 'C' ? x + ws[i] / 2 : x + 2;
        doc.text(ascii(h.toUpperCase()), tx, y + 4.9, { align: align === 'R' ? 'right' : align === 'C' ? 'center' : 'left' });
        x += ws[i];
      });
      y += 7.4;
    };

    ensure(18);
    drawHead();
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    rows.forEach((row, rowIndex) => {
      const cellLines = row.map((cell, i) => doc.splitTextToSize(ascii(String(cell)), ws[i] - 4) as string[]);
      const lineCount = Math.max(1, ...cellLines.map((l) => l.length));
      const lh = 3.75;
      const rh = lineCount * lh + 3.2;
      if (y + rh > BOTTOM) {
        newPage();
        drawHead();
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
      }
      if (rowIndex % 2 === 1) {
        setFill([249, 247, 240]);
        doc.rect(M, y, W, rh, 'F');
      }
      setDraw(STONE);
      doc.setLineWidth(0.15);
      doc.line(M, y + rh, M + W, y + rh);
      let x = M;
      row.forEach((cell, i) => {
        const align = aligns[i] ?? 'L';
        const isTotal = rowIndex === rows.length - 1 && /total/i.test(row[0]);
        doc.setFont('helvetica', isTotal ? 'bold' : 'normal');
        doc.setFontSize(rowIndex === rows.length - 1 && /total/i.test(row[0]) ? 8.3 : 8);
        setText(CHARCOAL);
        cellLines[i].forEach((line, li) => {
          const tx = align === 'R' ? x + ws[i] - 2 : align === 'C' ? x + ws[i] / 2 : x + 2;
          doc.text(line, tx, y + 4.4 + li * lh, { align: align === 'R' ? 'right' : align === 'C' ? 'center' : 'left' });
        });
        x += ws[i];
      });
      y += rh;
    });
    y += 4.5;
  };

  const callout = (headingText: string, text: string, tone: 'gold' | 'sage' | 'cream' = 'cream') => {
    const bodyLines = doc.splitTextToSize(ascii(text), W - 10) as string[];
    // Font metrics are set below before splitting to keep heights accurate.
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.3);
    const lines = doc.splitTextToSize(ascii(text), W - 10) as string[];
    const h = 9 + lines.length * 4.05 + 3.2;
    ensure(h + 3);
    const fill = tone === 'gold' ? GOLD_LIGHT : tone === 'sage' ? SAGE : CREAM;
    setFill(fill);
    doc.roundedRect(M, y, W, h, 2.6, 2.6, 'F');
    setText(tone === 'gold' ? [95, 71, 29] : tone === 'sage' ? FOREST : CHARCOAL);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text(ascii(headingText), M + 5, y + 5.8);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.3);
    lines.forEach((line, i) => doc.text(line, M + 5, y + 10.5 + i * 4.05));
    void bodyLines;
    y += h + 4;
  };

  /* ---------------------------------------------------------------- */
  /* Sections                                                          */
  /* ---------------------------------------------------------------- */

  newPage();
  let sectionIndex = 1;
  const sections = config.sections;

  const renderSection = (key: ReportSectionKey) => {
    const label = key === 'limitations' ? 'Scoring limitations and disclaimer' : key === 'audit' ? 'Audit activity extract' : key === 'attainment' ? 'Attainment validation' : key === 'criteria' ? 'Criterion-wise marks' : key === 'departments' ? 'Department readiness' : key === 'gaps' ? 'Outstanding gaps' : key === 'recommendations' ? 'Priority recommendations' : key === 'evidence' ? 'Evidence references' : key === 'progress' ? 'Progress snapshots' : key === 'indicators' ? 'Readiness indicators' : 'Executive summary';

    if (key === 'summary') {
      heading(sectionIndex++, label);
      const strongest = [...state.departments].sort((a, b) => (metrics.deptReadiness[b.id] ?? 0) - (metrics.deptReadiness[a.id] ?? 0))[0];
      const weakest = [...state.departments].sort((a, b) => (metrics.deptReadiness[a.id] ?? 0) - (metrics.deptReadiness[b.id] ?? 0))[0];
      if (scopeDeptId !== 'all') {
        if (scopeDeptId === 'INST') {
          paragraph(`This report focuses on institution-wide criteria C8 and C9 for Demo Polytechnic. Institution-level verified coverage is ${metrics.criterionCoverage.C8}% for Student Support Systems and ${metrics.criterionCoverage.C9}% for Governance, Institutional Support and Financial Resources. These criteria are shared across programs and are counted once in overall readiness.`);
          paragraph(`The institution is at ${metrics.readiness}% overall evidence readiness with an illustrative estimate of ${metrics.marks} out of ${metrics.maxMarks} marks. ${metrics.openGaps} gaps are open, of which ${metrics.urgentGaps} are critical or high priority, and ${metrics.pendingReviews} evidence records await human classification review.`);
        } else {
          const d = state.departments.find((x) => x.id === scopeDeptId);
          const dr = metrics.deptReadiness[scopeDeptId] ?? 0;
          const deptOpen = openGapsAll.filter((g) => g.departmentId === scopeDeptId);
          paragraph(`This report focuses on ${d?.name ?? scopeDeptId} at Demo Polytechnic. The department is at ${dr}% evidence readiness across program-level criteria C1 to C7, with an illustrative program-level estimate of ${metrics.deptScores[scopeDeptId] ?? 0} out of 875 marks.`);
          paragraph(`${deptOpen.length} gaps are open for this department, of which ${deptOpen.filter((g) => g.priority === 'critical' || g.priority === 'high').length} are critical or high priority. ${scopeDocs.filter((x) => x.status === 'review').length} evidence records from this scope await human review. Institution-wide criteria C8 and C9 are shared and are not attributed to the department in this estimate.`);
        }
      } else {
        paragraph(`Demo Polytechnic is at ${metrics.readiness}% evidence readiness for the three-month preparation cycle ending ${pdfDate(state.settings.deadline)}. The illustrative estimate is ${metrics.marks} out of ${metrics.maxMarks} marks across nine reference criteria. Evidence readiness measures verified coverage and is kept separate from the marks estimate.`);
        paragraph(`Strongest department: ${strongest?.name ?? '-'} at ${metrics.deptReadiness[strongest?.id ?? ''] ?? 0}%. Departments needing most attention: ${weakest?.name ?? '-'} at ${metrics.deptReadiness[weakest?.id ?? ''] ?? 0}%. ${metrics.openGaps} gaps remain open, including ${metrics.urgentGaps} critical or high-priority gaps, and ${metrics.pendingReviews} evidence records still await human review.`);
      }
      paragraph('This is an internal readiness assessment generated from synthetic demonstration records. It supports preparation and prioritisation; it is not an official NBA evaluation, score or eligibility decision.');
    }

    if (key === 'indicators') {
      heading(sectionIndex++, label);
      kpiGrid([
        { label: 'Evidence readiness', value: `${metrics.readiness}%`, sub: 'Weighted verified coverage', tone: 'sage' },
        { label: 'Illustrative marks', value: `${metrics.marks}`, sub: `out of ${metrics.maxMarks} - estimate only`, tone: 'gold' },
        { label: 'Current evidence records', value: `${metrics.totalDocs}`, sub: `${metrics.verifiedDocs} verified`, tone: 'ivory' },
        { label: 'Pending reviews', value: `${metrics.pendingReviews}`, sub: 'Awaiting human decision', tone: 'ivory' },
        { label: 'Open gaps', value: `${metrics.openGaps}`, sub: `${metrics.urgentGaps} critical or high`, tone: 'ivory' },
        { label: 'Resolved gaps', value: `${metrics.resolvedGaps}`, sub: 'Closed with verified evidence', tone: 'sage' },
        { label: 'Days to deadline', value: `${metrics.daysRemaining}`, sub: pdfDate(state.settings.deadline), tone: 'olive' },
        { label: 'Marks in reach', value: `+${Math.max(0, metrics.projectedMax - metrics.marks)}`, sub: 'If open gaps are resolved (estimate)', tone: 'gold' },
      ]);
      paragraph(`Scope: ${scopeLabel}. Scope-specific records: ${scopeDocs.length} current evidence records and ${scopeOpenGaps.length} open gaps.`, { size: 8, color: MUTED });
    }

    if (key === 'criteria') {
      heading(sectionIndex++, label);
      paragraph('Criterion-wise illustrative estimates against reference maximum marks. Coverage is the weighted verified-evidence percentage; gaps in reach is the sum of marks potential for open gaps in scope (or across the institution when a specific scope has no gap in that criterion).', { size: 8.5, color: MUTED });
      const rows = state.criteria.map((c) => {
        const scoped = scopeDeptId === 'all' ? openGapsAll : scopeOpenGaps;
        const criterionGaps = scoped.filter((g) => g.criterionId === c.id);
        return [
          `${c.id} - ${c.name}`,
          String(c.maxMarks),
          String(metrics.criterionScores[c.id]),
          `${metrics.criterionCoverage[c.id]}%`,
          String(criterionGaps.length),
          `+${criterionGaps.reduce((a, g) => a + g.marksPotential, 0)}`,
        ];
      });
      rows.push(['Total', String(metrics.maxMarks), String(metrics.marks), `${metrics.readiness}% (weighted)`, String(scopeOpenGaps.length), `+${scopeOpenGaps.reduce((a, g) => a + g.marksPotential, 0)}`]);
      table(['Criterion', 'Max', 'Estimate', 'Coverage', 'Open gaps', 'In reach'], rows, [94, 15, 19, 23, 18, 19], ['L', 'R', 'R', 'R', 'R', 'R']);
      paragraph('C1 to C7 are program-level criteria; C8 and C9 are institution-level criteria under the provisional reference framework. Marks estimates are illustrative and must not be read as official NBA scores.', { size: 7.8, color: MUTED });
    }

    if (key === 'departments') {
      heading(sectionIndex++, label);
      const depts = scopeDeptId === 'all' ? state.departments : scopeDeptId === 'INST' ? [] : state.departments.filter((d) => d.id === scopeDeptId);
      if (depts.length === 0) {
        paragraph(`No department-level rows apply to scope "${scopeLabel}". Institution-level criteria are shared across programs.`, { size: 8.8, color: MUTED });
      } else {
        const rows = depts.map((d) => [d.name, ...(['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7'] as const).map((id) => `${state.matrix[d.id]?.[id] ?? 0}%`), `${metrics.deptReadiness[d.id] ?? 0}%`]);
        table(['Department', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'Overall'], rows, [56, 15, 15, 15, 15, 15, 15, 15, 17], ['L', 'R', 'R', 'R', 'R', 'R', 'R', 'R', 'R']);
        paragraph(`Shared institution-level criteria: C8 Student Support Systems ${metrics.criterionCoverage.C8}%; C9 Governance, Institutional Support and Financial Resources ${metrics.criterionCoverage.C9}%. These are not duplicated by department.`, { size: 8, color: MUTED });
        paragraph('Department values are verified-evidence coverage percentages. Overall is the weighted average across C1 to C7 using reference marks as weights. Illustrative program-level marks are ' + depts.map((d) => `${d.id} ${metrics.deptScores[d.id] ?? 0}/875`).join('; ') + '.', { size: 7.8, color: MUTED });
      }
    }

    if (key === 'gaps') {
      heading(sectionIndex++, label);
      paragraph(`${scopeOpenGaps.length} open gaps in scope (${scopeOpenGaps.filter((g) => g.priority === 'critical').length} critical, ${scopeOpenGaps.filter((g) => g.priority === 'high').length} high, ${scopeOpenGaps.filter((g) => g.priority === 'medium').length} medium, ${scopeOpenGaps.filter((g) => g.priority === 'low').length} low). Up to eight highest-priority gaps are listed below; the full register is available in Gap analysis.`, { size: 8.6, color: MUTED });
      if (scopeGapsSorted.length === 0) {
        paragraph('No open gaps are recorded for the selected scope.', { size: 9 });
      } else {
        const rows = scopeGapsSorted.slice(0, 8).map((g) => [
          g.id,
          g.criterionId,
          g.departmentId === 'INST' ? 'Institution' : g.departmentId,
          priorityLabel(g.priority),
          `+${g.marksPotential}`,
          pdfDate(g.dueDate),
          g.title,
        ]);
        table(['ID', 'Crit.', 'Dept', 'Priority', 'Marks', 'Due', 'Gap'], rows, [16, 13, 20, 19, 15, 21, 74], ['L', 'L', 'L', 'L', 'R', 'L', 'L']);
        paragraph('Marks potential is an illustrative estimate of how the criterion estimate could move if the gap were fully resolved and the criterion remained below its maximum.', { size: 7.8, color: MUTED });
      }
    }

    if (key === 'recommendations') {
      heading(sectionIndex++, label);
      if (scopeGapsSorted.length === 0) {
        paragraph('No corrective recommendations are open in the selected scope. Maintain the verified evidence base and refresh it at the next checkpoint.', { size: 9 });
      } else {
        paragraph('Top priority corrective actions. Each action is linked to an open gap; assigning an action does not resolve the gap.', { size: 8.6, color: MUTED });
        scopeGapsSorted.slice(0, 4).forEach((g, i) => {
          const titleLines = doc.splitTextToSize(ascii(`${g.id} - ${g.title}`), W - 14) as string[];
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8.2);
          const actionLines = doc.splitTextToSize(ascii(g.recommendedAction), W - 14) as string[];
          const h = 8.5 + titleLines.length * 4.4 + actionLines.length * 3.9 + 4.5;
          ensure(h + 3);
          setFill(i % 2 === 0 ? CREAM : [249, 247, 240]);
          doc.roundedRect(M, y, W, h, 2.4, 2.4, 'F');
          const pcolor = g.priority === 'critical' ? BURGUNDY : g.priority === 'high' ? TERRACOTTA : g.priority === 'medium' ? GOLD : [171, 188, 138];
          setFill(pcolor);
          doc.roundedRect(M, y, 2, h, 1, 1, 'F');
          setText(CHARCOAL);
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(9.2);
          titleLines.forEach((line, li) => doc.text(line, M + 6.5, y + 6 + li * 4.4));
          let ay = y + 6 + titleLines.length * 4.4 + 2.6;
          setText(MUTED);
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(7.5);
          doc.text(ascii(`${priorityLabel(g.priority).toUpperCase()}  |  Criterion ${g.criterionId}  |  ${g.departmentId === 'INST' ? 'Institution-wide' : deptName(state, g.departmentId)}  |  Owner: ${g.assignedTo ?? g.owner}  |  Due ${pdfDate(g.dueDate)}  |  +${g.marksPotential} marks potential`), M + 6.5, ay + 2.5, { maxWidth: W - 13 });
          ay += 7.2;
          setText(CHARCOAL);
          doc.setFontSize(8.2);
          actionLines.forEach((line, li) => doc.text(line, M + 6.5, ay + 2.6 + li * 3.9));
          y += h + 3;
        });
        if (scopeGapsSorted.length > 4) {
          paragraph(`Plus ${scopeGapsSorted.length - 4} further open gap recommendations in the workspace.`, { size: 8, color: MUTED });
        }
      }
    }

    if (key === 'evidence') {
      heading(sectionIndex++, label);
      paragraph(`${scopeVerified.length} verified evidence records and ${scopeDocs.filter((d) => d.status === 'review').length} records awaiting review are in scope. Up to nine verified records are listed below, newest first.`, { size: 8.5, color: MUTED });
      const verifiedSorted = [...scopeVerified].sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt)).slice(0, 9);
      if (verifiedSorted.length === 0) {
        paragraph('No verified evidence records are available for this scope.', { size: 9 });
      } else {
        const rows = verifiedSorted.map((d) => [d.title, d.criterionId, d.departmentId === 'INST' ? 'Institution' : d.departmentId, d.status, `${d.confidence}%`, `v${d.version}`]);
        table(['Verified evidence record', 'Crit.', 'Dept', 'Status', 'Similarity', 'Version'], rows, [82, 14, 22, 24, 21, 15], ['L', 'L', 'L', 'L', 'R', 'L']);
      }
      const pending = scopeDocs.filter((d) => d.status === 'review');
      if (pending.length > 0) {
        callout('Awaiting human review', `${pending.length} records are not yet verified and do not count toward readiness: ${pending.slice(0, 5).map((d) => d.fileName).join('; ')}${pending.length > 5 ? '; and others' : ''}.`, 'gold');
      }
      paragraph('Similarity values are deterministic demonstration scores, not calibrated probabilities. Review status is shown as recorded in the workspace at the reporting date.', { size: 7.8, color: MUTED });
    }

    if (key === 'attainment') {
      heading(sectionIndex++, label);
      const gap = state.gaps.find((g) => g.id === 'G-001');
      const correctedDoc = state.docs.find((d) => d.supportsGapId === 'G-001' && d.status === 'verified');
      const corrected = Boolean(correctedDoc) || gap?.status === 'resolved';
      paragraph('Demonstration validation for Computer Engineering, Semester 4, Data Structures & Algorithms (22317). Configured rule set: DEMO-WEIGHTED-30-70 v1 - CO attainment = 0.30 x internal weighted average + 0.70 x end-semester weighted average, rounded to the nearest whole percent. Target: 65%. This rule set and the synthetic workbook values must be replaced by approved institutional rules before production use.', { size: 8.5 });
      const rows = [
        ['CO1', '78%', '78%', 'Consistent'],
        ['CO2', '82%', corrected ? '82%' : '68%', corrected ? 'Consistent (corrected)' : 'Review required - overstated by 14 points'],
        ['CO3', '74%', '74%', 'Consistent'],
        ['CO4', '69%', '69%', 'Consistent'],
      ];
      table(['Outcome', 'Reported', 'Recalculated', 'Status'], rows, [35, 30, 35, 78], ['L', 'R', 'R', 'L']);
      callout(
        corrected ? 'Corrective action status' : 'Required corrective action',
        corrected
          ? `CO2 now reconciles at 82%. ${correctedDoc ? `Verified replacement evidence: ${correctedDoc.fileName}.` : ''} Gap G-001 is ${gap?.status === 'resolved' ? 'resolved' : 'ready to resolve in Gap analysis'}.`
          : 'Gap G-001: recompute CO2 using the approved weighted method, add a signed calculation note, upload the corrected workbook linked to G-001, then verify it in Classification Review and resolve the gap.',
        corrected ? 'sage' : 'gold',
      );
    }

    if (key === 'progress') {
      heading(sectionIndex++, label);
      const rows = state.snapshots.map((s) => [s.label, pdfDate(s.date), `${s.readiness}%`, String(s.marks), String(s.evidenceCount), String(s.gapsOpen), String(s.gapsResolved)]);
      rows.push(['Month 3 - Final preparation review (live)', pdfDate('2026-12-15'), `${metrics.readiness}%`, String(metrics.marks), String(metrics.totalDocs), String(metrics.openGaps), String(metrics.resolvedGaps)]);
      table(['Checkpoint', 'Date', 'Readiness', 'Marks', 'Evidence', 'Open', 'Resolved'], rows, [64, 25, 20, 17, 18, 16, 18], ['L', 'L', 'R', 'R', 'R', 'R', 'R']);
      paragraph(`Movement from baseline to live workspace: readiness +${metrics.readiness - (state.snapshots[0]?.readiness ?? 0)} percentage points, illustrative marks +${metrics.marks - (state.snapshots[0]?.marks ?? 0)}, evidence records +${metrics.totalDocs - (state.snapshots[0]?.evidenceCount ?? metrics.totalDocs)}, open gaps ${metrics.openGaps - (state.snapshots[0]?.gapsOpen ?? metrics.openGaps)}. Preserved snapshots are never overwritten by new uploads.`, { size: 8.4, color: MUTED });
    }

    if (key === 'audit') {
      heading(sectionIndex++, label);
      const events = state.audit.filter((a) => scopeDeptId === 'all' || a.departmentId === scopeDeptId || a.departmentId === undefined).slice(0, 12);
      paragraph(`Most recent ${events.length} audit events in scope. The audit trail records human actions, deterministic system events and configuration changes. Historical audit records are not editable or deletable through ordinary user interfaces.`, { size: 8.5, color: MUTED });
      if (events.length === 0) {
        paragraph('No audit events are recorded for this scope.', { size: 9 });
      } else {
        table(['Timestamp', 'User', 'Action', 'Record', 'Department'], events.map((a) => [pdfDateTime(a.at), a.userName, a.action, a.recordLabel, a.departmentId ? (a.departmentId === 'INST' ? 'Institution' : a.departmentId) : 'Institution']), [32, 30, 34, 54, 28], ['L', 'L', 'L', 'L', 'L']);
      }
    }

    if (key === 'limitations') {
      heading(sectionIndex++, label);
      callout('Eligibility not confirmed', 'Total illustrative marks do not determine accreditation eligibility. Mandatory eligibility conditions and approved evaluation rules for the applicable NBA framework are not configured in this prototype. Eligibility is therefore not evaluated.', 'gold');
      bullets([
        'Framework status: the nine-criterion, 1000-mark structure is a historical diploma engineering reference configuration. It is provisional and is not confirmed as the currently applicable official SAR or evaluation framework.',
        'Synthetic data: all institutions, departments, people, evidence, scores and audit events are fictional demonstration records. No real student or institutional data is included.',
        'Illustrative marks: the simulated score out of 1000 is an internal estimate, not an official NBA score. Criterion scores are capped at configured maximum marks in scenario modelling.',
        'Readiness vs marks: evidence readiness is weighted verified coverage and is kept separate from the marks estimate. Neither measure proves eligibility.',
        'Simulated processing: OCR, text extraction, classification and the evidence-linked assistant are deterministic demonstrations. No live AI model, OCR engine or external AI provider is used.',
        'Attainment validation: CO attainment uses the illustrative DEMO-WEIGHTED-30-70 rule set and synthetic workbook values. Approved institutional rules and real spreadsheet parsing are not implemented.',
        'Audit and access: this prototype stores demonstration state in the browser. The intended production architecture requires server-side role-based authorization, private storage, secure sessions and backup controls.',
      ]);
      paragraph('For any official submission, replace demonstration evidence, framework settings and calculation rules with approved institutional records and obtain human sign-off on the final Self-Assessment Report.', { size: 8.2, color: MUTED, bold: true });
    }
  };

  sections.forEach((key) => renderSection(key));

  /* ---------------------------------------------------------------- */
  /* Footers and save                                                  */
  /* ---------------------------------------------------------------- */

  const totalPages = doc.getNumberOfPages();
  for (let p = 2; p <= totalPages; p += 1) {
    doc.setPage(p);
    setDraw(STONE);
    doc.setLineWidth(0.25);
    doc.line(M, 284, M + W, 284);
    setText(MUTED);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.text('Evident  |  Internal readiness assessment  |  Synthetic demonstration data  |  Not an official NBA submission', M, 288.2);
    doc.text(`Page ${p} of ${totalPages}`, M + W, 288.2, { align: 'right' });
  }

  const fileName = `Evident_${safeFile(reportTitle(config.type))}_${safeFile(scopeDeptId === 'all' ? 'All_Departments' : scopeDeptId)}_${config.reportingDate}.pdf`;
  doc.save(fileName);
  return { fileName, pages: totalPages };
}

// Keep type imports referenced for documentation and to avoid accidental shape drift.
export type { EvidenceDoc, Gap, ReportSectionKey };
