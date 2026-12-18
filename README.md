# Evident — AI-Based NBA Evidence Gap Analyzer

A premium, interactive front-end prototype for polytechnic institutions preparing for NBA accreditation. Built for **Demo Polytechnic** as part of the **XMEGA Internship Program · Team B**.

Evident brings scattered accreditation evidence into one reviewable workspace: upload records, simulate classification, verify them through human review, surface gaps, assign corrective action, and watch readiness estimates respond.

> **Demonstration only.** All institutions, people, documents, marks and scores are synthetic. Evident is an internal readiness assistant, not an official NBA tool. Simulated AI classification is not calibrated against NBA decisions, OCR is simulated, eligibility is **not confirmed**, and illustrative marks are not official scores.

## Quick start

Requirements: Node.js 20 LTS or newer and npm.

```bash
npm install
npm run dev
```

Open the URL printed by Vite (default `http://127.0.0.1:5173`).

Other scripts:

```bash
npm run typecheck   # TypeScript check without emitting
npm run build       # Type-check and build to dist/
npm run preview     # Serve the production build locally
```

The front end is a Vite + React 19 + TypeScript + Tailwind CSS v4 single-page app. It needs no backend, API keys or external services.

## Demo accounts

Every demo account uses the password **`evident2026`**. The login screen also has one-click account buttons.

| Role | Name | Email | Primary use |
| --- | --- | --- | --- |
| Accreditation Coordinator | Ananya Rao | `ananya.rao@demo-polytechnic.edu.in` | Full operational workflow, review, gap resolution, simulator, SAR, mock visit, reports |
| Department Head (Computer Engineering) | Rohan Mehta | `rohan.mehta@demo-polytechnic.edu.in` | Department-scoped upload and monitoring, gap follow-up |
| Administrator | Meera Iyer | `meera.iyer@demo-polytechnic.edu.in` | Users, departments, framework configuration, reports, audit |

Additional synthetic HOD and coordinator accounts exist for other departments. Signed-in users can switch between the three main accounts from the profile menu in the top bar, or sign out from there.

## Connected demonstration journey

The seed data is built to tell this story from **15 December 2026**, with 16 days left in the preparation cycle:

1. Sign in as **Rohan Mehta** (Department Head) and open **Upload evidence**.
2. Upload a corrected Semester 4 CO–PO workbook. Use a filename containing `corrected` or `replacement` (for example `CO_PO_Attainment_Semester_4_Corrected.xlsx`) with category **Attainment sheet**. The deterministic classifier routes it to C3 and, because of the filename, automatically links it to open gap **G-001**.
3. Wait a few seconds in **Processing queue** for the simulated stages to finish. The file stops in human review; it is not counted as verified yet.
4. Switch to **Ananya Rao** (Accreditation Coordinator) and open **Classification review**. Inspect the synthetic extracted preview, then choose **Accept suggestion & verify**. The document becomes verified; it is recorded in the audit trail.
5. Open **Gap analysis → G-001**. The gap is still open because no owner is assigned. Assign **Rohan Mehta** as responsible owner. Both resolution requirements are now met, so **Resolve gap & update readiness** becomes available.
6. Resolve the gap. CSE/C3 evidence coverage rises by 5 points, illustrative marks rise by 20 (640 → 660 / 1000), verified evidence becomes 43, and open gaps fall to 17.
7. Open **Score simulator** (current illustrative score is 660), generate a report from **Reports & exports**, and review the new entries at the top of **Audit trail**.

The seeded **Duplicate & version conflicts** screen also contains an open conflict (`CG-002`, Computer lab inventory). Retaining `d-cse-lab-v2` verifies that file and links it to gap G-003; the coordinator must still assign an owner before G-003 can be resolved.

To restore the original seed at any time, go to **Application settings → Reset demonstration data…** (or clear the browser key below). Reset signs you out.

## What is implemented

- **Roles and access:** three primary roles (coordinator, HOD, admin) with role-aware navigation, route guards, a 403 page, a 404 page and role checks in shared store actions.
- **Shared state:** one synthetic dataset (departments, programs, users, criteria, 50 seed evidence records, gaps, coverage matrix, snapshots, milestones, notifications, audit events) persisted in `localStorage` under `evident-demo-state-v1`.
- **Workspaces and screens:** login; overview dashboard; department overview; notifications; evidence library with filters, detail drawer and metadata editing; upload; processing queue; classification review with accept/correct/reject/request-info/escalate; duplicate and version conflicts; gap analysis with assignment and resolution rules; nine criteria; attainment validator; AI recommendations; score simulator; preparation progress; milestone comparisons; reports and exports with live preview and multi-page A4 PDF; SAR draft assistant; mock expert visit; user management; department and program management; audit trail with CSV export; accreditation framework versions; application settings; design-system showcase.
- **Reports and PDF:** jsPDF generates a provisional internal readiness report in the browser. Export is recorded in the audit trail and notifications.
- **Audit and traceability:** human and system actions append timestamped audit events; key events also create notifications.
- **Settings:** review threshold, OCR simulation toggle, compact tables, gap notifications, academic year/programme context, deadline display and demo reset.
- **Accessibility and responsiveness:** semantic landmarks, labelled controls, visible focus, keyboard-closable dialogs and drawers with focus trapping, responsive layouts and reduced visual clutter on smaller screens.

## What is simulated

- **AI classification:** similarity scores and suggested criterion/sub-item come from deterministic filename, category and title cues. There is no trained model.
- **OCR and text extraction:** image OCR and document text extraction are simulated. Extracted previews, layouts and excerpts are synthetic. No real parsing of uploaded files occurs.
- **Processing pipeline:** stages advance on fixed timers and always stop for human review. AI suggestions never auto-verify evidence.
- **Upload storage:** only file metadata and synthetic previews are kept in browser storage. Files are not uploaded to a server, scanned or retained as binaries.
- **Readiness, marks and coverage:** all scores, marks potential, readiness percentages, department coverage and simulator outcomes are illustrative estimates, capped and weighted by deterministic rules. They are not official NBA scores.
- **Attainment validation:** reported versus recalculated values and the CO–PO review example are synthetic demonstration calculations.
- **SAR drafts and recommendations:** assembled from current workspace data and fixed templates. They are internal draft text, not an official Self-Assessment Report.
- **Mock expert visit:** questions, follow-ups and answer notes are pre-written practice content.
- **Audit, notifications, snapshots and seed data:** synthetic records. The audit UI is read-only and append-only in this prototype.

## What is pending or not implemented

- No backend, database, server-side authentication/authorisation, real file storage, virus scanning, email delivery or multi-institution tenancy.
- No real AI/ML model training, calibration, OCR engine or semantic document understanding.
- Official NBA framework/SAR versions and evaluation rules are **not confirmed**; eligibility is not evaluated or confirmed.
- No official SAR submission, digital signatures, approval workflow or official NBA reporting format.
- Department management supports creating departments and programs, but full editing, merging and deleting of existing records is pending.
- Password reset, SSO and fine-grained per-record permissions are not implemented.
- PDF export covers the readiness report; other document exports are not provided.

## Role access summary

| Area | Coordinator | HOD | Administrator |
| --- | --- | --- | --- |
| Dashboard, departments, notifications, evidence library, gaps, criteria, attainment, recommendations, progress, milestones, settings, design system | Yes | Yes (department-scoped data where applicable) | Yes |
| Upload and processing queue | Yes | Yes (own department only) | No |
| Classification review, conflicts, simulator, SAR assistant, mock visit | Yes | No | No |
| Reports and exports | Yes | No | Yes |
| Audit trail | Yes | No | Yes |
| User management, department management, accreditation framework | No | No | Yes |

HODs only see and manage their own department for uploads and related operational views. Store actions also verify the current role, so hiding a link is not the only control.

## Framework and data notice

The workspace uses a provisional reference configuration of nine criteria and 1,000 illustrative marks based on a historical diploma-engineering structure. It is explicitly marked as provisional on the dashboard, criteria, framework and reporting screens and is **not confirmed** as the currently applicable official framework. Official criterion wording, weights, eligibility conditions and attainment rules must be confirmed by the institution before any real use.

## Design system

- **Palette:** olive (`#556B2F`, `#414F2B`, `#788B50`), cream `#F5F1E7`, linen `#E9E3D3`, ivory `#FDFBF5`, sage `#D6DFC6`, gold `#BA9655`, terracotta `#B76B51`, forest `#356449`, charcoal `#30382C`, muted `#6D7465`, stone `#DADCCD`, burgundy `#A34B4B`.
- **Typography:** Manrope for display/headings, Inter for body text, DM Serif Display sparingly for editorial moments. Fonts are bundled locally through Fontsource packages.
- **Icons:** Lucide only. No emoji, stock photography, neon colours or generic admin template styling.
- **Showcase:** the in-app **Design system** page documents the palette, type scale, buttons, chips, badges, form controls, callouts, data display and icon set.

## Project structure

```text
src/
  App.tsx              routes, authentication and role guards
  main.tsx             app entry and router
  index.css            Tailwind v4 theme tokens, base styles and component classes
  types.ts             shared domain types
  data/seed.ts         synthetic dataset and reference criteria
  lib/
    store.tsx          shared state, persistence, role-guarded actions, derived metrics
    navigation.ts      role-aware navigation and page titles
    report.ts          report types, sections and configuration
    pdf.ts             jsPDF readiness report generator
    assistant.ts       SAR / recommendation helpers
    utils.ts           formatting and helper functions
  components/          brand, UI primitives, charts, app shell, gap drawer
  pages/               one component per workspace screen
```

## Notes for reviewers

- The demo date is fixed at **15 December 2026**; seeded dates and notifications align to that cycle.
- The production build currently emits Vite's chunk-size warning because the app and charting/PDF libraries are bundled together. It is a warning, not a build failure.
- Time-based processing is intentionally short (a few seconds) so the workflow can be demonstrated live.
- No automated test suite is included; checks are the TypeScript build and manual browser verification of the workflow.
