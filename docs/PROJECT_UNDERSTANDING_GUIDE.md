# Evident — Project Understanding and Presentation Guide

Use this guide to explain the complete application during the XMEGA review.

## One-sentence explanation

Evident helps a polytechnic prepare for NBA accreditation by turning scattered documents into verified, traceable evidence, showing gaps early, and estimating readiness with transparent framework-based calculations.

## What problem it solves

Institutions collect large amounts of evidence for NBA criteria, but finding what is missing, outdated, misclassified or unverified is slow. Evident gives one workspace for the whole preparation cycle: upload, OCR, classification, verification, gaps, attainment, tasks, reminders, milestones, scoring, reports and audit.

## Implemented technology stack (matches delivered source)

- **Frontend:** React 19, TypeScript 5.7, Vite 6, Tailwind CSS v4, React Router 7, Recharts 2, jsPDF 2. Custom reusable React components (`src/components/ui.tsx`), custom fetch API client (`src/lib/api.ts`), custom forms and state store (`src/lib/store.tsx`).
- **Backend:** Python 3.11, FastAPI, SQLAlchemy 2, Alembic, Pydantic 2, PyJWT, Argon2 (`argon2-cffi`), PyMuPDF, pypdf, python-docx, openpyxl, Pillow, pytesseract / Tesseract 5, scikit-learn (TF-IDF + logistic regression), psycopg 3, httpx.
- **Database:** PostgreSQL 16 in production; SQLite for development and tests. Framework definitions are JSON files (2019 and 2026), not YAML.
- **Jobs:** database-backed `jobs` table, in-process scheduler thread, standalone worker `python -m app.worker` (not Procrastinate).
- **Auth:** PyJWT bearer tokens stored in browser `sessionStorage` with Argon2 hashes and password-change session stamps; server-side role and department checks guard every API route. This differs from the originally proposed HttpOnly cookie sessions; short token lifetime, session invalidation, CORS allow-list and no-token-in-URL rules are in place. CSRF is not applicable to bearer-header auth.
- **Localization:** custom React context with generated Hindi/Marathi catalogues, DOM coverage check and Devanagari numeral formatting; reports use jsPDF (browser) and PyMuPDF (audit pack). ReportLab and pypdfium2 are not used.
- **Storage and deployment:** protected local/persistent-volume storage (`EVIDENT_STORAGE_DIR`) instead of S3; Docker Compose with PostgreSQL, ClamAV, backend, worker and nginx frontend. `backend/requirements.lock.txt` pins tested Python packages.
- **Testing:** pytest (93 tests per database), Playwright/Edge browser scripts, `npm run typecheck`, `npm run check:i18n`, `npm run build`.

## Architecture in simple words

- **Frontend:** React + TypeScript dashboard in the approved olive/cream design with seven navigation groups.
- **Backend:** FastAPI provides secure APIs, scoring, document processing, recommendations and exports.
- **Database:** PostgreSQL in production, SQLite for development; Alembic controls schema changes.
- **Storage:** original documents and backups stay on persistent storage; the database holds metadata, versions, scores, tasks and audit rows.
- **Worker:** processes document jobs and scheduled reminders/backups in the background.
- **AI/OCR:** real Tesseract extracts text from scans in English, Hindi and Marathi. A local TF-IDF + logistic regression model suggests a criterion; a human reviews it.

## Key ideas to explain clearly

1. **Evident does not award NBA accreditation.** Official decision is always empty. Scores are internal estimates.
2. **Evidence must be verified.** A document existing or a task being marked complete does not earn validated marks.
3. **Every score is explainable.** A user can open the rule, inputs, evidence, missing requirements and limits behind a criterion score.
4. **Frameworks are versioned.** The November 2019 and January 2026 frameworks are separate. 2019 marks are C1 50, C2 200, C3 100, C4 200, C5 150, C6 100, C7 75, C8 50, C9 75 = 1000. C1–C7 are programme-level; C8–C9 are institution-level.
5. **Department scope is honest.** A department snapshot counts programme criteria only and does not double-count institution-level evidence.
6. **Eligibility needs facts.** The 2019 six-year estimate needs at least 750 marks, at least 60% in each of C4, C5 and C6, three-year average admissions of at least 50%, and faculty-student ratio of 1:30 or better. The three-year estimate needs at least 600 marks plus admissions and FSR conditions. Missing inputs give “cannot determine”, not a pass.
7. **The audit pack is scoped and localized.** A coordinator selects programme/department/cycle and report language; unrelated records are excluded; the readiness PDF is a real downloadable file in English, Hindi or Marathi with proper Devanagari shaping; checksums prove files were not changed; the package is labelled as an internal preparation export, not an official NBA format.
8. **Localization is built in.** English, Hindi and Marathi are supported; Hindi/Marathi use Devanagari numerals and accept Devanagari digits in inputs while storing canonical numbers.
9. **Accounts are protected.** Users change their own password in the profile menu. Recovery uses a one-time hashed code: emailed when institutional SMTP is configured, or issued by an administrator when it is not. Any password change or reset ends earlier sessions.

## Six value-added features (UVPs)

- **UVP1 Score explainability:** explains why a score has a value, which rules and inputs apply, what is missing and what is uncertain.
- **UVP2 Action planner:** ranks actions from real gaps, weightage, deadline, eligibility and coordinator-supplied effort; can create a task.
- **UVP3 Evidence reliability profile:** separates readability, OCR confidence, classification confidence, completeness, relevance, validity, expiry, conflicts and human verification. It does not claim authenticity detection.
- **UVP4 Evidence-to-score traceability:** links criterion → subcriterion → requirement → document → version → extracted data → human verification → rule → contribution.
- **UVP5 Early warnings:** warns about missing high-weight evidence, eligibility failures, expiry, overdue tasks, attainment anomalies, stagnation, pending verification and missing inputs; warnings clear when fixed.
- **UVP6 Smart audit pack:** ZIP with scoped readiness PDF, JSON/CSV data, verified file copies, manifest and SHA-256 checksums.

## Suggested live demonstration (use an isolated demo or test database)

1. Open the clean workspace. Show the first-time setup page for a new institution, create the administrator, then sign in manually with the email and password. Use demo accounts only on an isolated demo database.
2. Dashboard: readiness, heatmap, early warnings.
3. Upload a sample document from `sample-docs/` or a small PDF. Show processing, OCR, classification, quality, then verify it in Evidence Library.
4. Open Scoring: show marks, eligibility, “Why this score?” and traceability.
5. Open Simulator: show a hypothetical what-if without changing actual scores.
6. Open Recommendations: show live Q&A and the planner; set effort and show simulated gain; create a task.
7. Open Attainment: import or inspect data, show a finding and recalculation.
8. Create a snapshot in Milestones and compare progress.
9. Switch language to Hindi and Marathi; show translated UI and Devanagari numerals; confirm input with Devanagari digits normalizes.
10. Open Reports: preview, print or download a readiness report; generate the audit pack in Hindi or Marathi and open the PDF.
11. Show Tasks workflow (assign, submit, return, approve) and Reminders.
12. Show Admin: departments, programmes, users, frameworks; note 2019 and 2026 are separate. Show Change password in the profile menu and Issue recovery code in User management.

## Honest limitations to state

- Real institutional SMTP/ERP credentials were not available.
- No labelled institutional dataset was available for independent classifier accuracy evaluation.
- Generated Hindi/Marathi drafts need native proofreading before formal use.
- 2026 C4.1 proportional assumption and 2019 eligibility interpretation need NBA authority confirmation.
- Browser smoke testing covered coordinator routes, admin account recovery, language switching and six dashboard widths; it did not click every control in every role or perform a full accessibility audit.
- Docker Compose was not executed because Docker is unavailable in this environment.
- The localized downloadable PDF is inside the audit pack; the Reports page outside the pack still uses browser print for localized output. Some stored seed content and backend narratives remain in English in Hindi/Marathi views.
- Malware scanning is implemented with ClamAV and tested against a protocol-compatible fake server; neither a live ClamAV daemon nor Docker Compose was run in the build environment.
- A few explanatory strings in secondary pages still say "demonstration" where they describe framework baselines; the production login, shell and reports use neutral product copy.
