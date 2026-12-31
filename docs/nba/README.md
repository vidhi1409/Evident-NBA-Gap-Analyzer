# Official NBA framework sources

This folder stores the authoritative documents used to build the published `fw-nba-2026` framework version in Evident.

## Documents

| Document | Source URL | Local file | SHA-256 |
| --- | --- | --- | --- |
| NBA Self Assessment Report (SAR) for Diploma Engineering Programs, January 2026 (GAPC V4.0) | https://www.nbaind.org/files/new-sar-diploma-eng-26-9-2025.pdf | `NBA_Diploma_Engineering_SAR_January_2026.pdf` | `02827922aea4e0dd18a5d800ae4acbc98610037eba34f907dbbfcee306460150` |
| Implementation Timeline for New SAR of Diploma Engineering Programs | https://www.nbaind.org/files/Implementation%20Timeline%20for%20New%20SAR%20of%20Diploma%20Engineering%20Programs.pdf | `NBA_New_SAR_Diploma_Implementation_Timeline.pdf` | `e13b7369163b070c4aa5221bf85846a00473cfb20e921804ac881576263f2559` |

Downloaded on 21 December 2026 from the official NBA website (`nbaind.org`). The NBA website requires a browser User-Agent for PDF downloads.

## Framework data

- Published framework version ID: `fw-nba-2026`
- Criteria: 9 (C1–C9), maximum marks: 1000
- Sub-criteria and typed rules: 76, one per leaf sub-criterion
- Marks verified: C1 50, C2 200, C3 150, C4 150, C5 100, C6 100, C7 75, C8 75, C9 100
- Generation script: `backend/scripts/build_official_framework.py`
- Generated data: `backend/app/official_framework_2026.json`
- Migration: `backend/alembic/versions/0004_official_nba_2026_framework.py`

The framework is stored as a published version with validation status `official_source_verified`. The existing demonstration framework `fw-2-4` stays active until an administrator explicitly activates `fw-nba-2026` in **Accreditation framework**. Evident still never issues an official accreditation decision (`officialDecision` is always null in the scoring API).

## Rules with explicit SAR formulas

Exact formulas from the SAR are implemented as typed rules:

- C4.2 Student Results (average SR): linear scale 2.0 × average SR / 10
- C4.3 Academic Performance (API): mean of three factor products, then 2.0 × mean API
- C4.4 Student Progression: mean of progression ratios, then 2.0 × mean
- C4.5 Student Support and Governance: mean of support ratios, then 2.0 × mean
- C5.2 Faculty Qualification: 4.0 × weighted qualification ratio
- C5.3 Faculty Retention: 2.5 × weighted retention ratio
- C8.2 Faculty Qualification (institution level): 3.5 × weighted qualification ratio

All other sub-criteria are reviewer qualitative rules with the official marks, prompts and source references.

### Documented assumption

Rule C4.1 (Effort Ratio) is marked `source_declared`. The January 2026 SAR defines the ER / Average ER inputs and the 25-mark weight, but does not include a marks-conversion table in the document. Evident therefore scales the 25 marks proportionally: `25 × Average ER / 100`. The rule description, JSON data and API validation expose this as an internal assumption, not an official NBA formula. Replace it with the official marks table if NBA publishes one.

## Reproducing the framework data

```bash
cd backend
./.venv/Scripts/python.exe scripts/build_official_framework.py
./.venv/Scripts/python.exe -m alembic upgrade head
```

The loader is idempotent: if `fw-nba-2026` already exists it is left unchanged. Seeding also inserts it on a fresh database.
