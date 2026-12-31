"""Build the official NBA Diploma Engineering (January 2026) framework JSON.

Source documents (downloaded from nbaind.org and kept under docs/nba):
  - Self-Assessment Report (SAR) Format, Diploma Engineering Programs (January 2026), GAPC V4.0
  - Implementation Timeline for New SAR of Diploma Engineering Programs

Every criterion, subcriterion mark and formula in the output is transcribed from the SAR.
Rule 4.1 is explicitly marked source_declared: the SAR gives the ER formula and 25-mark weight
but no separate marks-conversion table, so Evident documents its proportional scaling assumption.
"""
from __future__ import annotations

import json
from pathlib import Path

SAR_URL = "https://www.nbaind.org/files/new-sar-diploma-eng-26-9-2025.pdf"
TIMELINE_URL = "https://www.nbaind.org/files/Implementation%20Timeline%20for%20New%20SAR%20of%20Diploma%20Engineering%20Programs.pdf"

CRITERIA = [
    ("C1", "Vision, Mission and Program Educational Objectives", 50, "program", [
        ("1.1", "State the Vision and Mission of the Department & Institution", 5),
        ("1.2", "State the Program Educational Objectives (PEOs)", 5),
        ("1.3", "Indicate where and how the Vision, Mission and PEOs are Published and Disseminated among Stakeholders", 15),
        ("1.4", "State the Process for Defining the Vision and Mission of the Department, and PEOs of the Program", 15),
        ("1.5", "Establish Consistency of PEOs with Mission of the Department", 10),
    ]),
    ("C2", "Program Curriculum and Teaching – Learning Processes", 200, "program", [
        ("2.1.1", "Curriculum Structure", 10),
        ("2.1.2", "Program Curriculum Compliance", 10),
        ("2.1.3", "State the Delivery Details of the Content beyond the Curriculum for the Attainment of Program Outcomes and Program Specific Outcomes", 20),
        ("2.2.1", "Processes Followed to Ensure Quality of Teaching & Learning", 30),
        ("2.2.2", "Quality of Students’ Major Projects", 30),
        ("2.2.3", "Internship/Industrial Training", 30),
        ("2.2.4", "Seminar, Laboratory Work/Workshop/Skill Upgradation", 20),
        ("2.2.5", "SWAYAM/NPTEL/MOOCs/Industry-Driven Courses/Self Learning", 10),
        ("2.2.6", "Approach to Solve Engineering Problems with Consideration of Sustainability Goals", 10),
        ("2.2.7", "Steps Taken for Enhancing Industry-Institute Partnerships", 30),
    ]),
    ("C3", "Course Outcomes and Program Outcomes", 150, "program", [
        ("3.1.1", "POs and PSOs", 5),
        ("3.1.2", "Mapping between the Courses and POs/PSOs", 5),
        ("3.2.1", "Course Outcome (Semester-Wise)", 10),
        ("3.2.2", "Course Articulation Matrix", 10),
        ("3.3", "Program Articulation Matrix", 10),
        ("3.4.1", "Evaluation Process of Continuous Assessment: Unit Tests, Mid-Term, Assignments, etc.", 15),
        ("3.4.2", "Evaluation Process of Laboratory Work and Workshop (Continuous and SEE)", 10),
        ("3.4.3", "Evaluation Process of Industrial Training/Internship (Continuous and SEE)", 10),
        ("3.4.4", "Evaluation Process of Project Work", 10),
        ("3.4.5", "Evidence of Addressing Sustainable Development Goals (SDGs)", 5),
        ("3.5.1", "Describe the Assessment Tools and Processes Used to Gather the Data for the Evaluation of Course Outcome", 5),
        ("3.5.2", "Record the Attainment of Course Outcomes of all Courses with Respect to Set Attainment Levels", 25),
        ("3.6.1", "Describe the Assessment Tools and Processes Used to Gather the Data for the Evaluation of Program Outcomes and Program Specific Outcomes", 5),
        ("3.6.2", "Provide Results of Evaluation of Each PO & PSO", 25),
    ]),
    ("C4", "Students’ Performance", 150, "program", [
        ("4.1", "Enrolment Ratio in the First Year", 25),
        ("4.2", "Success Rate of the Students in the Stipulated Period of the Program", 20),
        ("4.3", "Academic Performance of the First-Year Students of the Program", 20),
        ("4.4", "Academic Performance of the Second Year Students of the Program", 20),
        ("4.5", "Academic Performance of the Third Year Students of the Program", 20),
        ("4.6", "Placement, Higher Studies, and Entrepreneurship", 30),
        ("4.7.1", "Professional Societies/Bodies, Chapters, Clubs, and Professional Engineering Events Organized", 5),
        ("4.7.2", "Student’s Participations in Professional Events", 5),
        ("4.7.3", "Publication of Magazines/Newsletters, etc. in the Department/College", 5),
    ]),
    ("C5", "Faculty Information and Contributions", 100, "program", [
        ("5.1", "Student-Faculty Ratio", 20),
        ("5.2", "Faculty Qualification", 20),
        ("5.3", "Faculty Retention", 10),
        ("5.4.1", "Faculty Members’ Participation in STTPs/FDPs", 15),
        ("5.4.2", "FDP/STTP Organized by the Department Faculty Member", 15),
        ("5.4.3", "Faculty Support in Student Innovative Projects", 10),
        ("5.4.4", "Sponsored Projects/Consultancy Work/Testing", 10),
    ]),
    ("C6", "Facilities and Technical Support", 100, "program", [
        ("6.1", "Availability of Adequate, Well-equipped Classrooms/Tutorial Rooms to Meet Curriculum Requirements in the Department", 10),
        ("6.2", "Availability of Adequate, Well-Equipped Laboratories, and Workshops in the Department", 30),
        ("6.3", "Maintenance and Overall Ambience in Laboratories and Workshops", 10),
        ("6.4", "Safety Measures in Laboratories and Workshops", 10),
        ("6.5", "Availability of Computing Facilities and Language Laboratory", 15),
        ("6.6.1", "Availability of Adequate and Qualified Technical Support Staff in the Department", 20),
        ("6.6.2", "Facility for Skill Enhancement, and Opportunities for Professional Advancement", 5),
    ]),
    ("C7", "Continuous Improvement", 75, "program", [
        ("7.1", "Improvement in Enrolment Ratio and Quality of Student Admitted", 15),
        ("7.2", "Improvement in Academic Performance in the Program", 15),
        ("7.3", "Improvement in Success Rate & Placement and Higher Studies", 15),
        ("7.4", "Actions Taken Based on the Results of Evaluation of the POs and PSOs Attainment", 15),
        ("7.5", "Academic Audit and Actions Taken thereof during the Period of Assessment", 15),
    ]),
    ("C8", "Student Support Systems", 75, "institution", [
        ("8.1", "First Year Faculty Members (FYF)", 5),
        ("8.2", "Faculty Qualification", 10),
        ("8.3", "Mentoring System", 5),
        ("8.4.1", "Feedback on Teaching and Learning Process and Measures Taken for Improvement", 10),
        ("8.4.2", "Feedback on Academic Facilities", 5),
        ("8.5", "Career Guidance, Training, and Placement", 10),
        ("8.6", "Start-up/Business Incubator/Skill Development Centre/Entrepreneurship Activities", 5),
        ("8.7", "Initiatives and Implementation of Sustainable Development Goals (SDGs)", 5),
        ("8.8", "Innovative Educational Initiatives and Implementation", 10),
        ("8.9", "Outreach Activities", 10),
    ]),
    ("C9", "Governance, Institutional Support and Financial Resources", 100, "institution", [
        ("9.1.1", "Governing Body, Administrative Setup, and Functions of Various Bodies", 20),
        ("9.1.2", "Policy and Procedures", 10),
        ("9.1.3", "Transparency", 5),
        ("9.2.1", "Budget Allocation and Utilization at Institute Level", 10),
        ("9.2.2", "Budget Allocation and Utilization at Program Level", 5),
        ("9.3.1", "Self-Learning", 10),
        ("9.3.2", "Quality of Learning Resources (Hard/Soft)", 10),
        ("9.3.3", "Library and Internet", 15),
        ("9.3.4", "Faculty Performance Appraisal and Development System (FPADS)", 15),
    ]),
]


def source(text: str) -> str:
    return f"NBA SAR Diploma Engineering (January 2026), {text} — {SAR_URL}"


def qualitative(code: str, criterion_code: str, title: str, marks: int) -> dict:
    return {
        "id": f"NBA-{code.replace('.', '_')}",
        "type": "qualitative",
        "scope": "subcriterion",
        "target": f"C{code}",
        "maxMarks": marks,
        "title": title,
        "description": f"Official NBA SAR (January 2026) subcriterion {code} ({marks} marks).",
        "qualitativePrompt": (
            f"Review verified evidence for NBA SAR Criterion {code}: {title}. "
            f"Record a justified score from 0 to {marks} marks. This is an internal readiness assessment, not an NBA decision."
        ),
        "reviewers": ["coordinator", "admin"],
        "sourceReference": source(f"Criterion {criterion_code[1:]}, subcriterion {code}"),
        "validationStatus": "externally_validated",
    }


def api_rule(code: str, title: str, criterion_no: str) -> dict:
    inputs = []
    components = []
    for year in (1, 2, 3):
        inputs += [
            {"key": f"x{year}", "label": f"Year {year} mean GPA (10-point scale) or percentage/10", "required": True, "unit": "10-point"},
            {"key": f"y{year}", "label": f"Year {year} successful students", "required": True},
            {"key": f"z{year}", "label": f"Year {year} appeared students", "required": True},
        ]
        components.append({"factorInput": f"x{year}", "numeratorInput": f"y{year}", "denominatorInput": f"z{year}"})
    return {
        "id": f"NBA-{code.replace('.', '_')}",
        "type": "quantitative",
        "scope": "subcriterion",
        "target": f"C{code}",
        "maxMarks": 20,
        "title": title,
        "description": (
            f"SAR {code}: API = X × (Y/Z), where X is the mean GPA on a 10-point scale (or mean percentage/10), "
            "Y is successful students and Z is appeared students; Average API = mean of three years; "
            "Academic Performance = 2.0 × Average API."
        ),
        "inputs": inputs,
        "calculation": {"method": "mean_ratio_product", "target": 10, "components": components},
        "sourceReference": source(f"Criterion {criterion_no}, subcriterion {code}"),
        "validationStatus": "externally_validated",
    }


SPECIAL: dict[str, dict] = {
    "C4.1": {
        "id": "NBA-4_1", "type": "quantitative", "scope": "subcriterion", "target": "C4.1", "maxMarks": 25,
        "title": "Enrolment Ratio in the First Year",
        "description": (
            "SAR 4.1 defines ER = N1/N and Average ER = ((ER1+ER2+ER3)/3)*100. The SAR states a 25-mark weight "
            "but no separate marks table; Evident applies proportional scaling 25 × Average ER / 100. "
            "This proportional conversion is an explicit Evident assumption, not an additional NBA rule."
        ),
        "inputs": [{"key": "average_er_percent", "label": "Average Enrolment Ratio over 3 years (%)", "required": True, "unit": "%", "min": 0, "max": 100}],
        "calculation": {"method": "linear_scale", "input": "average_er_percent", "min": 0, "max": 100},
        "sourceReference": source("Criterion 4.1"),
        "validationStatus": "source_declared",
    },
    "C4.2": {
        "id": "NBA-4_2", "type": "quantitative", "scope": "subcriterion", "target": "C4.2", "maxMarks": 20,
        "title": "Success Rate of the Students in the Stipulated Period of the Program",
        "description": (
            "SAR 4.2: SR = (B/A)*100; Average SR = mean of the past three batches; SR Points = 2.0 × Average SR / 10. "
            "With maxMarks 20 this equals 20 × Average SR / 100."
        ),
        "inputs": [{"key": "average_sr_percent", "label": "Average Success Rate over 3 batches (%)", "required": True, "unit": "%", "min": 0, "max": 100}],
        "calculation": {"method": "linear_scale", "input": "average_sr_percent", "min": 0, "max": 100},
        "sourceReference": source("Criterion 4.2"),
        "validationStatus": "externally_validated",
    },
    "C4.3": api_rule("4.3", "Academic Performance of the First-Year Students of the Program", "4"),
    "C4.4": api_rule("4.4", "Academic Performance of the Second Year Students of the Program", "4"),
    "C4.5": api_rule("4.5", "Academic Performance of the Third Year Students of the Program", "4"),
    "C5.2": {
        "id": "NBA-5_2", "type": "quantitative", "scope": "subcriterion", "target": "C5.2", "maxMarks": 20,
        "title": "Faculty Qualification",
        "description": (
            "SAR 5.2: FQI = 4.0 × [2X + 3Y + 5Z] / RF, where X = Ph.D/equivalent, Y = M.Tech/ME/equivalent, "
            "Z = B.Tech/BE/MCA/equivalent and RF = faculty required for 1:25 student-faculty ratio. Marks are capped at 20."
        ),
        "inputs": [
            {"key": "phd_faculty", "label": "X — faculty with Ph.D or equivalent", "required": True},
            {"key": "mtech_faculty", "label": "Y — faculty with M.Tech/ME or equivalent", "required": True},
            {"key": "btech_faculty", "label": "Z — faculty with B.Tech/BE/MCA or equivalent", "required": True},
            {"key": "required_faculty", "label": "RF — faculty required for 1:25 ratio", "required": True},
        ],
        "calculation": {
            "method": "weighted_ratio", "factor": 4.0, "target": 20,
            "terms": [
                {"input": "phd_faculty", "weight": 2},
                {"input": "mtech_faculty", "weight": 3},
                {"input": "btech_faculty", "weight": 5},
            ],
            "denominatorInput": "required_faculty",
        },
        "sourceReference": source("Criterion 5.2"),
        "validationStatus": "externally_validated",
    },
    "C5.3": {
        "id": "NBA-5_3", "type": "quantitative", "scope": "subcriterion", "target": "C5.3", "maxMarks": 10,
        "title": "Faculty Retention",
        "description": (
            "SAR 5.3: FR = ((A×0)+(B×1)+(C×2)+(D×3)+(E×4))/RF × 2.5; Average FR over three years; points limited to 10. "
            "A..E are faculty with <1, 1–2, 2–3, 3–4 and >4 years experience; RF = required faculty for 1:25 ratio."
        ),
        "inputs": [
            {"key": "faculty_1_to_2_years", "label": "B — faculty with 1 to <2 years experience", "required": True},
            {"key": "faculty_2_to_3_years", "label": "C — faculty with 2 to <3 years experience", "required": True},
            {"key": "faculty_3_to_4_years", "label": "D — faculty with 3 to <4 years experience", "required": True},
            {"key": "faculty_over_4_years", "label": "E — faculty with more than 4 years experience", "required": True},
            {"key": "required_faculty", "label": "RF — faculty required for 1:25 ratio", "required": True},
        ],
        "calculation": {
            "method": "weighted_ratio", "factor": 2.5, "target": 10,
            "terms": [
                {"input": "faculty_1_to_2_years", "weight": 1},
                {"input": "faculty_2_to_3_years", "weight": 2},
                {"input": "faculty_3_to_4_years", "weight": 3},
                {"input": "faculty_over_4_years", "weight": 4},
            ],
            "denominatorInput": "required_faculty",
        },
        "sourceReference": source("Criterion 5.3"),
        "validationStatus": "externally_validated",
    },
    "C8.2": {
        "id": "NBA-8_2", "type": "quantitative", "scope": "subcriterion", "target": "C8.2", "maxMarks": 10,
        "title": "Faculty Qualification (First Year)",
        "description": (
            "SAR 8.2: FQI = 3.5 × [2X + 3Y + 5Z] / RF, where X = Ph.D or equivalent, Y = M.Tech/ME or equivalent, "
            "Z = B.Tech/BE/MCA or equivalent and RF = faculty required for 1:20 ratio as specified in SAR 8.2. Marks are capped at 10."
        ),
        "inputs": [
            {"key": "phd_faculty", "label": "X — faculty with Ph.D or equivalent", "required": True},
            {"key": "mtech_faculty", "label": "Y — faculty with M.Tech/ME or equivalent", "required": True},
            {"key": "btech_faculty", "label": "Z — faculty with B.Tech/BE/MCA or equivalent", "required": True},
            {"key": "required_faculty", "label": "RF — faculty required as per SAR 8.2", "required": True},
        ],
        "calculation": {
            "method": "weighted_ratio", "factor": 3.5, "target": 10,
            "terms": [
                {"input": "phd_faculty", "weight": 2},
                {"input": "mtech_faculty", "weight": 3},
                {"input": "btech_faculty", "weight": 5},
            ],
            "denominatorInput": "required_faculty",
        },
        "sourceReference": source("Criterion 8.2"),
        "validationStatus": "externally_validated",
    },
}


def build() -> dict:
    criteria = []
    total = 0
    for criterion_code, name, max_marks, kind, subs in CRITERIA:
        sub_entries, rules = [], []
        for code, title, marks in subs:
            sub_entries.append({
                "code": f"C{code}",
                "label": f"{code} {title}",
                "hint": f"Official NBA SAR (January 2026) subcriterion {code}",
                "requiredEvidence": True,
                "evidenceType": title,
            })
            rules.append(SPECIAL.get(f"C{code}") or qualitative(code, criterion_code, title, marks))
        sub_sum = sum(m for _, _, m in subs)
        assert sub_sum == max_marks, (criterion_code, sub_sum, max_marks)
        total += max_marks
        criteria.append({
            "code": criterion_code,
            "name": name,
            "shortName": name[:46],
            "maxMarks": max_marks,
            "kind": kind,
            "description": f"Official NBA SAR (January 2026) Criterion {criterion_code[1:]}: {name}. {max_marks} marks.",
            "reference": source(f"Criterion {criterion_code[1:]}"),
            "subcriteria": sub_entries,
            "rules": rules,
        })
    assert total == 1000
    return {
        "id": "fw-nba-2026",
        "label": "NBA Diploma Engineering SAR (January 2026) — Official Framework",
        "sarVersion": "SAR for Diploma Engineering Programs (January 2026), GAPC V4.0",
        "effectiveCycle": "2025-26",
        "effectiveDate": "2026-01-01",
        "status": "published",
        "sourceReference": (
            f"Official NBA SAR for Diploma Engineering Programs (January 2026): {SAR_URL}; "
            f"NBA implementation timeline: {TIMELINE_URL}"
        ),
        "publicationInfo": (
            "Criteria, subcriteria and marks verified against the official NBA Self-Assessment Report format for "
            "Diploma Engineering Programs (January 2026), published by the National Board of Accreditation, New Delhi. "
            "Manual transcription checked: criteria marks 50+200+150+150+100+100+75+75+100 = 1000; subcriterion marks "
            "sum to each criterion. Rule 4.1 proportional marks scaling is explicitly marked as a documented assumption "
            "because the SAR states the 25-mark weight without a marks table. Evident never issues an NBA accreditation decision."
        ),
        "notes": (
            "Official framework version seeded from the NBA source PDF. Administrators can clone this version to create "
            "a draft update, edit marks/rules, approve and activate it for a cycle. Existing cycles keep their current "
            "framework until explicit activation. Scores remain internal readiness estimates."
        ),
        "isDemoConfiguration": False,
        "validationStatus": "official_source_verified",
        "validationLabel": "Verified against official NBA SAR (January 2026)",
        "createdAt": "2026-12-21",
        "createdBy": "Evident official source import",
        "officialSources": [
            {"title": "Self-Assessment Report (SAR) Format, Diploma Engineering Programs (January 2026), GAPC V4.0", "url": SAR_URL},
            {"title": "Implementation Timeline for New SAR of Diploma Engineering Programs", "url": TIMELINE_URL},
        ],
        "totalMarks": total,
        "criteria": criteria,
    }


if __name__ == "__main__":
    out = Path(__file__).resolve().parents[1] / "app" / "official_framework_2026.json"
    data = build()
    out.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    print("wrote", out, len(data["criteria"]), "criteria,", sum(len(c["subcriteria"]) for c in data["criteria"]), "subcriteria,", data["totalMarks"], "marks")
