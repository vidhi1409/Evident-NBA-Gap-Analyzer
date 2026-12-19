# Evident final status and verification notes

Last updated: 19 December 2026.

## Completed in this session

- **Reminder email delivery (migration `0003_email_feedback`)**
  - `reminders` now stores `email_status`, `email_error`, `email_attempts`, `email_recipients`, `email_last_attempt_at`.
  - SMTP supports STARTTLS when offered, optional implicit TLS (`EVIDENT_SMTP_SSL`), timeouts and optional login.
  - A reminder is marked `sent` only after the SMTP server accepts the message. Failures store the real error and can be retried.
  - Recipient selection uses real users: assigned owner for assigned reminders, active HODs and/or faculty of the department (configurable), or active coordinators for institution reminders.
  - Duplicate prevention: open reminders are emailed once; re-scanning does not resend; reopening resets the email state.
  - Audit events record sent/failed attempts; `GET /api/reminders/email-log` exposes the log; `POST /api/reminders/{id}/retry-email` retries.
  - Reminders page shows SMTP status (no secrets), recipient toggles, test-email, send/retry buttons, error details and delivery log.
  - Verified with a controlled local SMTP test server for success, failure and retry. No live institutional SMTP credentials were available.

- **Bulk processing reliability**
  - SQLite uses WAL mode, a 15-second busy timeout and normal synchronous mode.
  - Upload processing uses one background drain worker that waits while another worker holds the job lock, so queued files are not silently left behind.
  - Transient database-busy errors inside document processing are recorded and retried up to 3 attempts; job-level exceptions requeue up to 3 attempts before failing.
  - Stale `running` jobs are recovered to `queued` by the scheduler/worker after 10 minutes.
  - Tested simultaneous batch upload of PDF, DOCX, XLSX, CSV and PNG plus invalid and broken files; every valid file reaches human review, invalid files fail individually and duplicate retries create no second record.

- **Classification feedback review and controlled retraining**
  - `classification_feedback` now stores `review_status` (`pending`/`approved`/`rejected`), `reviewed_by`, `reviewed_at`.
  - Coordinator/admin endpoints approve or reject feedback and explicitly retrain (`POST /api/classification/retrain`, `confirm=true`, default minimum 3 approved samples).
  - Retraining uses the synthetic training corpus plus approved feedback only and writes a local joblib artifact under `EVIDENT_MODEL_DIR`. The artifact is bound to the active framework criteria signature and ignored when criteria change.
  - Rejected feedback is excluded. New classifications report the active feedback model version and still require human review.
  - Held-out metrics remain synthetic wording evaluation and clearly state that they are not real-world institutional accuracy.
  - Classification page shows feedback status and provides approve/reject/retrain controls.

- **Backup and recovery hardening**
  - Fixed retention to use the saved `backupRetentionDays` setting instead of only the environment default.
  - SQLite backups now use SQLite's online backup API, so WAL contents are included in a consistent snapshot.
  - Added tests for retention cleanup, failed backup partial-file cleanup, scheduled backup records, authorisation on restore/download, and restoring deleted uploaded file content so documents stay linked to their database records.
  - Restores were performed only against isolated temporary test databases and storage.

- **Multilingual UI**
  - `PageHead` now translates page titles and eyebrow labels automatically; all page title/eyebrow keys exist in Hindi and Marathi.
  - Added `Foundations` translation and expanded `scripts/check-i18n.mjs`: checks `t()` keys, dictionary parity and PageHead titles/eyebrows, and reports counts of untranslated PageHead descriptions and literal JSX/interface strings (`--strict` fails on untranslated text).
  - Current check: 64 `t()` keys, 34 PageHead eyebrow/title keys, 132 HI/MR keys; 24 PageHead descriptions and 1144 literal JSX/interface strings are still English.

## Migration state

- `0001_initial` → `0002_phase2` → `0003_email_feedback` (all non-destructive).
- Applied to local development SQLite (`backend/data/evident.db`) and local development PostgreSQL (URI in `backend/data/postgres_uri.txt`). Both report `0003_email_feedback (head)`.

## Test results

- Backend SQLite full suite: `56 passed, 1 skipped`.
- Backend PostgreSQL full suite: `56 passed, 1 skipped`.
- The skipped test requires a real Tesseract engine. Tesseract is not installed on this machine.
- Frontend checks: `npm run typecheck` passed; `npm run check:i18n` passed with the untranslated-text report; `npm run build` passed (existing large-chunk warning) and `dist/` was rebuilt.
- Browser smoke check against the running PostgreSQL backend and Vite dev server: login page, Reminders page (SMTP status, recipient toggles, email panel) and Classification page (Governed feedback and retrain controls) rendered without console errors. Mobile viewport 390×844 showed no horizontal overflow on Reminders or Classification. Hindi language switch persisted after reload and rendered the Scoring page title, navigation and official-decision label in Devanagari. Full click-through of every workflow and every screen at all breakpoints was not performed.

## Backup and disaster recovery procedure (manual, isolated environment)

1. Sign in as Administrator and open **Backup & recovery**.
2. Create a backup and wait for status `success`. Confirm its SHA-256 and included database + stored files.
3. Run **Verify** on the backup. A failed checksum or missing dump blocks restore.
4. Download a copy to separate storage; the default backup folder is on the same machine as the database.
5. For a restore drill, use a copy of the database and storage (never production or demo data): run `alembic upgrade head`, restore the archive into the isolated environment, start the backend against that database, and check that a document record opens and its file downloads.
6. For a real declared restore: type `RESTORE`. Evident creates an automatic pre-restore safety backup, verifies integrity before swapping, restores the database and stored files, then invalidates old sessions on the next request as designed.
7. Automatic scheduled backups use `backupAutoEnabled`, `backupIntervalHours` and `backupRetentionDays`. Retention removes old successful backup files and rows.

## External dependencies that still prevent 100% completion

- Official NBA diploma/polytechnic framework and SAR documents are not supplied. All scoring remains provisional on the demonstration framework.
- Tesseract with `eng`, `hin` and `mar` language packs is not installed here. Real multilingual OCR and real OCR confidence values could not be verified; mocked tests and the skipped real-engine test remain.
- No approved institutional SMTP account or credentials were supplied. Delivery was verified only against a local test SMTP server.
- No approved live ERP vendor API, documentation or credentials exist. The connector was verified only against an isolated synthetic REST service.
- Approved real institutional labelled documents are not available for independent classifier evaluation. Synthetic metrics are not real-world accuracy.
- Full translation of deep legacy page copy/form labels/table headings into Hindi and Marathi is still pending; see i18n counts above.
