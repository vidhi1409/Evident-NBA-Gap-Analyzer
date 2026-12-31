# Dataset Documentation

## Summary

| Item | Previous (v1) | Updated (v2) |
|---|---|---|
| Training samples (corpus) | 54 | 594 |
| Training samples used (including 9 framework metadata docs) | 63 | 603 |
| Held-out evaluation samples | 27 | 189 |
| Out-of-domain samples (train / held-out) | 0 / 0 | 32 / 30 |
| Languages | English only | English, Hindi/Marathi Devanagari, mixed records |
| Provenance metadata | Not structured | `PROVENANCE` + `corpus_stats()` in code |
| Corpus version | `synthetic_curated_v1` | `2.0.0` (`synthetic_curated_v2` label in stats) |

Source files: `backend/app/services/classification_pools.py` (curated phrase pools),
`backend/app/services/classification_corpus_v2.py` (deterministic generator, legacy v1 retention),
`backend/app/services/classification_corpus.py` (legacy v1 samples, retained inside v2).

## Provenance

- Type: **synthetic**. Author-written phrases and deterministic document compositions (seed 20261230).
- Real institutional documents used: **No**. No personal or institutional data is included.
- License: project-internal synthetic data.
- Legacy v1 samples remain in the v2 train and held-out splits.

## Class and category distribution

| Criterion | Category | Train | Held-out |
|---|---|---|---|
| C1 Vision, Mission and PEOs | Policy document | 66 | 21 |
| C2 Curriculum and Teaching-Learning | Course file | 66 | 21 |
| C3 Course Outcomes and Program Outcomes | Attainment sheet | 66 | 21 |
| C4 Students' Performance | Student record | 66 | 21 |
| C5 Faculty Information and Contributions | Faculty record | 66 | 21 |
| C6 Facilities and Technical Support | Laboratory record | 66 | 21 |
| C7 Continuous Improvement | Policy document | 66 | 21 |
| C8 Student Support Systems | Policy document | 66 | 21 |
| C9 Governance and Financial Resources | Policy document | 66 | 21 |
| **Total** | | **594 (+9 metadata = 603)** | **189** |

Language split (document contains Devanagari vs English-only): train 310 English / 284 Devanagari;
held-out 99 English / 90 Devanagari. Mixed records add a Devanagari line to English documents.

## Diversity and composition

- Curated phrase pools per criterion: 20 train + 10 held-out phrases, disjoint between splits.
- Document forms: short records (1 phrase), standard records (2-4 phrases), long records (5-7 phrases);
  plain paragraph, bullet list, table rows, letter format; institutional headers/footers with reference
  numbers and dates.
- Cover document families: qualification/appointment/faculty development, lab inventory/maintenance/
  calibration, CO-PO-PSO attainment, curriculum/lesson plan/calendar, results/placement/internship,
  student feedback/grievance, governance/finance/policy, continuous improvement, accreditation support.
- Representative OCR noise: deterministic character substitutions (`attainrnent`, `lab0ratory`,
  `curricuIum`, etc.) on a subset of English documents.
- Out-of-domain: weather, recipes, sport, travel, entertainment, manuals, etc. (32 train, 30 held-out).
- Duplicate control: exact normalised duplicates prevented inside each split; measured across splits:
  0 exact overlaps, maximum 5-word shingle Jaccard 0.25, 0 pairs above 0.6.

## Known limitations

- Synthetic phrase composition is less varied than real institutional documents and shares domain vocabulary
  within a criterion. Accuracy on this corpus is not accuracy on real records.
- No legally reusable real institutional corpus was available. Any deployment evaluation must use
  institution-approved anonymised documents.
- Hindi/Marathi phrases are short domain terms; they are not a substitute for a native-reviewed corpus.
- No handwritten or scanned real-document ground truth exists.
