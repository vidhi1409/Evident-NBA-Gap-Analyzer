# KK Wagh accreditation workspace dataset

The dataset follows the [NBA Diploma Engineering Self-Assessment Report, January 2026](https://www.nbaind.org/files/new-sar-diploma-eng-26-9-2025.pdf). NBA evaluates diploma programmes individually, with some common evidence maintained at institution level. The enrolment, completion, faculty, and attainment records use programme and academic-year scopes. Generated records identify their synthetic provenance in evidence, source notes and rubric assessments. [NBA accreditation policy](https://www.nbaind.org/Accreditation/)

| Area | What the demonstration contains |
| --- | --- |
| Programmes | AIML, Computer Engineering, Mechanical Engineering, Chemical Engineering, Information Technology and Civil Engineering. |
| Admissions and progression | Linked ERP students, courses, results and attendance. Established programmes include the three-year admissions window and three completed cohorts. AIML's available history starts with its first cohort. |
| Faculty and facilities | Programme faculty qualifications and service dates, a workload calculation, and downloadable lab inventories and safety checklists. |
| Outcomes | One first-year CO/PO/PSO workbook per programme, sourced from the same synthetic ERP results. Evident parses the workbook and recalculates the attainment and findings. |
| Evidence review | Programme records for every C1–C7 subcriterion and common records for C8 and C9. Review gaps link the relevant draft and corrective tasks. A separate workbook verification task goes to the existing AIML faculty account. |
| Scoring | Six independently calculated totals out of 1,000 with the shared C8 and C9 contributions. The illustrative qualitative assessments remain visible in the scoring rules. AIML has no historical graduate cohorts and earns no marks for inapplicable completion or placement measures. |

Browse all six programmes as an administrator or coordinator. Open **Scoring & evidence readiness** with **All programmes** selected for the comparison table, then select a programme to inspect its calculation. A saved input or assessment changes the affected scope. Institution-level C8 and C9 edits apply to all programmes. The existing AIML HoD and faculty accounts see their department's records and assignments.

## Load an existing workspace

Use the installed backend Python environment. The loader requires an initialized **KK Wagh** workspace on `fw-nba-2026` with an AIML diploma, an active AIML department head and faculty member, and an active coordinator. Use the live environment only for a workspace used for demonstration, since reports will include synthetic evidence.

```powershell
python backend/scripts/seed_kk_wagh_demo.py --env-file C:/path/to/private.env
python backend/scripts/seed_kk_wagh_demo.py --env-file C:/path/to/private.env --apply
python backend/scripts/complete_kk_wagh_dataset.py --env-file C:/path/to/private.env
python backend/scripts/complete_kk_wagh_dataset.py --env-file C:/path/to/private.env --apply
```

Invocations without `--apply` preview each stage. Applying uploads evidence to the configured private storage and commits the data in one transaction per stage. Repeating a completed stage returns an already-loaded result. The second stage updates the generated records and preserves the original institutional uploads and accounts.

On an isolated local development database only, pass `--demo-logins` after initializing the prerequisite workspace to add two synthetic HoD logins. They use the lowercase first name followed by `123`. The emails are `rohan.mehta@example.test` and `kavita.patil@example.test`. The live load uses the existing four logins.
