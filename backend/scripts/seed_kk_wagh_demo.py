"""Add an explicitly synthetic NBA Diploma 2026 dataset to an existing AIML workspace."""
from __future__ import annotations

import argparse
import re
import sys
from collections import Counter, defaultdict
from datetime import date, timedelta
from io import BytesIO
from math import ceil
from pathlib import Path
from random import Random
from statistics import mean
from textwrap import wrap

from dotenv import load_dotenv

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

FRAMEWORK = "fw-nba-2026"
LABEL = "Dataset import"
MARKER = "kkWaghDiplomaDemoV1"
EXTENSION_MARKER = "kkWaghDiplomaProgrammesV2"
PROGRAMMES = {
    "AIML": ("Machine Learning Fundamentals", "Validate a classifier on a held-out dataset", "AI Computing Lab"),
    "CSE": ("Database Management Systems", "Normalize a database and test SQL constraints", "Database and Networks Lab"),
    "MECH": ("Manufacturing Processes", "Select tolerances and inspect a machined component", "CAD and Metrology Lab"),
    "CHEM": ("Chemical Process Operations", "Calculate the material balance of a separation process", "Process Operations Laboratory"),
    "IT": ("Network Administration", "Configure and verify a segmented campus network", "Network Systems Laboratory"),
    "CIVIL": ("Construction Materials and Testing", "Test a concrete sample and interpret the result", "Materials and Survey Laboratory"),
}
FIRST_YEAR = {
    "AIML": ("Programming and Data Literacy", "Profile a small dataset", "Validate a data transformation"),
    "CSE": ("Programming Fundamentals", "Trace a program with loops and functions", "Test a program against edge cases"),
    "MECH": ("Engineering Drawing and Measurement", "Read dimensions and tolerances", "Verify measurements against a drawing"),
    "CHEM": ("Engineering Chemistry", "Prepare a standard solution", "Calculate uncertainty from repeated titrations"),
    "IT": ("Computer Systems Fundamentals", "Identify causes of connectivity faults", "Configure a workstation against an access policy"),
    "CIVIL": ("Construction Drawing and Surveying", "Read a site plan and compute a level difference", "Check a closed traverse against its tolerance"),
}
NEW_DEPARTMENTS = {
    "CSE": ("Computer Engineering", "Rohan Mehta"),
    "MECH": ("Mechanical Engineering", "Kavita Patil"),
}
ADDITIONAL_DEPARTMENTS = {
    "CHEM": ("Chemical Engineering", "Neha Shah"),
    "IT": ("Information Technology", "Nikhil Desai"),
    "CIVIL": ("Civil Engineering", "Tanvi More"),
}
FIRST_NAMES = ("Aarav", "Ananya", "Devansh", "Ishita", "Kabir", "Mira", "Nikhil", "Riya", "Tanvi", "Vedant")
LAST_NAMES = ("Bhosale", "Chavan", "Desai", "Jadhav", "Kale", "Kulkarni", "More", "Patil", "Shinde", "Shirke")


def academic_year(year):
    return f"{year}-{(year + 1) % 100:02d}"


def programme_records(dept, programme, current_year):
    code = dept.id
    course, _, _ = PROGRAMMES[code]
    rng = Random(f"evident-kk-wagh-{code}-v1")
    rows = defaultdict(list)
    for number, title in enumerate((FIRST_YEAR[code][0], "Engineering Practice", course), 1):
        rows["courses"].append(dict(course_code=f"SIM-{code}-{number}", course_name=title,
                                    department_code=code, semester=str(number * 2)))
    admissions = []
    completions = defaultdict(list)
    current_results = []
    active_students = 0
    earliest = max(min(dept.established, current_year), current_year - 5)
    for cohort in range(earliest, current_year + 1):
        seats = dept.intake
        enrolled = max(1, seats - min(seats - 1, rng.randint(2, 12)))
        if cohort >= current_year - 2:
            admissions.append((academic_year(cohort), seats, enrolled))
        for index in range(enrolled):
            identity = f"SIM-{code}-{cohort}-{index + 1:03d}"
            name = f"{rng.choice(FIRST_NAMES)} {rng.choice(LAST_NAMES)}"
            year_three = cohort + 2
            final_mark = None
            for year in range(max(cohort, current_year - 3), min(current_year, year_three) + 1):
                course_row = rows["courses"][year - cohort]
                marks = rng.randint(52, 96) if rng.random() > 0.16 else rng.randint(28, 49)
                attendance = rng.randint(76, 100) if marks >= 50 else rng.randint(58, 84)
                result = dict(student_id=identity, course_code=course_row["course_code"],
                              semester=course_row["semester"], academic_year=academic_year(year),
                              marks=str(marks), grade="Pass" if marks >= 50 else "Backlog")
                rows["results"].append(result)
                rows["attendance"].append(dict(student_id=identity, course_code=course_row["course_code"],
                                               academic_year=academic_year(year), attendance_percent=str(attendance)))
                if year == current_year and year == cohort:
                    current_results.append((marks, attendance))
                if year == year_three and year < current_year:
                    final_mark = marks
            if final_mark is not None:
                completions[academic_year(year_three)].append(final_mark >= 50)
            status = "Enrolled" if final_mark is None else ("Graduated" if final_mark >= 50 else "Extended")
            active_students += int(status == "Enrolled")
            rows["students"].append(dict(student_id=identity, name=name, department_code=code,
                                         programme=programme.name, academic_year=academic_year(current_year),
                                         admission_year=str(cohort), status=status))
    for index, (qualification, service) in enumerate(
        [("PhD", 7), ("MTech", 6), ("MTech", 5), ("MTech", 3), ("MTech", 2), ("BTech", 1), ("BTech", 0)], 1
    ):
        rows["faculty"].append(dict(faculty_id=f"SIM-F-{code}-{index:02d}",
                                    name=f"{FIRST_NAMES[index]} {rng.choice(LAST_NAMES)}",
                                    department_code=code, designation="Senior Lecturer" if service >= 5 else "Lecturer",
                                    qualification=qualification, joining_date=f"{current_year - service}-07-01", status="Active"))
    required = ceil(active_students / 25)
    return rows, admissions, dict(completions), current_results, active_students, required


def report_pdf(title, lines):
    import pymupdf

    report = ["ACCREDITATION EVIDENCE REGISTER", title, "", *lines, "",
              "Source: synthetic records. Figures and people are fictional.", "Framework reference: NBA Diploma Engineering SAR, January 2026."]
    paragraphs = [segment for line in report for segment in (wrap(line, 83) or [""])]
    with pymupdf.open() as pdf:
        for start in range(0, len(paragraphs), 43):
            page = pdf.new_page(width=595, height=842)
            for line_number, line in enumerate(paragraphs[start:start + 43]):
                page.insert_text((47, 57 + line_number * 17), line, fontsize=11)
        return pdf.tobytes(), len(pdf), "\n".join(report)


def seed_workspace(db, *, apply=False, demo_logins=False, stored_files, extension=False):
    from openpyxl import Workbook
    from sqlalchemy import text
    from sqlalchemy.engine import make_url

    from app import models as m
    from app.config import get_settings
    from app.security import hash_password
    from app.services import get_setting, log_audit, object_storage
    from app.services.attainment import create_dataset, parse_workbook
    from app.services.engine import ERP_ENTITIES

    settings = get_settings()
    target = make_url(settings.database_url)
    local = settings.is_sqlite or target.host in {"localhost", "127.0.0.1", "::1"}
    if demo_logins and (not local or settings.environment != "development"):
        raise ValueError("Name-based demo passwords are restricted to local development databases.")
    if apply and not local and not object_storage.enabled():
        raise ValueError("Configure the same private object storage as the hosted application before applying.")
    if db.bind.dialect.name == "postgresql":
        db.execute(text("SELECT pg_advisory_xact_lock(727764026)"))
    marker = EXTENSION_MARKER if extension else MARKER
    department_definitions = ADDITIONAL_DEPARTMENTS if extension else NEW_DEPARTMENTS
    if db.get(m.Setting, marker) is not None:
        return {"already_loaded": True}

    cycle = str(get_setting(db, "selectedAcademicYear", ""))
    year_match = re.fullmatch(r"(20\d{2})[-–](?:20)?(\d{2})", cycle)
    framework = db.get(m.FrameworkVersion, FRAMEWORK)
    if get_setting(db, "activeFrameworkId") != FRAMEWORK or framework is None or not year_match:
        raise ValueError("Select NBA Diploma 2026 and a valid assessment year before loading this dataset.")
    year = int(year_match[1])
    if int(year_match[2]) != (year + 1) % 100:
        raise ValueError("The configured assessment year must span two consecutive years.")
    if re.sub(r"[^a-z]", "", str(get_setting(db, "institutionName", "")).lower()) != "kkwagh":
        raise ValueError("This dataset targets a workspace named KK Wagh.")
    aiml = db.get(m.Department, "AIML")
    aiml_programmes = db.query(m.Program).filter_by(department_id="AIML", level="Diploma").all()
    coordinator = db.query(m.User).filter_by(role="coordinator", status="active").order_by(m.User.id).first()
    aiml_hod = db.query(m.User).filter_by(role="hod", department_id="AIML", status="active").order_by(m.User.id).first()
    aiml_faculty = db.query(m.User).filter_by(role="faculty", department_id="AIML", status="active").order_by(m.User.id).first()
    if aiml is None or len(aiml_programmes) != 1 or not all((coordinator, aiml_hod, aiml_faculty)):
        raise ValueError("Expected an existing AIML diploma, department head, faculty account, and accreditation coordinator.")
    if any(db.get(m.Department, code) or db.get(m.Program, f"sim-{code.lower()}-dip") for code in department_definitions):
        raise ValueError("A requested demonstration department or programme code is already in use.")

    programmes = [] if extension else [(aiml, aiml_programmes[0], aiml_hod)]
    for code, (name, demo_name) in department_definitions.items():
        dept = m.Department(id=code, name=name, short_name=code, hod=demo_name if demo_logins else "",
                            program_name=f"Diploma in {name}", intake=60, established=year - 7)
        programme = m.Program(id=f"sim-{code.lower()}-dip", name=dept.program_name, department_id=code, level="Diploma")
        db.add(dept)
        db.flush()
        db.add(programme)
        owner = coordinator
        if demo_logins:
            first, last = demo_name.lower().split()
            owner = m.User(id=f"sim-hod-{code.lower()}", name=demo_name, email=f"{first}.{last}@example.test",
                           password_hash=hash_password(f"{first}123"), role="hod", title="Synthetic demo department head",
                           department_id=code, status="active", initials=f"{first[0]}{last[0]}".upper())
            db.add(owner)
        programmes.append((dept, programme, owner))
    db.flush()

    erp_rows = defaultdict(list)
    evidence_count = 0
    for dept, programme, owner in programmes:
        code = dept.id
        _, outcome, lab = PROGRAMMES[code]
        first_course_name, _, second_outcome = FIRST_YEAR[code]
        rows, admissions, completions, results, students, required = programme_records(dept, programme, year)
        for entity, entries in rows.items():
            erp_rows[entity].extend(entries)
        erp_rows["departments"].append(dict(code=code, name=dept.name, hod=dept.hod, intake=str(dept.intake)))
        admission_text = [f"{label}: {enrolled} first-year admissions of {seats} seats"
                          for label, seats, enrolled in admissions]
        success_text = [f"{label}: {sum(graduated)} of {len(graduated)} students completed in three years"
                        for label, graduated in sorted(completions.items())]
        if not success_text:
            success_text = ["No graduating cohort in the assessment window. The first cohort is still enrolled."]
        pending_code = {"AIML": "C2.2.2", "CSE": "C7.4", "MECH": "C6.4",
                        "CHEM": "C6.4", "IT": "C2.2.2", "CIVIL": "C7.4"}[code]
        docs = [
            ("C1.2", "Programme educational objectives", "SAR / NBA", [f"Scope: {programme.name}",
             "PEO 1: Apply foundational engineering practices to solve workplace problems.",
             "PEO 2: Work safely and communicate decisions clearly within multidisciplinary teams."]),
            ("C2.2.2", "Project evaluation register", "Academic Records", [f"Project rubric: {outcome}.",
             "Assessment criteria: problem definition, design, validation, safety and technical reporting."]),
            ("C4.1", "Admissions reconciliation", "Academic Records", admission_text),
            ("C4.2", "Cohort completion register", "Academic Records", success_text),
            ("C5.2", "Faculty qualification and workload register", "Faculty Profile",
             [f"{students} enrolled students across current cohorts. {required} faculty required at 1:25.",
              *[f"{r['faculty_id']}: {r['qualification']}, appointed {r['joining_date']}" for r in rows["faculty"]]]),
            ("C6.2", "Laboratory inventory and availability", "Lab / Infrastructure",
             [f"Location: {lab}. Inventory: 24 student stations and one instructor station.",
              "Preventive maintenance: check calibration, log faults, assign repairs and verify closure."]),
            ("C6.4", "Laboratory safety checklist", "Lab / Infrastructure", [f"Location: {lab}",
             "Checks: demonstrate emergency isolation, inspect PPE, and reconcile the safety induction log."]),
            ("C7.4", "Outcome review and corrective actions", "Academic Records", [f"Course: {first_course_name}.",
             f"Action: add a second supervised exercise to {second_outcome.lower()}.",
             "Follow-up measure: repeat the outcome assessment with the next cohort."]),
        ]
        for sub, title, category, lines in docs:
            pending = sub == pending_code or (sub == "C4.2" and not completions)
            file_data, pages, extracted = report_pdf(f"{code} - {title}", [f"Assessment year: {cycle}", *lines])
            document = add_document(db, m, dept_id=code, sub=sub, title=title, category=category, cycle=cycle,
                                    file_data=file_data, file_type="pdf", pages=pages, extracted=extracted,
                                    pending=pending, apply=apply, stored_files=stored_files)
            if sub == pending_code:
                add_review_task(db, m, dept, owner, document)
            evidence_count += 1

        qualifications = Counter(r["qualification"].lower() for r in rows["faculty"])
        service = Counter(year - int(r["joining_date"][:4]) for r in rows["faculty"])
        values = {f"{qualification}_faculty": qualifications[qualification] for qualification in ("phd", "mtech", "btech")}
        values.update(required_faculty=required, faculty_1_to_2_years=service[1], faculty_2_to_3_years=service[2],
                      faculty_3_to_4_years=service[3], faculty_over_4_years=sum(n for years, n in service.items() if years >= 4))
        if len(admissions) == 3:
            values["average_er_percent"] = mean(enrolled / seats * 100 for _, seats, enrolled in admissions)
        if len(completions) == 3:
            values["average_sr_percent"] = mean(sum(batch) / len(batch) * 100 for batch in completions.values())
        for key, value in values.items():
            if db.query(m.ScoreInput).filter_by(framework_id=FRAMEWORK, cycle_id=cycle, programme_id=code, key=key).first():
                continue
            db.add(m.ScoreInput(id=f"SIM-{code}-{key}", framework_id=FRAMEWORK, cycle_id=cycle, programme_id=code,
                                key=key, value=round(value, 2), unit="%" if key.endswith("percent") else "",
                                source=f"{LABEL} admissions, cohort and faculty registers", updated_by=LABEL))

        # These outcomes use the ERP results from the same course, semester and cohort.
        current_course = rows["courses"][0]
        co_names = FIRST_YEAR[code][1:]
        co_records = []
        for index, name in enumerate(co_names):
            scores = results[index::2] or results
            co_records.append(dict(code=f"CO{index + 1}", kind="CO", name=name,
                                   internalScore=round(mean(min(100, marks + attendance / 10) for marks, attendance in scores), 2),
                                   endSemScore=round(mean(marks for marks, _ in scores), 2), target=65,
                                   sourceRef=f"Outcomes!A{index + 2}:E{index + 2}"))
        mappings = [dict(coCode="CO1", outcomeCode="PO1", strength=3),
                    dict(coCode="CO2", outcomeCode="PO2", strength=3),
                    dict(coCode="CO2", outcomeCode="PSO1", strength=2)]
        workbook = Workbook()
        sheet = workbook.active
        sheet.title = "Outcomes"
        sheet.append(["CO", "Description", "Internal", "End Semester", "Target"])
        for record in co_records:
            sheet.append([record[k] for k in ("code", "name", "internalScore", "endSemScore", "target")])
        mapping = workbook.create_sheet("CO-PO Mapping")
        mapping.append(["CO", "Outcome", "Strength"])
        for row in mappings:
            mapping.append([row[k] for k in ("coCode", "outcomeCode", "strength")])
        workbook.create_sheet("About").append([LABEL, cycle, code, current_course["course_code"], "Fictional data"])
        content = BytesIO()
        workbook.save(content)
        file_data = content.getvalue()
        attainment = add_document(db, m, dept_id=code, sub="C3.5.2", title="CO attainment workbook", category="Attainment Reports",
                                  cycle=cycle, file_data=file_data, file_type="xlsx", pages=3,
                                  extracted=f"{LABEL}. {code}. {cycle}. {current_course['course_code']}. CO1, CO2, PO1, PO2, PSO1.",
                                  pending=False, apply=apply, stored_files=stored_files)
        db.flush()
        parsed = parse_workbook(attainment.file_name, file_data)
        create_dataset(db, coordinator, department_id=code, programme_id=programme.id,
                       course_code=current_course["course_code"], course_name=current_course["course_name"],
                       semester=f"Semester {current_course['semester']}", academic_year=cycle,
                       method_name="Synthetic weighted internal and end-semester scores", internal_weight=0.30,
                       end_sem_weight=0.70, indirect_weight=0, target=65, rounding="two_decimals",
                       records=parsed["records"], mappings=parsed["mappings"], evidence_doc_id=attainment.id,
                       source_file_name=attainment.file_name, source_file_path=attainment.storage_key,
                       notes=f"{LABEL}. Reconciled to the student marks and attendance seeded for this course.")
        if code == "AIML":
            task = m.Task(id="sim-task-aiml-attainment", title=f"{LABEL}: Check the AIML attainment workbook",
                          department_id=code, criterion_id="C3", assignee_id=aiml_faculty.id, assignee_name=aiml_faculty.name,
                          created_by_name=LABEL, description="Reconcile the first-year CO records with the linked ERP results.",
                          status="in_progress", progress=60, priority="medium", due_date=(date.today() + timedelta(days=5)).isoformat())
            db.add(task)
            db.flush()
            db.add(m.TaskEvidence(id="sim-te-aiml-attainment", task_id=task.id, document_id=attainment.id,
                                  file_name=attainment.file_name, note="Source workbook for this verification exercise", added_by=LABEL))
        evidence_count += 1

    shared_reports = [
        ("C8.3", "Student mentoring process", ["Mentors check academic progress and attendance monthly.",
         "Flag repeated absences for follow-up and document the next meeting."]),
        ("C9.2.1", "Budget allocation and utilization", ["Fictional common lab allocation: INR 180,000.",
         "Fictional utilization: INR 144,000 for maintenance, calibration and learning resources."]),
    ]
    for sub, title, lines in ([] if extension else shared_reports):
        data, pages, extracted = report_pdf(f"Institution - {title}", [f"Assessment year: {cycle}", *lines])
        add_document(db, m, dept_id="INST", sub=sub, title=title, category="SAR / NBA", cycle=cycle,
                     file_data=data, file_type="pdf", pages=pages, extracted=extracted, pending=False,
                     apply=apply, stored_files=stored_files)
        evidence_count += 1

    db.flush()
    for entity, entries in erp_rows.items():
        add_erp_import(db, m, ERP_ENTITIES[entity], entity, entries, cycle, suffix="-extended" if extension else "")
    summary = dict(academic_year=cycle, new_departments=list(department_definitions), evidence=evidence_count,
                   gaps=len(programmes), tasks=len(programmes) + (not extension),
                   attainment_datasets=len(programmes), erp_rows={entity: len(entries) for entity, entries in erp_rows.items()},
                   new_accounts=len(department_definitions) if demo_logins else 0)
    if apply:
        log_audit(db, None, "Synthetic academic records imported", "Dataset", "KK Wagh Diploma 2026",
                  f"Academic year: {cycle}. New programmes: {', '.join(department_definitions)}.")
        db.add(m.Setting(key=marker, value=summary))
    return summary


def add_document(db, m, *, dept_id, sub, title, category, cycle, file_data, file_type, pages, extracted,
                 pending, apply, stored_files):
    from app.services.documents import save_bytes, sha256_hex

    doc_id = f"sim-{dept_id.lower()}-{sub.lower().replace('.', '-')}"
    file_name = f"{doc_id}.{file_type}"
    storage_key = save_bytes(doc_id, file_name, file_data) if apply else None
    if storage_key:
        stored_files.append(storage_key)
    doc = m.Document(id=doc_id, title=title, file_name=file_name, department_id=dept_id,
                     criterion_id=sub.split(".")[0], sub_code=sub, sub_item=f"{sub} {title}", academic_year=cycle,
                     category=category, evidence_date=date.today().isoformat(), uploaded_by=LABEL, storage_key=storage_key,
                     sha256=sha256_hex(file_data), file_type=file_type, size_kb=ceil(len(file_data) / 1024),
                     status="review" if pending else "verified", processing_status="processed",
                     quality_status="pending" if pending else "passed", reviewer=None if pending else LABEL,
                     description="Source: synthetic academic records.", excerpt=extracted[:500],
                     extracted_text=extracted, pages=pages, upload_source="web", confidence_kind="demo_seed_estimate",
                     extraction_note="Generated from synthetic records and linked to the stated SAR subcriterion.")
    db.add(doc)
    return doc


def add_review_task(db, m, dept, owner, doc):
    gap_id = f"sim-gap-{dept.id.lower()}"
    task_id = f"sim-task-{dept.id.lower()}"
    today = date.today()
    due = (today + timedelta(days={"AIML": 2, "CSE": 7, "MECH": -2}.get(dept.id, 5))).isoformat()
    title = doc.sub_item.split(" ", 1)[1]
    doc.supports_gap_id = gap_id
    db.add(m.Gap(id=gap_id, criterion_id=doc.criterion_id, department_id=dept.id,
                 title=f"Verify {title.lower()}", requirement=doc.sub_item,
                 current_condition="A draft is available and awaiting academic review.",
                 recommended_action="Review the linked draft, correct the record as needed, and verify it.",
                 owner=owner.name, assigned_to=owner.name, due_date=due, status="in_progress", category="incomplete",
                 priority="high", evidence_doc_ids=[doc.id]))
    db.add(m.Task(id=task_id, title=f"Review {title.lower()}", department_id=dept.id,
                  criterion_id=doc.criterion_id, gap_id=gap_id, assignee_id=owner.id, assignee_name=owner.name,
                  created_by_name=LABEL, description=f"Review the linked {doc.sub_code} evidence and submit it for verification.",
                  start_date=(today - timedelta(days=5)).isoformat(), due_date=due, priority="high",
                  status="in_progress", progress=50))
    db.flush()
    db.add(m.TaskEvidence(id=f"sim-te-{dept.id.lower()}", task_id=task_id, document_id=doc.id,
                          file_name=doc.file_name, note="Draft evidence for the linked gap", added_by=LABEL))


def add_erp_import(db, m, spec, entity, entries, cycle, suffix=""):
    import_id = f"sim-erp-{entity}{suffix}"
    key_field = spec["key"]
    occupied = {r[0] for r in db.query(m.ErpRecord.natural_key).filter_by(entity=entity)}
    for index, row in enumerate(entries, 1):
        if entity in {"results", "attendance"}:
            key_parts = [row["student_id"], row["course_code"]]
            if entity == "results":
                key_parts.append(row["semester"])
            row[key_field] = "|".join([*key_parts, row["academic_year"]])
        key = row[key_field]
        if key in occupied:
            raise ValueError(f"Duplicate demo ERP key in {entity}: {key}")
        occupied.add(key)
        db.add(m.ErpRecord(id=f"{import_id}-{index}", entity=entity, natural_key=key, data=row, import_id=import_id))
    fields = list(entries[0])
    db.add(m.ErpImport(id=import_id, file_name=f"synthetic-{entity}-{cycle}.csv", entity=entity,
                       status="committed", total_rows=len(entries), valid_rows=len(entries),
                       mapping={f: f for f in fields}, preview={"headers": fields, "rows": entries[:100], "errors": []},
                       errors=[], created_by=LABEL, committed_at=m.now_iso()))


def main():
    import json

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--env-file", type=Path, help="Read settings from a private environment file")
    parser.add_argument("--apply", action="store_true", help="Persist data and evidence files. Default is a dry run.")
    parser.add_argument("--demo-logins", action="store_true", help="Add two named test logins to a local development database")
    args = parser.parse_args()
    if args.env_file and not load_dotenv(args.env_file):
        parser.error("The supplied environment file is missing or empty.")

    from app.database import SessionLocal
    from app.services.documents import remove_stored_file

    stored_files = []
    with SessionLocal() as db:
        try:
            summary = seed_workspace(db, apply=args.apply, demo_logins=args.demo_logins, stored_files=stored_files)
            db.flush()
        except Exception:
            db.rollback()
            for key in stored_files:
                try:
                    remove_stored_file(key)
                except Exception:
                    print(f"An uncommitted evidence object needs cleanup: evidence/{key}", file=sys.stderr)
            raise
        if args.apply:
            db.commit()
        else:
            db.rollback()
    print(json.dumps({"applied": args.apply and not summary.get("already_loaded"), **summary}, indent=2))


if __name__ == "__main__":
    main()
