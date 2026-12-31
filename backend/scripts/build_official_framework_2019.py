"""Build the official NBA 2019 Diploma Engineering framework JSON.

Sources (stored in docs/nba/):
- Manual for Accreditation, Diploma Engineering Programs, November 2019, Section 3.4
  (criteria marks) and Section 4.2 (award of accreditation thresholds).
- Self Assessment Report (SAR) format, Diploma Engineering Programs, January 2019
  (subcriterion names and marks).
"""
from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "backend" / "app" / "official_framework_2019.json"

MANUAL_URL = "https://www.nbaind.org/files/NBA_Diploma_Engineering_Manual-30-10-2019.pdf"
SAR_URL = "https://www.nbaind.org/files/diploma-sar-final-v1.pdf"
MANUAL_REF = "NBA Manual for Accreditation – Diploma Engineering Programs, November 2019"
SAR_REF = "NBA Self Assessment Report (SAR) format for Diploma Engineering Programs, January 2019"

CRITERIA = [
    {
        "code": "C1", "name": "Vision, Mission and Program Educational Objectives", "shortName": "Vision & PEOs",
        "maxMarks": 50, "kind": "program",
        "description": "Vision, mission, programme educational objectives and their consistency and deployment.",
        "items": [
            ("C1.1", "State the Vision and Mission of the Department & Institution", 5),
            ("C1.2", "State the Program Educational Objectives (PEOs)", 5),
            ("C1.3", "Indicate where and how the Vision, Mission and PEOs are published and disseminated among stakeholders", 10),
            ("C1.4", "State the process for defining the Vision and Mission of the Department and PEOs of the program", 15),
            ("C1.5", "Establish consistency of PEOs with Mission of the Department", 15),
        ],
    },
    {
        "code": "C2", "name": "Program Curriculum and Teaching–Learning Processes", "shortName": "Curriculum & teaching",
        "maxMarks": 200, "kind": "program",
        "description": "Programme curriculum, contents beyond the syllabus, teaching-learning processes, quality of experiments, projects and industry interaction.",
        "items": [
            ("C2.1.1", "Process used to identify compliance of curriculum for attaining POs and PSOs, and curricular gaps", 25),
            ("C2.1.2", "Contents beyond the Syllabus", 15),
            ("C2.2.1", "Processes followed to ensure/improve quality of Teaching & Learning", 25),
            ("C2.2.2", "Initiatives to improve the quality of semester tests and assignments", 15),
            ("C2.2.3", "Quality of Experiments", 15),
            ("C2.2.4", "Quality of Students Projects and Report Writing", 35),
            ("C2.2.5", "Industry interaction and Community Services", 30),
            ("C2.2.6", "Information Access Facilities and Student Centric Learning Initiatives", 15),
            ("C2.2.7", "New Initiatives for embedding Professional Skills", 15),
            ("C2.2.8", "Co-curricular & Extra-Curricular Activities", 10),
        ],
    },
    {
        "code": "C3", "name": "Course Outcomes and Program Outcomes", "shortName": "COs & POs",
        "maxMarks": 100, "kind": "program",
        "description": "CO-PO-PSO mapping, attainment of course outcomes, and attainment of programme outcomes and programme specific outcomes.",
        "items": [
            ("C3.1.1", "Course Outcomes of courses from each semester of study", 5),
            ("C3.1.3", "CO-PO/PSO matrices of courses selected in 3.1.1", 5),
            ("C3.1.4", "Program level Course-PO/PSO matrix of all courses including first year courses", 10),
            ("C3.2.1", "Assessment processes used to evaluate Course Outcomes", 10),
            ("C3.2.2", "Record the attainment of Course Outcomes of all courses with respect to set attainment levels", 30),
            ("C3.3.1", "Assessment tools and processes used for assessing attainment of each PO and PSO", 10),
            ("C3.3.2", "Results of evaluation of each PO and PSO", 30),
        ],
    },
    {
        "code": "C4", "name": "Students' Performance", "shortName": "Students' performance",
        "maxMarks": 200, "kind": "program",
        "description": "Enrolment ratio, success rate, academic performance across years, placement and higher studies, and professional activities.",
        "items": [
            ("C4.1", "Enrolment Ratio", 20),
            ("C4.2.1", "Success rate without backlogs in any year of study", 40),
            ("C4.2.2", "Success rate in stipulated period of study", 20),
            ("C4.3", "Academic Performance in First Year", 25),
            ("C4.4", "Academic Performance in Second Year", 20),
            ("C4.5", "Academic Performance in Final Year", 15),
            ("C4.6", "Placement, Higher Studies and Entrepreneurship", 40),
            ("C4.7.1", "Professional societies / student chapters and organizing technical events", 10),
            ("C4.7.2", "Publication of technical magazines, newsletters, etc.", 5),
            ("C4.7.3", "Participation in inter-institute / state / national events by students", 5),
        ],
    },
    {
        "code": "C5", "name": "Faculty Information and Contributions", "shortName": "Faculty information",
        "maxMarks": 150, "kind": "program",
        "description": "Student-faculty ratio, faculty qualification and retention, faculty development, product development/consultancy, and faculty appraisal.",
        "items": [
            ("C5.1", "Student-Faculty Ratio (SFR)", 25),
            ("C5.2.1", "Faculty Qualification Index", 20),
            ("C5.2.2", "Availability of Faculty/principal of that discipline with PhD qualification", 5),
            ("C5.3", "Faculty Retention", 20),
            ("C5.4.1", "Faculty as participants in FDPs/STTPs conducted by other organizations", 30),
            ("C5.4.2", "Organized/conducted FDPs and STTP by this department at State / National Level", 12),
            ("C5.5", "Product development, Consultancy, Manufacturing contracts, testing contracts", 8),
            ("C5.6", "Faculty Performance Appraisal and Development System (FPADS)", 30),
        ],
    },
    {
        "code": "C6", "name": "Facilities and Technical Support", "shortName": "Facilities & support",
        "maxMarks": 100, "kind": "program",
        "description": "Classrooms, workshops and laboratories, additional learning facilities, maintenance, computing facilities and language lab.",
        "items": [
            ("C6.1", "Availability of adequate, well-equipped classrooms to meet curriculum requirements", 10),
            ("C6.2", "Availability of adequate and well-equipped workshops, Laboratories and Technical manpower", 40),
            ("C6.3", "Additional facilities created for improving the quality of learning experience in laboratories", 20),
            ("C6.4", "Laboratories: Maintenance and overall ambiance", 10),
            ("C6.5", "Availability of computing facility in the department", 10),
            ("C6.6", "Language lab", 10),
        ],
    },
    {
        "code": "C7", "name": "Continuous Improvement", "shortName": "Continuous improvement",
        "maxMarks": 75, "kind": "program",
        "description": "Actions based on evaluation of POs and PSOs, improvements in success index, placement, final-year performance, internal audits and new facilities.",
        "items": [
            ("C7.1", "Actions taken based on the results of evaluation of each of the POs & PSOs", 25),
            ("C7.2", "Improvement in Success Index of Students without the backlog", 10),
            ("C7.3", "Improvement in Placement and Higher Studies", 10),
            ("C7.4", "Improvement in Academic Performance in Final Year", 10),
            ("C7.5", "Internal Academic Audits to Review Complete Academics & Implement Corrective Actions", 10),
            ("C7.6", "New Facility created in the program", 10),
        ],
    },
    {
        "code": "C8", "name": "Student Support Systems", "shortName": "Student support",
        "maxMarks": 50, "kind": "institution",
        "description": "Mentoring, feedback analysis, facilities feedback, career guidance and entrepreneurship support.",
        "items": [
            ("C8.1", "Mentoring system to help at individual level", 10),
            ("C8.2", "Feedback analysis and reward / corrective measures taken, if any", 10),
            ("C8.3", "Feedback on facilities", 5),
            ("C8.4", "Career Guidance, Training, Placement", 20),
            ("C8.5", "Entrepreneurship Cell / Technology Business Incubator", 5),
        ],
    },
    {
        "code": "C9", "name": "Governance, Institutional Support and Financial Resources", "shortName": "Governance & finance",
        "maxMarks": 75, "kind": "institution",
        "description": "Organization and governance, transparency, budget allocation and utilization, department budget, library and internet, community contribution and alumni.",
        "items": [
            ("C9.1.1", "State the Vision and Mission of the Institute", 5),
            ("C9.1.2", "Governing body, administrative setup, rules, procedures, recruitment and promotional policies", 5),
            ("C9.1.3", "Decentralization in working and grievance redressal mechanism", 5),
            ("C9.1.4", "Delegation of financial powers", 5),
            ("C9.1.5", "Transparency and availability of correct/unambiguous information in public domain", 5),
            ("C9.2.1", "Adequacy of budget allocation", 4),
            ("C9.2.2", "Utilization of allocated funds", 4),
            ("C9.2.3", "Availability of audited statements on the institute's website", 2),
            ("C9.3.1", "Department specific budget: adequacy of budget allocation", 2),
            ("C9.3.2", "Department specific budget: utilization of allocated funds", 3),
            ("C9.4.1", "Library: quality of learning resources (hard/soft)", 10),
            ("C9.4.2", "Internet", 10),
            ("C9.5", "Institutional contribution to Community Development / Go-green", 5),
            ("C9.6", "Alumni Performance and Connect", 10),
        ],
    },
]

EXPECTED = {"C1": 50, "C2": 200, "C3": 100, "C4": 200, "C5": 150, "C6": 100, "C7": 75, "C8": 50, "C9": 75}


def build() -> dict:
    criteria = []
    total = 0.0
    for c in CRITERIA:
        item_sum = sum(marks for _, _, marks in c["items"])
        assert item_sum == c["maxMarks"], (c["code"], item_sum, c["maxMarks"])
        assert c["maxMarks"] == EXPECTED[c["code"]], c["code"]
        subs, rules = [], []
        for code, label, marks in c["items"]:
            subs.append({
                "code": code, "label": label, "hint": f"Official NBA 2019 SAR subcriterion {code} ({marks} marks).",
                "requiredEvidence": True, "evidenceType": label,
            })
            rules.append({
                "id": f"NBA2019-{code.replace('.', '_')}", "type": "qualitative", "scope": "subcriterion",
                "target": code, "maxMarks": marks, "title": label,
                "description": f"Official NBA 2019 SAR subcriterion {code} ({marks} marks).",
                "qualitativePrompt": (
                    f"Review verified evidence for NBA 2019 SAR subcriterion {code} ({marks} marks): {label}. "
                    "Record a justified score from 0 to the maximum marks. This is an internal readiness estimate, not an NBA decision."
                ),
                "reviewers": ["coordinator", "admin"],
                "sourceReference": f"{SAR_REF}, Criterion {c['code'][1:]}, subcriterion {code}; marks distribution: {MANUAL_REF}, Section 3.4 — {SAR_URL}",
                "validationStatus": "official_source_verified",
            })
        total += c["maxMarks"]
        criteria.append({
            "code": c["code"], "name": c["name"], "shortName": c["shortName"], "maxMarks": c["maxMarks"],
            "kind": c["kind"], "description": c["description"],
            "reference": f"NBA Diploma Engineering Manual (November 2019), Section 3.4; SAR (January 2019), Criterion {c['code'][1:]}",
            "subcriteria": subs, "rules": rules,
        })
    assert total == 1000, total
    eligibility = {
        "version": "NBA-2019-4.2",
        "source": f"{MANUAL_REF}, Section 4.2 — {MANUAL_URL}",
        "note": "Company-specified simulation rules for the 2019 framework. Eligibility is an internal estimate only and never an official NBA decision.",
        "requiredInputs": [
            {"key": "admissions_percent_3yr", "label": "Admissions percentage (three-year average, including lateral entry)", "unit": "%", "min": 0, "max": 100},
            {"key": "faculty_student_ratio", "label": "Faculty-student ratio (students per faculty, three-year average)", "unit": "students per faculty", "min": 0.1, "max": 200},
        ],
        "outcomes": [
            {
                "id": "six_year", "label": "6-Year Accreditation estimate", "minScore": 750, "rank": 2,
                "conditions": [
                    {"id": "total_750", "type": "total_score", "operator": ">=", "value": 750, "label": "Total score at least 750/1000"},
                    {"id": "c4_c5_c6_60", "type": "criterion_percent_min", "criteria": ["C4", "C5", "C6"], "value": 60,
                     "label": "At least 60% in each of Criteria 4, 5 and 6"},
                    {"id": "admissions_50", "type": "input", "key": "admissions_percent_3yr", "operator": ">=", "value": 50,
                     "label": "Admissions at least 50% (three-year average)"},
                    {"id": "fsr_30", "type": "input", "key": "faculty_student_ratio", "operator": "<=", "value": 30,
                     "label": "Faculty-student ratio 1:30 or better"},
                ],
            },
            {
                "id": "three_year", "label": "3-Year Accreditation estimate", "minScore": 600, "rank": 1,
                "conditions": [
                    {"id": "total_600", "type": "total_score", "operator": ">=", "value": 600, "label": "Total score at least 600/1000"},
                    {"id": "admissions_50", "type": "input", "key": "admissions_percent_3yr", "operator": ">=", "value": 50,
                     "label": "Admissions at least 50% (three-year average)"},
                    {"id": "fsr_30", "type": "input", "key": "faculty_student_ratio", "operator": "<=", "value": 30,
                     "label": "Faculty-student ratio 1:30 or better"},
                ],
            },
        ],
        "fallbackLabel": "Not Accredited estimate",
        "fallbackCode": "not_accredited",
    }
    return {
        "id": "fw-nba-2019",
        "label": "NBA Diploma Engineering Manual (November 2019) — Official Framework",
        "sarVersion": "NBA Manual for Accreditation – Diploma Engineering Programs, November 2019, Sections 3.4 and 4.2; SAR January 2019",
        "effectiveCycle": "2025-26", "effectiveDate": "2019-11-30", "status": "published",
        "sourceReference": f"{MANUAL_REF} ({MANUAL_URL}); {SAR_REF} ({SAR_URL})",
        "publicationInfo": (
            "Criteria marks and award conditions were extracted from the official NBA Manual for Accreditation – "
            "Diploma Engineering Programs (November 2019). Subcriterion names and marks were extracted from the official "
            "NBA SAR format for Diploma Engineering Programs (January 2019). Criteria marks: "
            "50+200+100+200+150+100+75+50+75 = 1000. All subcriterion marks sum to their criterion maximum. "
            "Evident never issues an NBA accreditation decision."
        ),
        "notes": (
            "Separate version-controlled framework. It is not mixed with fw-nba-2026 or the demonstration configuration. "
            "Activation is an explicit administrator action. An administrator can clone this version to create a draft update."
        ),
        "isDemoConfiguration": False, "validationStatus": "official_source_verified",
        "validationLabel": "Verified against official NBA Manual (November 2019) and SAR (January 2019)",
        "createdAt": "2026-12-27", "createdBy": "Evident official source import",
        "officialSources": [
            {"title": "Manual for Accreditation – Diploma Engineering Programs, November 2019", "url": MANUAL_URL},
            {"title": "Self Assessment Report (SAR) Format, Diploma Engineering Programs, January 2019", "url": SAR_URL},
        ],
        "totalMarks": 1000, "eligibilityRules": eligibility, "criteria": criteria,
    }


if __name__ == "__main__":
    data = build()
    OUT.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Wrote {OUT} with {len(data['criteria'])} criteria and {sum(len(c['subcriteria']) for c in data['criteria'])} subcriteria; total {data['totalMarks']}")
