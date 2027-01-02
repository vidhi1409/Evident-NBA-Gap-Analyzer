"""Complete the 2026 NBA dataset in the existing KK Wagh workspace."""
from __future__ import annotations

import argparse
import json
import re
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
from io import BytesIO
from math import ceil
from pathlib import Path
from random import Random
from statistics import mean

from dotenv import load_dotenv

from seed_kk_wagh_demo import (
    ADDITIONAL_DEPARTMENTS, FRAMEWORK, MARKER, NEW_DEPARTMENTS, PROGRAMMES, academic_year,
    add_document, report_pdf, seed_workspace,
)

SOURCE = "Synthetic academic records"
COMPLETED = "kkWaghDiplomaEvidenceV2"
CRITERION_CONTEXT = {
    "C1": "The programme objectives cover technical competence, safe practice, communication and progression. The review compares curriculum, stakeholder feedback and published programme information.",
    "C2": "Delivery is checked against the course schedule, mapped outcomes, project rubrics, laboratory records and industry training reports. Reviewers sample completed assessments and follow up missed sessions.",
    "C3": "Assessment is mapped from question and practical tasks to course outcomes. Calculate direct attainment with 30% internal and 70% end-semester assessment. CO-to-PO/PSO mapping uses strengths 1–3. Review outcomes below 65%.",
    "C4": "Admissions are reconciled against intake. Exam appearance and successful results are tracked by student and semester. Completion uses the cohort register, excluding students who have yet to finish their third year.",
    "C5": "The faculty register records qualifications, service and duties. Development activity is mapped to teaching assignments and followed by a review of changes to classroom or laboratory practice.",
    "C6": "Laboratory readiness covers station capacity, equipment serviceability, scheduled practical sessions, safety induction, maintenance and follow-up. Record corrective actions before closing a checklist item.",
    "C7": "The review compares admissions, grades and completion across available periods. Each improvement action records a baseline, owner, target and date to check effectiveness using the next assessment.",
    "C8": "Common records cover first-year teaching, mentoring, feedback, careers, outreach and student support. Records are held centrally and shared across programmes for assessment.",
    "C9": "Common records cover governing bodies, delegated duties, policies, resource allocation, spending and learning resources. Minutes, budget tracking and access to library and digital materials support review.",
}


def normalized(value):
    value = value.replace(" (Demo)", "").replace("Synthetic demo: ", "").replace("synthetic demo: ", "")
    return re.sub(r"\b(?:synthetic demo|demonstration|demo)\b", "synthetic dataset", value, flags=re.I)


def remove_old_labels(db, m):
    names = {**NEW_DEPARTMENTS, **ADDITIONAL_DEPARTMENTS}
    for dept in db.query(m.Department).filter(m.Department.id.in_(names)):
        dept.name = normalized(dept.name)
        dept.program_name = normalized(dept.program_name)
        dept.hod = dept.hod or names[dept.id][1]
    for programme in db.query(m.Program).filter(m.Program.id.like("sim-%")):
        programme.name = normalized(programme.name)
    for model, columns in [(m.Document, ("title", "description", "excerpt", "extracted_text", "uploaded_by", "reviewer")),
                           (m.Task, ("title", "description", "created_by_name")),
                           (m.TaskEvidence, ("note", "added_by")), (m.Gap, ("title", "current_condition"))]:
        for row in db.query(model).filter(model.id.like("sim-%")):
            for name in columns:
                value = getattr(row, name)
                if value:
                    setattr(row, name, normalized(value))
    for row in db.query(m.AttainmentDataset).filter(m.AttainmentDataset.evidence_doc_id.like("sim-%")):
        row.notes = normalized(row.notes)
    for row in db.query(m.ErpRecord).filter(m.ErpRecord.id.like("sim-%")):
        values = row.data.copy()
        for key in ("name", "programme"):
            if values.get(key):
                values[key] = normalized(values[key].removeprefix("Demo "))
        if row.entity == "departments" and not values.get("hod"):
            current = db.get(m.Department, values["code"])
            values["hod"] = current.hod if current else ""
        if row.entity == "faculty" and values["department_code"] in names and values["faculty_id"].endswith("-01"):
            values["name"] = names[values["department_code"]][1]
            values["designation"] = "Head of Department"
        row.data = values
    for row in db.query(m.ErpImport).filter(m.ErpImport.id.like("sim-%")):
        row.created_by = "Dataset import"
        preview = dict(row.preview)
        preview["rows"] = [
            {key: normalized(value.removeprefix("Demo ")) if key in ("name", "programme") and isinstance(value, str) else value
             for key, value in entry.items()} for entry in preview.get("rows", [])
        ]
        row.preview = preview
    for row in db.query(m.Snapshot).filter_by(label="Synthetic demo baseline"):
        row.label = row.short_label = "Initial readiness review"
        row.note = "Baseline captured before the remaining programme evidence was compiled. Includes synthetic records."
        row.created_by = "Dataset import"
    for row in db.query(m.Reminder).filter(m.Reminder.source_record_id.like("sim-%")):
        row.title = normalized(row.title)
        row.body = normalized(row.body)
    for row in db.query(m.Notification).filter(m.Notification.title.ilike("%synthetic demo%")):
        row.title = normalized(row.title)
        row.body = normalized(row.body)


def metrics_for_programme(dept, students, faculty, scores, year):
    admissions = defaultdict(list)
    performance = defaultdict(list)
    final_marks = {}
    for row in students:
        admissions[int(row["admission_year"])].append(row)
    for row in scores:
        performance[(int(row["academic_year"][:4]), int(row["semester"]) // 2)].append(float(row["marks"]))
        if row["semester"] == "6" and int(row["academic_year"][:4]) < year:
            final_marks[row["student_id"]] = float(row["marks"])
    admission_rows = [(cy, len(admissions[cy])) for cy in range(year - 2, year + 1) if admissions.get(cy)]
    graduation_rows = []
    for cy in range(year - 5, year - 2):
        cohort = admissions.get(cy, [])
        if cohort:
            graduation_rows.append((cy + 2, sum(final_marks.get(s["student_id"], 0) >= 50 for s in cohort), len(cohort)))
    inputs = {
        "average_er_percent": mean(count / dept.intake * 100 for _, count in admission_rows),
        "average_sr_percent": mean(done / total * 100 for _, done, total in graduation_rows) if graduation_rows else 0,
        "required_faculty": ceil(sum(s["status"] == "Enrolled" for s in students) / 25),
    }
    for qual in ("phd", "mtech", "btech"):
        inputs[f"{qual}_faculty"] = sum(r["qualification"].lower() == qual for r in faculty)
    durations = [year - int(row["joining_date"][:4]) for row in faculty]
    for length in (1, 2, 3):
        inputs[f"faculty_{length}_to_{length + 1}_years"] = durations.count(length)
    inputs["faculty_over_4_years"] = sum(duration >= 4 for duration in durations)
    exhibits = {
        "C4": [*[f"{academic_year(cy)} admissions: {count}/{dept.intake} available seats." for cy, count in admission_rows],
               *[f"{academic_year(cy)} graduating cohort: {done}/{total} completed on schedule." for cy, done, total in graduation_rows]],
        "C5": [f"{len(faculty)} faculty in the register. Required strength: {inputs['required_faculty']}.",
               *[f"{r['faculty_id']}: {r['designation']}, {r['qualification']}, appointment {r['joining_date']}." for r in faculty]],
        "C6": [f"Teaching facility: {PROGRAMMES[dept.id][2]}.",
               "Inspection sample: 24 student workstations and one instructor station. Record the equipment ID, corrective action and closure date in the maintenance register."],
    }
    for programme_year, prefix in enumerate(("first", "second", "third"), 1):
        for index, cy in enumerate((year - 1, year - 2, year - 3), 1):
            marks = performance.get((cy, programme_year), [])
            successful = [mark for mark in marks if mark >= 50]
            inputs.update({f"api_{prefix}_x{index}": mean(successful) / 10 if successful else 0,
                           f"api_{prefix}_y{index}": len(successful),
                           f"api_{prefix}_z{index}": len(marks)})
            if marks:
                exhibits["C4"].append(f"{academic_year(cy)}, programme year {programme_year}: {len(marks)} appeared, "
                                      f"{len(successful)} passed, mean among successful students {mean(successful) if successful else 0:.1f}%.")
    if not graduation_rows:
        exhibits["C4"].append("The first cohort is still enrolled. Historical academic performance and graduate success have no eligible prior cohort.")
    exhibits["C7"] = exhibits["C4"] + ["Review lower performing outcomes at the next programme meeting and recheck the same measure after corrective teaching."]
    return inputs, exhibits


def insert_inputs(db, m, rows, framework, cycle, programme_id, department_id, values):
    for key, number in values.items():
        if (programme_id, key) in rows:
            continue
        legacy = rows.get((department_id, key))
        if legacy and not legacy.id.startswith("SIM-"):
            continue
        scope_note = "Derived from available synthetic ERP records. Zero cohort counts mark periods without eligible records."
        db.add(m.ScoreInput(id=m.new_id("SI"), framework_id=framework.id, cycle_id=cycle, programme_id=programme_id,
                            key=key, value=round(number, 3), unit="%" if key.endswith("_percent") else "",
                            source=SOURCE, note=scope_note, updated_by="Dataset import"))


def complete_dataset(db, *, apply, files):
    from app import models as m
    from app.official_framework import ensure_official_framework
    from app.services import get_setting, log_audit

    if db.get(m.Setting, COMPLETED):
        return {"already_complete": True}
    if db.get(m.Setting, MARKER) is None:
        raise ValueError("Load the initial KK Wagh programme records first.")
    prior_docs = db.query(m.Document).filter(m.Document.id.like("sim-%"), m.Document.deleted_at.is_(None)).all()
    base = seed_workspace(db, apply=apply, stored_files=files, extension=True)
    ensure_official_framework(db)
    remove_old_labels(db, m)
    db.flush()
    cycle = str(get_setting(db, "selectedAcademicYear"))
    year = int(cycle[:4])
    fw = db.get(m.FrameworkVersion, FRAMEWORK)
    documents = {(d.department_id, d.sub_code): d for d in db.query(m.Document).filter_by(academic_year=cycle, deleted_at=None)
                 if d.sub_code and d.id.startswith("sim-")}
    assessment_rows = {(a.programme_id, a.criterion_id, a.sub_code) for a in
                       db.query(m.QualitativeAssessment).filter_by(framework_id=fw.id, cycle_id=cycle)}
    input_rows = {(row.programme_id, row.key): row for row in db.query(m.ScoreInput).filter_by(framework_id=fw.id, cycle_id=cycle)}
    erp_rows = defaultdict(list)
    for row in db.query(m.ErpRecord).filter(m.ErpRecord.id.like("sim-erp-%")):
        erp_rows[row.entity].append(row.data)
    student_departments = {s["student_id"]: s["department_code"] for s in erp_rows["students"]}
    queue = []
    count = 0
    assessed = 0
    for programme in db.query(m.Program).filter(m.Program.department_id.in_(PROGRAMMES)).order_by(m.Program.department_id):
        code = programme.department_id
        dept = db.get(m.Department, code)
        students = [row for row in erp_rows["students"] if row["department_code"] == code]
        faculty = [row for row in erp_rows["faculty"] if row["department_code"] == code]
        scores = [row for row in erp_rows["results"] if student_departments.get(row["student_id"]) == code]
        values, exhibits = metrics_for_programme(dept, students, faculty, scores, year)
        insert_inputs(db, m, input_rows, fw, cycle, programme.id, code, values)
        created, graded = complete_criteria(db, m, fw, cycle, code, programme.id, programme.name, exhibits, documents,
                                           assessment_rows, queue)
        count += created
        assessed += graded

    # The shared faculty register contains a separate first-year teaching team.
    first_year_students = sum(int(r["admission_year"]) == year for r in erp_rows["students"])
    shared_required = ceil(first_year_students / 20)
    shared = dict(shared_phd_faculty=2, shared_mtech_faculty=9, shared_btech_faculty=5, shared_required_faculty=shared_required)
    insert_inputs(db, m, input_rows, fw, cycle, "ALL", "INST", shared)
    created, graded = complete_criteria(db, m, fw, cycle, "INST", "ALL", "Institution-wide services", {
        "C8": [f"First-year enrolment: {first_year_students}. Separate first-year team: 16 faculty (2 PhD, 9 MTech, 5 BTech).",
               f"At the 1:20 staffing norm, the required first-year team is {shared_required}.",
               "Review records include mentoring referrals, student feedback, placement preparation and activity follow-up."],
        "C9": ["Budget register: INR 180,000 allocated to shared laboratory maintenance and learning resources. INR 144,000 used.",
               "Finance review checks sanction, invoice, delivery and utilization. Record remaining allocations for the next quarter."],
    }, documents, assessment_rows, queue)
    count += created
    assessed += graded

    if apply:
        # Upload independently generated exhibits before committing their rows.
        from app.services.documents import save_bytes
        replacements = refresh_existing_artifacts(db, m, prior_docs, queue)
        errors = []
        with ThreadPoolExecutor(max_workers=8) as pool:
            jobs = {pool.submit(save_bytes, doc.id, doc.file_name, content): doc for doc, content in queue}
            for job in as_completed(jobs):
                try:
                    key = job.result()
                except Exception as exc:
                    errors.append(exc)
                else:
                    files.append(key)
                    document = jobs[job]
                    document.storage_key = key
                    for dataset in replacements.get(document.id, []):
                        dataset.source_file_path = key
        if errors:
            raise errors[0]
        log_audit(db, None, "Programme evidence and assessments compiled", "Dataset", "KK Wagh Diploma 2026",
                  f"Academic year {cycle}. Added {count + base.get('evidence', 0)} evidence files and {assessed} synthetic rubric entries.")
        db.add(m.Setting(key=COMPLETED, value={"cycle": cycle, "evidence": count, "assessments": assessed}))
    db.flush()
    return {"added_programmes": base.get("new_departments", []), "additional_evidence": count + base.get("evidence", 0),
            "assessments": assessed, "erp_rows": sum(base.get("erp_rows", {}).values())}


def refresh_existing_artifacts(db, m, documents, queue):
    from openpyxl import load_workbook
    from app.services.documents import read_bytes, sha256_hex

    workbook_docs = [doc for doc in documents if doc.file_type == "xlsx" and doc.storage_key and doc.version == 1]
    with ThreadPoolExecutor(max_workers=3) as pool:
        existing_workbooks = dict(zip((doc.id for doc in workbook_docs), pool.map(read_bytes, (doc.storage_key for doc in workbook_docs))))
    replacements = defaultdict(list)
    for doc in documents:
        if not doc.storage_key or doc.version != 1:
            continue
        if doc.id in existing_workbooks:
            workbook = load_workbook(BytesIO(existing_workbooks[doc.id]))
            if "About" in workbook.sheetnames:
                workbook["About"]["A1"] = SOURCE
            content = BytesIO()
            workbook.save(content)
            new_content = content.getvalue()
            doc.extracted_text = normalized(doc.extracted_text)
        elif doc.file_type == "pdf" and doc.extracted_text.startswith("SYNTHETIC"):
            lines = doc.extracted_text.splitlines()[3:]
            lines = [line for line in lines if not line.startswith(("Generated for Evident.", "Framework reference:"))]
            new_content, doc.pages, doc.extracted_text = report_pdf(f"{doc.department_id} {doc.sub_code} - {doc.title}", lines)
        else:
            continue
        db.add(m.DocumentVersion(id=m.new_id("DV"), document_id=doc.id, version=doc.version,
                                 file_name=doc.file_name, storage_key=doc.storage_key, sha256=doc.sha256,
                                 size_kb=doc.size_kb, note="Source labeling updated", replaced_by="Dataset import"))
        for dataset in db.query(m.AttainmentDataset).filter_by(evidence_doc_id=doc.id, source_file_path=doc.storage_key):
            replacements[doc.id].append(dataset)
        doc.version += 1
        doc.excerpt = doc.extracted_text[:500]
        doc.sha256 = sha256_hex(new_content)
        doc.size_kb = ceil(len(new_content) / 1024)
        queue.append((doc, new_content))
    return replacements


def complete_criteria(db, m, fw, cycle, dept, programme_id, title, exhibits, documents, assessments, queue):
    added = graded = 0
    rng = Random(f"kk-wagh-review-v2-{dept}")
    for criterion in fw.criteria:
        if (criterion.kind == "institution") != (dept == "INST"):
            continue
        context = exhibits.get(criterion.code, [])
        for sub in criterion.subcriteria:
            code, name = sub["code"], sub["label"]
            if (dept, code) not in documents:
                detail = [f"Programme scope: {title}", f"Assessment year: {cycle}",
                          f"Evidence requirement: {code} {name}", CRITERION_CONTEXT[criterion.code], *context]
                file_data, pages, extracted = report_pdf(f"{dept} {code} - {name}", detail)
                doc = add_document(db, m, dept_id=dept, sub=code, title=name, category="SAR evidence", cycle=cycle,
                                   file_data=file_data, file_type="pdf", pages=pages, extracted=extracted,
                                   pending=False, apply=False, stored_files=[])
                queue.append((doc, file_data))
                added += 1
        for rule in criterion.rules:
            if rule["type"] != "qualitative":
                continue
            code = rule["target"] if rule["scope"] == "subcriterion" else ""
            if (programme_id, criterion.code, code) in assessments or (dept, criterion.code, code) in assessments:
                continue
            score = rng.randint(57, 89)
            if dept == "AIML" and code == "C4.6":
                score = 0
            db.add(m.QualitativeAssessment(id=m.new_id("QA"), framework_id=fw.id, cycle_id=cycle,
                                           programme_id=programme_id, criterion_id=criterion.code, sub_code=code,
                                           reviewer_id="system", reviewer_name="Illustrative rubric assessment",
                                           reviewer_role="coordinator", score=score, max_score=100,
                                           rationale=f"Synthetic assessment for {title}, {code or criterion.code}. "
                                                     + ("No graduating cohort is eligible for placement evidence." if score == 0 else
                                                        "The attached register records the assessment process and supporting data. Further independent verification is required.")))
            graded += 1
    return added, graded


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--env-file", required=True, type=Path)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    if not load_dotenv(args.env_file):
        parser.error("The private environment file is missing or empty.")
    from app.database import SessionLocal
    from app.services.documents import remove_stored_file

    files = []
    with SessionLocal() as db:
        try:
            result = complete_dataset(db, apply=args.apply, files=files)
        except Exception:
            db.rollback()
            for key in files:
                try:
                    remove_stored_file(key)
                except Exception:
                    print(f"A staged evidence object needs cleanup: evidence/{key}")
            raise
        if args.apply:
            db.commit()
        else:
            db.rollback()
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
