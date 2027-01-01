# Render Free with Supabase

The `Dockerfile.render` image serves React and FastAPI on Render's `$PORT`. It runs one application process with a PostgreSQL-backed queue. The image installs Tesseract and its English, Hindi, Marathi, and orientation data as part of the Docker build. Browser requests and OCR stay on the Evident server.

## Local start

Install Node.js and Docker with Compose, then run `npm start` from the repository root. Open `http://localhost:8080` and complete the first-time institutional setup. The web container uses the same image as Render with a 512 MB local memory limit. PostgreSQL, ClamAV, and persistent local volumes are included. ClamAV may need a few minutes on the first start. The local command uses its own database, configuration, and file volumes.

## Connect the fresh Supabase project

Use the PostgreSQL **Session pooler** string from the project's Connect dialog. Fill in the database password, and URL-encode it if it contains reserved URL characters. Keep `sslmode=require` or configure full certificate verification. Supply the connection URL to the backend only. Supabase's transaction pooler on port 6543 is incompatible with this app's session-level schema and migration locking. [Supabase connection methods](https://supabase.com/docs/guides/database/connecting-to-postgres)

Evident creates or migrates its application tables in the `evident` schema at startup. Keep this schema outside the Supabase Data API's exposed schemas. Application users continue to sign in to Evident. The browser uses neither Supabase Auth nor a Supabase key. The server uses a private bucket named `evident-private` for evidence, supporting files, backup archives, and model artifacts. [Supabase custom schemas](https://supabase.com/docs/guides/api/using-custom-schemas), [Supabase secret keys](https://supabase.com/docs/guides/getting-started/api-keys)

## Existing Render service

Use the existing Docker web service, its Git branch, and its free compute plan. Use the repository root as both the root directory and Docker build context. Set Dockerfile Path to `./Dockerfile.render`, leave Docker Command empty, and set Health Check Path to `/api/ready`. `render.yaml` contains equivalent settings for new deployments.

Set these in the service's Environment page. Keep all credentials in Render, outside Git and chat.

| Variable | Value |
| --- | --- |
| `EVIDENT_ENVIRONMENT` | `production` |
| `EVIDENT_POSTGRES_SCHEMA` | `evident` |
| `EVIDENT_DATABASE_URL` | Supabase Session pooler connection string with database password |
| `EVIDENT_SUPABASE_URL` | Supabase project HTTPS URL without `/rest/v1` |
| `EVIDENT_SUPABASE_STORAGE_KEY` | Supabase server secret key |
| `EVIDENT_SUPABASE_STORAGE_BUCKET` | `evident-private` |
| `EVIDENT_JWT_SECRET` | Random secret of at least 32 characters. Preserve it across deploys. |
| `EVIDENT_BOOTSTRAP_KEY` | Separate random setup secret of at least 24 characters. Enter it on Evident's first-time setup screen. |
| `EVIDENT_DEMO_ACCOUNTS` | `false` |
| `EVIDENT_MALWARE_SCAN_ENABLED` | `true` |
| `EVIDENT_MALWARE_ENGINE` | `yara` |
| `EVIDENT_SCHEDULER_ENABLED` | `true` |
| `EVIDENT_SYNC_PROCESSING` | `1`, so the single scheduler handles the document queue |
| `EVIDENT_MAX_UPLOAD_MB` | `10` |
| `EVIDENT_OCR_MAX_PAGES` | `20` |
| `EVIDENT_BACKUP_AUTO_ENABLED` | `false` for a fresh free workspace. Enable in Backup settings if scheduled backups fit project limits. |

Check `/api/ready` and `/api/system/ocr` after deployment. On a fresh database, the first-time setup screen requests the hosting setup key before creating the administrator. Use synthetic files for the initial hosted test.

## Dependencies and free-plan limits

### Restricted storage access and deployment checks

The hosted service uses the `evident-storage` Edge Function with the private `evident-private` bucket. For this mode, generate a random token with `edge_` followed by 64 lowercase hexadecimal digits. Set the full token as `EVIDENT_SUPABASE_STORAGE_KEY` in Render. Configure its SHA-256 hex digest as `EVIDENT_TOKEN_DIGEST` in Supabase Functions or substitute the digest for `DEPLOY_TOKEN_DIGEST` in the deployment copy. Keep the token out of source control. The function authenticates requests itself, so deploy this function with gateway JWT verification disabled. The function restricts file operations to evidence, backups and models. Pre-create the private bucket before starting the service.

Set `EVIDENT_HOSTED_SMOKE_TEST=true` for a verification deploy. The app creates a synthetic scan, uploads it to a unique private key, downloads and compares the bytes, checks the recognized number, and deletes the test object. Check Render logs for “Hosted check passed” and turn off the setting for subsequent cold starts. This check also requires a clean scan and a blocked antivirus test marker. It runs independently of first-time administrator setup.

| Capability | External service or runtime | Free-hosting behavior |
| --- | --- | --- |
| Database and persistent files | Supabase PostgreSQL over TLS and private Supabase Storage HTTPS API | Files and records survive Render restarts. Supabase Free has storage and database quotas, a 50 MB per-file maximum, and inactivity pauses. |
| OCR, classification, and PDF export | In-container Tesseract, scikit-learn, and PDF libraries | OCR works while the web service is running. The free configuration caps new evidence uploads and scanned pages to limit load. |
| Malware scanning | YARA with [YARA Forge Core](https://github.com/YARAHQ/yara-forge/releases) in the Render image | No API key or document transfer to a scanner. Files are scanned serially before storage. A scanner outage blocks the file. Local Compose runs ClamAV. |
| Reminders, document queue, and scheduled backups | Evident scheduler in the web process | Work pauses when Render sleeps. Interrupted document jobs return to the queue on startup. Manual backups are available while awake and share Supabase Storage quotas. |
| Email alerts and recovery | Optional institutional SMTP provider | Render Free blocks ports 25, 465, and 587. Use a provider that supports STARTTLS on port 2525, and set the provider host, sender, username, and password in Render. Administrator-issued recovery codes work without email. |
| ERP | Optional read-only vendor HTTP API | Use a reachable, authorised HTTPS endpoint and credentials. CSV and XLSX import are independent of the ERP endpoint and still require the configured file scanner. |

[Render Free limits](https://render.com/docs/free), [Render network limits](https://render.com/docs/outbound-connections), [ClamAV memory requirements](https://docs.clamav.net/manual/Installing/Docker.html), [Supabase Free limits](https://supabase.com/pricing), [Supabase upload limits](https://supabase.com/docs/guides/storage/uploads/file-limits)

To use a managed malware scanner that the institution authorises to receive documents, configure `EVIDENT_SCAN_API_URL` and `EVIDENT_SCAN_API_TOKEN`. The endpoint must accept an HTTPS `POST` with raw file bytes as `application/octet-stream` and `Authorization: Bearer <token>`. On a completed scan it must return JSON `{"verdict":"clean"}` or `{"verdict":"infected"}`. Any other result blocks the upload. Treat a scanner outage as a deployment health issue for the evidence workflow.

Google Translate is used by an optional developer translation-generation script only. English, Hindi, and Marathi UI translations are bundled. The app has no cloud OCR or external LLM dependency.

### Updating the hosted scanner

Render uses the YARA Python binding and a pinned, checksum-verified Core rules archive compiled during the Docker build. It runs a separate scanner process per file. The gateway also scans decompressed Office members, rejects macros and encrypted members, and limits unpacking to 40 MiB and 1,500 members. An HTTPS scanner URL, if set, takes precedence. Check `/api/health` for the active engine and rule release.

Signature matching has false positives and can miss new threats. Rules are static until rebuilt. Review newer [Core releases](https://github.com/YARAHQ/yara-forge/releases) regularly, check upstream rule licenses, and update the URL and SHA-256 in Dockerfile.render together with RELEASE in backend/app/file_scan.py. Rebuild and run the scanner tests inside that image before deploying. Keep only locally generated test fixtures in the verification workflow.
